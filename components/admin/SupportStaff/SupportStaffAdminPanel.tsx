import React, { useContext, useEffect, useMemo, useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { Trash2 } from 'lucide-react';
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

/** Admin Settings > Support staff: the by-student route (S7-S10, S13). */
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
  const [student, setStudent] = useState<CaseloadStudentHit | null>(null);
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
      await setDoc(
        doc(db, 'admin_settings', SUPPORT_STAFF_SETTINGS_DOC),
        { teacherNotice: next },
        { merge: true }
      );
    } catch (err) {
      setError(errorText(err));
    }
  };

  const email = staffEmail.trim().toLowerCase();
  const canAdd = !busy && EMAIL.test(email) && student !== null;

  const add = async () => {
    if (!canAdd) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await addCaseload({
        staffEmail: email,
        studentSourcedId: student.sourcedId,
      });
      setDone(
        !res.expanded
          ? `Added ${staffName(email)} for ${student.name}. Their classes are added overnight.`
          : res.classes === 1
            ? `Added ${staffName(email)} for ${student.name} in 1 class.`
            : `Added ${staffName(email)} for ${student.name} in ${res.classes} classes.`
      );
      setStaffEmail('');
      setQuery('');
      setHits(null);
      setStudent(null);
      setReload((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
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

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (entries ?? [])
      .filter(
        (e) =>
          !q ||
          (e.studentName ?? '').toLowerCase().includes(q) ||
          e.staffEmail.includes(q) ||
          staffName(e.staffEmail).toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          compareNameText(a.studentName ?? '', b.studentName ?? '') ||
          a.staffEmail.localeCompare(b.staffEmail)
      );
    // staffName only reads the directory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filter, directory]);

  const labelCls =
    'block text-xxs font-bold text-slate-500 uppercase tracking-widest mb-1.5';
  const hint = NOTICE_OPTIONS.find((o) => o.value === notice)?.hint;
  const results = trimmed.length < 2 ? null : hits;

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
        <h3 className={labelCls}>Add support staff to a student</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="text-xs font-semibold text-slate-700 mb-1 block">
              Staff member
            </label>
            <StaffEmailInput
              orgId={orgId}
              value={staffEmail}
              onValueChange={setStaffEmail}
              disabled={busy}
              aria-label="Staff email"
              placeholder="Staff name or email"
              wrapperClassName="relative"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary focus:border-brand-blue-primary"
              {...tourAttr('admin.support-staff.staff-email')}
            />
          </div>
          <div className="min-w-0">
            <label className="text-xs font-semibold text-slate-700 mb-1 block">
              Student
            </label>
            <SearchField
              value={query}
              onChange={(v) => {
                setQuery(v);
                setStudent(null);
              }}
              placeholder="Search students by name"
              size="md"
              disabled={busy}
              anchor={tourAttr('admin.support-staff.student-search')}
            />
          </div>
        </div>

        {results !== null && (
          <div className="mt-2 border border-slate-200 rounded-xl">
            <ul className="max-h-60 overflow-y-auto scroll-inset py-1 pb-2">
              {results.map((s, i) => {
                const selected = student?.sourcedId === s.sourcedId;
                return (
                  <li key={s.sourcedId}>
                    <button
                      type="button"
                      onClick={() => setStudent(s)}
                      aria-pressed={selected}
                      {...tourFieldAttr(
                        'admin.support-staff.student',
                        'admin',
                        `row-${i + 1}`
                      )}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                        selected
                          ? 'bg-brand-blue-primary text-white'
                          : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <span className="min-w-0 wrap-anywhere font-semibold">
                        {s.name}
                      </span>
                      {gradeLabel(s.grade) && (
                        <span
                          className={`shrink-0 text-xs ${selected ? 'text-white/90' : 'text-slate-500'}`}
                        >
                          {gradeLabel(s.grade)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
              {results.length === 0 && (
                <li className="px-3 py-2 text-sm text-slate-500">
                  {searching ? 'Searching…' : 'No students match.'}
                </li>
              )}
            </ul>
          </div>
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
        <div className="flex justify-center mt-3">
          <button
            type="button"
            onClick={() => void add()}
            disabled={!canAdd}
            {...tourAttr('admin.support-staff.add')}
            className="px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Add
          </button>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <h3 className={`${labelCls} mb-0`}>Support staff by student</h3>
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
        ) : shown.length === 0 ? (
          <p className="text-sm text-slate-500">
            {entries.length === 0
              ? 'No students have support staff from an admin yet.'
              : 'No students match.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 border-y border-slate-100">
            {shown.map((row, i) => {
              const counts = [
                row.classes === 1 ? '1 class' : `${row.classes} classes`,
                row.waiting > 0 ? `${row.waiting} waiting for a teacher` : '',
                row.declined > 0 ? `${row.declined} declined` : '',
              ].filter(Boolean);
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5"
                >
                  <div className="flex-1 min-w-48">
                    <div className="text-sm font-bold text-slate-800 wrap-anywhere">
                      {row.studentName ?? 'Student not found in ClassLink'}
                      {gradeLabel(row.grade) && (
                        <span className="ml-2 text-xs font-semibold text-slate-500">
                          {gradeLabel(row.grade)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-700 mt-0.5 wrap-anywhere">
                      {staffName(row.staffEmail)}
                      {staffName(row.staffEmail) !== row.staffEmail &&
                        ` (${row.staffEmail})`}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {counts.join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void remove(row)}
                    disabled={busy}
                    {...tourFieldAttr(
                      'admin.support-staff.remove',
                      'admin',
                      `row-${i + 1}`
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
        )}
      </section>
    </div>
  );
};
