import React, { useEffect, useRef, useState } from 'react';
import type { ClassRoster, QuizAssignment } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { logError } from '@/utils/logError';
import { nextMeeting } from '@/hooks/usePeriodAccess';
import { scheduleQuizStudents } from '@/utils/heldStudentTime';
import { MakeUpDialog } from '@/components/common/library/assigned/MakeUpDialog';
import { useMakeUpStudents } from '@/components/common/library/assigned/useMakeUpStudents';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

const HOUR = 3_600_000;

/** Without a bell schedule: the next weekday at this hour, for an hour. */
function fallbackTime(nowMs: number): { from: number; until: number } {
  const d = new Date(nowMs);
  d.setMinutes(0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return { from: d.getTime(), until: d.getTime() + HOUR };
}

export interface QuizMakeUpProps {
  assignment: QuizAssignment;
  classKey: string;
  classLabel: string;
  rosters: ClassRoster[];
  step?: string;
  /** Closes the class; runs after any passes are written. */
  close: () => Promise<void>;
  /** The flow ended: closed, or cancelled with the class left open. */
  onDone: (closed: boolean) => void;
}

/** M1 to M4 for a Quiz: on Close, schedule the class's students who didn't submit, then close it. */
export const QuizMakeUp: React.FC<QuizMakeUpProps> = ({
  assignment: a,
  classKey,
  classLabel,
  rosters,
  step,
  close,
  onDone,
}) => {
  const { featurePermissions } = useAuth();
  const { addToast } = useDashboard();
  const [nowMs] = useState(() => Date.now());
  const rosterId = a.periodAccess?.[classKey]?.rosterId ?? classKey;
  const students = useMakeUpStudents(
    {
      kind: 'quiz',
      sessionId: a.id,
      classIds: a.classIds,
      rosterId,
      targetMode: a.targetMode,
      targetStudents: a.targetStudents,
      excludedTargets: a.excludedTargets,
    },
    rosters
  );
  const meeting = nextMeeting(rosterId, rosters, featurePermissions, nowMs);
  const defaultTime = meeting
    ? { from: meeting.openAt, until: meeting.closeAt }
    : fallbackTime(nowMs);

  const finish = async (fn: () => Promise<void>) => {
    try {
      await fn();
      onDone(true);
    } catch {
      // The close reports its own error; the dialog stays for another try.
    }
  };

  // Nobody left to schedule: close straight away, as Close did before.
  const started = useRef(false);
  const empty = students != null && students.length === 0;
  useEffect(() => {
    if (!empty || started.current) return;
    started.current = true;
    void close().then(
      () => onDone(true),
      () => onDone(false)
    );
  }, [empty, close, onDone]);
  if (empty) return null;

  return (
    <MakeUpDialog
      title={a.quizTitle}
      classLabel={classLabel}
      students={students}
      defaultTime={defaultTime}
      step={step}
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      nowMs={nowMs}
      onSkip={() => finish(close)}
      onSchedule={async (times) => {
        try {
          await scheduleQuizStudents(a.id, times);
        } catch (err) {
          logError('QuizMakeUp.schedule', err);
          addToast('Could not schedule the students. Try again.', 'error');
          return;
        }
        await finish(close);
      }}
      onCancel={() => onDone(false)}
    />
  );
};
