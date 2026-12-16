import { Button } from '@/components/common/Button';
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { doc, onSnapshot } from 'firebase/firestore';
import { ChevronRight, Pencil, Trash2, X } from 'lucide-react';
import { db } from '@/config/firebase';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { AuthContext } from '@/context/AuthContextValue';
import { SearchField } from '@/components/common/SearchField';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import {
  addCaseload,
  findCaseloadStudents,
  listCaseload,
  removeCaseload,
  setTeacherNotice,
  suggestCaseload,
  type CaseloadStudentHit,
} from '@/utils/supportStaff/adminApi';
import {
  SUPPORT_STAFF_SETTINGS_DOC,
  readTeacherNotice,
  type SupportStaffCaseloadRow,
  type SupportStaffTeacherNotice,
} from '@/utils/supportStaff/contract';
import { compareNameText } from '@/utils/studentName';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { useDialog } from '@/context/useDialog';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NONE: ReadonlySet<string> = new Set();

interface PendingStaff {
  email: string;
  state: 'loading' | 'ready';
  /** False when ClassLink doesn't list them as staff. */
  classLink: boolean;
  students: CaseloadStudentHit[];
  picked: Set<string>;
  error: string | null;
}
const USER_ERRORS = new Set([
  'functions/invalid-argument',
  'functions/permission-denied',
  'functions/not-found',
  'functions/failed-precondition',
]);

const NOTICE_OPTIONS: {
  value: SupportStaffTeacherNotice;
  label: string;
  hint: string;
}[] = [
  {
    value: 'notice',
    label: 'Notice',
    hint: 'Teachers see the new support staff on their class.',
  },
  {
    value: 'approval',
    label: 'Approval',
    hint: 'Each teacher approves before support staff see that class.',
  },
  { value: 'silent', label: 'Silent', hint: 'Teachers are not told.' },
];

const errorText = (err: unknown): string => {
  if (err instanceof FirebaseError && USER_ERRORS.has(err.code))
    return err.message;
  if (err instanceof FirebaseError && err.code === 'functions/unavailable')
    return 'ClassLink did not answer. Try again in a minute.';
  return 'Something went wrong. Try again.';
};

const gradeLabel = (grade: string | null): string | null => {
  if (!grade) return null;
  const g = grade.trim().toUpperCase();
  if (g === 'KG' || g === 'K') return 'Kindergarten';
  if (g === 'PK' || g === 'PR') return 'Pre-K';
  const n = Number(g);
  return Number.isFinite(n) ? `Grade ${n}` : `Grade ${grade}`;
};

