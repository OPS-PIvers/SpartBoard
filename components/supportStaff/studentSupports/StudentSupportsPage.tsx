import React, { useEffect, useMemo, useState } from 'react';
import { HeartHandshake, Loader2, Lock, Plus } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { SupportStaffModal } from '@/components/classes/SupportStaffModal';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { ActivityLog } from '@/components/supportStaff/caseload/ActivityLog';
import {
  NotesTab,
  type NotesAnchors,
} from '@/components/supportStaff/notes/NotesTab';
import {
  useSupportNotesEnabled,
  useSupportNotesUnread,
} from '@/hooks/supportStaff/useSupportNotes';
import { CaseloadMessage } from '@/components/supportStaff/caseload/CaseloadMessage';
import {
  SupportPageShell,
  type SupportPageAnchors,
  type SupportTab,
} from '@/components/supportStaff/caseload/SupportPageShell';
import type { ClassRoster } from '@/types';
import { logError } from '@/utils/logError';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import type { SupportStaffListEntry } from '@/utils/supportStaff/contract';
import {
  buildSupportedStudents,
  supportableRosters,
  type StudentSupportsSource,
  type SupportedClass,
  type SupportedStudent,
} from '@/utils/supportStaff/studentSupports';

type Tab = 'staff' | 'accommodations' | 'notes' | 'log';

const TABS: SupportTab<Tab>[] = [
  { id: 'staff', label: 'Support staff' },
  { id: 'accommodations', label: 'Accommodations' },
  { id: 'notes', label: 'Notes' },
  { id: 'log', label: 'Activity log' },
];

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
};

const ANCHORS: SupportPageAnchors = {
  close: tourAttr('student-supports.close'),
  retry: tourAttr('student-supports.retry'),
  search: tourAttr('student-supports.search'),
  student: (i) =>
    tourFieldAttr(
      'student-supports.student-row',
      'student-supports',
      `row-${i}`
    ),
  tab: (id) => tourFieldAttr('student-supports.tab', 'student-supports', id),
};

type StaffState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; byRoster: Map<string, SupportStaffListEntry[]> };

