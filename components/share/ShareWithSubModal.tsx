/**
 * ShareWithSubModal — hand a substitute a board or a whole collection for the
 * day (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.2). One dialog for both, because
 * a single-board sub share is written as a one-board collection share.
 *
 * The sub sees the boards as the teacher set them up and clicks through them in
 * the teacher's order. Nested sub-collections come along, so a "Week of Oct 6"
 * collection with a folder per day arrives whole.
 *
 * If a live share already exists for this board or collection, the dialog opens
 * on updating it rather than creating a second one the sub would have to choose
 * between.
 */

import { type FC, useCallback, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tourAttr } from '@/config/tourAnchors';
import { Check, Mail, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { usePresetSubEmails } from '@/hooks/usePresetSubEmails';
import { BUILDINGS, canonicalBuildingId } from '@/config/buildings';
import { logError } from '@/utils/logError';
import {
  collectShareRosterIds,
  effectiveActiveRosterId,
  shareRosterEntries,
  flattenSharedCollection,
  singleBoardTree,
} from '@/utils/subShareSnapshot';
import {
  subSharePersonalCalendarIds,
  type SubShareBundle,
} from '@/utils/bundleSubShareContent';
import type { Collection, Dashboard, SharedCollection } from '@/types';
import { copyText } from '@/utils/copyText';
import {
  latestEnd,
  lastPickableDay,
  resolveSubShareDates,
  toDateInput,
  toDateTimeInput,
  SUB_SHARE_GRACE_MS,
  type SubShareDatesError,
} from '@/utils/subShareDates';

/** What the teacher chose to hand over. */
export type SubShareTarget =
  | { kind: 'board'; dashboard: Dashboard }
  | { kind: 'collection'; collection: Collection };

interface ShareWithSubModalProps {
  isOpen: boolean;
  target: SubShareTarget | null;
  /** The teacher's live sub shares, so the dialog can offer an update. */
  existingShares: SharedCollection[];
  onClose: () => void;
  /** Called after a create or update so the caller can refresh its list. */
  onSaved?: () => void;
}

const DEFAULT_SUB_EXPIRATION_HOURS = 48;
const MAX_SUB_EXPIRATION_MS = 14 * 24 * 60 * 60 * 1000;
const ORONO_EMAIL_DOMAIN = '@orono.k12.mn.us';

function formatLocalDateTime(date: Date): string {
  // datetime-local fields need `YYYY-MM-DDTHH:mm` in local time.
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function defaultExpirationIso(): string {
  return formatLocalDateTime(
    new Date(Date.now() + DEFAULT_SUB_EXPIRATION_HOURS * 60 * 60 * 1000)
  );
}

/** Read when the dialog seeds, not on every render. */
const seedClock = () => Date.now();

function isValidOronoEmail(email: string): boolean {
  return /^[^\s@]+@orono\.k12\.mn\.us$/i.test(email.trim());
}

export const ShareWithSubModal: FC<ShareWithSubModalProps> = ({
  isOpen,
  target,
  existingShares,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const {
    dashboards,
    collectionsApi,
    rosters,
    activeRosterId,
    addToast,
    shareSubstituteCollection,
    updateSubstituteCollectionShare,
  } = useDashboard();
  const {
    selectedBuildings,
    hasOrg,
    canAccessFeature,
    offlineGrantMissing,
    captureOfflineGrant,
  } = useAuth();
  const adminBuildings = useAdminBuildings();
  const headingId = useId();

  const teacherBuildings = useMemo(() => {
    // For a no-org user `useAdminBuildings()` returns [] on purpose, so the
    // hardcoded seed is only a placeholder while an org's list hydrates.
    const list =
      adminBuildings.length > 0 ? adminBuildings : hasOrg ? BUILDINGS : [];
    return list.map((b) => ({ id: canonicalBuildingId(b.id), name: b.name }));
  }, [adminBuildings, hasOrg]);

  const defaultBuildingId = useMemo(() => {
    const first = selectedBuildings?.[0];
    if (
      first &&
      teacherBuildings.some((b) => b.id === canonicalBuildingId(first))
    ) {
      return canonicalBuildingId(first);
    }
    return teacherBuildings[0]?.id ?? '';
  }, [selectedBuildings, teacherBuildings]);

  const sourceId =
    target?.kind === 'board' ? target.dashboard.id : target?.collection.id;

  const existing = useMemo(
    () => existingShares.find((s) => s.sourceId === sourceId),
    [existingShares, sourceId]
  );

  // The boards this share carries, in the order the sub will walk them.
  const tree = useMemo(() => {
    if (!target) return null;
    if (target.kind === 'board') return singleBoardTree(target.dashboard);
    return flattenSharedCollection(
      target.collection,
      collectionsApi.collections,
      dashboards
    );
  }, [target, collectionsApi.collections, dashboards]);

  // S11: every class the shared boards use, each on by default.
  const perWidgetClass = canAccessFeature('per-widget-class');
  const boardClasses = useMemo(() => {
    if (!perWidgetClass || !tree) return [];
    const ids = collectShareRosterIds(tree.orderedBoards, null, true, {
      rosters,
      starId: activeRosterId,
    });
    return rosters.filter((r) => ids.includes(r.id) && !!r.driveFileId);
  }, [perWidgetClass, tree, rosters, activeRosterId]);
  const [untickedClasses, setUntickedClasses] = useState<string[]>([]);

  // A co-teacher may have written these ids, so only ticked ones are read (share-content-safeguards).
  const calendarSafeguards = canAccessFeature('share-content-safeguards');
  const calendarIds = useMemo(
    () =>
      calendarSafeguards && tree
        ? subSharePersonalCalendarIds(tree.orderedBoards)
        : [],
    [calendarSafeguards, tree]
  );
  const [calendarTicked, setCalendarTicked] = useState<string[]>([]);
  // Flag off: nothing ticked here, so a share keeps any list it already has and otherwise bundles as before.
  const approvedCalendarIds = useMemo(
    () =>
      calendarSafeguards
        ? calendarTicked.filter((id) => calendarIds.includes(id))
        : existing?.calendarIds,
    [calendarSafeguards, calendarTicked, calendarIds, existing?.calendarIds]
  );

  const [buildingIdPick, setBuildingIdPick] = useState<string | null>(null);
  const buildingId =
    buildingIdPick ?? existing?.buildingId ?? defaultBuildingId;
  const [expiresAtIso, setExpiresAtIso] = useState(defaultExpirationIso);
  // Flag sub-share-dates: the days the share opens; the end follows the last day.
  const pickDates = canAccessFeature('sub-share-dates');
  const [firstDay, setFirstDay] = useState(() => toDateInput(Date.now()));
  const [lastDay, setLastDay] = useState(() => toDateInput(Date.now()));
  const [multiDay, setMultiDay] = useState(false);
  const [openedFrom, setOpenedFrom] = useState<number | null>(null);
  const [seededAt, setSeededAt] = useState(seedClock);
  const [emails, setEmails] = useState<string[] | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Widgets whose content could not be collected, named for the teacher.
  const [missed, setMissed] = useState<{ id: string; label: string }[]>([]);
  // Drive problems that leave the sub without class lists or names.
  const [driveWarnings, setDriveWarnings] = useState<string[]>([]);

  const takeBundle = useCallback((bundle: SubShareBundle) => {
    setMissed(
      bundle.failures.map((f) => ({
        id: `${f.kind}-${f.itemId}`,
        label: f.label,
      }))
    );
  }, []);

  const { emails: presetEmails, loading: presetsLoading } =
    usePresetSubEmails(buildingId);

  // Everything the dialog asks for belongs to the board or collection it was
  // opened on, so the fields re-seed whenever that changes — otherwise the
  // next board opens on the last one's success screen and its expiry. Done
  // while rendering rather than in an effect (CLAUDE.md), and not keyed on the
  // live share, so the refresh that follows a save leaves the link on screen.
  // Waits for the presets so the building's sub accounts still start ticked
  // (D10) when they arrive after the first render.
  const seedKey = `${sourceId ?? ''}|${buildingId}`;
  const [seededFor, setSeededFor] = useState<string | null>(null);
  if (isOpen && buildingId && !presetsLoading && seededFor !== seedKey) {
    setSeededFor(seedKey);
    setEmails(
      existing?.subEmails ?? presetEmails.filter((e) => isValidOronoEmail(e))
    );
    setExpiresAtIso(
      existing?.expiresAt
        ? formatLocalDateTime(new Date(existing.expiresAt))
        : pickDates
          ? toDateTimeInput(latestEnd(toDateInput(seedClock()), seedClock()))
          : defaultExpirationIso()
    );
    {
      const now = seedClock();
      setSeededAt(now);
      const first = toDateInput(existing?.availableFrom ?? now);
      const last = existing?.availableThrough
        ? toDateInput(existing.availableThrough)
        : existing?.expiresAt
          ? toDateInput(Math.max(now, existing.expiresAt - SUB_SHARE_GRACE_MS))
          : first;
      setFirstDay(first);
      setLastDay(last < first ? first : last);
      setMultiDay(last > first);
    }
    setOpenedFrom(null);
    setEmailDraft('');
    setEmailError(null);
    setCreatedUrl(null);
    setCopied(false);
    setMissed([]);
    setDriveWarnings([]);
    setCalendarTicked(existing?.calendarIds ?? []);
  }
  const selectedEmails = useMemo(() => emails ?? [], [emails]);

  // Picking a day moves the end to 48 hours after the last day.
  const pickDays = useCallback((first: string, last: string) => {
    const end = last < first ? first : last;
    setFirstDay(first);
    setLastDay(end);
    if (first) setExpiresAtIso(toDateTimeInput(latestEnd(end, Date.now())));
  }, []);

  const addEmail = useCallback(() => {
    const trimmed = emailDraft.trim();
    if (!trimmed) return;
    if (!isValidOronoEmail(trimmed)) {
      setEmailError(
        t('shareLinkCreatorModal.substitute.invalidEmail', {
          defaultValue: `Must end with ${ORONO_EMAIL_DOMAIN}`,
        })
      );
      return;
    }
    const normalized = trimmed.toLowerCase();
    setEmails((prev) =>
      (prev ?? []).includes(normalized)
        ? (prev ?? [])
        : [...(prev ?? []), normalized]
    );
    setEmailDraft('');
    setEmailError(null);
  }, [emailDraft, t]);

  const toggleEmail = useCallback((email: string) => {
    setEmails((prev) =>
      (prev ?? []).includes(email)
        ? (prev ?? []).filter((e) => e !== email)
        : [...(prev ?? []), email]
    );
  }, []);

  const datesErrorText = useCallback(
    (error: SubShareDatesError): string => {
      switch (error) {
        case 'badDay':
          return t('shareWithSub.dates.badDay', {
            defaultValue: 'Select the day your sub needs this.',
          });
        case 'lastBeforeFirst':
          return t('shareWithSub.dates.lastBeforeFirst', {
            defaultValue: 'The last day must be on or after the first day.',
          });
        case 'endPast':
          return t('shareWithSub.expiryPast', {
            defaultValue: 'Pick an end time in the future.',
          });
        case 'endBeforeOpen':
          return t('shareWithSub.dates.endBeforeOpen', {
            defaultValue: 'Select an end time after the first day starts.',
          });
        case 'endTooLate':
          return t('shareWithSub.dates.endTooLate', {
            defaultValue:
              'The share can end up to 48 hours after the last day.',
          });
      }
    },
    [t]
  );

  const handleSave = useCallback(async () => {
    if (!target || !tree) return;
    if (!buildingId) {
      addToast(
        t('shareWithSub.buildingRequired', {
          defaultValue: 'Pick the building your sub signs in at.',
        }),
        'error'
      );
      return;
    }
    if (tree.orderedBoards.length === 0) {
      addToast(
        t('shareWithSub.noBoards', {
          defaultValue: 'There are no boards in this folder to share.',
        }),
        'error'
      );
      return;
    }
    let dates: { availableFrom: number; availableThrough: number } | null =
      null;
    if (pickDates) {
      const savedEnd = existing?.expiresAt
        ? Math.floor(existing.expiresAt / 60000) * 60000
        : undefined;
      const picked = resolveSubShareDates(
        firstDay,
        multiDay ? lastDay : firstDay,
        expiresAtIso,
        Date.now(),
        savedEnd
      );
      if (!picked.ok) {
        addToast(datesErrorText(picked.error), 'error');
        return;
      }
      dates = {
        availableFrom: picked.availableFrom,
        availableThrough: picked.availableThrough,
      };
    }
    const expiresAt = new Date(expiresAtIso).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      addToast(
        t('shareWithSub.expiryPast', {
          defaultValue: 'Pick an end time in the future.',
        }),
        'error'
      );
      return;
    }
    if (expiresAt > Date.now() + MAX_SUB_EXPIRATION_MS) {
      addToast(
        t('shareWithSub.expiryTooFar', {
          defaultValue: 'A sub share can run for at most 14 days.',
        }),
        'error'
      );
      return;
    }

    // Every roster the shared boards read, so the sub's class lists match the
    // teacher's. Only rosters with a Drive file can be granted.
    const rosterIds = perWidgetClass
      ? boardClasses
          .map((r) => r.id)
          .filter((id) => !untickedClasses.includes(id))
      : collectShareRosterIds(
          tree.orderedBoards,
          effectiveActiveRosterId(rosters, activeRosterId)
        );
    const sharedRosters = shareRosterEntries(
      rosters,
      rosterIds,
      canAccessFeature('group-reminders') && canAccessFeature('group-schedules')
    );

    const collection: Collection =
      target.kind === 'collection'
        ? target.collection
        : {
            id: target.dashboard.id,
            name: target.dashboard.name,
            parentCollectionId: null,
            order: 0,
            createdAt: target.dashboard.createdAt,
          };
    const defaultBoardId =
      target.kind === 'collection'
        ? (target.collection.defaultBoardId ?? tree.boards[0]?.id)
        : target.dashboard.id;

    setBusy(true);
    setMissed([]);
    setDriveWarnings([]);
    try {
      // The server reads class lists for a named sub with this grant; asked first so the popup keeps the click.
      const grantWarnings =
        offlineGrantMissing &&
        selectedEmails.length > 0 &&
        !(await captureOfflineGrant())
          ? [
              t('shareWithSub.driveNotConnected', {
                defaultValue:
                  'Google Drive is not connected, so your sub has to load the class lists by hand. Share again and choose Allow to fix this.',
              }),
            ]
          : [];
      let shareId: string;
      if (existing) {
        shareId = existing.shareId;
        await updateSubstituteCollectionShare({
          shareId,
          onBundle: takeBundle,
          onWarnings: setDriveWarnings,
          collection,
          boards: tree.orderedBoards,
          kind: target.kind,
          sections: tree.sections,
          boardEntries: tree.boards,
          ...(defaultBoardId !== undefined && { defaultBoardId }),
          expiresAt,
          ...(dates ?? {}),
          // Always stated on an update, so taking every sub off the share
          // reaches Firestore instead of reading as "unchanged".
          subEmails: selectedEmails,
          sharedRosters,
          ...(approvedCalendarIds ? { calendarIds: approvedCalendarIds } : {}),
        });
      } else {
        shareId = await shareSubstituteCollection({
          collection,
          onBundle: takeBundle,
          onWarnings: setDriveWarnings,
          boards: tree.orderedBoards,
          collectionId: collection.id,
          sourceId: collection.id,
          kind: target.kind,
          sections: tree.sections,
          boardEntries: tree.boards,
          ...(defaultBoardId !== undefined && { defaultBoardId }),
          expiresAt,
          ...(dates ?? {}),
          buildingId,
          ...(selectedEmails.length > 0 ? { subEmails: selectedEmails } : {}),
          ...(sharedRosters.length > 0 ? { sharedRosters } : {}),
          ...(approvedCalendarIds ? { calendarIds: approvedCalendarIds } : {}),
        });
      }
      if (grantWarnings.length > 0) {
        setDriveWarnings((prev) => [...grantWarnings, ...prev]);
      }
      const url = `${window.location.origin}/subs/s/${shareId}`;
      setOpenedFrom(
        dates && dates.availableFrom > Date.now() ? dates.availableFrom : null
      );
      setCreatedUrl(url);
      if (
        await copyText(url, (err) =>
          logError('ShareWithSubModal.clipboard', err)
        )
      ) {
        setCopied(true);
      }
      onSaved?.();
    } catch (err) {
      logError('ShareWithSubModal.save', err, {
        kind: target.kind,
        sourceId,
        boardCount: tree.orderedBoards.length,
        updating: Boolean(existing),
      });
      addToast(
        err instanceof Error
          ? err.message
          : t('shareWithSub.failed', {
              defaultValue: 'Could not share with your sub. Try again.',
            }),
        'error'
      );
    } finally {
      setBusy(false);
    }
  }, [
    target,
    tree,
    buildingId,
    expiresAtIso,
    pickDates,
    firstDay,
    lastDay,
    multiDay,
    datesErrorText,
    selectedEmails,
    approvedCalendarIds,
    rosters,
    activeRosterId,
    perWidgetClass,
    boardClasses,
    untickedClasses,
    canAccessFeature,
    offlineGrantMissing,
    captureOfflineGrant,
    existing,
    sourceId,
    shareSubstituteCollection,
    updateSubstituteCollectionShare,
    takeBundle,
    addToast,
    onSaved,
    t,
  ]);

  if (!isOpen || !target || !tree) return null;

  const targetName =
    target.kind === 'board' ? target.dashboard.name : target.collection.name;
  const sectionCount = tree.sections.length;

  const title = `${
    existing
      ? t('shareWithSub.updateTitle', {
          defaultValue: 'Update what your sub sees',
        })
      : t('shareWithSub.title', { defaultValue: 'Share with a sub' })
  }: ${targetName}`;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      maxWidth="max-w-md"
      contentClassName="px-6 py-5"
    >
      {!createdUrl && (
        <div className="space-y-4">
          {target.kind !== 'board' && (
            <p className="text-sm text-slate-600">
              {t('shareWithSub.collectionSummary', {
                boards: tree.boards.length,
                sections: sectionCount,
                defaultValue: '{{boards}} boards in {{sections}} groups.',
              })}
            </p>
          )}
          {existing && (
            <p className="rounded-lg bg-brand-blue-lighter/30 px-3 py-2 text-xs text-slate-700">
              {t('shareWithSub.updatingHint', {
                defaultValue:
                  'Saving updates what your sub sees. The link stays the same.',
              })}
            </p>
          )}

          <div className="space-y-1">
            <label
              htmlFor={`${headingId}-building`}
              className="block text-xs font-bold text-slate-500 uppercase tracking-wider"
            >
              {t('shareWithSub.building', { defaultValue: 'Building' })}
            </label>
            <select
              id={`${headingId}-building`}
              value={buildingId}
              disabled={Boolean(existing)}
              onChange={(e) => setBuildingIdPick(e.target.value)}
              {...tourAttr('sub-share.building')}
              className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-sm bg-white disabled:bg-slate-100"
            >
              {teacherBuildings.length === 0 && (
                <option value="">
                  {t('shareWithSub.noBuildings', {
                    defaultValue: 'No buildings available',
                  })}
                </option>
              )}
              {teacherBuildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {pickDates && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor={`${headingId}-first-day`}
                    className="block text-xs font-bold text-slate-500 uppercase tracking-wider"
                  >
                    {multiDay
                      ? t('shareWithSub.dates.firstDay', {
                          defaultValue: 'First day',
                        })
                      : t('shareWithSub.dates.day', {
                          defaultValue: 'Available',
                        })}
                  </label>
                  <input
                    id={`${headingId}-first-day`}
                    {...tourAttr('sub-share.first-day')}
                    type="date"
                    value={firstDay}
                    min={
                      existing?.availableFrom
                        ? undefined
                        : toDateInput(seededAt)
                    }
                    max={lastPickableDay(seededAt)}
                    onChange={(e) =>
                      pickDays(
                        e.target.value,
                        multiDay ? lastDay : e.target.value
                      )
                    }
                    className="px-2 py-1.5 text-sm border border-slate-300 rounded-sm bg-white"
                  />
                </div>
                {multiDay && (
                  <div className="space-y-1">
                    <label
                      htmlFor={`${headingId}-last-day`}
                      className="block text-xs font-bold text-slate-500 uppercase tracking-wider"
                    >
                      {t('shareWithSub.dates.lastDay', {
                        defaultValue: 'Last day',
                      })}
                    </label>
                    <input
                      id={`${headingId}-last-day`}
                      {...tourAttr('sub-share.last-day')}
                      type="date"
                      value={lastDay}
                      min={firstDay}
                      max={lastPickableDay(seededAt)}
                      onChange={(e) => pickDays(firstDay, e.target.value)}
                      className="px-2 py-1.5 text-sm border border-slate-300 rounded-sm bg-white"
                    />
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  {...tourAttr('sub-share.more-days')}
                  checked={multiDay}
                  onChange={(e) => {
                    setMultiDay(e.target.checked);
                    // Back to one day: the end follows that day again.
                    if (!e.target.checked && lastDay !== firstDay) {
                      pickDays(firstDay, firstDay);
                    }
                  }}
                />
                {t('shareWithSub.dates.moreDays', {
                  defaultValue: 'More than one day',
                })}
              </label>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor={`${headingId}-expires`}
              className="block text-xs font-bold text-slate-500 uppercase tracking-wider"
            >
              {t('shareWithSub.endsAt', { defaultValue: 'Ends' })}
            </label>
            <input
              id={`${headingId}-expires`}
              {...tourAttr('sub-share.expires')}
              type="datetime-local"
              value={expiresAtIso}
              onChange={(e) => setExpiresAtIso(e.target.value)}
              className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-sm bg-white"
            />
            <p className="text-[10px] text-slate-500">
              {pickDates
                ? t('shareWithSub.dates.endsAtHint', {
                    defaultValue: 'Up to 48 hours after the last day.',
                  })
                : t('shareWithSub.endsAtHint', {
                    defaultValue: 'Up to 14 days.',
                  })}
            </p>
          </div>

          {perWidgetClass && (
            <fieldset className="space-y-1">
              <legend className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                {t('shareWithSub.classes', {
                  defaultValue: 'Classes to include',
                })}
              </legend>
              {boardClasses.length === 0 ? (
                <p className="text-xs text-amber-700">
                  {t('shareWithSub.noClasses', {
                    defaultValue:
                      'These boards use no class. Your sub will see no student names.',
                  })}
                </p>
              ) : (
                boardClasses.map((roster) => (
                  <label
                    key={roster.id}
                    className="flex items-center gap-2 text-xs text-slate-700"
                  >
                    <input
                      type="checkbox"
                      {...tourAttr('sub-share.class')}
                      checked={!untickedClasses.includes(roster.id)}
                      onChange={(e) =>
                        setUntickedClasses((prev) =>
                          e.target.checked
                            ? prev.filter((x) => x !== roster.id)
                            : [...prev, roster.id]
                        )
                      }
                    />
                    {roster.name}
                  </label>
                ))
              )}
            </fieldset>
          )}

          {calendarIds.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                {t('shareWithSub.calendars', {
                  defaultValue: 'Your calendars to include',
                })}
              </legend>
              <p className="text-[10px] text-slate-500 leading-relaxed">
                {t('shareWithSub.calendarsHint', {
                  defaultValue:
                    'Tick only calendars you chose. Event titles and times for 14 days go to the listed subs.',
                })}
              </p>
              {calendarIds.map((id) => (
                <label
                  key={id}
                  className="flex items-center gap-2 text-xs text-slate-700"
                >
                  <input
                    type="checkbox"
                    {...tourAttr('sub-share.calendar')}
                    checked={calendarTicked.includes(id)}
                    onChange={(e) =>
                      setCalendarTicked((prev) =>
                        e.target.checked
                          ? [...prev, id]
                          : prev.filter((x) => x !== id)
                      )
                    }
                  />
                  {id}
                </label>
              ))}
            </fieldset>
          )}

          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
              {t('shareWithSub.subs', { defaultValue: 'Who is covering' })}
            </span>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              {t('shareWithSub.subsHint', {
                defaultValue:
                  'Listed subs get your class lists until the share ends. Others in the building see the boards without names.',
              })}
            </p>
            {presetEmails.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {presetEmails
                  .filter((email) => isValidOronoEmail(email))
                  .map((email) => {
                    const on = selectedEmails.includes(email);
                    return (
                      <button
                        key={email}
                        type="button"
                        aria-pressed={on}
                        {...tourAttr('sub-share.email-chip')}
                        onClick={() => toggleEmail(email)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors ${
                          on
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        {on ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                        {email}
                      </button>
                    );
                  })}
              </div>
            )}
            {selectedEmails.filter((e) => !presetEmails.includes(e)).length >
              0 && (
              <ul className="space-y-1">
                {selectedEmails
                  .filter((e) => !presetEmails.includes(e))
                  .map((email) => (
                    <li
                      key={email}
                      className="flex items-center gap-2 rounded-md bg-white border border-slate-200 px-2 py-1 text-xs text-slate-700"
                    >
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate flex-1">{email}</span>
                      <button
                        type="button"
                        onClick={() => toggleEmail(email)}
                        {...tourAttr('sub-share.remove-email')}
                        aria-label={t(
                          'shareLinkCreatorModal.substitute.removeEmail',
                          { defaultValue: 'Remove email' }
                        )}
                        className="shrink-0 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            <div className="flex gap-1">
              <input
                type="email"
                value={emailDraft}
                onChange={(e) => {
                  setEmailDraft(e.target.value);
                  setEmailError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addEmail();
                  }
                }}
                placeholder={`name${ORONO_EMAIL_DOMAIN}`}
                {...tourAttr('sub-share.email-input')}
                aria-label={t('shareLinkCreatorModal.substitute.addEmail', {
                  defaultValue: 'Add',
                })}
                className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={addEmail}
                {...tourAttr('sub-share.add-email')}
                className="shrink-0 inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('shareLinkCreatorModal.substitute.addEmail', {
                  defaultValue: 'Add',
                })}
              </button>
            </div>
            {emailError && (
              <p className="text-[10px] text-red-600">{emailError}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              {...tourAttr('sub-share.cancel')}
              className="px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 rounded-sm"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              {...tourAttr('sub-share.save')}
              disabled={busy}
              className="px-3 py-1.5 text-sm font-bold bg-brand-blue-primary text-white rounded-sm hover:bg-brand-blue-dark disabled:opacity-50"
            >
              {busy
                ? t('shareWithSub.saving', { defaultValue: 'Saving…' })
                : existing
                  ? t('shareWithSub.update', {
                      defaultValue: 'Update the share',
                    })
                  : t('shareWithSub.create', { defaultValue: 'Share' })}
            </button>
          </div>
        </div>
      )}

      {createdUrl && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {copied
              ? t('shareWithSub.linkCopied', {
                  defaultValue:
                    'Link copied. Your sub signs in with their school account and lands on this straight away.',
                })
              : t('shareWithSub.linkReady', {
                  defaultValue:
                    'Send this link to your sub — they sign in with their school account and land on this straight away.',
                })}
          </p>
          {openedFrom !== null && (
            <p className="text-sm font-bold text-slate-700">
              {t('shareWithSub.dates.opensOn', {
                date: new Date(openedFrom).toLocaleDateString(undefined, {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                }),
                defaultValue: 'Your sub can open it starting {{date}}.',
              })}
            </p>
          )}
          {driveWarnings.length > 0 && (
            <div
              role="alert"
              className="p-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-sm"
            >
              <p className="font-bold">
                {t('shareWithSub.driveWarningsTitle', {
                  defaultValue: 'Student names may not reach your sub',
                })}
              </p>
              <ul className="mt-1 ml-4 list-disc">
                {driveWarnings.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          )}
          {missed.length > 0 && (
            <div className="p-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-sm">
              <p className="font-bold">
                {t('shareWithSub.missedTitle', {
                  defaultValue: 'Some widget content did not come along',
                })}
              </p>
              <ul className="mt-1 ml-4 list-disc">
                {missed.map((f) => (
                  <li key={f.id}>{f.label}</li>
                ))}
              </ul>
              <p className="mt-1">
                {t('shareWithSub.missedHelp', {
                  defaultValue:
                    'Your sub will see these empty. Open the board, check the widget loads, then push your changes again.',
                })}
              </p>
            </div>
          )}
          <div className="flex gap-1">
            <input
              type="text"
              readOnly
              {...tourAttr('sub-share.url')}
              value={createdUrl}
              aria-label={t('shareWithSub.urlLabel', {
                defaultValue: 'Sub share link',
              })}
              className="flex-1 px-2 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-sm select-all"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  if (
                    await copyText(createdUrl, (err) =>
                      logError('ShareWithSubModal.manualCopy', err)
                    )
                  ) {
                    setCopied(true);
                  }
                })();
              }}
              {...tourAttr('sub-share.copy-link')}
              className="px-2 py-1.5 text-xs font-bold bg-slate-100 text-slate-700 rounded-sm hover:bg-slate-200"
            >
              {t('shareCollection.copy', { defaultValue: 'Copy' })}
            </button>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              {...tourAttr('sub-share.done')}
              className="px-3 py-1.5 text-sm font-bold bg-brand-blue-primary text-white rounded-sm hover:bg-brand-blue-dark"
            >
              {t('common.done', { defaultValue: 'Done' })}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
};
