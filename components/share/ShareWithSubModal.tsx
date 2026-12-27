import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import {
  type FC,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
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
  shareClassCandidates,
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
  getCalendarNames,
  subscribeCalendarNames,
} from '@/utils/calendarNames';
import { GoogleCalendarService } from '@/utils/googleCalendarService';
import {
  latestEnd,
  lastPickableDay,
  resolveSubShareDates,
  toDateInput,
  toDateTimeInput,
  SUB_SHARE_GRACE_MS,
  type SubShareDatesError,
} from '@/utils/subShareDates';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

export type SubShareTarget =
  | { kind: 'board'; dashboard: Dashboard }
  | { kind: 'collection'; collection: Collection };

interface ShareWithSubModalProps {
  isOpen: boolean;
  target: SubShareTarget | null;
  existingShares: SharedCollection[];
  onClose: () => void;
  onSaved?: () => void;
}

const DEFAULT_SUB_EXPIRATION_HOURS = 48;
const MAX_SUB_EXPIRATION_MS = 14 * 24 * 60 * 60 * 1000;
const ORONO_EMAIL_DOMAIN = '@orono.k12.mn.us';

function formatLocalDateTime(date: Date): string {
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
    ensureGoogleScope,
  } = useAuth();
  const adminBuildings = useAdminBuildings();
  const headingId = useId();

  const teacherBuildings = useMemo(() => {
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

  const tree = useMemo(() => {
    if (!target) return null;
    if (target.kind === 'board') return singleBoardTree(target.dashboard);
    return flattenSharedCollection(
      target.collection,
      collectionsApi.collections,
      dashboards
    );
  }, [target, collectionsApi.collections, dashboards]);

  const withReminders =
    canAccessFeature('group-reminders') && canAccessFeature('group-schedules');
  const boardClasses = useMemo(() => {
    if (!tree) return [];
    return shareClassCandidates(
      rosters,
      collectShareRosterIds(tree.orderedBoards, rosters),
      withReminders
    );
  }, [tree, rosters, withReminders]);
  const [classChoices, setClassChoices] = useState<Record<string, boolean>>({});
  const untickedClasses = useMemo(() => {
    const sharedBefore =
      existing?.sharedRosters && (existing.subEmails?.length ?? 0) > 0
        ? new Set(existing.sharedRosters.map((r) => r.id))
        : null;
    return boardClasses
      .map((r) => r.id)
      .filter((id) => !(classChoices[id] ?? sharedBefore?.has(id) ?? true));
  }, [boardClasses, classChoices, existing]);

  const calendarSafeguards = canAccessFeature('share-content-safeguards');
  const calendarIds = useMemo(
    () =>
      calendarSafeguards && tree
        ? subSharePersonalCalendarIds(tree.orderedBoards)
        : [],
    [calendarSafeguards, tree]
  );
  const [calendarTicked, setCalendarTicked] = useState<string[]>([]);
  const approvedCalendarIds = useMemo(
    () =>
      calendarSafeguards
        ? calendarTicked.filter((id) => calendarIds.includes(id))
        : existing?.calendarIds,
    [calendarSafeguards, calendarTicked, calendarIds, existing?.calendarIds]
  );

  const calendarNames = useSyncExternalStore(
    subscribeCalendarNames,
    getCalendarNames
  );
  const unnamedCalendarIds = isOpen
    ? calendarIds.filter((id) => !calendarNames[id]).join('\n')
    : '';
  useEffect(() => {
    if (!unnamedCalendarIds) return;
    let cancelled = false;
    void (async () => {
      const token = await ensureGoogleScope('calendar.readonly');
      if (cancelled || !token) return;
      const service = new GoogleCalendarService(token);
      const now = new Date().toISOString();
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
      await Promise.allSettled(
        unnamedCalendarIds
          .split('\n')
          .map((id) => service.getEvents(id, now, tomorrow))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [unnamedCalendarIds, ensureGoogleScope]);

  const [buildingIdPick, setBuildingIdPick] = useState<string | null>(null);
  const buildingId =
    buildingIdPick ?? existing?.buildingId ?? defaultBuildingId;
  const [expiresAtIso, setExpiresAtIso] = useState(defaultExpirationIso);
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
  const [missed, setMissed] = useState<{ id: string; label: string }[]>([]);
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
        : toDateTimeInput(latestEnd(toDateInput(seedClock()), seedClock()))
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
    setClassChoices({});
  }
  const selectedEmails = useMemo(() => emails ?? [], [emails]);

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
    const dates = {
      availableFrom: picked.availableFrom,
      availableThrough: picked.availableThrough,
    };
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

    const rosterIds = boardClasses
      .map((r) => r.id)
      .filter((id) => !untickedClasses.includes(id));
    const sharedRosters = shareRosterEntries(rosters, rosterIds);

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
          ...dates,
          subEmails: selectedEmails,
          ...(boardClasses.length > 0 ? { sharedRosters } : {}),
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
          ...dates,
          buildingId,
          ...(selectedEmails.length > 0 ? { subEmails: selectedEmails } : {}),
          ...(boardClasses.length > 0 ? { sharedRosters } : {}),
          ...(approvedCalendarIds ? { calendarIds: approvedCalendarIds } : {}),
        });
      }
      if (grantWarnings.length > 0) {
        setDriveWarnings((prev) => [...grantWarnings, ...prev]);
      }
      const url = `${window.location.origin}/subs/s/${shareId}`;
      setOpenedFrom(
        dates.availableFrom > Date.now() ? dates.availableFrom : null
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
    firstDay,
    lastDay,
    multiDay,
    datesErrorText,
    selectedEmails,
    approvedCalendarIds,
    rosters,
    boardClasses,
    untickedClasses,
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
                boards: t('counts.boards', { count: tree.boards.length }),
                sections: t('counts.groups', { count: sectionCount }),
                defaultValue: '{{boards}} in {{sections}}.',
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
            <SectionLabel
              htmlFor={`${headingId}-building`}
              size="xs"
              tracking="wider"
              space="none"
            >
              {t('shareWithSub.building', { defaultValue: 'Building' })}
            </SectionLabel>
            <Select
              id={`${headingId}-building`}
              value={buildingId}
              disabled={Boolean(existing)}
              onChange={(value) => setBuildingIdPick(value)}
              anchor={tourAttr('sub-share.building')}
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
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <SectionLabel
                  size="xs"
                  tracking="wider"
                  space="none"
                  htmlFor={`${headingId}-first-day`}
                >
                  {multiDay
                    ? t('shareWithSub.dates.firstDay', {
                        defaultValue: 'First day',
                      })
                    : t('shareWithSub.dates.day', {
                        defaultValue: 'Available',
                      })}
                </SectionLabel>
                <input
                  id={`${headingId}-first-day`}
                  {...tourAttr('sub-share.first-day')}
                  type="date"
                  value={firstDay}
                  min={
                    existing?.availableFrom ? undefined : toDateInput(seededAt)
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
                  <SectionLabel
                    size="xs"
                    tracking="wider"
                    space="none"
                    htmlFor={`${headingId}-last-day`}
                  >
                    {t('shareWithSub.dates.lastDay', {
                      defaultValue: 'Last day',
                    })}
                  </SectionLabel>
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
              <Checkbox
                anchor={tourAttr('sub-share.more-days')}
                checked={multiDay}
                onChange={(checked) => {
                  setMultiDay(checked);
                  if (!checked && lastDay !== firstDay) {
                    pickDays(firstDay, firstDay);
                  }
                }}
              />
              {t('shareWithSub.dates.moreDays', {
                defaultValue: 'More than one day',
              })}
            </label>
          </div>

          <div className="space-y-1">
            <SectionLabel
              size="xs"
              tracking="wider"
              space="none"
              htmlFor={`${headingId}-expires`}
            >
              {t('shareWithSub.endsAt', { defaultValue: 'Ends' })}
            </SectionLabel>
            <input
              id={`${headingId}-expires`}
              {...tourAttr('sub-share.expires')}
              type="datetime-local"
              value={expiresAtIso}
              onChange={(e) => setExpiresAtIso(e.target.value)}
              className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-sm bg-white"
            />
            <p className="text-[10px] text-slate-500">
              {t('shareWithSub.dates.endsAtHint', {
                defaultValue: 'Up to 48 hours after the last day.',
              })}
            </p>
          </div>

          <fieldset className="space-y-1">
            <SectionLabel as="legend" size="xs" tracking="wider" space="none">
              {t('shareWithSub.classes', {
                defaultValue: 'Classes to include',
              })}
            </SectionLabel>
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
                  <Checkbox
                    anchor={tourAttr('sub-share.class')}
                    checked={!untickedClasses.includes(roster.id)}
                    onChange={(checked) =>
                      setClassChoices((prev) => ({
                        ...prev,
                        [roster.id]: checked,
                      }))
                    }
                  />
                  {roster.name}
                </label>
              ))
            )}
          </fieldset>

          {calendarIds.length > 0 && (
            <fieldset className="space-y-1">
              <SectionLabel as="legend" size="xs" tracking="wider" space="none">
                {t('shareWithSub.calendars', {
                  defaultValue: 'Your calendars to include',
                })}
              </SectionLabel>
              <p className="text-[10px] text-slate-500 leading-relaxed">
                {t('shareWithSub.calendarsHint', {
                  defaultValue:
                    'Tick only calendars you chose. Event titles and times for 14 days go to the listed subs.',
                })}
              </p>
              {calendarIds.map((id, i) => (
                <label
                  key={id}
                  className="flex items-center gap-2 text-xs text-slate-700"
                >
                  <Checkbox
                    anchor={tourFieldAttr(
                      'sub-share.calendar',
                      'sub-share-calendar',
                      `row-${i + 1}`
                    )}
                    checked={calendarTicked.includes(id)}
                    onChange={(checked) =>
                      setCalendarTicked((prev) =>
                        checked ? [...prev, id] : prev.filter((x) => x !== id)
                      )
                    }
                  />
                  {calendarNames[id] ?? id}
                </label>
              ))}
            </fieldset>
          )}

          <div className="space-y-2">
            <SectionLabel as="span" size="xs" tracking="wider" space="none">
              {t('shareWithSub.subs', { defaultValue: 'Who is covering' })}
            </SectionLabel>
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
              <TextField
                type="email"
                value={emailDraft}
                onChange={(v) => {
                  setEmailDraft(v);
                  setEmailError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addEmail();
                  }
                }}
                placeholder={`name${ORONO_EMAIL_DOMAIN}`}
                anchor={tourAttr('sub-share.email-input')}
                aria-label={t('shareLinkCreatorModal.substitute.addEmail', {
                  defaultValue: 'Add',
                })}
                size="sm"
                className="flex-1"
              />
              <Button
                type="button"
                onClick={addEmail}
                {...tourAttr('sub-share.add-email')}
                variant="secondary"
                textCase="sentence"
                size="sm"
                className="shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('shareLinkCreatorModal.substitute.addEmail', {
                  defaultValue: 'Add',
                })}
              </Button>
            </div>
            {emailError && (
              <p className="text-[10px] text-red-600">{emailError}</p>
            )}
            {calendarSafeguards &&
              (approvedCalendarIds?.length ?? 0) > 0 &&
              selectedEmails.length === 0 && (
                <p className="text-[10px] font-medium text-amber-700">
                  {t('shareWithSub.addSubForCalendars', {
                    defaultValue: 'Add a sub to share these calendars.',
                  })}
                </p>
              )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              onClick={onClose}
              {...tourAttr('sub-share.cancel')}
              variant="quiet"
              textCase="sentence"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSave()}
              {...tourAttr('sub-share.save')}
              disabled={busy}
              textCase="sentence"
            >
              {busy
                ? t('shareWithSub.saving', { defaultValue: 'Saving…' })
                : existing
                  ? t('shareWithSub.update', {
                      defaultValue: 'Update the share',
                    })
                  : t('shareWithSub.create', { defaultValue: 'Share' })}
            </Button>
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
            <Button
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
              variant="secondary"
              textCase="sentence"
              size="sm"
            >
              {t('shareCollection.copy', { defaultValue: 'Copy' })}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={onClose}
              {...tourAttr('sub-share.done')}
              textCase="sentence"
            >
              {t('common.done', { defaultValue: 'Done' })}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
