import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import React, {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Save,
  AlertTriangle,
  X,
  Plus,
  Users,
  ArrowLeft,
  Check,
  ChevronDown,
  Columns3,
  MoreVertical,
} from 'lucide-react';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import {
  Student,
  ClassRoster,
  RosterGroup,
  StudentOverride,
  RosterBellPeriod,
} from '@/types';
import type { BuildingBellPeriodOption } from '@/utils/bellSchedule';
import { RosterGroupsPanel } from './RosterGroupsPanel';
import { RosterAccommodationsByStudent } from './RosterAccommodationsByStudent';
import { ALL_GROUP_STEPS, type GroupEditorSteps } from '@/utils/groupReminders';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { AutosaveIndicator } from '@/components/common/EditorModalShell';
import { useAutosave } from '@/hooks/useAutosave';
import { DialogContext } from '@/context/DialogContextValue';
import { assignPins } from '@/utils/rosterPins';
import {
  mergeOverrideEdits,
  rebaseOverrides,
} from '@/utils/rosterDefaultOverrides';
import { mergeGroupEdits } from '@/utils/rosterGroups';
import { stableStringify } from '@/utils/stableStringify';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { Popover } from '@/components/common/Popover';
import type { SupportStaffListEntry } from '@/functions/src/shared/supportStaff';
import {
  useRosterSupportContacts,
  type SupportContact,
} from './useRosterSupportContacts';
import { SupportContactButton } from './SupportContactButton';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useViewAs } from '@/context/useViewAs';
import { AuthContext } from '@/context/AuthContextValue';
import { useTeacherSharedAccommodations } from '@/hooks/useTeacherSharedAccommodations';
import {
  pushTeacherEdits,
  rosterSupportClassId,
  sharedChanges,
  studentSupportKey,
  type ChangesByKey,
} from '@/utils/supportStaff/sharedAccommodations';
import { useRosterRowsState, DraftRow } from './useRosterRowsState';
import {
  RestrictionsPicker,
  RestrictionsPickerCandidate,
} from './RestrictionsPicker';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';
import { StudentPhotosProvider } from '@/components/studentPhotos/studentPhotos';
import {
  StudentPhotoButton,
  StudentPhotoPickerProvider,
} from '@/components/studentPhotos/StudentPhotoPicker';
import type { StudentPhotoNotify } from '@/components/studentPhotos/useStudentPhotoPicker';

interface RosterEditorModalProps {
  isOpen: boolean;
  roster: ClassRoster | null;
  onClose: () => void;
  onSave: (
    name: string,
    students: Student[],
    groups?: RosterGroup[],
    defaultOverridesByStudentId?: Record<string, StudentOverride>,
    bellPeriod?: RosterBellPeriod | null
  ) => Promise<void> | void;
  readAloudAvailable?: boolean;
  speechToTextAvailable?: boolean;
  bellPeriodOptions?: BuildingBellPeriodOption[];
  groupRemindersEnabled?: boolean;
  groupReminderEmailsEnabled?: boolean;
  groupSteps?: GroupEditorSteps;
  classNav?: {
    rosters: readonly ClassRoster[];
    onSwitch: (rosterId: string) => void;
    style: 'rail' | 'menu';
  };
  classActions?: OverflowMenuItem[];
  classExtras?: React.ReactNode;
  supportStaffEnabled?: boolean;
  supportStaffFixture?: {
    staff: SupportStaffListEntry[];
    names: Record<string, string>;
  };
  animateIn?: boolean;
}

const rosterFingerprint = (students: Student[]): string =>
  JSON.stringify(
    students.map((st) => [
      st.id,
      st.firstName,
      st.lastName,
      st.classLinkSourcedId ?? '',
      st.email ?? '',
    ])
  );

const bellKey = (b: RosterBellPeriod | null | undefined): string =>
  b ? `${b.buildingId}|${b.periodId}` : '';

const draftKey = (
  name: string,
  students: Student[],
  bellPeriod: RosterBellPeriod | null
): string => stableStringify([name, students, bellKey(bellPeriod)]);

const groupsOfStudents = (
  groups: RosterGroup[],
  ids: Set<string>
): RosterGroup[] =>
  groups.map((g) =>
    g.studentIds.every((id) => ids.has(id))
      ? g
      : { ...g, studentIds: g.studentIds.filter((id) => ids.has(id)) }
  );

const overridesOfStudents = (
  overrides: Record<string, StudentOverride>,
  ids: Set<string>
): Record<string, StudentOverride> =>
  Object.fromEntries(Object.entries(overrides).filter(([id]) => ids.has(id)));

interface UnsharedEdit {
  before?: StudentOverride;
  sent?: StudentOverride;
}

const withUnsharedEdits = (
  incoming: Record<string, StudentOverride>,
  unshared: Record<string, UnsharedEdit>
): Record<string, StudentOverride> =>
  Object.entries(unshared).reduce(
    (result, [id, { before, sent }]) =>
      rebaseOverrides(
        sent ? { [id]: sent } : {},
        before ? { [id]: before } : {},
        result
      ),
    incoming
  );

const serverOverrides = (
  known: Record<string, StudentOverride>,
  incoming: Record<string, StudentOverride>,
  unshared: Record<string, UnsharedEdit>
): Record<string, StudentOverride> => {
  const current = withUnsharedEdits(incoming, unshared);
  const result = { ...known };
  for (const [id, { before, sent }] of Object.entries(unshared)) {
    const server = rebaseOverrides(
      before ? { [id]: before } : {},
      sent ? { [id]: sent } : {},
      current[id] ? { [id]: current[id] } : {}
    )[id];
    if (server) result[id] = server;
    else delete result[id];
  }
  return result;
};