/** One class per line, with its teacher; classes still waiting on or declined by the teacher say so. */
const ClassCell: React.FC<{ row: SupportStaffCaseloadRow }> = ({ row }) => {
  if (!row.classList) {
    const counts = [
      row.classes === 1 ? '1 class' : `${row.classes} classes`,
      row.waiting > 0 ? `${row.waiting} waiting for a teacher` : '',
      row.declined > 0 ? `${row.declined} declined` : '',
    ].filter(Boolean);
    return <span className="text-sm text-slate-600">{counts.join(' · ')}</span>;
  }
  return (
    <span className="min-w-0">
      {row.classList.length === 0 ? (
        <span className="text-sm text-slate-500">No classes yet</span>
      ) : (
        <ul className="divide-y divide-slate-200">
          {row.classList.map((c, i) => (
            <li
              key={`${c.className}-${c.teacherName}-${i}`}
              className="text-sm leading-6 py-1 first:pt-0 last:pb-0"
            >
              <span
                className={`wrap-anywhere ${c.approval === 'declined' ? 'text-slate-400 line-through' : 'text-slate-800'}`}
              >
                {c.className}
              </span>
              {c.teacherName && (
                <span className="ml-2 text-xs text-slate-500 whitespace-nowrap">
                  {c.teacherName}
                </span>
              )}
              {c.approval === 'pending' && (
                <span className="ml-2 text-xs font-semibold text-amber-700 whitespace-nowrap">
                  Waiting for the teacher
                </span>
              )}
              {c.approval === 'declined' && (
                <span className="ml-2 text-xs font-semibold text-brand-red-primary whitespace-nowrap">
                  Declined
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
};

/** Grid layout: one row per class with Class | Teacher | Status cells on the parent's columns. */
const ClassGridRows: React.FC<{ row: SupportStaffCaseloadRow }> = ({ row }) => {
  if (!row.classList) return <ClassCell row={row} />;
  if (row.classList.length === 0)
    return (
      <span className="col-span-3 text-sm text-slate-500">No classes yet</span>
    );
  return (
    <ul className="col-span-3 grid grid-cols-subgrid divide-y divide-slate-200">
      {row.classList.map((c, i) => (
        <li
          key={`${c.className}-${c.teacherName}-${i}`}
          className="col-span-3 grid grid-cols-subgrid items-baseline py-1 first:pt-0 last:pb-0 text-sm leading-6"
        >
          <span
            className={`wrap-anywhere ${c.approval === 'declined' ? 'text-slate-400 line-through' : 'text-slate-800'}`}
          >
            {c.className}
          </span>
          <span className="text-slate-600 wrap-anywhere">{c.teacherName}</span>
          <span
            className={`text-xs font-semibold ${c.approval === 'pending' ? 'text-amber-700' : 'text-brand-red-primary'}`}
          >
            {c.approval === 'pending'
              ? 'Waiting for the teacher'
              : c.approval === 'declined'
                ? 'Declined'
                : ''}
          </span>
        </li>
      ))}
    </ul>
  );
};

// The grid needs room for four columns; narrower windows list each class on a line.
const STUDENT_COLS =
  'sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,14rem)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]';

/** Admin Settings > Support staff: pick the staff member, then their students (S7-S10, S13). */
export const SupportStaffAdminPanel: React.FC = () => {
  const { showConfirm } = useDialog();
  const auth = useContext(AuthContext);
  const orgId = auth?.orgId ?? null;
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);

  const [notice, setNotice] = useState<SupportStaffTeacherNotice>('notice');
  const [entries, setEntries] = useState<SupportStaffCaseloadRow[] | null>(
    null
  );
  const [district, setDistrict] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [staffEmail, setStaffEmail] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<CaseloadStudentHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  // Staff waiting to be saved, each with their ClassLink caseload ticked.
  const [pending, setPending] = useState<PendingStaff[]>([]);
  const [openEmail, setOpenEmail] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  // Staff rows opened to show their students; a student or class search opens its matches.
  const [openStaff, setOpenStaff] = useState<ReadonlySet<string>>(NONE);
  // Edit mode shows a checkbox on each student; Remove acts on the ticked ones.
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(NONE);

  // The org setting is a plain admin_settings doc; admins read it live.
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'admin_settings', SUPPORT_STAFF_SETTINGS_DOC),
        (snap) => setNotice(readTeacherNotice(snap.data())),
        () => setNotice('notice')
      ),
    []
  );

  useEffect(() => {
    let live = true;
    loadDirectory();
    listCaseload().then(
      (res) => {
        if (!live) return;
        setEntries(res.entries);
        setDistrict(res.district);
        setLoadError(null);
      },
      (err: unknown) => {
        if (live) setLoadError(errorText(err));
      }
    );
    return () => {
      live = false;
    };
  }, [reload, loadDirectory]);

  // Debounced ClassLink search; a stale answer never replaces a newer one.
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length < 2) return;
    let live = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      findCaseloadStudents(trimmed).then(
        (found) => {
          if (!live) return;
          setHits(found);
          setSearching(false);
        },
        (err: unknown) => {
          if (!live) return;
          setHits([]);
          setSearching(false);
          setError(errorText(err));
        }
      );
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const staffName = (email: string): string =>
    directory.find((d) => d.email === email)?.name ?? email;

  const saveNotice = async (next: SupportStaffTeacherNotice) => {
    setNotice(next);
    try {
      await setTeacherNotice(next);
    } catch (err) {
      setError(errorText(err));
    }
  };

  // Students each staff member already has from an admin; they show as Added.
  const already = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const e of entries ?? [])
      out.set(
        e.staffEmail,
        (out.get(e.staffEmail) ?? new Set<string>()).add(e.studentSourcedId)
      );
    return out;
  }, [entries]);
  const alreadyOf = (email: string): ReadonlySet<string> =>
    already.get(email) ?? NONE;

  const patch = (email: string, fn: (p: PendingStaff) => PendingStaff) =>
    setPending((prev) => prev.map((p) => (p.email === email ? fn(p) : p)));

  // Adds staff to the list and ticks every student in their own ClassLink classes.
  const addStaff = (raw: string[]) => {
    const emails = [...new Set(raw.map((e) => e.trim().toLowerCase()))];
    const fresh = emails.filter(
      (e) => EMAIL.test(e) && !pending.some((p) => p.email === e)
    );
    setSkipped(emails.filter((e) => !EMAIL.test(e)));
    setDone(null);
    setError(null);
    if (fresh.length === 0) return;
    setPending((prev) => [
      ...prev,
      ...fresh.map((email): PendingStaff => ({
        email,
        state: 'loading',
        classLink: true,
        students: [],
        picked: new Set(),
        error: null,
      })),
    ]);
    for (const email of fresh) {
      suggestCaseload(email).then(
        (res) =>
          patch(email, (p) => ({
            ...p,
            state: 'ready',
            classLink: res.classLink,
            students: [
              ...res.students,
              ...p.students.filter(
                (st) => !res.students.some((r) => r.sourcedId === st.sourcedId)
              ),
            ],
            picked: new Set([
              ...res.students.map((st) => st.sourcedId),
              ...p.picked,
            ]),
          })),
        (err: unknown) =>
          patch(email, (p) => ({ ...p, state: 'ready', error: errorText(err) }))
      );
    }
  };

  // A pasted list of emails adds every staff member in it at once.
  const onStaffPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const found = e.clipboardData
      .getData('text')
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (found.length < 2) return;
    e.preventDefault();
    addStaff(found);
    setStaffEmail('');
  };

  const removeStaff = (email: string) => {
    setPending((prev) => prev.filter((p) => p.email !== email));
    if (openEmail === email) setOpenEmail(null);
  };

  const toggle = (email: string, id: string) =>
    patch(email, (p) => {
      const picked = new Set(p.picked);
      if (picked.has(id)) picked.delete(id);
      else picked.add(id);
      return { ...p, picked };
    });

  const pickableOf = (p: PendingStaff) =>
    p.students.filter((st) => !alreadyOf(p.email).has(st.sourcedId));
  const toAddOf = (p: PendingStaff) =>
    pickableOf(p).filter((st) => p.picked.has(st.sourcedId));

  const toggleAll = (p: PendingStaff) => {
    const pickable = pickableOf(p);
    const all = pickable.every((st) => p.picked.has(st.sourcedId));
    patch(p.email, (q) => ({
      ...q,
      picked: all ? new Set() : new Set(pickable.map((st) => st.sourcedId)),
    }));
  };

  const addFound = (hit: CaseloadStudentHit) => {
    if (!openEmail) return;
    patch(openEmail, (p) => ({
      ...p,
      students: p.students.some((st) => st.sourcedId === hit.sourcedId)
        ? p.students
        : [...p.students, hit],
      picked: new Set(p.picked).add(hit.sourcedId),
    }));
    setQuery('');
    setHits(null);
  };

  const jobs = pending.flatMap((p) =>
    toAddOf(p).map((st) => ({ email: p.email, id: st.sourcedId }))
  );
  const staffWithJobs = new Set(jobs.map((j) => j.email)).size;
  const canSave =
    !busy && jobs.length > 0 && pending.every((p) => p.state === 'ready');

  const saveAll = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const failedStaff = new Set<string>();
    let added = 0;
    let failed = 0;
    let later = false;
    let lastError: unknown = null;
    const queue = [...jobs];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const res = await addCaseload({
            staffEmail: job.email,
            studentSourcedId: job.id,
          });
          added += 1;
          if (!res.expanded) later = true;
        } catch (err) {
          failed += 1;
          failedStaff.add(job.email);
          lastError = err;
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (added > 0)
      setDone(
        [
          added === 1 ? 'Added 1 student.' : `Added ${added} students.`,
          later ? 'Some classes are added overnight.' : '',
        ]
          .filter(Boolean)
          .join(' ')
      );
    if (failed > 0)
      setError(
        failed === jobs.length
          ? errorText(lastError)
          : `${failed} of ${jobs.length} students were not added. Select Save all to try again.`
      );
    // Staff who saved cleanly leave the list; anyone with a failure stays to retry.
    setPending((prev) => prev.filter((p) => failedStaff.has(p.email)));
    setOpenEmail(null);
    setBusy(false);
    setReload((n) => n + 1);
  };

  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const removeSelected = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    const only = (entries ?? []).find((e) => e.id === ids[0]);
    const ok = await showConfirm(
      ids.length === 1 && only
        ? `Remove ${only.studentName ?? 'this student'} from ${staffName(only.staffEmail)}?`
        : `Remove ${ids.length} students from their support staff?`,
      { confirmLabel: 'Remove', cancelLabel: 'Cancel', variant: 'danger' }
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const failed = new Set<string>();
    let lastError: unknown = null;
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        try {
          await removeCaseload(id);
        } catch (err) {
          failed.add(id);
          lastError = err;
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (failed.size > 0)
      setError(
        failed.size === ids.length
          ? errorText(lastError)
          : `${failed.size} of ${ids.length} students were not removed. Select Remove to try again.`
      );
    setSelected(failed);
    if (failed.size === 0) setEditing(false);
    setBusy(false);
    setReload((n) => n + 1);
  };

  // The admin list, one group per staff member, students in last-name order.
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const byStaff = new Map<string, SupportStaffCaseloadRow[]>();
    for (const e of entries ?? [])
      byStaff.set(e.staffEmail, [...(byStaff.get(e.staffEmail) ?? []), e]);
    const sortRows = (rows: SupportStaffCaseloadRow[]) =>
      [...rows].sort(
        (a, b) =>
          Number(a.studentName === null) - Number(b.studentName === null) ||
          compareNameText(a.studentName ?? '', b.studentName ?? '')
      );
    const rowHit = (row: SupportStaffCaseloadRow) =>
      (row.studentName ?? '').toLowerCase().includes(q) ||
      (row.classList ?? []).some(
        (c) =>
          c.className.toLowerCase().includes(q) ||
          c.teacherName.toLowerCase().includes(q)
      );
    return [...byStaff.entries()]
      .flatMap(([staff, rows]) => {
        if (!q) return [{ staff, rows: sortRows(rows), matched: false }];
        if (staff.includes(q) || staffName(staff).toLowerCase().includes(q))
          return [{ staff, rows: sortRows(rows), matched: false }];
        const hits = rows.filter(rowHit);
        return hits.length > 0
          ? [{ staff, rows: sortRows(hits), matched: true }]
          : [];
      })
      .sort((a, b) => compareNameText(staffName(a.staff), staffName(b.staff)));
    // staffName only reads the directory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filter, directory]);

  const toggleOpen = (staff: string) =>
    setOpenStaff((prev) => {
      const next = new Set(prev);
      if (next.has(staff)) next.delete(staff);
      else next.add(staff);
      return next;
    });

  const hint = NOTICE_OPTIONS.find((o) => o.value === notice)?.hint;
  const results = trimmed.length < 2 ? null : hits;
  const pendingEmails = new Set(pending.map((p) => p.email));
  // Remove buttons are numbered down the whole list for tour row keys.
  const rowNumbers = new Map(
    groups.flatMap((g) => g.rows).map((row, i) => [row.id, i + 1])
  );

  return (
    <div className="p-6 pb-24">
      <h2 className="text-lg font-bold text-slate-900 mb-5">Support staff</h2>

      {district && (
        <section className="mb-7">
          <SectionLabel as="h3">When an admin adds support staff</SectionLabel>
          <SegmentedControl
            role="radiogroup"
            ariaLabel="When an admin adds support staff"
            value={notice}
            onChange={(v) => void saveNotice(v)}
            anchor={tourAttr('admin.support-staff.notice')}
            options={NOTICE_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
          />
          {hint && <p className="text-xs text-slate-600 mt-1.5">{hint}</p>}
        </section>
      )}

      <section className="mb-7">
        <SectionLabel as="h3">Add support staff</SectionLabel>
        <label className="text-xs font-semibold text-slate-700 mb-1 block">
          Staff members
        </label>
        <StaffEmailInput
          orgId={orgId}
          value={staffEmail}
          onValueChange={setStaffEmail}
          onPick={(picked) => {
            addStaff([picked]);
            setStaffEmail('');
          }}
          onPaste={onStaffPaste}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !EMAIL.test(staffEmail.trim())) return;
            e.preventDefault();
            addStaff([staffEmail]);
            setStaffEmail('');
          }}
          exclude={pendingEmails}
          disabled={busy}
          aria-label="Staff email"
          placeholder="Search staff or paste a list of emails"
          wrapperClassName="relative max-w-md"
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary focus:border-brand-blue-primary"
          {...tourAttr('admin.support-staff.staff-email')}
        />
        {skipped.length > 0 && (
          <p role="alert" className="text-xs text-brand-red-primary mt-1.5">
            Not an email: {skipped.join(', ')}
          </p>
        )}

        {pending.length > 0 && (
          <ul className="mt-4 border-t border-slate-200">
            {pending.map((p, i) => {
              const rowKey = `row-${i + 1}`;
              const pickable = pickableOf(p);
              const count = toAddOf(p).length;
              const isOpen = openEmail === p.email;
              const allPicked =
                pickable.length > 0 &&
                pickable.every((st) => p.picked.has(st.sourcedId));
              const summary =
                p.state === 'loading'
                  ? 'Finding their students…'
                  : (p.error ??
                    (!p.classLink && p.students.length === 0
                      ? 'Not in ClassLink. Add students with Edit students.'
                      : p.students.length === 0
                        ? 'No students in their ClassLink classes.'
                        : count === 1
                          ? '1 student selected'
                          : `${count} students selected`));
              return (
                <li key={p.email} className="border-b border-slate-200 py-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="flex-1 min-w-48">
                      <div className="text-sm font-bold text-slate-900 wrap-anywhere">
                        {staffName(p.email)}
                        {staffName(p.email) !== p.email && (
                          <span className="ml-2 text-xs font-normal text-slate-500">
                            {p.email}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-xs mt-0.5 ${p.error ? 'text-brand-red-primary' : 'text-slate-600'}`}
                      >
                        {summary}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenEmail(isOpen ? null : p.email);
                          setQuery('');
                          setHits(null);
                        }}
                        disabled={busy || p.state === 'loading'}
                        aria-expanded={isOpen}
                        {...tourFieldAttr(
                          'admin.support-staff.edit-students',
                          'admin',
                          rowKey
                        )}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-brand-blue-primary hover:bg-brand-blue-lighter rounded-lg transition-colors disabled:opacity-50"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        {isOpen ? 'Done' : 'Edit students'}
                      </button>
                      <IconButton
                        icon={<X className="w-4 h-4" aria-hidden="true" />}
                        label={`Take ${staffName(p.email)} off the list`}
                        variant="muted"
                        size="sm"
                        shape="square"
                        onClick={() => removeStaff(p.email)}
                        disabled={busy}
                        title="Take off the list"
                        {...tourFieldAttr(
                          'admin.support-staff.drop-staff',
                          'admin',
                          rowKey
                        )}
                      />
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-2.5">
                      <div className="border border-slate-200 rounded-xl">
                        {pickable.length > 0 && (
                          <div className="flex justify-end px-3 py-2 border-b border-slate-100">
                            <label className="flex items-center gap-1.5 text-xxs font-bold text-slate-500 whitespace-nowrap cursor-pointer">
                              <Checkbox
                                checked={allPicked}
                                onChange={() => toggleAll(p)}
                                disabled={busy}
                                anchor={tourAttr(
                                  'admin.support-staff.select-all'
                                )}
                              />
                              Select all
                            </label>
                          </div>
                        )}
                        <ul className="max-h-72 overflow-y-auto scroll-inset py-1 pb-2">
                          {p.students.map((st, j) => {
                            const saved = alreadyOf(p.email).has(st.sourcedId);
                            return (
                              <li key={st.sourcedId}>
                                <label
                                  className={`flex items-center gap-2 px-3 py-1.5 ${
                                    saved
                                      ? 'cursor-not-allowed'
                                      : 'cursor-pointer hover:bg-slate-50'
                                  }`}
                                >
                                  <Checkbox
                                    checked={
                                      saved || p.picked.has(st.sourcedId)
                                    }
                                    disabled={saved || busy}
                                    onChange={() =>
                                      toggle(p.email, st.sourcedId)
                                    }
                                    anchor={tourFieldAttr(
                                      'admin.support-staff.pick',
                                      'admin',
                                      `row-${j + 1}`
                                    )}
                                  />
                                  <span className="flex-1 min-w-0 text-sm text-slate-800 wrap-anywhere">
                                    {st.name}
                                  </span>
                                  <span className="shrink-0 text-xs text-slate-500">
                                    {saved ? 'Added' : gradeLabel(st.grade)}
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                          {p.students.length === 0 && (
                            <li className="px-3 py-2 text-sm text-slate-500">
                              No students yet. Search for a student below.
                            </li>
                          )}
                        </ul>
                      </div>
                      <div className="mt-2 max-w-md">
                        <SearchField
                          value={query}
                          onChange={setQuery}
                          placeholder="Search for another student"
                          size="md"
                          disabled={busy}
                          anchor={tourAttr(
                            'admin.support-staff.student-search'
                          )}
                        />
                      </div>
                      {results !== null && (
                        <div className="mt-2 max-w-md border border-slate-200 rounded-xl">
                          <ul className="max-h-60 overflow-y-auto scroll-inset py-1 pb-2">
                            {results.map((hit, k) => (
                              <li key={hit.sourcedId}>
                                <button
                                  type="button"
                                  onClick={() => addFound(hit)}
                                  {...tourFieldAttr(
                                    'admin.support-staff.student',
                                    'admin',
                                    `row-${k + 1}`
                                  )}
                                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-50 transition-colors"
                                >
                                  <span className="min-w-0 wrap-anywhere font-semibold">
                                    {hit.name}
                                  </span>
                                  {gradeLabel(hit.grade) && (
                                    <span className="shrink-0 text-xs text-slate-500">
                                      {gradeLabel(hit.grade)}
                                    </span>
                                  )}
                                </button>
                              </li>
                            ))}
                            {results.length === 0 && (
                              <li className="px-3 py-2 text-sm text-slate-500">
                                {searching
                                  ? 'Searching…'
                                  : 'No students match.'}
                              </li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-sm text-brand-red-primary mt-2">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="text-sm text-emerald-700 mt-2">
            {done}
          </p>
        )}
        {pending.length > 0 && (
          <div className="flex justify-center mt-3">
            <Button
              type="button"
              onClick={() => void saveAll()}
              disabled={!canSave}
              {...tourAttr('admin.support-staff.add')}
              textCase="sentence"
              shape="xl"
            >
              {busy
                ? 'Saving…'
                : staffWithJobs > 1
                  ? `Save all (${jobs.length} students, ${staffWithJobs} staff)`
                  : 'Save all'}
            </Button>
          </div>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <SectionLabel as="h3" space="none">
            Support staff
          </SectionLabel>
          <div className="flex flex-wrap items-center gap-2">
            {(entries?.length ?? 0) > 0 && (
              <SearchField
                value={filter}
                onChange={setFilter}
                placeholder="Search staff, students or classes"
                size="sm"
                className="w-72 max-w-full"
                anchor={tourAttr('admin.support-staff.filter')}
              />
            )}
            {(entries?.length ?? 0) > 0 &&
              (editing ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="danger-solid"
                    size="sm"
                    textCase="sentence"
                    icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => void removeSelected()}
                    disabled={busy || selected.size === 0}
                    {...tourAttr('admin.support-staff.remove')}
                  >
                    {selected.size > 0 ? `Remove (${selected.size})` : 'Remove'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    textCase="sentence"
                    onClick={() => {
                      setEditing(false);
                      setSelected(NONE);
                    }}
                    disabled={busy}
                    {...tourAttr('admin.support-staff.edit')}
                  >
                    Done
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  textCase="sentence"
                  icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() => setEditing(true)}
                  {...tourAttr('admin.support-staff.edit')}
                >
                  Edit
                </Button>
              ))}
          </div>
        </div>
        {loadError ? (
          <p role="alert" className="text-sm text-brand-red-primary">
            {loadError}
          </p>
        ) : entries === null ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-slate-500">
            {entries.length === 0
              ? 'No support staff added by an admin yet.'
              : 'No support staff, students or classes match.'}
          </p>
        ) : (
          <ul className="border-t border-slate-200">
            {groups.map((g, gi) => {
              const isOpen = g.matched || openStaff.has(g.staff);
              const name = staffName(g.staff);
              return (
                <li key={g.staff} className="border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => toggleOpen(g.staff)}
                    aria-expanded={isOpen}
                    {...tourFieldAttr(
                      'admin.support-staff.staff-row',
                      'admin',
                      `row-${gi + 1}`
                    )}
                    className="w-full flex items-center gap-2 py-2.5 pr-2 text-left hover:bg-slate-50 transition-colors [-webkit-tap-highlight-color:transparent]"
                  >
                    <ChevronRight
                      className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-bold text-slate-900 wrap-anywhere">
                        {name}
                      </span>
                      {name !== g.staff && (
                        <span className="text-xs text-slate-500 wrap-anywhere">
                          {g.staff}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-slate-600">
                      {g.matched
                        ? `${g.rows.length} of ${
                            entries.filter((e) => e.staffEmail === g.staff)
                              .length
                          } students`
                        : g.rows.length === 1
                          ? '1 student'
                          : `${g.rows.length} students`}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="pl-6 pb-3">
                      <div
                        className={`hidden sm:grid ${STUDENT_COLS} gap-x-4 px-2 pb-1 text-xxs font-bold uppercase tracking-wide text-slate-500`}
                      >
                        <span>Student</span>
                        <span className="lg:hidden">Classes</span>
                        <span className="hidden lg:block">Class</span>
                        <span className="hidden lg:block">Teacher</span>
                        <span className="hidden lg:block">Status</span>
                      </div>
                      <ul className="border-t border-slate-100">
                        {g.rows.map((row) => (
                          <li
                            key={row.id}
                            className={`grid ${STUDENT_COLS} gap-x-4 gap-y-1 items-start px-2 py-2 border-b border-slate-100 transition-colors ${selected.has(row.id) ? 'bg-brand-blue-lighter' : 'even:bg-slate-50 hover:bg-brand-blue-lighter'}`}
                          >
                            <label
                              className={`flex items-start gap-2 min-w-0 ${editing ? 'cursor-pointer' : ''}`}
                            >
                              {editing && (
                                <Checkbox
                                  checked={selected.has(row.id)}
                                  onChange={() => toggleSelected(row.id)}
                                  ariaLabel={`Select ${row.studentName ?? 'student'}`}
                                  disabled={busy}
                                  className="mt-0.5"
                                  anchor={tourFieldAttr(
                                    'admin.support-staff.select-student',
                                    'admin',
                                    `row-${rowNumbers.get(row.id) ?? 0}`
                                  )}
                                />
                              )}
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold text-slate-800 wrap-anywhere">
                                  {row.studentName ??
                                    'Student not found in ClassLink'}
                                </span>
                                {gradeLabel(row.grade) && (
                                  <span className="block text-xs text-slate-500">
                                    {gradeLabel(row.grade)}
                                  </span>
                                )}
                              </span>
                            </label>
                            <span className="contents lg:hidden">
                              <ClassCell row={row} />
                            </span>
                            <span className="hidden lg:contents">
                              <ClassGridRows row={row} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
