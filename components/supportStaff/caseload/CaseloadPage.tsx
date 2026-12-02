import React, { useMemo, useState } from 'react';
import { UsersRound } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useCaseload } from '@/hooks/supportStaff/useCaseload';
import { SharedAccommodationsEditor } from '@/components/supportStaff/SharedAccommodationsEditor';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import {
  caseloadClassKey,
  caseloadStudentName,
  foldCaseloadStudents,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { ActivityLog } from './ActivityLog';
import { AssignmentsTab } from './AssignmentsTab';
import {
  SupportPageShell,
  type SupportPageAnchors,
  type SupportTab,
} from './SupportPageShell';

type Tab = 'assignments' | 'accommodations' | 'log';

// The Notes tab joins these with Support notes (CASELOAD_REDESIGN.md C4, PR 3).
const TABS: SupportTab<Tab>[] = [
  { id: 'assignments', label: 'Assignments' },
  { id: 'accommodations', label: 'Accommodations' },
  { id: 'log', label: 'Activity log' },
];

const ANCHORS: SupportPageAnchors = {
  close: tourAttr('caseload.close'),
  retry: tourAttr('caseload.retry'),
  search: tourAttr('caseload.search'),
  student: (i) => tourFieldAttr('caseload.student-row', 'caseload', `row-${i}`),
  tab: (id) => tourFieldAttr('caseload.tab', 'caseload', id),
};

const ALL = '';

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
  const [openedAt] = useState(() => Date.now());
  const now = fixedNow ?? openedAt;
  const [picked, setPicked] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('assignments');
  const [filter, setFilter] = useState<{ student: string; classKey: string }>({
    student: '',
    classKey: ALL,
  });

  const students = useMemo(
    () => (state.status === 'ready' ? foldCaseloadStudents(state.data) : []),
    [state]
  );
  const student = students.find((s) => s.sourcedId === picked) ?? students[0];
  const classKey =
    student && filter.student === student.sourcedId ? filter.classKey : ALL;
  const classNames = useMemo(
    () =>
      Object.fromEntries(
        (student?.classes ?? []).map((c) => [c.classlinkClassId, c.className])
      ),
    [student]
  );

  let panel: React.ReactNode = null;
  if (student && tab === 'assignments') {
    panel = (
      <AssignmentsTab
        key={student.sourcedId}
        source={source}
        student={student}
        classKey={classKey || null}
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
        />
      </div>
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

  const several = (student?.classes.length ?? 0) > 1;
  const subhead = !student ? null : several && tab === 'assignments' ? (
    <label className="flex items-center gap-2 text-sm text-slate-600">
      <span className="font-semibold">Class</span>
      <select
        {...tourAttr('caseload.class-filter')}
        value={classKey}
        onChange={(e) =>
          setFilter({ student: student.sourcedId, classKey: e.target.value })
        }
        className="min-h-9 min-w-0 max-w-[18rem] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800"
      >
        <option value={ALL}>All classes</option>
        {student.classes.map((c) => (
          <option key={caseloadClassKey(c)} value={caseloadClassKey(c)}>
            {c.className}
          </option>
        ))}
      </select>
    </label>
  ) : (
    <p className="min-w-0 break-words text-sm text-slate-500">
      {student.classes.map((c) => c.className).join(' · ')}
    </p>
  );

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
      students={students.map((s) => ({
        id: s.sourcedId,
        name: caseloadStudentName(s),
        hasNew: s.hasNew,
      }))}
      selectedId={student?.sourcedId ?? null}
      onSelect={setPicked}
      tabs={TABS}
      tab={tab}
      onTab={setTab}
      subhead={subhead}
      anchors={ANCHORS}
    >
      {panel}
    </SupportPageShell>
  );
};