export const RosterEditorModal: React.FC<RosterEditorModalProps> = ({
  isOpen,
  roster,
  onClose,
  onSave,
  readAloudAvailable = false,
  speechToTextAvailable = false,
  bellPeriodOptions,
  groupRemindersEnabled = false,
  groupReminderEmailsEnabled = false,
  groupSteps = ALL_GROUP_STEPS,
  classNav,
  supportStaffEnabled = false,
  supportStaffFixture,
  classActions,
  classExtras,
  animateIn = true,
}) => {
  const { t } = useTranslation();
  const supportContacts = useRosterSupportContacts(
    roster,
    supportStaffEnabled,
    supportStaffFixture
  );
  const {
    name,
    setName,
    rows,
    addRow,
    updateRow,
    deleteRow,
    bulkPasteInto,
    applyAssignedPins,
    showLastNames,
    handleToggleLastNames,
    showPins,
    setShowPins,
    showEmails,
    setShowEmails,
    showRestrictions,
    setShowRestrictions,
    toggleRestriction,
    validStudents,
    duplicatePins,
  } = useRosterRowsState(roster);
  const [openedUnloaded] = useState(() => !!roster?.loadError);
  const loadFailed = !!roster?.loadError || openedUnloaded;

  const columnOptions = [
    {
      id: 'lastName',
      label: t('sidebar.classes.lastName', { defaultValue: 'Last Name' }),
    },
    {
      id: 'pin',
      label: t('sidebar.classes.quizPin', { defaultValue: 'Quiz PIN' }),
    },
    {
      id: 'email',
      label: t('sidebar.classes.email', { defaultValue: 'Email' }),
    },
    {
      id: 'restrictions',
      label: t('sidebar.classes.groupRestrictions', {
        defaultValue: 'Group Restrictions',
      }),
    },
  ];
  const selectedColumns = [
    showLastNames && 'lastName',
    showPins && 'pin',
    showEmails && 'email',
    showRestrictions && 'restrictions',
  ].filter((c): c is string => !!c);
  const toggleColumn = (id: string, on: boolean) => {
    if (id === 'lastName') {
      if (on !== showLastNames) handleToggleLastNames();
    } else if (id === 'pin') setShowPins(on);
    else if (id === 'email') setShowEmails(on);
    else if (id === 'restrictions') setShowRestrictions(on);
  };

  const [activeTab, setActiveTab] = useState<
    'students' | 'groups' | 'accommodations'
  >('students');
  const initialGroups = useMemo(() => roster?.groups ?? [], [roster]);
  const rosterOverrides = useMemo(
    () => roster?.defaultOverridesByStudentId ?? {},
    [roster]
  );
  const [unshared, setUnshared] = useState<Record<string, UnsharedEdit>>({});
  const initialOverrides = useMemo(
    () => withUnsharedEdits(rosterOverrides, unshared),
    [rosterOverrides, unshared]
  );
  const [groups, setGroups] = useState<RosterGroup[]>(initialGroups);
  const [defaultOverrides, setDefaultOverrides] =
    useState<Record<string, StudentOverride>>(initialOverrides);
  const [writesInFlight, setWritesInFlight] = useState(0);
  const takesOutsideChanges = writesInFlight === 0 && !roster?.loadError;
  const [groupsSync, setGroupsSync] = useState({
    seen: initialGroups,
    base: initialGroups,
  });
  if (takesOutsideChanges && groupsSync.seen !== initialGroups) {
    setGroupsSync({ seen: initialGroups, base: initialGroups });
    setGroups((cur) => mergeGroupEdits(initialGroups, groupsSync.base, cur));
  }
  const [overridesSync, setOverridesSync] = useState({
    seen: initialOverrides,
    base: initialOverrides,
  });
  if (takesOutsideChanges && overridesSync.seen !== initialOverrides) {
    setOverridesSync({ seen: initialOverrides, base: initialOverrides });
    setDefaultOverrides((cur) =>
      rebaseOverrides(initialOverrides, overridesSync.base, cur)
    );
  }
  const savedGroupsRef = useRef(initialGroups);
  const latestGroupsRef = useRef(initialGroups);
  const prevSeenGroupsRef = useRef(initialGroups);
  const savedOverridesRef = useRef(initialOverrides);
  const latestOverridesRef = useRef(initialOverrides);
  const rosterOverridesRef = useRef(rosterOverrides);
  const prevSeenOverridesRef = useRef(initialOverrides);
  useLayoutEffect(() => {
    latestGroupsRef.current = initialGroups;
    latestOverridesRef.current = initialOverrides;
    rosterOverridesRef.current = rosterOverrides;
  }, [initialGroups, initialOverrides, rosterOverrides]);
  useLayoutEffect(() => {
    savedGroupsRef.current = mergeGroupEdits(
      groupsSync.seen,
      prevSeenGroupsRef.current,
      savedGroupsRef.current
    );
    prevSeenGroupsRef.current = groupsSync.seen;
  }, [groupsSync.seen]);
  useLayoutEffect(() => {
    savedOverridesRef.current = rebaseOverrides(
      overridesSync.seen,
      prevSeenOverridesRef.current,
      savedOverridesRef.current
    );
    prevSeenOverridesRef.current = overridesSync.seen;
  }, [overridesSync.seen]);

  const initialBell = roster?.bellPeriod ?? null;
  const [bellPeriod, setBellPeriod] = useState<RosterBellPeriod | null>(
    initialBell
  );
  const bellChoices = useMemo(() => {
    const options = bellPeriodOptions ?? [];
    if (
      initialBell &&
      !options.some((o) => bellKey(o) === bellKey(initialBell))
    )
      return [...options, { ...initialBell, label: initialBell.periodId }];
    return options;
  }, [bellPeriodOptions, initialBell]);

  const [openedDraftKey] = useState(() =>
    draftKey(name.trim(), validStudents, initialBell)
  );
  const savedDraftKeyRef = useRef(openedDraftKey);
  const unsharedRef = useRef(unshared);
  const hasUnsharedEdits = () => Object.keys(unsharedRef.current).length > 0;
  const hasDraftChanges = () => {
    const ids = new Set(validStudents.map((st) => st.id));
    return (
      draftKey(name.trim(), validStudents, bellPeriod) !==
        savedDraftKeyRef.current ||
      stableStringify(groupsOfStudents(groups, ids)) !==
        stableStringify(groupsOfStudents(savedGroupsRef.current, ids)) ||
      stableStringify(overridesOfStudents(defaultOverrides, ids)) !==
        stableStringify(overridesOfStudents(savedOverridesRef.current, ids))
    );
  };

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pinEditingRef = useRef<string | null>(null);
  const [pinBlurs, setPinBlurs] = useState(0);
  const [knownRosters, setKnownRosters] = useState(
    () => new Set([rosterFingerprint(roster?.students ?? [])])
  );
  const [sharesInFlight, setSharesInFlight] = useState(0);
  const viewAs = useViewAs();
  const dialog = useContext(DialogContext);
  const auth = useContext(AuthContext);
  const authUid = auth?.user?.uid ?? null;
  const sharedSets = useTeacherSharedAccommodations(authUid, { fresh: true });
  const sharedChangesByStudent = useMemo(() => {
    const classId = roster ? rosterSupportClassId(roster) : null;
    const byStudent = classId ? sharedSets?.[classId] : undefined;
    if (!roster || !byStudent) return null;
    const out: Record<string, ChangesByKey> = {};
    for (const st of roster.students) {
      const key = studentSupportKey(st, roster);
      if (key && byStudent[key]) out[st.id] = sharedChanges(byStudent[key]);
    }
    return out;
  }, [roster, sharedSets]);

  const saveFailedMessage = () =>
    viewAs?.readOnly
      ? t('sidebar.classes.saveViewOnly', {
          defaultValue: 'Read-only in View as, so this class was not saved.',
        })
      : t('sidebar.classes.saveFailed', {
          defaultValue:
            'Could not save this class. Your changes are still here — check your Google Drive connection and try again.',
        });

  const shareEdits = async (
    students: Student[],
    savedBefore: Record<string, StudentOverride>,
    after: Record<string, StudentOverride>
  ) => {
    if (!roster || !authUid || !sharedSets) return;
    const before = overridesOfStudents(
      serverOverrides(
        savedBefore,
        rosterOverridesRef.current,
        unsharedRef.current
      ),
      new Set(students.map((st) => st.id))
    );
    const { failedStudentIds } = await pushTeacherEdits(
      { ...roster, students },
      sharedSets,
      before,
      after
    );
    unsharedRef.current = Object.fromEntries(
      failedStudentIds.map((id) => [
        id,
        { before: before[id], sent: after[id] },
      ])
    );
    setUnshared(unsharedRef.current);
    if (failedStudentIds.length > 0)
      setSaveError(
        t('supportStaff.accommodations.shareFailed', {
          defaultValue:
            'Class saved. Accommodations for students with support staff did not save. Try again.',
        })
      );
  };

  const writeDraft = async (rosterName: string, students: Student[]) => {
    const savedBefore = savedOverridesRef.current;
    const ids = new Set(students.map((st) => st.id));
    const keptGroups = groupsOfStudents(groups, ids);
    const keptOverrides = overridesOfStudents(defaultOverrides, ids);
    const groupsChanged =
      JSON.stringify(keptGroups) !== JSON.stringify(savedGroupsRef.current);
    const mergedGroups = groupsOfStudents(
      mergeGroupEdits(
        latestGroupsRef.current,
        savedGroupsRef.current,
        keptGroups
      ),
      ids
    );
    const overridesChanged =
      JSON.stringify(keptOverrides) !==
      JSON.stringify(savedOverridesRef.current);
    const mergedOverrides = overridesOfStudents(
      mergeOverrideEdits(
        latestOverridesRef.current,
        savedOverridesRef.current,
        keptOverrides
      ),
      ids
    );
    const bellChanged = bellKey(bellPeriod) !== bellKey(initialBell);
    if (bellChanged) {
      await onSave(
        rosterName,
        students,
        groupsChanged ? mergedGroups : undefined,
        overridesChanged ? mergedOverrides : undefined,
        bellPeriod
      );
    } else if (overridesChanged) {
      await onSave(
        rosterName,
        students,
        groupsChanged ? mergedGroups : undefined,
        mergedOverrides
      );
    } else if (groupsChanged) {
      await onSave(rosterName, students, mergedGroups);
    } else {
      await onSave(rosterName, students);
    }
    savedDraftKeyRef.current = draftKey(rosterName, students, bellPeriod);
    if (overridesChanged || hasUnsharedEdits())
      await shareEdits(students, savedBefore, keptOverrides);
    if (groupsChanged) {
      savedGroupsRef.current = mergedGroups;
      setGroupsSync((sync) => ({ ...sync, base: mergedGroups }));
      setGroups((cur) => {
        const next = mergeGroupEdits(mergedGroups, keptGroups, cur);
        return JSON.stringify(next) === JSON.stringify(cur) ? cur : next;
      });
    }
    if (overridesChanged) {
      savedOverridesRef.current = mergedOverrides;
      setOverridesSync((sync) => ({ ...sync, base: mergedOverrides }));
      setDefaultOverrides((cur) => {
        const next = mergeOverrideEdits(mergedOverrides, keptOverrides, cur);
        return JSON.stringify(next) === JSON.stringify(cur) ? cur : next;
      });
    }
  };

  const writeRoster = async (rosterName: string, students: Student[]) => {
    setWritesInFlight((n) => n + 1);
    try {
      await writeDraft(rosterName, students);
    } finally {
      setWritesInFlight((n) => n - 1);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      await writeRoster(name.trim(), validStudents);
    } catch (err) {
      console.error('Failed to save roster:', err);
      setSaveError(saveFailedMessage());
      return;
    } finally {
      setSaving(false);
    }
    onClose();
  };

  const persist = async () => {
    if (!hasDraftChanges()) {
      setSaveError((shown) => (shown === saveFailedMessage() ? null : shown));
      return;
    }
    const editing = pinEditingRef.current;
    const sent = editing
      ? validStudents.map((st) =>
          st.id === editing
            ? {
                ...st,
                pin: roster?.students.find((r) => r.id === editing)?.pin ?? '',
              }
            : st
        )
      : validStudents;
    const withPins = assignPins(sent);
    setKnownRosters((k) => new Set(k).add(rosterFingerprint(withPins)));
    setSaveError(null);
    try {
      await writeRoster(name.trim() || (roster?.name ?? ''), withPins);
    } catch (err) {
      console.error('Failed to save roster:', err);
      setSaveError(saveFailedMessage());
      throw err;
    }
    applyAssignedPins(sent, withPins);
  };
  const resendShares = async () => {
    const students = validStudents.filter((st) => st.id in unsharedRef.current);
    setSaveError(null);
    await shareEdits(
      students,
      {},
      overridesOfStudents(
        defaultOverrides,
        new Set(students.map((st) => st.id))
      )
    );
  };
  const persistRef = useRef(persist);
  const resendSharesRef = useRef(resendShares);
  const sharesRef = useRef(sharesInFlight);
  useLayoutEffect(() => {
    persistRef.current = persist;
    resendSharesRef.current = resendShares;
    sharesRef.current = sharesInFlight;
  });

  const changedElsewhere =
    roster !== null && !knownRosters.has(rosterFingerprint(roster.students));

  const draftToken = useMemo(
    () => [
      name.trim(),
      JSON.stringify(validStudents),
      JSON.stringify(groups),
      JSON.stringify(defaultOverrides),
      bellKey(bellPeriod),
      pinBlurs,
    ],
    [name, validStudents, groups, defaultOverrides, bellPeriod, pinBlurs]
  );
  const autosave = useAutosave({
    draftToken,
    resetKey: roster?.id,
    enabled: roster !== null && !loadFailed && !changedElsewhere,
    delayMs: 1500,
    onSave: () => persistRef.current(),
  });

  const leavingRef = useRef(false);
  const requestLeave = async (leave: () => void) => {
    if (roster === null || loadFailed) {
      leave();
      return;
    }
    if (leavingRef.current) return;
    leavingRef.current = true;
    try {
      await leaveAfterSave(leave);
    } finally {
      leavingRef.current = false;
    }
  };
  const leaveAfterSave = async (leave: () => void) => {
    const giveUpAt = Date.now() + 60_000;
    while (sharesRef.current > 0 && Date.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const editing = pinEditingRef.current;
    pinEditingRef.current = null;
    const typedPin = editing
      ? validStudents.find((st) => st.id === editing)?.pin
      : undefined;
    const pinUnsaved =
      editing !== null &&
      typedPin !== undefined &&
      typedPin !==
        (roster?.students.find((st) => st.id === editing)?.pin ?? '');
    let saved = sharesRef.current === 0 && (await autosave.flush());
    if (changedElsewhere && (hasDraftChanges() || hasUnsharedEdits()))
      saved = false;
    if (saved && pinUnsaved) {
      try {
        await persistRef.current();
      } catch {
        saved = false;
      }
    } else if (saved && hasUnsharedEdits()) {
      await resendSharesRef.current();
    }
    if (hasUnsharedEdits()) saved = false;
    if (!saved && dialog) {
      const ok = await dialog.showConfirm(
        t('sidebar.classes.closeUnsaved', {
          defaultValue:
            'Your latest changes could not be saved. Closing now will lose them.',
        }),
        {
          title: t('sidebar.classes.closeUnsavedTitle', {
            defaultValue: 'Close without saving?',
          }),
          variant: 'warning',
          confirmLabel: t('sidebar.classes.closeAnyway', {
            defaultValue: 'Close anyway',
          }),
          cancelLabel: t('sidebar.classes.keepEditing', {
            defaultValue: 'Keep editing',
          }),
        }
      );
      if (!ok) return;
    }
    leave();
  };
  const requestClose = () => requestLeave(onClose);
  const switchTo = (id: string) => {
    if (!classNav || id === roster?.id) return;
    void requestLeave(() => classNav.onSwitch(id));
  };

  const sharingChange = (sharing: boolean) =>
    setSharesInFlight((n) => Math.max(0, n + (sharing ? 1 : -1)));

  const baseTitle = roster
    ? t('sidebar.classes.editClassTitle', { defaultValue: 'Edit Class' })
    : t('sidebar.classes.newClassTitle', { defaultValue: 'New Class' });

  const statusSlot = loadFailed ? (
    <div
      role="alert"
      title={roster?.loadError}
      className="min-h-[38px] flex items-center gap-1.5 px-2 text-sm font-bold text-white"
    >
      <AlertTriangle size={16} aria-hidden="true" />
      {t('sidebar.classes.loadFailed', {
        defaultValue: 'Failed to load',
      })}
    </div>
  ) : roster ? (
    <div
      className="min-h-[38px] flex items-center px-2"
      {...(changedElsewhere ? {} : tourAttr('roster-editor.save'))}
    >
      {!changedElsewhere && (
        <AutosaveIndicator
          status={autosave.status === 'idle' ? 'saved' : autosave.status}
          onRetry={() => void autosave.flush({ force: true })}
          onAccent
        />
      )}
    </div>
  ) : (
    <button
      onClick={handleSave}
      disabled={!name.trim() || saving || sharesInFlight > 0}
      {...tourAttr('roster-editor.save')}
      className="bg-white text-brand-blue-primary hover:bg-brand-blue-lighter px-5 py-2 rounded-xl flex gap-1.5 items-center text-sm font-bold uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {saving ? <Spinner size="sm" /> : <Save size={16} />}{' '}
      {saving
        ? t('common.saving', { defaultValue: 'Saving…' })
        : t('common.save', { defaultValue: 'Save' })}
    </button>
  );

  const body = (
    <div className="flex flex-col gap-3 min-h-0 flex-1 min-w-0 px-4 pt-4 pb-6 md:px-6 md:pt-5">
      <div className="flex flex-wrap items-center gap-3 shrink-0">
        <TextField
          placeholder={t('sidebar.classes.classNamePlaceholder', {
            defaultValue: 'Class Name',
          })}
          value={name}
          onChange={setName}
          autoFocus
          anchor={tourAttr('roster-editor.name')}
          size="lg"
          className="flex-1 min-w-[240px] font-bold"
        />
        {bellPeriodOptions && bellChoices.length > 0 && (
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            {t('sidebar.classes.bellPeriod', {
              defaultValue: 'Bell period',
            })}
            <Select
              value={bellKey(bellPeriod)}
              anchor={tourAttr('roster-editor.bell-period')}
              onChange={(value) => {
                const pick = bellChoices.find((o) => bellKey(o) === value);
                setBellPeriod(
                  pick
                    ? { buildingId: pick.buildingId, periodId: pick.periodId }
                    : null
                );
              }}
              className="w-auto"
            >
              <option value="">
                {t('sidebar.classes.bellPeriodNone', {
                  defaultValue: 'Not set',
                })}
              </option>
              {bellChoices.map((o) => (
                <option key={bellKey(o)} value={bellKey(o)}>
                  {o.label}
                </option>
              ))}
            </Select>
          </label>
        )}
        {classExtras}
      </div>

      {changedElsewhere && !loadFailed && (
        <div
          role="alert"
          {...tourAttr('roster-editor.save')}
          className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 text-xs font-semibold shrink-0"
        >
          <AlertTriangle size={14} className="text-amber-600 shrink-0" />
          {t('sidebar.classes.changedElsewhere', {
            defaultValue:
              'This class changed while it was open. Close and reopen it to keep editing.',
          })}
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex items-center gap-1.5 px-3 py-2 bg-red-50 border border-red-300 rounded-lg text-red-800 text-xs font-semibold shrink-0"
        >
          <AlertTriangle size={14} className="text-red-600 shrink-0" />
          {saveError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        {roster ? (
          <SegmentedControl
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={t('sidebar.classes.editorTabsLabel', {
              defaultValue: 'Roster editor tabs',
            })}
            options={[
              {
                value: 'students',
                anchor: tourFieldAttr(
                  'roster-editor.tab',
                  'roster-editor',
                  'students'
                ),
                label: t('sidebar.classes.studentsTabCount', {
                  defaultValue: 'Students ({{count}})',
                  count: validStudents.length,
                }),
              },
              {
                value: 'groups',
                anchor: tourFieldAttr(
                  'roster-editor.tab',
                  'roster-editor',
                  'groups'
                ),
                label: t('sidebar.classes.groupsTab', {
                  defaultValue: 'Groups ({{count}})',
                  count: groups.length,
                }),
              },
              {
                value: 'accommodations',
                anchor: tourFieldAttr(
                  'roster-editor.tab',
                  'roster-editor',
                  'accommodations'
                ),
                label: t('sidebar.classes.accommodationsTab', {
                  defaultValue: 'Accommodations ({{count}})',
                  count: Object.keys(defaultOverrides).length,
                }),
              },
            ]}
          />
        ) : (
          <span />
        )}
        {activeTab === 'students' && (
          <ChecklistSelect
            label={t('sidebar.classes.columns', {
              defaultValue: 'Columns',
            })}
            emptyText={t('sidebar.classes.columns', {
              defaultValue: 'Columns',
            })}
            summary={t('sidebar.classes.columns', { defaultValue: 'Columns' })}
            icon={
              <Columns3
                size={16}
                className="shrink-0 text-slate-500"
                aria-hidden="true"
              />
            }
            options={columnOptions}
            anchor={tourAttr('roster-editor.columns')}
            selected={selectedColumns}
            onToggle={toggleColumn}
          />
        )}
      </div>

      {activeTab === 'groups' && roster ? (
        <RosterGroupsPanel
          groups={groups}
          students={validStudents}
          onChange={setGroups}
          overrides={defaultOverrides}
          onOverridesChange={setDefaultOverrides}
          readAloudAvailable={readAloudAvailable}
          speechToTextAvailable={speechToTextAvailable}
          onSharingChange={sharingChange}
          reminders={
            groupRemindersEnabled
              ? {
                  rosterName: name.trim(),
                  emailAlertsEnabled: groupReminderEmailsEnabled,
                  steps: groupSteps,
                }
              : undefined
          }
        />
      ) : activeTab === 'accommodations' && roster ? (
        <RosterAccommodationsByStudent
          students={validStudents}
          groups={groups}
          overrides={defaultOverrides}
          readAloudAvailable={readAloudAvailable}
          speechToTextAvailable={speechToTextAvailable}
          onChange={setDefaultOverrides}
          onAddStudents={() => setActiveTab('students')}
          onSharingChange={sharingChange}
          changesByStudent={sharedChangesByStudent ?? undefined}
        />
      ) : (
        <>
          {duplicatePins.size > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-2 bg-yellow-50 border border-yellow-300 rounded-lg text-yellow-800 text-xs font-semibold shrink-0">
              <AlertTriangle size={14} className="text-yellow-600 shrink-0" />
              {t('sidebar.classes.duplicatePins', {
                defaultValue: 'Duplicate PINs: {{pins}}',
                pins: [...duplicatePins].join(', '),
              })}
              {!showPins && (
                <button
                  type="button"
                  onClick={() => setShowPins(true)}
                  {...tourAttr('roster-editor.show-pins')}
                  className="ml-auto underline hover:text-yellow-900"
                >
                  {t('sidebar.classes.showPins', {
                    defaultValue: 'Show PINs',
                  })}
                </button>
              )}
            </div>
          )}

          <div className="flex-1 min-h-0 border border-slate-200 rounded-xl bg-white overflow-y-auto scroll-inset">
            {rows.length === 0 ? (
              <RosterEmptyState
                title={t('sidebar.classes.emptyRosterTitle', {
                  defaultValue: 'No students yet',
                })}
                subtitle={t('sidebar.classes.emptyRosterSubtitle', {
                  defaultValue: 'Paste a list of names to add several at once.',
                })}
                addLabel={t('sidebar.classes.addStudent', {
                  defaultValue: 'Add Student',
                })}
                onAdd={addRow}
                anchorProps={tourAttr('roster-editor.add-student')}
              />
            ) : (
              <RosterPhotos
                notify={(message, kind) => {
                  if (kind === 'error') void dialog?.showAlert(message);
                }}
              >
                <RosterHeader
                  photoLabel={t('sidebar.classes.photo', {
                    defaultValue: 'Photo',
                  })}
                  showLastNames={showLastNames}
                  showPins={showPins}
                  showEmails={showEmails}
                  showRestrictions={showRestrictions}
                  firstLabel={
                    showLastNames
                      ? t('sidebar.classes.firstName', {
                          defaultValue: 'First Name',
                        })
                      : t('sidebar.classes.fullName', {
                          defaultValue: 'Name',
                        })
                  }
                  lastLabel={t('sidebar.classes.lastName', {
                    defaultValue: 'Last Name',
                  })}
                  pinLabel={t('sidebar.classes.quizPin', {
                    defaultValue: 'Quiz PIN',
                  })}
                  emailLabel={t('sidebar.classes.email', {
                    defaultValue: 'Email',
                  })}
                  restrictionsLabel={t('sidebar.classes.groupRestrictions', {
                    defaultValue: 'Group Restrictions',
                  })}
                />
                <ul className="flex flex-col divide-y divide-slate-100">
                  {rows.map((row, idx) => (
                    <RosterRow
                      key={row.id}
                      row={row}
                      index={idx}
                      showLastNames={showLastNames}
                      showPins={showPins}
                      showEmails={showEmails}
                      showRestrictions={showRestrictions}
                      allRows={rows}
                      isDuplicatePin={
                        !!row.pin.trim() && duplicatePins.has(row.pin.trim())
                      }
                      firstNamePlaceholder={
                        showLastNames
                          ? t('sidebar.classes.firstNamePlaceholder', {
                              defaultValue: 'First name',
                            })
                          : t('sidebar.classes.fullNamePlaceholder', {
                              defaultValue: 'Full name',
                            })
                      }
                      lastNamePlaceholder={t(
                        'sidebar.classes.lastNamePlaceholder',
                        { defaultValue: 'Last name' }
                      )}
                      pinPlaceholder={t('sidebar.classes.pinPlaceholder', {
                        defaultValue: '01',
                      })}
                      emailPlaceholder={t('sidebar.classes.emailPlaceholder', {
                        defaultValue: 'student@school.org',
                      })}
                      removeLabel={t('sidebar.classes.removeStudent', {
                        defaultValue: 'Remove student',
                      })}
                      onChange={(patch) => updateRow(row.id, patch)}
                      onPinFocus={() => {
                        pinEditingRef.current = row.id;
                      }}
                      onPinBlur={() => {
                        if (pinEditingRef.current === row.id)
                          pinEditingRef.current = null;
                        const savedPin = roster?.students.find(
                          (st) => st.id === row.id
                        )?.pin;
                        if ((savedPin ?? '') !== row.pin.trim())
                          setPinBlurs((n) => n + 1);
                      }}
                      onDelete={() => deleteRow(row.id)}
                      onBulkPaste={(text) =>
                        bulkPasteInto(row.id, text, showLastNames)
                      }
                      supportContacts={supportContacts.get(row.id)}
                      onToggleRestriction={(otherId) =>
                        toggleRestriction(row.id, otherId)
                      }
                    />
                  ))}
                </ul>
                <div className="p-3 sticky bottom-0 bg-slate-50/80 backdrop-blur-xs border-t border-slate-200">
                  <Button
                    onClick={addRow}
                    {...tourAttr('roster-editor.add-student')}
                    type="button"
                    variant="outline"
                    textCase="sentence"
                    fullWidth
                  >
                    <Plus size={16} />
                    {t('sidebar.classes.addStudent', {
                      defaultValue: 'Add Student',
                    })}
                  </Button>
                </div>
              </RosterPhotos>
            )}
          </div>
        </>
      )}
    </div>
  );

  const navRosters = roster && classNav ? classNav.rosters : [];
  const classMenu =
    navRosters.length > 1 && roster ? (
      <ClassSwitcher
        rosters={navRosters}
        currentId={roster.id}
        currentName={name.trim() || roster.name}
        onSwitch={switchTo}
      />
    ) : null;
  const showRail = !!classMenu && classNav?.style === 'rail';

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => void requestClose()}
      animateIn={animateIn}
      fullscreen
      onFullscreenChange={(next) => {
        if (!next) void requestClose();
      }}
      closeOnBackdrop={false}
      maxWidth="max-w-none"
      contentClassName="flex min-h-0"
      ariaLabel={baseTitle}
      customHeader={
        <ModalHeader
          square
          className="flex-nowrap!"
          leading={
            <IconButton
              icon={<ArrowLeft className="h-5 w-5" aria-hidden="true" />}
              label={t('sidebar.classes.backToClasses', {
                defaultValue: 'Back to My Classes',
              })}
              variant="on-dark"
              shape="square"
              className="shrink-0"
              onClick={() => void requestClose()}
              {...tourAttr('roster-editor.back')}
            />
          }
          title={
            classMenu && classNav?.style === 'menu' ? (
              classMenu
            ) : (
              <>
                <h3
                  className={`truncate text-lg font-black leading-snug text-white ${showRail ? 'hidden md:block' : ''}`}
                >
                  {baseTitle}
                </h3>
                {showRail && (
                  <div className="min-w-0 md:hidden">{classMenu}</div>
                )}
              </>
            )
          }
          actions={
            <>
              <div className="flex shrink-0 items-center">{statusSlot}</div>
              {classActions && classActions.length > 0 && (
                <OverflowMenu
                  items={classActions.map((item) => ({
                    ...item,
                    anchor: undefined,
                    onClick: () => void requestLeave(item.onClick),
                  }))}
                  ariaLabel={t('sidebar.classes.actionsMenuFor', {
                    defaultValue: 'Class actions for {{name}}',
                    name: name.trim() || (roster?.name ?? ''),
                  })}
                  triggerTitle={t('sidebar.classes.actionsMenu', {
                    defaultValue: 'Class actions',
                  })}
                  triggerAnchor={tourAttr('roster-editor.class-actions')}
                  tourId="roster-editor.class-action"
                  tourScope="roster-editor"
                  triggerClassName="shrink-0 rounded-lg p-2 text-white/85 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
                  triggerContent={
                    <MoreVertical className="h-5 w-5" aria-hidden="true" />
                  }
                />
              )}
            </>
          }
        />
      }
    >
      {showRail && roster && (
        <ClassRail
          rosters={navRosters}
          currentId={roster.id}
          currentName={name.trim() || roster.name}
          onSwitch={switchTo}
        />
      )}
      {body}
    </Modal>
  );
};

const RosterPhotos: React.FC<{
  notify: StudentPhotoNotify;
  children: React.ReactNode;
}> = ({ notify, children }) => (
  <StudentPhotosProvider enabled>
    <StudentPhotoPickerProvider
      tourScope={{ type: 'roster-editor', field: 'student-photo' }}
      notify={notify}
    >
      {children}
    </StudentPhotoPickerProvider>
  </StudentPhotosProvider>
);

interface RosterHeaderProps {
  showLastNames: boolean;
  showPins: boolean;
  showEmails: boolean;
  showRestrictions: boolean;
  firstLabel: string;
  lastLabel: string;
  pinLabel: string;
  emailLabel: string;
  restrictionsLabel: string;
  photoLabel?: string;
}

const RosterHeader: React.FC<RosterHeaderProps> = ({
  showLastNames,
  showPins,
  showEmails,
  showRestrictions,
  firstLabel,
  lastLabel,
  pinLabel,
  emailLabel,
  restrictionsLabel,
  photoLabel,
}) => {
  return (
    <div
      className="hidden md:grid items-center gap-3 px-4 py-2 bg-white border-b border-slate-200 text-xxs font-bold text-slate-500 uppercase tracking-widest sticky top-0 z-10"
      style={{
        gridTemplateColumns: buildGridTemplate(
          showLastNames,
          showPins,
          showEmails,
          showRestrictions
        ),
      }}
    >
      <span className="text-right pr-1">#</span>
      <span>{photoLabel}</span>
      {showPins && <span>{pinLabel}</span>}
      <span>{firstLabel}</span>
      {showLastNames && <span>{lastLabel}</span>}
      {showEmails && <span>{emailLabel}</span>}
      {showRestrictions && <span>{restrictionsLabel}</span>}
      <span />
    </div>
  );
};

interface RosterRowProps {
  row: DraftRow;
  index: number;
  showLastNames: boolean;
  showPins: boolean;
  showEmails: boolean;
  showRestrictions: boolean;
  allRows: DraftRow[];
  isDuplicatePin: boolean;
  firstNamePlaceholder: string;
  lastNamePlaceholder: string;
  pinPlaceholder: string;
  emailPlaceholder: string;
  removeLabel: string;
  onChange: (patch: Partial<DraftRow>) => void;
  onPinFocus: () => void;
  onPinBlur: () => void;
  onDelete: () => void;
  onBulkPaste: (text: string) => void;
  onToggleRestriction: (otherId: string) => void;
  supportContacts?: SupportContact[];
}

const RosterRow: React.FC<RosterRowProps> = ({
  row,
  index,
  showLastNames,
  showPins,
  showEmails,
  showRestrictions,
  allRows,
  isDuplicatePin,
  firstNamePlaceholder,
  lastNamePlaceholder,
  pinPlaceholder,
  emailPlaceholder,
  removeLabel,
  onChange,
  onPinFocus,
  onPinBlur,
  onDelete,
  onBulkPaste,
  onToggleRestriction,
  supportContacts,
}) => {
  const handleFirstNamePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (text.includes('\n')) {
      e.preventDefault();
      onBulkPaste(text);
    }
  };

  const candidates = useMemo<RestrictionsPickerCandidate[]>(() => {
    const idToIndex = new Map(allRows.map((r, i) => [r.id, i + 1]));
    return allRows
      .filter((r) => r.id !== row.id)
      .map((r) => ({
        id: r.id,
        label:
          `${r.firstName} ${r.lastName}`.trim() ||
          `(unnamed #${idToIndex.get(r.id)})`,
      }))
      .filter((c) => c.label.length > 0);
  }, [allRows, row.id]);

  return (
    <li
      className="grid items-center gap-3 px-4 py-1.5 hover:bg-slate-50 transition-colors"
      {...tourFieldAttr(
        'roster-editor.row',
        'roster-editor',
        `row-${index + 1}`
      )}
      style={{
        gridTemplateColumns: buildGridTemplate(
          showLastNames,
          showPins,
          showEmails,
          showRestrictions
        ),
      }}
    >
      <span className="text-xs text-slate-500 font-mono text-right pr-1">
        {index + 1}
      </span>
      <StudentPhotoButton
        target={{
          key: row.classLinkSourcedId ?? row.id,
          name: `${row.firstName} ${row.lastName}`.trim() || `#${index + 1}`,
          first: row.firstName.trim() || `#${index + 1}`,
        }}
        anchor={tourFieldAttr(
          'roster-editor.photo',
          'roster-editor',
          `row-${index + 1}`
        )}
      />
      {showPins && (
        <input
          className={`px-2 py-1.5 text-sm font-mono text-center rounded-md border outline-hidden focus:ring-2 focus:ring-brand-blue-primary/20 transition-colors ${
            isDuplicatePin
              ? 'border-yellow-400 bg-yellow-50 focus:border-yellow-500'
              : 'border-slate-200 bg-white focus:border-brand-blue-primary'
          }`}
          value={row.pin}
          onChange={(e) => onChange({ pin: e.target.value })}
          onFocus={onPinFocus}
          onBlur={onPinBlur}
          {...tourFieldAttr(
            'roster-editor.pin',
            'roster-editor',
            `row-${index + 1}`
          )}
          placeholder={pinPlaceholder}
          maxLength={6}
          inputMode="numeric"
        />
      )}
      <div className="flex min-w-0 items-center gap-1">
        <input
          className={`${supportContacts?.length ? 'field-sizing-content min-w-12 max-w-full' : 'min-w-0 flex-1'} px-2 py-1.5 text-sm rounded-md border border-transparent bg-transparent hover:border-slate-200 focus:bg-white outline-hidden focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/20 transition-colors`}
          value={row.firstName}
          onChange={(e) => onChange({ firstName: e.target.value })}
          onPaste={handleFirstNamePaste}
          {...tourFieldAttr(
            'roster-editor.first-name',
            'roster-editor',
            `row-${index + 1}`
          )}
          placeholder={firstNamePlaceholder}
        />
        {supportContacts && supportContacts.length > 0 && (
          <SupportContactButton
            studentName={`${row.firstName} ${row.lastName}`.trim()}
            contacts={supportContacts}
          />
        )}
      </div>
      {showLastNames && (
        <input
          className="px-2 py-1.5 text-sm rounded-md border border-transparent bg-transparent hover:border-slate-200 focus:bg-white outline-hidden focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/20 transition-colors"
          value={row.lastName}
          onChange={(e) => onChange({ lastName: e.target.value })}
          {...tourFieldAttr(
            'roster-editor.last-name',
            'roster-editor',
            `row-${index + 1}`
          )}
          placeholder={lastNamePlaceholder}
        />
      )}
      {showEmails && (
        <input
          type="email"
          className="px-2 py-1.5 text-sm rounded-md border border-transparent bg-transparent hover:border-slate-200 focus:bg-white outline-hidden focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/20 transition-colors"
          value={row.email ?? ''}
          onChange={(e) => onChange({ email: e.target.value })}
          {...tourFieldAttr(
            'roster-editor.email',
            'roster-editor',
            `row-${index + 1}`
          )}
          placeholder={emailPlaceholder}
          autoComplete="off"
          spellCheck={false}
        />
      )}
      {showRestrictions && (
        <RestrictionsPicker
          candidates={candidates}
          selectedIds={row.restrictedStudentIds ?? []}
          onToggle={onToggleRestriction}
        />
      )}
      <IconButton
        icon={<X size={16} />}
        label={removeLabel}
        variant="danger-hover"
        size="sm"
        shape="rounded"
        className="justify-self-end"
        onClick={onDelete}
        {...tourFieldAttr(
          'roster-editor.remove-student',
          'roster-editor',
          `row-${index + 1}`
        )}
      />
    </li>
  );
};

