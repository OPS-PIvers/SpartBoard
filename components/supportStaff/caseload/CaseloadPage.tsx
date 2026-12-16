import React, { useMemo, useState } from 'react';
import { CirclePlay, Hand, Pause, UsersRound } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { useCaseload, useCaseloadNow } from '@/hooks/supportStaff/useCaseload';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import { setStartHold } from '@/utils/supportStaff/sharedAccommodations';
import {
  caseloadStudentName,
  foldCaseloadStudents,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import {
  CASELOAD_STATUS_LABEL,
  caseloadRailStatus,
  caseloadTopRow,
  type CaseloadRailStatus,
} from '@/utils/supportStaff/caseloadStatus';
import {
  useSupportNotesEnabled,
  useSupportNotesUnread,
} from '@/hooks/supportStaff/useSupportNotes';
import {
  NotesTab,
  type NotesAnchors,
} from '@/components/supportStaff/notes/NotesTab';
import { ActivityLog } from './ActivityLog';
import { CoursesTab } from './CoursesTab';
import { StudentWorkTab } from './StudentWorkTab';
import { CaseloadOverview } from './CaseloadOverview';
import {
  SupportPageShell,
  type SupportPageAnchors,
  type SupportRailStudent,
  type SupportTab,
} from './SupportPageShell';

type Tab = 'work' | 'assignments' | 'accommodations' | 'notes' | 'log';

const TABS: SupportTab<Tab>[] = [
  { id: 'work', label: 'Assignments' },
  { id: 'assignments', label: 'Courses' },
  { id: 'accommodations', label: 'Accommodations' },
  { id: 'notes', label: 'Notes' },
  { id: 'log', label: 'Activity log' },
];

const NOTE_ANCHORS: NotesAnchors = {
  retry: tourAttr('caseload.retry'),
  connect: tourAttr('caseload.note-connect'),
  text: tourAttr('caseload.note-text'),
  readers: tourAttr('caseload.note-readers'),
  reader: (i) => tourFieldAttr('caseload.note-reader', 'caseload', `row-${i}`),
  save: tourAttr('caseload.note-save'),
  reply: (i) => tourFieldAttr('caseload.note-reply', 'caseload', `row-${i}`),
  replyText: tourAttr('caseload.note-reply-text'),
  replySave: tourAttr('caseload.note-reply-save'),
  replyCancel: tourAttr('caseload.note-reply-cancel'),
  thread: (i) => tourFieldAttr('caseload.note-thread', 'caseload', `row-${i}`),
  edit: (k) => tourFieldAttr('caseload.note-edit', 'caseload', k),
  remove: (k) => tourFieldAttr('caseload.note-delete', 'caseload', k),
  editText: tourAttr('caseload.note-edit-text'),
  editSave: tourAttr('caseload.note-edit-save'),
  editCancel: tourAttr('caseload.note-edit-cancel'),
};

const ANCHORS: SupportPageAnchors = {
  close: tourAttr('caseload.close'),
  retry: tourAttr('caseload.retry'),
  search: tourAttr('caseload.search'),
  student: (i) => tourFieldAttr('caseload.student-row', 'caseload', `row-${i}`),
  tab: (id) => tourFieldAttr('caseload.tab', 'caseload', id),
};

const RAIL_STATUS: Record<
  CaseloadRailStatus,
  Omit<NonNullable<SupportRailStudent['status']>, 'label'>
> = {
  hand: { tone: 'alert', icon: Hand },
  waiting: { tone: 'alert', icon: CirclePlay },
  working: { tone: 'live' },
  paused: { tone: 'quiet', icon: Pause },
};

/** Full page for Support staff: a rail of their students, and each student's work, accommodations and activity log (CASELOAD_REDESIGN.md C1 to C6). */
export const CaseloadPage: React.FC<{
  source: CaseloadSource;
  enabled: boolean;
  onClose: () => void;
  /** Fixed clock for fixtures; defaults to the time the page opened. */
  now?: number;
}> = ({ source, enabled, onClose, now: fixedNow }) => {
  const { canAccessFeature } = useAuth();
  const { state, reload } = useCaseload(source, enabled);
  // One open-work poll feeds All students and the rail's status on every tab.
  const live = useCaseloadNow(source, enabled && state.status === 'ready');
  const [openedAt] = useState(() => Date.now());
  const now = fixedNow ?? openedAt;
  // Status words follow the clock: Working turns Idle once activity stops.
  const statusNow = useMinuteClock();
  // No student picked shows All students.
  const [picked, setPicked] = useState<string | null>(null);
  const [openWork, setOpenWork] = useState<string | null>(null);
  const [pickedTab, setTab] = useState<Tab>('work');
  // Support notes ride their own flag (C24); without it the tab is not offered.
  const notesOn = useSupportNotesEnabled() && enabled;
  const tabs = useMemo(
    () => (notesOn ? TABS : TABS.filter((t) => t.id !== 'notes')),
    [notesOn]
  );
  const tab = pickedTab === 'notes' && !notesOn ? 'work' : pickedTab;
  const unread = useSupportNotesUnread(notesOn, source.notesUnread).caseload;

  const students = useMemo(
    () => (state.status === 'ready' ? foldCaseloadStudents(state.data) : []),
    [state]
  );
  const student = students.find((s) => s.sourcedId === picked);
  const classNames = useMemo(
    () =>
      Object.fromEntries(
        (student?.classes ?? []).map((c) => [c.classlinkClassId, c.className])
      ),
    [student]
  );

  let panel: React.ReactNode = null;
  if (student && tab === 'work') {
    panel = (
      <StudentWorkTab
        key={student.sourcedId}
        source={source}
        student={student}
        now={live}
        clock={statusNow}
        opened={openWork}
        onOpen={setOpenWork}
      />
    );
  } else if (student && tab === 'assignments') {
    panel = (
      <CoursesTab
        key={student.sourcedId}
        source={source}
        student={student}
        now={now}
      />
    );
  } else if (student && tab === 'accommodations') {
    panel = (
      <div className="max-w-3xl">
        <SharedAccommodationsEditor
          key={student.sourcedId}
          studentSourcedId={student.sourcedId}
          studentName={caseloadStudentName(student)}
          title="Accommodations"
          classNames={classNames}
          readAloudAvailable={canAccessFeature('quiz-read-aloud')}
          speechToTextAvailable={canAccessFeature(SPEECH_TO_TEXT_FEATURE)}
          load={source.accommodations?.load}
          save={source.accommodations?.save}
          setStartHold={
            source.run
              ? (source.accommodations?.setStartHold ?? setStartHold)
              : undefined
          }
        />
      </div>
    );
  } else if (student && tab === 'notes') {
    panel = (
      <NotesTab
        key={student.sourcedId}
        studentSourcedId={student.sourcedId}
        anchors={NOTE_ANCHORS}
        source={source.notes}
      />
    );
  } else if (student) {
    panel = (
      <div className="max-w-3xl">
        <ActivityLog
          studentSourcedId={student.sourcedId}
          studentName={caseloadStudentName(student)}
          classNames={classNames}
          load={source.loadLog}
          retryAnchor={tourAttr('caseload.retry')}
        />
      </div>
    );
  }

  const subhead =
    student && tab !== 'assignments' ? (
      <p className="min-w-0 break-words text-sm text-slate-500">
        {student.classes.map((c) => c.className).join(' · ')}
      </p>
    ) : null;

  return (
    <SupportPageShell
      title="Caseload"
      icon={UsersRound}
      status={!enabled ? 'off' : state.status}
      onRetry={reload}
      onClose={onClose}
      messages={{
        off: 'Caseload is not available',
        error: "Caseload didn't load.",
        empty: {
          title: 'No students yet',
          body: 'A teacher adds you to students in their class.',
        },
      }}
      students={students.map((s): SupportRailStudent => {
        const kind = caseloadRailStatus(
          live.state.status === 'ready'
            ? caseloadTopRow(live.state.data.rows, s.sourcedId, statusNow)
            : undefined,
          statusNow
        );
        return {
          id: s.sourcedId,
          name: caseloadStudentName(s),
          hasNew: s.hasNew || (unread[s.sourcedId] ?? 0) > 0,
          ...(kind && {
            status: {
              ...RAIL_STATUS[kind],
              label: CASELOAD_STATUS_LABEL[kind],
            },
          }),
        };
      })}
      selectedId={student?.sourcedId ?? null}
      onSelect={(id) => {
        setPicked(id);
        setOpenWork(null);
        setTab('work');
      }}
      tabs={tabs}
      tab={tab}
      onTab={setTab}
      subhead={subhead}
      fillPanel={!!student && tab === 'assignments'}
      anchors={ANCHORS}
      home={{
        label: 'All students',
        anchor: tourAttr('caseload.overview'),
        selected: !student,
        onSelect: () => setPicked(null),
        content: (
          <CaseloadOverview
            source={source}
            students={students}
            onOpenStudent={(sid) => {
              setPicked(sid);
              setOpenWork(null);
              setTab('work');
            }}
            onOpenWork={(sid, id) => {
              setPicked(sid);
              setOpenWork(id);
              setTab('work');
            }}
            now={live}
            clock={statusNow}
          />
        ),
      }}
    >
      {panel}
    </SupportPageShell>
  );
};