const StaffTab: React.FC<{
  student: SupportedStudent;
  staffName: (email: string) => string;
  busy: boolean;
  onAdd: (cls: SupportedClass) => void;
  onRemove: (cls: SupportedClass, email: string) => void;
}> = ({ student, staffName, busy, onAdd, onRemove }) => (
  <div className="flex max-w-3xl flex-col gap-8">
    {student.classes.map((cls, i) => (
      <section key={cls.rosterId} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 className="min-w-0 break-words text-base font-bold text-slate-900">
            {cls.className}
          </h3>
          <button
            type="button"
            onClick={() => onAdd(cls)}
            {...tourFieldAttr(
              'student-supports.edit-staff',
              'student-supports',
              `row-${i}`
            )}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add or edit support staff
          </button>
        </div>
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {cls.staff.map((s, j) => {
            const name = staffName(s.email);
            return (
              <li
                key={s.email}
                className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-medium text-slate-900">
                    {name}
                  </span>
                  {name !== s.email && (
                    <span className="block break-all text-xs text-slate-500">
                      {s.email}
                    </span>
                  )}
                </span>
                {s.approval === 'pending' && (
                  <span className="shrink-0 text-xs font-semibold text-amber-700">
                    Waiting for you
                  </span>
                )}
                {s.route === 'admin' ? (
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
                    onClick={() => onRemove(cls, s.email)}
                    {...tourFieldAttr(
                      'student-supports.remove-staff',
                      'student-supports',
                      `row-${i}-${j}`
                    )}
                    className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-bold text-brand-red-primary hover:bg-red-50 disabled:opacity-50"
                  >
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    ))}
  </div>
);

/** Full page for classroom teachers: their students who have Support staff, with the shared accommodations and activity log (CASELOAD_REDESIGN.md C18 to C21). */
export const StudentSupportsPage: React.FC<{
  source: StudentSupportsSource;
  rosters: ClassRoster[];
  enabled: boolean;
  onClose: () => void;
}> = ({ source, rosters, enabled, onClose }) => {
  const { canAccessFeature, orgId } = useAuth();
  const { showConfirm, showAlert } = useDialog();
  const { staff: directory, load: loadDirectory } = useStaffDirectory(orgId);
  const eligible = useMemo(() => supportableRosters(rosters), [rosters]);
  const rosterIds = eligible.map((r) => r.id).join('\u0000');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<StaffState>({ status: 'loading' });
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedTab, setTab] = useState<Tab>('staff');
  // Support notes ride their own flag (C24); without it the tab is not offered.
  const notesOn = useSupportNotesEnabled() && enabled;
  const tabs = useMemo(
    () => (notesOn ? TABS : TABS.filter((t) => t.id !== 'notes')),
    [notesOn]
  );
  const tab = pickedTab === 'notes' && !notesOn ? 'staff' : pickedTab;
  const unread = useSupportNotesUnread(notesOn, source.notesUnread).supports;
  const [editing, setEditing] = useState<ClassRoster | null>(null);
  const [busy, setBusy] = useState(false);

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
  const student = students.find((s) => s.key === picked) ?? students[0];
  const classNames = useMemo(
    () =>
      Object.fromEntries(
        (student?.classes ?? []).map((c) => [c.classId, c.className])
      ),
    [student]
  );
  const staffName = (email: string) => {
    const name = directory.find((d) => d.email === email)?.name ?? '';
    return name.length > 0 ? name : email;
  };
  const reload = () => setAttempt((n) => n + 1);
  const retry = () => {
    setState({ status: 'loading' });
    reload();
  };

  const remove = async (cls: SupportedClass, email: string) => {
    if (!student) return;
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

  let panel: React.ReactNode = null;
  if (student && tab === 'staff') {
    panel = (
      <StaffTab
        student={student}
        staffName={staffName}
        busy={busy}
        onAdd={(cls) =>
          setEditing(eligible.find((r) => r.id === cls.rosterId) ?? null)
        }
        onRemove={(cls, email) => void remove(cls, email)}
      />
    );
  } else if (student && tab === 'accommodations') {
    const approved = student.classes.some((c) =>
      c.staff.some((s) => s.approval === 'approved')
    );
    panel = approved ? (
      <div className="max-w-3xl">
        <SharedAccommodationsEditor
          key={`${student.key}\u0000${attempt}`}
          studentSourcedId={student.key}
          studentName={student.name}
          title="Accommodations"
          classNames={classNames}
          classOnly
          readAloudAvailable={canAccessFeature('quiz-read-aloud')}
          speechToTextAvailable={canAccessFeature(SPEECH_TO_TEXT_FEATURE)}
          load={source.accommodations.load}
          save={source.accommodations.save}
          setStartHold={source.accommodations.setStartHold}
        />
      </div>
    ) : (
      <CaseloadMessage
        title="No approved support staff yet"
        body="Approve the support staff to share accommodations."
      />
    );
  } else if (student && tab === 'notes') {
    // A note needs an approved Support staff member to read it.
    panel = student.classes.some((c) =>
      c.staff.some((x) => x.approval === 'approved')
    ) ? (
      <NotesTab
        key={student.key}
        studentSourcedId={student.key}
        anchors={NOTE_ANCHORS}
        source={source.notes}
      />
    ) : (
      <CaseloadMessage
        title="No approved support staff yet"
        body="Approve the support staff to write notes."
      />
    );
  } else if (student) {
    panel = (
      <div className="max-w-3xl">
        <ActivityLog
          key={attempt}
          studentSourcedId={student.key}
          studentName={student.name}
          classNames={classNames}
          load={source.loadLog}
          retryAnchor={tourAttr('student-supports.retry')}
        />
      </div>
    );
  }

  return (
    <>
      <SupportPageShell
        title="Student supports"
        icon={HeartHandshake}
        status={!enabled ? 'off' : state.status}
        onRetry={retry}
        onClose={onClose}
        messages={{
          off: 'Student supports is not available',
          error: "Student supports didn't load.",
          empty: {
            title: 'No students with support staff yet',
            body: 'Add support staff from a class in My Classes.',
          },
        }}
        students={students.map((s) => ({
          id: s.key,
          name: s.name,
          hasNew:
            (unread[s.key] ?? 0) > 0 ||
            s.classes.some((c) =>
              c.staff.some((x) => x.approval === 'pending')
            ),
        }))}
        selectedId={student?.key ?? null}
        onSelect={setPicked}
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        subhead={
          student && (
            <p className="min-w-0 break-words text-sm text-slate-500">
              {student.classes.map((c) => c.className).join(' · ')}
            </p>
          )
        }
        anchors={ANCHORS}
      >
        {panel}
        {busy && (
          <Loader2
            className="mt-3 h-4 w-4 animate-spin text-slate-400"
            aria-label="Saving"
          />
        )}
      </SupportPageShell>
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