interface RosterEmptyStateProps {
  title: string;
  subtitle: string;
  addLabel: string;
  onAdd: () => void;
  anchorProps?: Record<string, string>;
}

const RosterEmptyState: React.FC<RosterEmptyStateProps> = ({
  title,
  subtitle,
  addLabel,
  onAdd,
  anchorProps,
}) => (
  <div className="flex flex-col items-center justify-center h-full w-full text-center px-6 py-10 gap-3 select-none">
    <div className="p-3 bg-slate-100 rounded-full text-slate-400">
      <Users size={32} />
    </div>
    <div className="flex flex-col gap-1">
      <SectionLabel as="p" size="sm" weight="black" space="none">
        {title}
      </SectionLabel>
      <p className="text-xs text-slate-500 max-w-xs">{subtitle}</p>
    </div>
    <Button
      onClick={onAdd}
      {...anchorProps}
      type="button"
      textCase="sentence"
      className="mt-2"
    >
      <Plus size={16} /> {addLabel}
    </Button>
  </div>
);

function buildGridTemplate(
  showLastNames: boolean,
  showPins: boolean,
  showEmails: boolean,
  showRestrictions: boolean
): string {
  const parts = ['2rem', '3rem'];
  if (showPins) parts.push('5rem');
  parts.push('minmax(5rem, 1fr)');
  if (showLastNames) parts.push('minmax(5rem, 1fr)');
  if (showEmails) parts.push('minmax(0, 1.4fr)');
  if (showRestrictions) parts.push('minmax(3.5rem, 14rem)');
  parts.push('2rem');
  return parts.join(' ');
}

