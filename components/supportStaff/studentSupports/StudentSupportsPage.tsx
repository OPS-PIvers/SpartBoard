import React, { useEffect, useMemo, useState } from 'react';
import { HeartHandshake, Loader2, Lock, Plus } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { BadgePopover } from '@/components/common/BadgePopover';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { SearchField } from '@/components/common/SearchField';
import { SupportStaffModal } from '@/components/classes/SupportStaffModal';
import { ActivityLog } from '@/components/supportStaff/caseload/ActivityLog';
import { CaseloadMessage } from '@/components/supportStaff/caseload/CaseloadMessage';
import { PageSelect } from '@/components/supportStaff/caseload/PageSelect';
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
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import {
  mergeSupportAccommodations,
  staffLastFirst,
  type SupportNotesLatest,
  type SupportStaffListEntry,
} from '@/utils/supportStaff/contract';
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
import {
  AccommodationsDialog,
  type AccommodationsLayout,
} from './AccommodationsDialog';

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

const WHEN = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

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

/** A cell's label, shown only where the row stacks on narrow screens. */
const StackLabel: React.FC<{ children: string }> = ({ children }) => (
  <span className="mb-0.5 block text-xs font-semibold text-slate-500 lg:hidden">
    {children}
  </span>
);

/** Full page for classroom teachers: a table of their students who have Support staff, filtered by class (CASELOAD_REDESIGN.md C18 to C21). */
export const StudentSupportsPage: React.FC<{
  source: StudentSupportsSource;
  rosters: ClassRoster[];
  enabled: boolean;
  onClose: () => void;
  /** Step by step (default) or every setting on one page; the harness shows both. */
  accommodationsLayout?: AccommodationsLayout;
}> = ({
  source,
  rosters,
  enabled,
  onClose,
  accommodationsLayout = 'stepper',
}) => {
  const { canAccessFeature, orgId } = useAuth();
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
  // Support notes ride their own flag (C24); without it the column is not offered.
  const notesOn = useSupportNotesEnabled() && enabled;
  const unread = useSupportNotesUnread(notesOn, source.notesUnread).supports;

  useEffect(() => loadDirectory(), [loadDirectory]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const ids = rosterIds ? rosterIds.split('\u0000') : [];
    // One Class the server refuses must not hide the others.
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

  /** Each of the student's shown Classes with the accommodations set there. */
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
      <BadgePopover
        triggerLabel="Add or edit support staff"
        dialogLabel="Select a class"
        triggerAttrs={tourAttr('student-supports.add-staff')}
        triggerClassName="rounded-lg"
        panelWidth={300}
        panel={(close) => (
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
      >
        <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark">
          <Plus className="h-4 w-4" aria-hidden />
          Add or edit support staff
        </span>
      </BadgePopover>
    ) : (
      <button
        type="button"
        onClick={() =>
          setEditing(eligible.find((r) => r.id === filter) ?? null)
        }
        {...tourAttr('student-supports.add-staff')}
        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 text-sm font-semibold text-white hover:bg-brand-blue-dark"
      >
        <Plus className="h-4 w-4" aria-hidden />
        Add or edit support staff
      </button>
    );

  const staffCell = (s: SupportedStudent, i: number) => {
    const list = rowClasses(s);
    const names = [
      ...new Map(
        list.flatMap((c) => c.staff).map((x) => [x.email, x])
      ).values(),
    ];
    return (
      <BadgePopover
        triggerLabel={`Support staff for ${s.name}`}
        dialogLabel={`Support staff for ${s.name}`}
        triggerAttrs={tourFieldAttr(
          'student-supports.staff-cell',
          'student-supports',
          `row-${i}`
        )}
        triggerClassName={`${CELL_BUTTON} rounded-lg`}
        panelWidth={380}
        panel={(close) => (
          <div className="flex flex-col gap-4">
            {list.map((cls, ci) => (
              <section key={cls.rosterId} className="flex flex-col gap-1">
                <h3 className="break-words text-sm font-bold text-slate-900">
                  {cls.className}
                </h3>
                <ul className="divide-y divide-slate-100 border-y border-slate-100">
                  {cls.staff.map((x, j) => (
                    <li
                      key={x.email}
                      className="flex min-h-[40px] flex-wrap items-center gap-x-3 gap-y-1 py-2"
                    >
                      <span className="min-w-0 flex-1 break-words text-sm text-slate-900">
                        {staffName(x.email)}
                      </span>
                      {x.approval === 'pending' && (
                        <span className="shrink-0 text-xs font-semibold text-amber-700">
                          Waiting for you
                        </span>
                      )}
                      {x.route === 'admin' ? (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500"
                          title="Only an admin can remove staff an admin added."
                        >
                          <Lock className="h-3.5 w-3.5" aria-hidden />
                          Added by an admin
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            close();
                            void remove(s, cls, x.email);
                          }}
                          {...tourFieldAttr(
                            'student-supports.remove-staff',
                            'student-supports',
                            `row-${i}-${ci}-${j}`
                          )}
                          className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-brand-red-primary hover:bg-red-50 disabled:opacity-50"
                        >
                          Remove
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setEditing(
                      eligible.find((r) => r.id === cls.rosterId) ?? null
                    );
                  }}
                  {...tourFieldAttr(
                    'student-supports.edit-staff',
                    'student-supports',
                    `row-${i}-${ci}`
                  )}
                  className={`${LINK} self-start`}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Add or edit support staff
                </button>
              </section>
            ))}
          </div>
        )}
      >
        <span className="flex flex-col">
          {names.map((x) => (
            <span key={x.email} className="break-words text-sm text-slate-800">
              {staffName(x.email)}
              {x.approval === 'pending' && (
                <span className="ml-1.5 text-xs font-semibold text-amber-700">
                  Waiting for you
                </span>
              )}
            </span>
          ))}
        </span>
      </BadgePopover>
    );
  };

  const accommodationRows = (rows: SetAccommodation[]) =>
    rows.length === 0 ? (
      <p className="py-1.5 text-sm text-slate-500">Same as class</p>
    ) : (
      <ul className="divide-y divide-slate-100 border-y border-slate-100">
        {rows.map((r) => (
          <li
            key={r.key}
            className="flex items-baseline justify-between gap-4 py-1.5 text-sm"
          >
            <span className="min-w-0 text-slate-600">{r.label}</span>
            <span className="min-w-0 break-words text-right font-semibold text-slate-900">
              {r.value}
            </span>
          </li>
        ))}
      </ul>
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
      <BadgePopover
        triggerLabel={`Accommodations for ${s.name}`}
        dialogLabel={`Accommodations for ${s.name}`}
        triggerAttrs={tourFieldAttr(
          'student-supports.accommodations-cell',
          'student-supports',
          `row-${i}`
        )}
        triggerClassName={`${CELL_BUTTON} rounded-lg`}
        panelWidth={360}
        panel={(close) => (
          <div className="flex flex-col gap-3">
            {byClass.map(({ cls, rows }) => (
              <section key={cls.rosterId} className="flex flex-col gap-1">
                {byClass.length > 1 && (
                  <h3 className="break-words text-sm font-bold text-slate-900">
                    {cls.className}
                  </h3>
                )}
                {accommodationRows(rows)}
              </section>
            ))}
            <button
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
              className="inline-flex min-h-[40px] items-center justify-center self-center rounded-lg bg-brand-blue-primary px-5 text-sm font-semibold text-white hover:bg-brand-blue-dark"
            >
              Edit
            </button>
          </div>
        )}
      >
        <span className="text-sm text-slate-800">
          {count === 0
            ? 'Same as class'
            : `${count} ${count === 1 ? 'accommodation' : 'accommodations'}`}
        </span>
      </BadgePopover>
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
                {WHEN.format(entry.latest.editedAt ?? entry.latest.at)}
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

  let body: React.ReactNode;
  if (!enabled) {
    body = <CaseloadMessage title="Student supports is not available" />;
  } else if (state.status === 'loading') {
    body = (
      <div className="flex flex-1 justify-center py-16">
        <Loader2
          className="h-6 w-6 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
      </div>
    );
  } else if (state.status === 'error') {
    body = (
      <CaseloadMessage
        title="Student supports didn't load."
        action={{
          label: 'Try again',
          onClick: retry,
          anchor: tourAttr('student-supports.retry'),
        }}
      />
    );
  } else if (students.length === 0) {
    body = (
      <CaseloadMessage
        title="No students with support staff yet"
        body="Add support staff from a class in My Classes."
      />
    );
  } else {
    body = (
      <>
        <nav
          aria-label="Classes"
          className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white pb-24 md:flex"
        >
          <ul className="divide-y divide-slate-100">
            {[
              { id: ALL, name: 'All classes', count: students.length },
              ...classes.map((r) => ({
                id: r.id,
                name: r.name,
                count: countIn(r.id),
              })),
            ].map((c, i) => {
              const current = c.id === filter;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setClassFilter(c.id)}
                    aria-current={current ? 'true' : undefined}
                    {...tourFieldAttr(
                      'student-supports.class-filter',
                      'student-supports',
                      i === 0 ? 'all' : `row-${i - 1}`
                    )}
                    className={`flex min-h-[44px] w-full items-center gap-2 px-4 py-2.5 text-left text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary ${
                      current
                        ? 'bg-brand-blue-primary font-semibold text-white'
                        : 'font-medium text-slate-800 hover:bg-brand-blue-lighter/50'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words">{c.name}</span>
                    <span
                      className={`shrink-0 text-xs ${current ? 'text-white/80' : 'text-slate-500'}`}
                    >
                      {c.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 overflow-y-auto pb-24">
          <div className="flex w-full flex-col gap-4 px-4 py-5 md:px-8">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="hidden min-w-0 break-words text-xl font-bold text-slate-900 md:block">
                {filterName}
              </h2>
              <div className="md:hidden">
                <PageSelect
                  label="Class"
                  anchor={tourAttr('student-supports.class-select')}
                  value={filter}
                  onChange={setClassFilter}
                  maxWidthClass="max-w-[14rem]"
                >
                  <option value={ALL}>All classes</option>
                  {classes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </PageSelect>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-3">
                <div className="w-56">
                  <SearchField
                    value={query}
                    onChange={setQuery}
                    placeholder="Search students"
                    anchor={tourAttr('student-supports.search')}
                    size="md"
                  />
                </div>
                {addStaffButton}
              </div>
            </div>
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
                <p className="py-4 text-sm text-slate-500">
                  No students match.
                </p>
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
                  className={`flex flex-col gap-3 border-b border-slate-200 py-3 lg:items-start ${COLUMNS}`}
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
            {busy && (
              <Loader2
                className="h-4 w-4 animate-spin text-slate-400"
                aria-label="Saving"
              />
            )}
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

  return (
    <>
      <div
        className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-page-title"
      >
        <SupportPageHeader
          title="Student supports"
          icon={HeartHandshake}
          onBack={onClose}
          anchor={tourAttr('student-supports.close')}
        />
        <div className="flex min-h-0 flex-1">{body}</div>
      </div>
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
          layout={accommodationsLayout}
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
