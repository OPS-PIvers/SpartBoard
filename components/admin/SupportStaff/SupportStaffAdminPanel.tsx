import React, { useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { doc, onSnapshot } from 'firebase/firestore';
import { Pencil, Trash2, X } from 'lucide-react';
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

/** Admin Settings > Support staff: pick the staff member, then their students (S7-S10, S13). */
export const SupportStaffAdminPanel: React.FC = () => {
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

  const remove = async (row: SupportStaffCaseloadRow) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await removeCaseload(row.id);
      setReload((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // The admin list, one group per staff member, students in last-name order.
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const byStaff = new Map<string, SupportStaffCaseloadRow[]>();
    for (const e of entries ?? []) {
      const staffHit =
        e.staffEmail.includes(q) ||
        staffName(e.staffEmail).toLowerCase().includes(q);
      if (q && !staffHit && !(e.studentName ?? '').toLowerCase().includes(q))
        continue;
      byStaff.set(e.staffEmail, [...(byStaff.get(e.staffEmail) ?? []), e]);
    }
    return [...byStaff.entries()]
      .map(([staff, rows]) => ({
        staff,
        rows: rows.sort(
          (a, b) =>
            Number(a.studentName === null) - Number(b.studentName === null) ||
            compareNameText(a.studentName ?? '', b.studentName ?? '')
        ),
      }))
      .sort((a, b) => compareNameText(staffName(a.staff), staffName(b.staff)));
    // staffName only reads the directory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filter, directory]);

  const labelCls =
    'block text-xxs font-bold text-slate-500 uppercase tracking-widest mb-1.5';
  const hint = NOTICE_OPTIONS.find((o) => o.value === notice)?.hint;
  const results = trimmed.length < 2 ? null : hits;
  const pendingEmails = new Set(pending.map((p) => p.email));
  // Remove buttons are numbered down the whole list for tour row keys.
  const offsets = groups.reduce<number[]>(
    (acc, g, i) => [
      ...acc,
      i === 0 ? 0 : acc[i - 1] + groups[i - 1].rows.length,
    ],
    []
  );

  return (
    <div className="p-6 pb-24 max-w-3xl">
      <h2 className="text-lg font-bold text-slate-900 mb-5">Support staff</h2>

      {district && (
        <section className="mb-7">
          <h3 className={labelCls}>When an admin adds support staff</h3>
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
        <h3 className={labelCls}>Add support staff</h3>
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
                      <button
                        type="button"
                        onClick={() => removeStaff(p.email)}
                        disabled={busy}
                        aria-label={`Take ${staffName(p.email)} off the list`}
                        title="Take off the list"
                        {...tourFieldAttr(
                          'admin.support-staff.drop-staff',
                          'admin',
                          rowKey
                        )}
                        className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="mt-2.5">
                      <div className="border border-slate-200 rounded-xl">
                        {pickable.length > 0 && (
                          <div className="flex justify-end px-3 py-2 border-b border-slate-100">
                            <label className="flex items-center gap-1.5 text-xxs font-bold text-slate-500 whitespace-nowrap cursor-pointer">
                              <input
                                type="checkbox"
                                checked={allPicked}
                                onChange={() => toggleAll(p)}
                                disabled={busy}
                                {...tourAttr('admin.support-staff.select-all')}
                                className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary"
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
                                  <input
                                    type="checkbox"
                                    checked={
                                      saved || p.picked.has(st.sourcedId)
                                    }
                                    disabled={saved || busy}
                                    onChange={() =>
                                      toggle(p.email, st.sourcedId)
                                    }
                                    {...tourFieldAttr(
                                      'admin.support-staff.pick',
                                      'admin',
                                      `row-${j + 1}`
                                    )}
                                    className="rounded-sm border-slate-300 text-brand-blue-primary focus:ring-brand-blue-primary disabled:opacity-50"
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
            <button
              type="button"
              onClick={() => void saveAll()}
              disabled={!canSave}
              {...tourAttr('admin.support-staff.add')}
              className="px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busy
                ? 'Saving…'
                : staffWithJobs > 1
                  ? `Save all (${jobs.length} students, ${staffWithJobs} staff)`
                  : 'Save all'}
            </button>
          </div>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <h3 className={`${labelCls} mb-0`}>Support staff</h3>
          {(entries?.length ?? 0) > 0 && (
            <SearchField
              value={filter}
              onChange={setFilter}
              placeholder="Filter"
              size="sm"
              className="w-48"
              anchor={tourAttr('admin.support-staff.filter')}
            />
          )}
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
              : 'No support staff or students match.'}
          </p>
        ) : (
          <ul className="border-t border-slate-200">
            {groups.map((g, gi) => (
              <li key={g.staff} className="border-b border-slate-200 py-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-bold text-slate-900 wrap-anywhere">
                    {staffName(g.staff)}
                  </span>
                  {staffName(g.staff) !== g.staff && (
                    <span className="text-xs text-slate-500 wrap-anywhere">
                      {g.staff}
                    </span>
                  )}
                  <span className="text-xs text-slate-500">
                    {g.rows.length === 1
                      ? '1 student'
                      : `${g.rows.length} students`}
                  </span>
                </div>
                <ul className="mt-1.5 divide-y divide-slate-100">
                  {g.rows.map((row, ri) => {
                    const counts = [
                      row.classes === 1 ? '1 class' : `${row.classes} classes`,
                      row.waiting > 0
                        ? `${row.waiting} waiting for a teacher`
                        : '',
                      row.declined > 0 ? `${row.declined} declined` : '',
                    ].filter(Boolean);
                    return (
                      <li
                        key={row.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pl-3"
                      >
                        <div className="flex-1 min-w-48">
                          <span className="text-sm font-semibold text-slate-800 wrap-anywhere">
                            {row.studentName ??
                              'Student not found in ClassLink'}
                          </span>
                          {gradeLabel(row.grade) && (
                            <span className="ml-2 text-xs text-slate-500">
                              {gradeLabel(row.grade)}
                            </span>
                          )}
                          <span className="ml-2 text-xs text-slate-500">
                            {counts.join(' · ')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void remove(row)}
                          disabled={busy}
                          {...tourFieldAttr(
                            'admin.support-staff.remove',
                            'admin',
                            `row-${offsets[gi] + ri + 1}`
                          )}
                          className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-brand-red-primary hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