interface ClassNavProps {
  rosters: readonly ClassRoster[];
  currentId: string;
  currentName: string;
  onSwitch: (rosterId: string) => void;
}

const useClassNavLabels = () => {
  const { t } = useTranslation();
  return {
    listLabel: t('sidebar.classes.yourClasses', {
      defaultValue: 'Your Classes',
    }),
    count: (n: number) =>
      t('sidebar.classes.studentCount', {
        defaultValue: '{{count}} student',
        defaultValue_other: '{{count}} students',
        count: n,
      }),
  };
};

const classLabel = (r: ClassRoster, props: ClassNavProps) =>
  r.id === props.currentId ? props.currentName : r.name;

const ClassRail: React.FC<ClassNavProps> = (props) => {
  const { listLabel, count } = useClassNavLabels();
  const navRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on) return;
    const end = on.offsetTop + on.offsetHeight + 24 - nav.clientHeight;
    if (end > nav.scrollTop) nav.scrollTop = end;
  }, [props.currentId]);
  return (
    <nav
      ref={navRef}
      aria-label={listLabel}
      className="relative hidden w-60 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-slate-200 bg-slate-50 p-2 pb-6 md:flex lg:w-64"
    >
      <p className="px-3 pt-2 pb-1.5 text-xxs font-bold uppercase tracking-widest text-slate-500">
        {listLabel}
      </p>
      {props.rosters.map((r, i) => {
        const on = r.id === props.currentId;
        return (
          <button
            key={r.id}
            type="button"
            aria-current={on ? 'page' : undefined}
            onClick={() => props.onSwitch(r.id)}
            {...tourFieldAttr(
              'roster-editor.class',
              'roster-editor',
              `class-${i + 1}`
            )}
            className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${on ? 'bg-brand-blue-primary font-semibold text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'}`}
          >
            <Users className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {classLabel(r, props)}
            </span>
            <span
              className={`mt-0.5 shrink-0 text-xs tabular-nums ${on ? 'opacity-80' : 'text-slate-500'}`}
              title={count(r.studentCount)}
            >
              {r.studentCount}
            </span>
          </button>
        );
      })}
    </nav>
  );
};

const ClassSwitcher: React.FC<ClassNavProps> = (props) => {
  const { listLabel, count } = useClassNavLabels();
  return (
    <Popover
      triggerLabel={listLabel}
      label={listLabel}
      triggerClassName="min-w-0 rounded-lg! hover:bg-white/15 focus-visible:ring-white!"
      trigger={
        <span
          className="flex min-w-0 items-center gap-1.5 px-2 py-1 text-white"
          {...tourAttr('roster-editor.switch-class')}
        >
          <span className="truncate text-base font-bold md:text-lg">
            {props.currentName}
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-white/80"
            aria-hidden="true"
          />
        </span>
      }
    >
      <ul className="-my-1 divide-y divide-slate-200/70">
        {props.rosters.map((r, i) => {
          const on = r.id === props.currentId;
          return (
            <li key={r.id}>
              <button
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => props.onSwitch(r.id)}
                {...tourFieldAttr(
                  'roster-editor.class',
                  'roster-editor',
                  `class-${i + 1}`
                )}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-hidden"
              >
                <span className="w-4 shrink-0 text-brand-blue-primary">
                  {on && <Check size={16} aria-hidden="true" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-sm [overflow-wrap:anywhere] ${on ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}
                  >
                    {classLabel(r, props)}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {count(r.studentCount)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Popover>
  );
};
