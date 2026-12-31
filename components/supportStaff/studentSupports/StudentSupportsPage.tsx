import { Button } from '@/components/common/Button';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CircleCheck,
  Copy,
  GraduationCap,
  HeartHandshake,
  Lock,
  Pencil,
  Plus,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { Popover } from '@/components/common/Popover';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { SearchField } from '@/components/common/SearchField';
import { SupportStaffModal } from '@/components/classes/SupportStaffModal';
import { ActivityLog } from '@/components/supportStaff/caseload/ActivityLog';
import { CaseloadMessage } from '@/components/supportStaff/caseload/CaseloadMessage';
import {
  PageNavButton,
  PageNavRail,
  PageNavSeparator,
} from '@/components/common/PageNavRail';
import { SupportPageHeader } from '@/components/supportStaff/caseload/SupportPageShell';
import {
  NotesTab,
  type NotesAnchors,
} from '@/components/supportStaff/notes/NotesTab';
import {
  useSupportNotesEnabled,
  useSupportNotesUnread,
} from '@/hooks/supportStaff/useSupportNotes';
import type { ClassRoster, StudentOverride } from '@/types';
import { logError } from '@/utils/logError';
import { copyText } from '@/utils/copyText';
import {
  listSupportStaffRequests,
  respondSupportStaffRequests,
} from '@/utils/supportStaff/adminApi';
import type { SupportStaffRequestRow } from '@/functions/src/shared/supportStaff';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import {
  mergeSupportAccommodations,
  staffLastFirst,
  type SupportNotesLatest,
  type SupportStaffListEntry,
} from '@/functions/src/shared/supportStaff';
import { getSupportNotesLatest } from '@/utils/supportStaff/notes';
import {
  setAccommodations,
  type SetAccommodation,
} from '@/utils/supportStaff/accommodationSummary';
import type { TeacherSharedSets } from '@/utils/supportStaff/sharedAccommodations';
import {
  buildSupportedStudents,
  supportableRosters,
  type StudentSupportsSource,
  type SupportedClass,
  type SupportedStudent,
} from '@/utils/supportStaff/studentSupports';
import { AccommodationsDialog } from './AccommodationsDialog';
import { Spinner } from '@/components/common/Spinner';
import { PageFrame, PageTitleRow } from '@/components/common/PageFrame';
import {
  PageSkeleton,
  PageSkeletonRail,
} from '@/components/common/PageSkeleton';
import { FullPageDialog } from '@/components/common/FullPageDialog';
import { MONTH_DAY_FORMAT } from '@/utils/formatDates';

const ALL = 'all';

const NOTE_ANCHORS: NotesAnchors = {
  retry: tourAttr('student-supports.retry'),
  connect: tourAttr('student-supports.note-connect'),
  text: tourAttr('student-supports.note-text'),
  readers: tourAttr('student-supports.note-readers'),
  reader: (i) =>
    tourFieldAttr(
      'student-supports.note-reader',
      'student-supports',
      `row-${i}`
    ),
  save: tourAttr('student-supports.note-save'),
  reply: (i) =>
    tourFieldAttr(
      'student-supports.note-reply',
      'student-supports',
      `row-${i}`
    ),
  replyText: tourAttr('student-supports.note-reply-text'),
  replySave: tourAttr('student-supports.note-reply-save'),
  replyCancel: tourAttr('student-supports.note-reply-cancel'),
  thread: (i) =>
    tourFieldAttr(
      'student-supports.note-thread',
      'student-supports',
      `row-${i}`
    ),
  edit: (k) =>
    tourFieldAttr('student-supports.note-edit', 'student-supports', k),
  remove: (k) =>
    tourFieldAttr('student-supports.note-delete', 'student-supports', k),
  editText: tourAttr('student-supports.note-edit-text'),
  editSave: tourAttr('student-supports.note-edit-save'),
  editCancel: tourAttr('student-supports.note-edit-cancel'),
};

