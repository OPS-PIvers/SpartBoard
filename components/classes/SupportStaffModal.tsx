import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FirebaseError } from 'firebase/app';
import { History, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { SearchField } from '@/components/common/SearchField';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import { useAuth } from '@/context/useAuth';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import type { ClassRoster } from '@/types';
import {
  compareLastFirst,
  compareNameText,
  lastFirstOrUnnamed,
} from '@/utils/studentName';
import {
  addSupportStaff,
  listSupportStaff,
  listSupportStaffLog,
  removeSupportStaff,
  supportStaffStudentKey,
} from '@/utils/supportStaff/api';
import type {
  SupportStaffListEntry,
  SupportStaffLogRow,
} from '@/utils/supportStaff/contract';

/** Layout options shown to Paul; one is kept once he picks. */
export type SupportStaffLayout = 'steps' | 'inline' | 'grid';

interface SupportStaffModalProps {
  roster: ClassRoster;
  onClose: () => void;
  layout?: SupportStaffLayout;
}

interface Row {
  key: string;
  name: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The student list gets a search box once it is longer than this.
const SEARCH_AFTER = 12;
const USER_ERRORS = new Set([
  'functions/invalid-argument',
  'functions/permission-denied',
  'functions/not-found',
  'functions/failed-precondition',
]);
const NONE: ReadonlySet<string> = new Set();

const btnPrimary =
  'px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const btnQuiet =
  'px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors';
const btnRow =
  'flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors disabled:opacity-50';
const inputCls =
  'w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary focus:border-brand-blue-primary';
const labelCls =
  'block text-xxs font-bold text-slate-500 uppercase tracking-widest mb-1.5';

/** Teacher's Support staff dialog for one ClassLink Class (S7, S11, S13, S22). */
export const SupportStaffModal: React.FC<SupportStaffModalProps> = ({
  roster,
  onClose,
  layout: layoutProp = 'steps',
}) => {
  // Temporary: lets the dev harness show each layout option.
  const layoutParam = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('layout')
    : null;
  const layout: SupportStaffLayout =
    layoutParam === 'inline' || layoutParam === 'grid'
      ? layoutParam
      : layoutProp;
  const { t } = useTranslation();
  const { orgId, user } = useAuth();
  const myEmail = user?.email?.toLowerCase() ?? '';
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
  // Same rule as the server: a ClassLink roster wins over a mock test class.
  const isTestClass =
    !(roster.origin === 'classlink' && roster.classlinkClassId) &&
    !!roster.testClassId;

  const [entries, setEntries] = useState<SupportStaffListEntry[] | null>(null);
  const [log, setLog] = useState<SupportStaffLogRow[] | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Unsaved student picks per staff member; a staff member with no draft shows their saved students.
  const [drafts, setDrafts] = useState<Record<string, Set<string>>>({});
  // Staff picked in this dialog who have no saved students yet.
  const [added, setAdded] = useState<string[]>([]);
  // The one staff member being added or edited (steps and inline layouts).
  const [active, setActive] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorText = (err: unknown): string => {
    if (err instanceof FirebaseError && USER_ERRORS.has(err.code))
      return err.message;
    if (err instanceof FirebaseError && err.code === 'functions/unavailable')
      return t('supportStaff.classLinkDown', {
        defaultValue: 'ClassLink did not answer. Try again in a minute.',
      });
    return t('supportStaff.failed', {
      defaultValue: 'Something went wrong. Try again.',
    });
  };

  // Callable reads; reload bumps after each change.
  useEffect(() => {
    let live = true;
    loadDirectory();
    listSupportStaff(roster.id).then(
      (list) => {
        if (!live) return;
        setEntries(list);
        setLoadError(null);
      },
      (err: unknown) => {
        if (live) setLoadError(errorText(err));
      }
    );
    return () => {
      live = false;
    };
    // errorText only reads t; reload is the refetch trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id, reload, loadDirectory]);

  useEffect(() => {
    if (!showLog) return;
    let live = true;
    listSupportStaffLog(roster.id).then(
      (rows) => {
        if (live) setLog(rows);
      },
      (err: unknown) => {
        if (live) setLoadError(errorText(err));
      }
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id, showLog, reload]);

  const staffName = (e: string): string => {
    const name = directory.find((d) => d.email === e)?.name ?? '';
    return name.length > 0 ? name : e;
  };

  const rows: Row[] = useMemo(
    () =>
      roster.students
        .slice()
        .sort(compareLastFirst)
        .map((s) => ({
          key: supportStaffStudentKey(s, isTestClass) ?? '',
          name: lastFirstOrUnnamed(s),
        }))
        .filter((r) => r.key !== ''),
    [roster.students, isTestClass]
  );
  const handMade = roster.students.length - rows.length;
  const nameOf = useMemo(() => {
    const m = new Map(rows.map((r) => [r.key, r.name]));
    return (key: string | null) =>
      (key ? m.get(key) : undefined) ??
      t('supportStaff.formerStudent', {
        defaultValue: 'A student no longer in this class',
      });
  }, [rows, t]);

  // Slice 5 adds approve and decline rows for pending admin adds; only approved grants list here.
  const listed = (entries ?? [])
    .map((e) => ({
      ...e,
      students: e.students.filter((s) => s.approval === 'approved'),
    }))
    .filter((e) => e.students.length > 0);
  const savedOf = (staff: string): Set<string> =>
    new Set(
      listed
        .find((e) => e.staffEmail === staff)
        ?.students.map((s) => s.studentSourcedId) ?? []
    );
  // Admin-added students can't be unticked here (S13).
  const lockedOf = (staff: string): ReadonlySet<string> => {
    const entry = listed.find((e) => e.staffEmail === staff);
    if (!entry) return NONE;
    return new Set(
      entry.students
        .filter((s) => s.route === 'admin')
        .map((s) => s.studentSourcedId)
    );
  };
  const pickedOf = (staff: string): Set<string> =>
    drafts[staff] ?? savedOf(staff);
  const staffColumns = [
    ...listed.map((e) => e.staffEmail),
    ...added.filter((a) => !listed.some((e) => e.staffEmail === a)),
  ];
  const taken = new Set(staffColumns);

  const diffOf = (staff: string) => {
    const before = savedOf(staff);
    const now = pickedOf(staff);
    const locked = lockedOf(staff);
    return {
      toAdd: [...now].filter((k) => !before.has(k)),
      toRemove: [...before].filter((k) => !now.has(k) && !locked.has(k)),
    };
  };
  const changed = (staff: string) => {
    const d = diffOf(staff);
    return d.toAdd.length + d.toRemove.length > 0;
  };

  const toggle = (staff: string, key: string) => {
    if (lockedOf(staff).has(key)) return;
    const next = new Set(pickedOf(staff));
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setDrafts((prev) => ({ ...prev, [staff]: next }));
  };

  const clearDraft = (staff: string) =>
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[staff];
      return next;
    });

  const pickStaff = (raw: string) => {
    const e = raw.trim().toLowerCase();
    if (!EMAIL.test(e) || taken.has(e)) return;
    setAdded((prev) => [...prev, e]);
    setDrafts((prev) => ({ ...prev, [e]: new Set() }));
    setActive(e);
    setEmail('');
    setSearch('');
    setError(null);
  };

  const close = (staff: string) => {
    clearDraft(staff);
    setAdded((prev) => prev.filter((a) => a !== staff));
    if (active === staff) setActive(null);
    setAdding(false);
    setSearch('');
    setError(null);
  };

  const save = async (staffList: string[]) => {
    setBusy(true);
    setError(null);
    const skippedAll: string[] = [];
    try {
      for (const staff of staffList) {
        const { toAdd, toRemove } = diffOf(staff);
        if (toAdd.length > 0) {
          const { skipped } = await addSupportStaff({
            rosterId: roster.id,
            staffEmail: staff,
            studentIds: toAdd,
          });
          skippedAll.push(...skipped);
        }
        if (toRemove.length > 0)
          await removeSupportStaff({
            rosterId: roster.id,
            staffEmail: staff,
            studentIds: toRemove,
          });
        clearDraft(staff);
        setAdded((prev) => prev.filter((a) => a !== staff));
      }
      setActive(null);
      setAdding(false);
      setSearch('');
      if (skippedAll.length > 0)
        setError(
          t('supportStaff.skipped', {
            defaultValue:
              'Skipped {{names}}. ClassLink no longer lists them in this class.',
            names: skippedAll.map(nameOf).sort(compareNameText).join('; '),
          })
        );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setReload((n) => n + 1);
    }
  };

  const remove = async (staff: string) => {
    if (!listed.some((e) => e.staffEmail === staff)) {
      close(staff);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await removeSupportStaff({ rosterId: roster.id, staffEmail: staff });
      close(staff);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setReload((n) => n + 1);
    }
  };

  const formatAt = (ms: number) =>
    new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  const logLine = (row: SupportStaffLogRow): string => {
    const vars = {
      actor:
        row.actorEmail === myEmail
          ? t('supportStaff.log.you', { defaultValue: 'You' })
          : staffName(row.actorEmail),
      staff: row.staffEmail ? staffName(row.staffEmail) : '',
      student: nameOf(row.studentSourcedId),
    };
    switch (row.action) {
      case 'grant-added':
        return t('supportStaff.log.added', {
          defaultValue: '{{actor}} added {{staff}} for {{student}}.',
          ...vars,
        });
      case 'grant-removed':
        return t('supportStaff.log.removed', {
          defaultValue: '{{actor}} removed {{staff}} from {{student}}.',
          ...vars,
        });
      case 'grant-approved':
        return t('supportStaff.log.approved', {
          defaultValue: '{{actor}} approved {{staff}} for {{student}}.',
          ...vars,
        });
      case 'grant-declined':
        if (row.actorEmail === row.staffEmail)
          return t('supportStaff.log.left', {
            defaultValue: '{{staff}} removed themselves from {{student}}.',
            ...vars,
          });
        return t('supportStaff.log.declined', {
          defaultValue: '{{actor}} declined {{staff}} for {{student}}.',
          ...vars,
        });
      case 'accommodations-changed':
        return t('supportStaff.log.accommodations', {
          defaultValue: '{{actor}} changed accommodations for {{student}}.',
          ...vars,
        });
      case 'student-version-saved':
        return t('supportStaff.log.versionSaved', {
          defaultValue: '{{actor}} saved a Student version for {{student}}.',
          ...vars,
        });
      case 'student-version-removed':
        return t('supportStaff.log.versionRemoved', {
          defaultValue: '{{actor}} removed a Student version for {{student}}.',
          ...vars,
        });
      default:
        return vars.actor;
    }
  };

  // --- Shared pieces -------------------------------------------------------

  const query = search.trim().toLowerCase();
  const shownRows = query
    ? rows.filter((r) => r.name.toLowerCase().includes(query))
    : rows;
  const searchBox =
    rows.length > SEARCH_AFTER ? (
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder={t('supportStaff.searchStudents', {
          defaultValue: 'Search students',
        })}
        anchor={tourAttr('support-staff.search')}
        className="mb-2"
      />
    ) : null;

  const handMadeNote =
    handMade > 0 ? (
      <p className="text-xs text-slate-500 mt-1.5">
        {t('supportStaff.handMade', {
          defaultValue:
            'Support staff linking is only available for ClassLink students. Any student added manually cannot be linked.',
        })}
      </p>
    ) : null;

  const errorLine = error ? (
    <p role="alert" className="text-sm text-brand-red-primary mt-2">
      {error}
    </p>
  ) : null;

  const staffInput = (placeholder: string) => (
    <StaffEmailInput
      orgId={orgId}
      exclude={taken}
      value={email}
      onValueChange={setEmail}
      onPick={pickStaff}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && EMAIL.test(email.trim())) {
          e.preventDefault();
          pickStaff(email);
        }
      }}
      disabled={busy}
      aria-label={t('supportStaff.emailLabel', {
        defaultValue: 'Staff email',
      })}
      placeholder={placeholder}
      wrapperClassName="relative"
      className={inputCls}
      {...tourAttr('support-staff.staff-email')}
    />
  );

  /** One staff member's student checklist. */
  const checklist = (staff: string) => {
    const picked = pickedOf(staff);
    const locked = lockedOf(staff);
    return (
      <>
        {searchBox}
        <div className="border border-slate-200 rounded-xl max-h-64 overflow-y-auto scroll-inset py-1 pb-2">
          {shownRows.map((r, i) => {
            const isLocked = locked.has(r.key);
            return (
              <label
                key={r.key}
                title={
                  isLocked
                    ? t('supportStaff.adminLocked', {
                        defaultValue: 'An admin added this student.',
                      })
                    : undefined
                }
                className={`flex items-center gap-2 px-3 py-1.5 ${
                  isLocked
                    ? 'cursor-not-allowed'
                    : 'cursor-pointer hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={picked.has(r.key)}
                  disabled={isLocked || busy}
                  onChange={() => toggle(staff, r.key)}
                  {...tourFieldAttr(
                    'support-staff.student',
                    'support-staff',
                    `row-${i + 1}`
                  )}
                  className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary disabled:opacity-50"
                />
                <span className="flex-1 text-sm text-slate-800">{r.name}</span>
                {isLocked && (
                  <Lock
                    className="w-3.5 h-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                )}
              </label>
            );
          })}
          {shownRows.length === 0 && (
            <p className="px-3 py-2 text-sm text-slate-400">
              {t('supportStaff.noStudents', {
                defaultValue: 'No students match.',
              })}
            </p>
          )}
        </div>
        {handMadeNote}
      </>
    );
  };

  const saveButtons = (staff: string, isNew: boolean) => (
    <div className="flex justify-center gap-2 mt-3">
      <button
        type="button"
        onClick={() =>
          isNew ? close(staff) : (clearDraft(staff), setActive(null))
        }
        disabled={busy}
        {...tourAttr('support-staff.cancel-edit')}
        className={btnQuiet}
      >
        {t('common.cancel', { defaultValue: 'Cancel' })}
      </button>
      <button
        type="button"
        onClick={() => void save([staff])}
        disabled={busy || !changed(staff)}
        {...tourAttr('support-staff.save')}
        className={btnPrimary}
      >
        {isNew
          ? t('supportStaff.add', { defaultValue: 'Add' })
          : t('supportStaff.saveStudents', { defaultValue: 'Save' })}
      </button>
    </div>
  );

  const personHead = (staff: string) => (
    <div className="min-w-0">
      <div className="text-sm font-bold text-slate-800 wrap-anywhere">
        {staffName(staff)}
      </div>
      {staffName(staff) !== staff && (
        <div className="text-xs text-slate-500 wrap-anywhere">{staff}</div>
      )}
    </div>
  );

  const studentSummary = (entry: SupportStaffListEntry) => (
    <div className="text-xs text-slate-600 mt-1">
      {entry.students
        .map((s) => nameOf(s.studentSourcedId))
        .sort(compareNameText)
        .join('; ')}
    </div>
  );

  const rowButtons = (staff: string, rowKey: string, editLabel: boolean) => {
    const entry = listed.find((e) => e.staffEmail === staff);
    const teacherAdded = entry?.students.some((s) => s.route === 'teacher');
    return (
      <div className="flex items-center gap-1 shrink-0">
        {editLabel && (
          <button
            type="button"
            onClick={() => {
              setActive(staff);
              setAdding(false);
              setSearch('');
              setError(null);
            }}
            disabled={busy}
            {...tourFieldAttr('support-staff.edit', 'support-staff', rowKey)}
            className={`${btnRow} text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter`}
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            {t('supportStaff.editStudents', { defaultValue: 'Edit students' })}
          </button>
        )}
        {teacherAdded && (
          <button
            type="button"
            onClick={() => void remove(staff)}
            disabled={busy}
            {...tourFieldAttr('support-staff.remove', 'support-staff', rowKey)}
            className={`${btnRow} text-brand-red-primary hover:bg-red-50`}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {t('supportStaff.remove', { defaultValue: 'Remove' })}
          </button>
        )}
      </div>
    );
  };

  const statusLine = loadError ? (
    <p role="alert" className="text-sm text-brand-red-primary">
      {loadError}
    </p>
  ) : entries === null ? (
    <p className="text-sm text-slate-400">
      {t('common.loading', { defaultValue: 'Loading…' })}
    </p>
  ) : null;

  const emptyLine =
    entries !== null && staffColumns.length === 0 ? (
      <p className="text-sm text-slate-400 py-2">
        {t('supportStaff.none', { defaultValue: 'No support staff yet.' })}
      </p>
    ) : null;

  const addButton = (
    <button
      type="button"
      onClick={() => {
        setAdding(true);
        setActive(null);
        setError(null);
      }}
      disabled={busy}
      {...tourAttr('support-staff.add-staff')}
      className="flex items-center gap-1.5 mt-3 px-3 py-2 text-sm font-bold text-brand-blue-primary hover:bg-brand-blue-lighter rounded-xl transition-colors"
    >
      <Plus className="w-4 h-4" aria-hidden="true" />
      {t('supportStaff.addHeading', { defaultValue: 'Add support staff' })}
    </button>
  );

  // --- Layout A: pick a person, then their students ------------------------

  const stepsBody = () => {
    const newStaff = added.find((a) => a === active);
    const editingSaved =
      active && !newStaff && listed.some((e) => e.staffEmail === active);
    return (
      <>
        {statusLine ?? (
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {listed.map((entry, i) => (
              <li
                key={entry.staffEmail}
                className={`flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 ${
                  active === entry.staffEmail ? 'bg-brand-blue-lighter/30' : ''
                }`}
              >
                <div className="flex-1 min-w-48">
                  {personHead(entry.staffEmail)}
                  {studentSummary(entry)}
                </div>
                {rowButtons(entry.staffEmail, `row-${i + 1}`, true)}
              </li>
            ))}
          </ul>
        )}
        {listed.length === 0 && !statusLine && emptyLine}

        {!active && !adding && addButton}

        {(adding || active) && (
          <section className="mt-4 rounded-2xl border border-slate-200 p-4">
            {!active ? (
              <>
                <h3 className={labelCls}>
                  {t('supportStaff.step1', {
                    defaultValue: 'Select a staff member',
                  })}
                </h3>
                {staffInput(
                  t('supportStaff.emailPlaceholder', {
                    defaultValue: 'Staff name or email',
                  })
                )}
                <div className="flex justify-center mt-3">
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    {...tourAttr('support-staff.cancel-add')}
                    className={btnQuiet}
                  >
                    {t('common.cancel', { defaultValue: 'Cancel' })}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3 mb-3">
                  {personHead(active)}
                  {newStaff && (
                    <button
                      type="button"
                      onClick={() => {
                        close(active);
                        setAdding(true);
                      }}
                      {...tourAttr('support-staff.change-staff')}
                      className={`${btnRow} text-slate-600 hover:bg-slate-100`}
                    >
                      {t('supportStaff.changeStaff', {
                        defaultValue: 'Change',
                      })}
                    </button>
                  )}
                </div>
                <h3 className={labelCls}>
                  {t('supportStaff.studentsFor', {
                    defaultValue: 'Students {{name}} can see',
                    name: staffName(active),
                  })}
                </h3>
                {checklist(active)}
                {errorLine}
                {saveButtons(active, !editingSaved)}
              </>
            )}
          </section>
        )}
        {!active && !adding && errorLine}
      </>
    );
  };

  // --- Layout B: each person's students open under their row ---------------

  const inlineBody = () => (
    <>
      {statusLine ?? (
        <ul className="divide-y divide-slate-100 border-y border-slate-100">
          {staffColumns.map((staff, i) => {
            const entry = listed.find((e) => e.staffEmail === staff);
            const open = active === staff;
            return (
              <li key={staff} className="py-2.5">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <div className="flex-1 min-w-48">
                    {personHead(staff)}
                    {entry && !open && studentSummary(entry)}
                  </div>
                  {!open && rowButtons(staff, `row-${i + 1}`, true)}
                  {open && !entry && (
                    <button
                      type="button"
                      onClick={() => close(staff)}
                      aria-label={t('common.cancel', {
                        defaultValue: 'Cancel',
                      })}
                      {...tourAttr('support-staff.cancel-add')}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {open && (
                  <div className="mt-2">
                    <h3 className={labelCls}>
                      {t('supportStaff.studentsFor', {
                        defaultValue: 'Students {{name}} can see',
                        name: staffName(staff),
                      })}
                    </h3>
                    {checklist(staff)}
                    {errorLine}
                    {saveButtons(staff, !entry)}
                  </div>
                )}
              </li>
            );
          })}
          {!active && (
            <li className="py-3">
              {staffInput(
                t('supportStaff.addPlaceholder', {
                  defaultValue: 'Add support staff by name or email',
                })
              )}
            </li>
          )}
        </ul>
      )}
      {!active && errorLine}
    </>
  );

  // --- Layout C: students down the side, staff across the top --------------

  const gridDirty = staffColumns.some(changed);
  const gridBody = () => (
    <>
      {statusLine ?? (
        <>
          <div className="mb-3">
            {staffInput(
              t('supportStaff.addPlaceholder', {
                defaultValue: 'Add support staff by name or email',
              })
            )}
          </div>
          {staffColumns.length === 0 ? (
            emptyLine
          ) : (
            <>
              {searchBox}
              <div className="border border-slate-200 rounded-xl max-h-96 overflow-auto scroll-inset pb-1">
                <table className="w-full text-sm border-collapse">
                  <thead className="sticky top-0 bg-white z-10">
                    <tr className="border-b border-slate-200">
                      <th className="text-left font-bold text-xxs text-slate-500 uppercase tracking-widest px-3 py-2 align-bottom">
                        {t('supportStaff.studentColumn', {
                          defaultValue: 'Student',
                        })}
                      </th>
                      {staffColumns.map((staff, i) => {
                        const entry = listed.find(
                          (e) => e.staffEmail === staff
                        );
                        const removable =
                          !entry ||
                          entry.students.some((s) => s.route === 'teacher');
                        return (
                          <th
                            key={staff}
                            className="px-2 py-2 align-bottom w-28 font-bold text-xs text-slate-800"
                          >
                            <div className="flex flex-col items-center gap-0.5">
                              <span
                                className="wrap-break-word hyphens-auto text-center leading-tight"
                                title={staff}
                              >
                                {staffName(staff)}
                              </span>
                              {removable && (
                                <button
                                  type="button"
                                  onClick={() => void remove(staff)}
                                  disabled={busy}
                                  {...tourFieldAttr(
                                    'support-staff.remove',
                                    'support-staff',
                                    `row-${i + 1}`
                                  )}
                                  className="text-xxs font-bold text-brand-red-primary hover:underline disabled:opacity-50"
                                >
                                  {t('supportStaff.remove', {
                                    defaultValue: 'Remove',
                                  })}
                                </button>
                              )}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((r, ri) => (
                      <tr
                        key={r.key}
                        className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50"
                      >
                        <td className="px-3 py-1.5 text-slate-800">{r.name}</td>
                        {staffColumns.map((staff) => {
                          const isLocked = lockedOf(staff).has(r.key);
                          return (
                            <td key={staff} className="text-center py-1.5">
                              <input
                                type="checkbox"
                                checked={pickedOf(staff).has(r.key)}
                                disabled={isLocked || busy}
                                onChange={() => toggle(staff, r.key)}
                                aria-label={`${staffName(staff)}: ${r.name}`}
                                title={
                                  isLocked
                                    ? t('supportStaff.adminLocked', {
                                        defaultValue:
                                          'An admin added this student.',
                                      })
                                    : undefined
                                }
                                {...tourFieldAttr(
                                  'support-staff.student',
                                  'support-staff',
                                  `row-${ri + 1}`
                                )}
                                className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary disabled:opacity-50"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {handMadeNote}
              {errorLine}
              <div className="flex justify-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setDrafts({});
                    setAdded([]);
                    setError(null);
                  }}
                  disabled={busy || !gridDirty}
                  {...tourAttr('support-staff.cancel-edit')}
                  className={`${btnQuiet} disabled:opacity-50`}
                >
                  {t('supportStaff.discard', {
                    defaultValue: 'Undo changes',
                  })}
                </button>
                <button
                  type="button"
                  onClick={() => void save(staffColumns.filter(changed))}
                  disabled={busy || !gridDirty}
                  {...tourAttr('support-staff.save')}
                  className={btnPrimary}
                >
                  {t('supportStaff.saveChanges', {
                    defaultValue: 'Save changes',
                  })}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  );

  const footer = (
    <div className="flex justify-center">
      <button
        type="button"
        onClick={onClose}
        {...tourAttr('support-staff.done')}
        className="px-6 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors"
      >
        {t('common.done', { defaultValue: 'Done' })}
      </button>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('supportStaff.title', {
        defaultValue: 'Support staff for {{name}}',
        name: roster.name,
      })}
      maxWidth="max-w-2xl"
      footer={footer}
      fullBleedOnPhone
      contentClassName="px-6 pb-6 pt-1"
    >
      <p className="text-sm text-slate-600 mb-4">
        {t('supportStaff.intro', {
          defaultValue:
            'Support staff see work, results and accommodations only for the students you select.',
        })}
      </p>

      <section className="mb-5">
        {layout === 'grid'
          ? gridBody()
          : layout === 'inline'
            ? inlineBody()
            : stepsBody()}
      </section>

      <section>
        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          aria-expanded={showLog}
          {...tourAttr('support-staff.history')}
          className="flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-brand-blue-primary"
        >
          <History className="w-3.5 h-3.5" aria-hidden="true" />
          {showLog
            ? t('supportStaff.hideHistory', { defaultValue: 'Hide history' })
            : t('supportStaff.showHistory', { defaultValue: 'Show history' })}
        </button>
        {showLog && (
          <div className="mt-2">
            {log === null ? (
              <p className="text-sm text-slate-400">
                {t('common.loading', { defaultValue: 'Loading…' })}
              </p>
            ) : log.length === 0 ? (
              <p className="text-sm text-slate-400">
                {t('supportStaff.noHistory', {
                  defaultValue: 'No changes yet this school year.',
                })}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border-y border-slate-100 max-h-56 overflow-y-auto scroll-inset pb-1">
                {log.map((row) => (
                  <li key={row.id} className="flex gap-3 py-1.5 text-xs">
                    <span className="shrink-0 w-28 text-slate-500">
                      {formatAt(row.at)}
                    </span>
                    <span className="flex-1 text-slate-700">
                      {logLine(row)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </Modal>
  );
};