type StaffState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; byRoster: Map<string, SupportStaffListEntry[]> };

type Dialog =
  | { kind: 'notes'; student: SupportedStudent }
  | { kind: 'log'; student: SupportedStudent }
  | { kind: 'accommodations'; student: SupportedStudent; classId?: string };

const CELL_BUTTON =
  'w-full rounded-lg px-2 py-1.5 -mx-2 text-left hover:bg-brand-blue-lighter/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';
const LINK =
  'inline-flex min-h-[32px] items-center gap-1 rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';
const COLUMNS =
  'lg:grid lg:grid-cols-[minmax(11rem,1.1fr)_minmax(11rem,1fr)_minmax(11rem,1fr)_minmax(14rem,1.7fr)_minmax(7rem,0.6fr)] lg:gap-x-6';

const approved = (s: SupportedStudent) =>
  s.classes.some((c) => c.staff.some((x) => x.approval === 'approved'));

const StackLabel: React.FC<{ children: string }> = ({ children }) => (
  <span className="mb-0.5 block text-xs font-semibold text-slate-500 lg:hidden">
    {children}
  </span>
);

export const StudentSupportsPage: React.FC<{
  source: StudentSupportsSource;
  rosters: ClassRoster[];
  enabled: boolean;
  onClose: () => void;
}> = ({ source, rosters, enabled, onClose }) => {
  const { canAccessFeature, orgId } = useAuth();
  const framed = canAccessFeature('page-frame');
  const { showConfirm, showAlert } = useDialog();
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
  const eligible = useMemo(() => supportableRosters(rosters), [rosters]);
  const rosterIds = eligible.map((r) => r.id).join('\u0000');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<StaffState>({ status: 'loading' });
  const [classFilter, setClassFilter] = useState(ALL);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [editing, setEditing] = useState<ClassRoster | null>(null);
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<SupportNotesLatest['students']>({});
  const [notesVersion, setNotesVersion] = useState(0);
  const [sets, setSets] = useState<TeacherSharedSets>({});
  const [setsVersion, setSetsVersion] = useState(0);
  const [requests, setRequests] = useState<SupportStaffRequestRow[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const notesOn = useSupportNotesEnabled() && enabled;
  const unread = useSupportNotesUnread(notesOn, source.notesUnread).supports;

  useEffect(() => loadDirectory(), [loadDirectory]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const ids = rosterIds ? rosterIds.split('\u0000') : [];
    void Promise.allSettled(
      ids.map(async (id) => [id, await source.loadStaff(id)] as const)
    ).then((results) => {
      if (!live) return;
      const pairs = results.flatMap((r) => {
        if (r.status === 'fulfilled') return [r.value];
        logError('studentSupports.load', r.reason);
        return [];
      });
      setState(
        ids.length > 0 && pairs.length === 0
          ? { status: 'error' }
          : { status: 'ready', byRoster: new Map(pairs) }
      );
    });
    return () => {
      live = false;
    };
  }, [source, enabled, rosterIds, attempt]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    (source.requests?.list ?? listSupportStaffRequests)().then(
      (rows) => live && setRequests(rows),
      (err: unknown) => logError('studentSupports.requests', err)
    );
    return () => {
      live = false;
    };
  }, [source, enabled, attempt]);

  const students = useMemo(
    () =>
      state.status === 'ready'
        ? buildSupportedStudents(eligible, state.byRoster)
        : [],
    [state, eligible]
  );
  const keys = students.map((s) => s.key).join('\u0000');

  useEffect(() => {
    if (!notesOn || !keys) return;
    let live = true;
    (source.notesLatest ?? getSupportNotesLatest)(keys.split('\u0000')).then(
      (res) => live && setLatest(res.students),
      (err: unknown) => logError('studentSupports.notesLatest', err)
    );
    return () => {
      live = false;
    };
  }, [source, notesOn, keys, notesVersion]);

  useEffect(() => {
    if (!enabled || !keys) return;
    let live = true;
    source.accommodations.loadAll().then(
      (all) => live && setSets(all),
      (err: unknown) => logError('studentSupports.accommodations', err)
    );
    return () => {
      live = false;
    };
  }, [source, enabled, keys, setsVersion]);

  const staffName = (email: string) => {
    const name = directory.find((d) => d.email === email)?.name ?? '';
    return staffLastFirst(name, email);
  };
  const reload = () => setAttempt((n) => n + 1);
  const retry = () => {
    setState({ status: 'loading' });
    reload();
  };

  const remove = async (
    student: SupportedStudent,
    cls: SupportedClass,
    email: string
  ) => {
    const who = staffName(email);
    const ok = await showConfirm(
      `${who} will no longer see ${student.name}'s work in ${cls.className}.`,
      {
        title: `Remove ${who}?`,
        variant: 'danger',
        confirmLabel: 'Remove',
      }
    );
    if (!ok) return;
    setBusy(true);
    try {
      await source.removeStaff({
        rosterId: cls.rosterId,
        staffEmail: email,
        studentIds: [student.key],
      });
      reload();
    } catch (err) {
      logError('studentSupports.remove', err);
      await showAlert(`Couldn't remove ${who}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  const approve = async (student: SupportedStudent, email: string) => {
    const pendingIn = student.classes.filter((c) =>
      c.staff.some((x) => x.email === email && x.approval === 'pending')
    );
    const grantIds = requests
      .filter(
        (r) =>
          r.approval === 'pending' &&
          r.staffEmail === email &&
          r.studentSourcedId === student.key &&
          pendingIn.some((c) => c.rosterId === r.rosterId)
      )
      .map((r) => r.grantId);
    if (grantIds.length === 0) {
      setEditing(eligible.find((r) => r.id === pendingIn[0]?.rosterId) ?? null);
      return;
    }
    setBusy(true);
    try {
      await (source.requests?.respond ?? respondSupportStaffRequests)({
        grantIds,
        decision: 'approve',
      });
      reload();
    } catch (err) {
      logError('studentSupports.approve', err);
      await showAlert(`Couldn't approve ${staffName(email)}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  const copyEmail = async (student: SupportedStudent, email: string) => {
    const ok = await copyText(email, (err) =>
      logError('studentSupports.copyEmail', err)
    );
    if (!ok) return;
    const key = `${student.key}|${email}`;
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
  };

  const classes = eligible.filter((r) =>
    students.some((s) => s.classes.some((c) => c.rosterId === r.id))
  );
  const filter = classes.some((r) => r.id === classFilter) ? classFilter : ALL;
  const q = query.trim().toLowerCase();
  const shown = students.filter(
    (s) =>
      (filter === ALL || s.classes.some((c) => c.rosterId === filter)) &&
      (!q || s.name.toLowerCase().includes(q))
  );
  const countIn = (rosterId: string) =>
    students.filter((s) => s.classes.some((c) => c.rosterId === rosterId))
      .length;
  const filterName =
    filter === ALL
      ? 'All classes'
      : (classes.find((r) => r.id === filter)?.name ?? 'All classes');
  const rowClasses = (s: SupportedStudent) =>
    filter === ALL ? s.classes : s.classes.filter((c) => c.rosterId === filter);

  const accommodationsOf = (s: SupportedStudent) =>
    rowClasses(s).map((c) => {
      const pair = sets[c.classId]?.[s.key];
      const merged = (
        pair ? mergeSupportAccommodations(pair.wide, pair.cls) : {}
      ) as StudentOverride;
      return {
        cls: c,
        rows: setAccommodations(merged, pair?.cls?.startHold === true),
      };
    });

  const addStaffButton =
    filter === ALL ? (
      <Popover
        triggerLabel="Add or edit support staff"
        label="Select a class"
        triggerAnchor={tourAttr('student-supports.add-staff')}
        triggerClassName="rounded-lg"
        width={300}
        trigger={
          <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark">
            <Plus className="h-4 w-4" aria-hidden />
            Add or edit support staff
          </span>
        }
      >
        {(close) => (
          <ul className="-m-1.5 flex flex-col">
            {(classes.length > 0 ? classes : eligible).map((r, i) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setEditing(r);
                  }}
                  {...tourFieldAttr(
                    'student-supports.add-staff-class',
                    'student-supports',
                    `row-${i}`
                  )}
                  className="flex min-h-[40px] w-full items-center rounded-lg px-2.5 text-left text-sm font-medium text-slate-800 hover:bg-brand-blue-lighter/60"
                >
                  <span className="min-w-0 break-words">{r.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover>
    ) : (
      <Button
        type="button"
        onClick={() =>
          setEditing(eligible.find((r) => r.id === filter) ?? null)
        }
        {...tourAttr('student-supports.add-staff')}
        textCase="sentence"
        className="min-h-[40px]"
      >
        <Plus className="h-4 w-4" aria-hidden />
        Add or edit support staff
      </Button>
    );

  const initials = (name: string) => {
    const [last = '', first = ''] = name.split(', ');
    return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
  };

  const editStaffButton = (
    i: number,
    ci: number,
    cls: SupportedClass,
    close: () => void,
    label: string,
    className: string
  ) => (
    <button
      type="button"
      onClick={() => {
        close();
        setEditing(eligible.find((r) => r.id === cls.rosterId) ?? null);
      }}
      {...tourFieldAttr(
        'student-supports.edit-staff',
        'student-supports',
        `row-${i}-${ci}`
      )}
      className={className}
    >
      <Pencil className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  );

  const staffPanel = (
    s: SupportedStudent,
    i: number,
    list: SupportedClass[],
    close: () => void
  ) => (
    <div className="flex flex-col">
      <header className="border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-bold text-slate-900">Support staff</h3>
        <p className="break-words text-xs text-slate-500">{s.name}</p>
      </header>
      <div className="flex flex-col gap-3 px-4 py-2">
        {list.map((cls, ci) => (
          <section key={cls.rosterId}>
            {list.length > 1 && (
              <div className="flex items-center justify-between gap-3 pt-2">
                <h4 className="min-w-0 break-words text-xs font-semibold text-slate-500">
                  {cls.className}
                </h4>
                {editStaffButton(
                  i,
                  ci,
                  cls,
                  close,
                  'Add or edit',
                  'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-brand-blue-primary hover:bg-brand-blue-lighter/60'
                )}
              </div>
            )}
            <ul className="divide-y divide-slate-100">
              {cls.staff.map((x, j) => {
                const who = staffName(x.email);
                const pending = x.approval === 'pending';
                return (
                  <li key={x.email} className="flex items-center gap-3 py-2.5">
                    <span
                      aria-hidden
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold ${
                        pending
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-brand-blue-lighter text-brand-blue-dark'
                      }`}
                    >
                      {initials(who)}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="break-words text-sm font-semibold text-slate-900">
                        {who}
                      </span>
                      <span className="break-all text-xs text-slate-500">
                        {pending ? 'Waiting for you' : x.email}
                      </span>
                    </span>
                    {pending && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          close();
                          void approve(s, x.email);
                        }}
                        {...tourFieldAttr(
                          'student-supports.approve-staff',
                          'student-supports',
                          `panel-${i}-${ci}-${j}`
                        )}
                        className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-2.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                      >
                        <CircleCheck className="h-3.5 w-3.5" aria-hidden />
                        Approve
                      </button>
                    )}
                    {x.route === 'admin' ? (
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center text-slate-400"
                        title="Added by an admin. Only an admin can remove them."
                        role="img"
                        aria-label="Added by an admin"
                      >
                        <Lock className="h-4 w-4" aria-hidden />
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          close();
                          void remove(s, cls, x.email);
                        }}
                        title={`Remove ${who}`}
                        aria-label={`Remove ${who}`}
                        {...tourFieldAttr(
                          'student-supports.remove-staff',
                          'student-supports',
                          `row-${i}-${ci}-${j}`
                        )}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-brand-red-primary disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {list.length === 1 && (
        <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-3">
          {editStaffButton(
            i,
            0,
            list[0],
            close,
            'Add or edit support staff',
            'inline-flex min-h-[36px] items-center gap-2 rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2'
          )}
        </footer>
      )}
    </div>
  );

  const staffCell = (s: SupportedStudent, i: number) => {
    const list = rowClasses(s);
    const emails = [
      ...new Set(list.flatMap((c) => c.staff.map((x) => x.email))),
    ];
    const panel = (close: () => void) => staffPanel(s, i, list, close);
    return (
      <ul className="flex flex-col gap-0.5">
        {emails.map((email, j) => {
          const who = staffName(email);
          const pending = list.some((c) =>
            c.staff.some((x) => x.email === email && x.approval === 'pending')
          );
          const copied = copiedKey === `${s.key}|${email}`;
          return (
            <li key={email} className="group flex min-w-0 items-center gap-1">
              <Popover
                triggerLabel={`Support staff for ${s.name}`}
                label={`Support staff for ${s.name}`}
                triggerAnchor={
                  j === 0
                    ? tourFieldAttr(
                        'student-supports.staff-cell',
                        'student-supports',
                        `row-${i}`
                      )
                    : undefined
                }
                triggerClassName="-mx-1 min-w-0 rounded-md px-1 py-0.5 text-left text-sm text-slate-800 hover:bg-brand-blue-lighter/60"
                width={380}
                padding="none"
                shrink
                trigger={<span className="min-w-0 break-words">{who}</span>}
              >
                {panel}
              </Popover>
              {pending && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void approve(s, email)}
                  title={`Approve ${who}`}
                  aria-label={`Approve ${who}`}
                  {...tourFieldAttr(
                    'student-supports.approve-staff',
                    'student-supports',
                    `row-${i}-${j}`
                  )}
                  className="relative touch-target-expand shrink-0 rounded-md p-1 text-amber-600 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50"
                >
                  <CircleCheck className="h-4 w-4" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => void copyEmail(s, email)}
                title={copied ? 'Copied' : `Copy ${email}`}
                aria-label={`Copy email for ${who}`}
                {...tourFieldAttr(
                  'student-supports.copy-email',
                  'student-supports',
                  `row-${i}-${j}`
                )}
                className={`relative touch-target-expand shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-blue-primary focus-visible:opacity-100 touch:opacity-100 group-hover:opacity-100 ${
                  copied ? 'opacity-100 text-emerald-600' : 'opacity-0'
                }`}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  const accommodationRows = (rows: SetAccommodation[]) =>
    rows.length === 0 ? (
      <p className="py-2 text-sm text-slate-500">Same as class</p>
    ) : (
      <dl className="divide-y divide-slate-100">
        {rows.map((r) => (
          <div
            key={r.key}
            className="flex items-baseline justify-between gap-4 py-2 text-sm"
          >
            <dt className="min-w-0 text-slate-600">{r.label}</dt>
            <dd className="min-w-0 break-words text-right font-semibold text-slate-900">
              {r.value}
            </dd>
          </div>
        ))}
      </dl>
    );

  const accommodationsCell = (s: SupportedStudent, i: number) => {
    if (!approved(s))
      return (
        <p className="py-1.5 text-sm text-slate-500">Waiting for approval</p>
      );
    const byClass = accommodationsOf(s);
    const count = new Set(byClass.flatMap((b) => b.rows.map((r) => r.key)))
      .size;
    return (
      <Popover
        triggerLabel={`Accommodations for ${s.name}`}
        label={`Accommodations for ${s.name}`}
        triggerAnchor={tourFieldAttr(
          'student-supports.accommodations-cell',
          'student-supports',
          `row-${i}`
        )}
        triggerClassName={
          framed
            ? `-mx-1 rounded-md px-1 py-0.5 text-left text-sm hover:bg-brand-blue-lighter/60 ${count === 0 ? 'text-slate-500' : 'text-slate-800'}`
            : `mt-1 items-center whitespace-nowrap rounded-full lg:mt-0 px-2.5 py-0.5 text-xs font-semibold ${count === 0 ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-brand-blue-lighter text-brand-blue-dark hover:bg-brand-blue-primary hover:text-white'}`
        }
        width={360}
        padding="none"
        trigger={
          <span>
            {count === 0
              ? 'Same as class'
              : `${count} ${count === 1 ? 'accommodation' : 'accommodations'}`}
          </span>
        }
      >
        {(close) => (
          <div className="flex flex-col">
            <header className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-bold text-slate-900">
                Accommodations
              </h3>
              <p className="break-words text-xs text-slate-500">{s.name}</p>
            </header>
            <div className="flex flex-col gap-3 px-4 py-2">
              {byClass.map(({ cls, rows }) => (
                <section key={cls.rosterId}>
                  {byClass.length > 1 && (
                    <h4 className="break-words pt-2 text-xs font-semibold text-slate-500">
                      {cls.className}
                    </h4>
                  )}
                  {accommodationRows(rows)}
                </section>
              ))}
            </div>
            <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-3">
              <Button
                type="button"
                onClick={() => {
                  close();
                  setDialog({
                    kind: 'accommodations',
                    student: s,
                    classId: byClass[0]?.cls.classId,
                  });
                }}
                {...tourFieldAttr(
                  'student-supports.accommodations-edit',
                  'student-supports',
                  `row-${i}`
                )}
                textCase="sentence"
                className="min-h-[36px]"
              >
                <Pencil className="h-4 w-4" aria-hidden />
                Edit
              </Button>
            </footer>
          </div>
        )}
      </Popover>
    );
  };

  const notesCell = (s: SupportedStudent, i: number) => {
    if (!approved(s))
      return (
        <p className="py-1.5 text-sm text-slate-500">Waiting for approval</p>
      );
    const entry = latest[s.key];
    const fresh = entry?.unread ?? unread[s.key] ?? 0;
    return (
      <button
        type="button"
        onClick={() => setDialog({ kind: 'notes', student: s })}
        {...tourFieldAttr(
          'student-supports.notes-cell',
          'student-supports',
          `row-${i}`
        )}
        className={CELL_BUTTON}
      >
        {entry ? (
          <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-700">
                {entry.latest.writerName}
              </span>
              <span>
                {MONTH_DAY_FORMAT.format(
                  entry.latest.editedAt ?? entry.latest.at
                )}
              </span>
              {fresh > 0 && (
                <span className="rounded-full bg-brand-blue-primary px-2 py-0.5 text-xs font-bold text-white">
                  {fresh} new
                </span>
              )}
            </span>
            <span className="line-clamp-2 break-words text-sm text-slate-800">
              {entry.latest.text ?? 'This note is no longer available'}
            </span>
          </span>
        ) : (
          <span className="text-sm font-semibold text-brand-blue-primary">
            Write a note
          </span>
        )}
      </button>
    );
  };

  const offMessage = (
    <CaseloadMessage title="Student supports is not available" />
  );
  const errorMessage = (
    <CaseloadMessage
      title="Student supports didn't load."
      action={{
        label: 'Try again',
        onClick: retry,
        anchor: tourAttr('student-supports.retry'),
      }}
    />
  );
  const emptyMessage = (
    <CaseloadMessage
      title="No students with support staff yet"
      body="Add support staff from a class in My Classes."
    />
  );
  const classRail = (
    <PageNavRail label="Classes">
      <PageNavButton
        label="All classes"
        icon={UsersRound}
        selected={filter === ALL}
        onClick={() => setClassFilter(ALL)}
        count={students.length}
        anchor={tourFieldAttr(
          'student-supports.class-filter',
          'student-supports',
          'all'
        )}
      />
      <PageNavSeparator />
      {classes.map((r, i) => (
        <PageNavButton
          key={r.id}
          label={r.name}
          icon={GraduationCap}
          selected={filter === r.id}
          onClick={() => setClassFilter(r.id)}
          count={countIn(r.id)}
          anchor={tourFieldAttr(
            'student-supports.class-filter',
            'student-supports',
            `row-${i}`
          )}
        />
      ))}
    </PageNavRail>
  );
  const searchField = (
    <SearchField
      value={query}
      onChange={setQuery}
      placeholder="Search students"
      anchor={tourAttr('student-supports.search')}
      size="md"
    />
  );
  const studentTable = (
    <>
      <div role="table" aria-label={filterName} className="w-full">
        <div
          role="row"
          className={`hidden border-b border-slate-300 pb-2 text-xs font-bold text-slate-600 ${COLUMNS}`}
        >
          <span role="columnheader">Student</span>
          <span role="columnheader">Support staff</span>
          <span role="columnheader">Accommodations</span>
          {notesOn && <span role="columnheader">Notes</span>}
          {!notesOn && <span aria-hidden />}
          <span role="columnheader">Activity log</span>
        </div>
        {shown.length === 0 && (
          <p className="py-4 text-sm text-slate-500">No students match.</p>
        )}
        {shown.map((s, i) => (
          <div
            key={s.key}
            role="row"
            {...tourFieldAttr(
              'student-supports.student-row',
              'student-supports',
              `row-${i}`
            )}
            className={`flex flex-col gap-3 border-b border-slate-200 py-3 lg:items-center ${COLUMNS}`}
          >
            <div role="cell" className="min-w-0 py-1.5">
              <p className="break-words text-sm font-semibold text-slate-900">
                {s.name}
              </p>
              {filter === ALL && (
                <p className="break-words text-xs text-slate-500">
                  {s.classes.map((c) => c.className).join(' · ')}
                </p>
              )}
            </div>
            <div role="cell" className="min-w-0">
              <StackLabel>Support staff</StackLabel>
              {staffCell(s, i)}
            </div>
            <div role="cell" className="min-w-0">
              <StackLabel>Accommodations</StackLabel>
              {accommodationsCell(s, i)}
            </div>
            {notesOn ? (
              <div role="cell" className="min-w-0">
                <StackLabel>Notes</StackLabel>
                {notesCell(s, i)}
              </div>
            ) : (
              <span aria-hidden className="hidden lg:block" />
            )}
            <div role="cell" className="min-w-0">
              <StackLabel>Activity log</StackLabel>
              <button
                type="button"
                onClick={() => setDialog({ kind: 'log', student: s })}
                {...tourFieldAttr(
                  'student-supports.log-cell',
                  'student-supports',
                  `row-${i}`
                )}
                className={`${LINK} py-1.5`}
              >
                View log
              </button>
            </div>
          </div>
        ))}
      </div>
      {busy && <Spinner size="sm" tone="muted" label="Saving" />}
    </>
  );

  let body: React.ReactNode;
  if (!enabled) {
    body = offMessage;
  } else if (state.status === 'loading') {
    body = <PageSkeleton rail />;
  } else if (state.status === 'error') {
    body = errorMessage;
  } else if (students.length === 0) {
    body = emptyMessage;
  } else {
    body = (
      <>
        {classRail}
        <main className="min-w-0 flex-1 overflow-y-auto pb-24">
          <div className="flex w-full flex-col gap-4 px-4 py-5 md:px-8">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="hidden min-w-0 break-words text-xl font-bold text-slate-900 md:block">
                {filterName}
              </h2>
              <div className="ml-auto flex flex-wrap items-center gap-3">
                <div className="w-56">{searchField}</div>
                {addStaffButton}
              </div>
            </div>
            {studentTable}
          </div>
        </main>
      </>
    );
  }

  const classNamesOf = (s: SupportedStudent) =>
    Object.fromEntries(s.classes.map((c) => [c.classId, c.className]));
  const studentDialog = (
    s: SupportedStudent,
    eyebrow: string,
    closeAnchor: ReturnType<typeof tourAttr>,
    content: React.ReactNode
  ) => (
    <Modal
      isOpen
      onClose={() => setDialog(null)}
      customHeader={
        <ModalHeader
          eyebrow={eyebrow}
          title={s.name}
          subtitle={s.classes.map((c) => c.className).join(' · ')}
          onClose={() => setDialog(null)}
          closeAttrs={closeAnchor}
        />
      }
      maxWidth="max-w-3xl"
      className="h-[min(90dvh,52rem)] bg-white rounded-2xl shadow-2xl overflow-hidden"
      contentClassName="min-h-0 flex-1 overflow-y-auto px-6 py-5 pb-10"
      ariaLabel={`${eyebrow} for ${s.name}`}
      zIndex="z-modal-nested"
    >
      {content}
    </Modal>
  );

  const loading = enabled && state.status === 'loading';
  const message = !enabled
    ? offMessage
    : state.status === 'error'
      ? errorMessage
      : !loading && students.length === 0
        ? emptyMessage
        : null;
  const framedPage = (
    <PageFrame
      title="Student supports"
      icon={HeartHandshake}
      onBack={onClose}
      backAnchor={tourAttr('student-supports.close')}
      rail={message ? undefined : loading ? <PageSkeletonRail /> : classRail}
    >
      {message ?? (
        <>
          <PageTitleRow
            title={filterName}
            actions={
              <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
                <div className="w-full sm:w-56">{searchField}</div>
                {addStaffButton}
              </div>
            }
          />
          {loading ? (
            <PageSkeleton toolbar={false} padded={false} />
          ) : (
            studentTable
          )}
        </>
      )}
    </PageFrame>
  );

  return (
    <>
      {framed ? (
        framedPage
      ) : (
        <FullPageDialog
          className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
          aria-labelledby="support-page-title"
        >
          <SupportPageHeader
            title="Student supports"
            icon={HeartHandshake}
            onBack={onClose}
            anchor={tourAttr('student-supports.close')}
          />
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">{body}</div>
        </FullPageDialog>
      )}
      {dialog?.kind === 'notes' &&
        studentDialog(
          dialog.student,
          'Notes',
          tourAttr('student-supports.notes-close'),
          <NotesTab
            studentSourcedId={dialog.student.key}
            anchors={NOTE_ANCHORS}
            source={source.notes}
            onChange={() => setNotesVersion((n) => n + 1)}
          />
        )}
      {dialog?.kind === 'log' &&
        studentDialog(
          dialog.student,
          'Activity log',
          tourAttr('student-supports.log-close'),
          <ActivityLog
            studentSourcedId={dialog.student.key}
            studentName={dialog.student.name}
            classNames={classNamesOf(dialog.student)}
            load={source.loadLog}
            retryAnchor={tourAttr('student-supports.retry')}
          />
        )}
      {dialog?.kind === 'accommodations' && (
        <AccommodationsDialog
          studentSourcedId={dialog.student.key}
          studentName={dialog.student.name}
          classNames={classNamesOf(dialog.student)}
          initialScope={dialog.classId}
          readAloudAvailable={canAccessFeature('quiz-read-aloud')}
          speechToTextAvailable={canAccessFeature(SPEECH_TO_TEXT_FEATURE)}
          accommodations={source.accommodations}
          onClose={() => setDialog(null)}
          onSaved={() => setSetsVersion((n) => n + 1)}
        />
      )}
      {editing && (
        <SupportStaffModal
          roster={editing}
          onClose={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
};
