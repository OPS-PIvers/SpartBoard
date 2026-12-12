import React, { useCallback } from 'react';
import type { ClassRoster, QuizAssignment } from '@/types';
import { quizPassDocs } from '@/utils/heldStudentTime';
import { liftExpiredQuizClose } from '@/hooks/quizAssignments/liftExpiredClose';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { AssignmentMakeUp } from '@/components/common/library/assigned/AssignmentMakeUp';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';

export interface QuizMakeUpProps {
  assignment: QuizAssignment;
  classKey: string;
  classLabel: string;
  rosters: ClassRoster[];
  step?: string;
  /** B3: the class already closed, so only students are scheduled and the run's hold is recorded. */
  scheduleOnly?: boolean;
  /** Runs once the passes are written; may return how to put things back on cancel. */
  afterSchedule?: () => Promise<(() => Promise<void>) | void>;
  /** Replaces the straight-away close when nobody is left to schedule. */
  onNobody?: () => void;
  /** Closes the class; runs after any passes are written. */
  close: () => Promise<void>;
  /** The flow ended: closed, or cancelled with the class left open. */
  onDone: (closed: boolean) => void;
}

/** The shared make-up step for a Quiz. */
export const QuizMakeUp: React.FC<QuizMakeUpProps> = ({
  assignment: a,
  classKey,
  classLabel,
  rosters,
  step,
  scheduleOnly = false,
  afterSchedule,
  onNobody,
  close,
  onDone,
}) => {
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const rosterId = a.periodAccess?.[classKey]?.rosterId ?? classKey;
  // A quiz-wide close that has passed would keep scheduled students out.
  const beforeSchedule = useCallback(async () => {
    await liftExpiredQuizClose(a.teacherUid, a.id, setAssignmentTargets);
  }, [a.teacherUid, a.id, setAssignmentTargets]);
  return (
    <AssignmentMakeUp
      title={a.quizTitle}
      classLabel={classLabel}
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      target={{
        kind: 'quiz',
        sessionId: a.id,
        classIds: a.classIds,
        rosterId,
        targetMode: a.targetMode,
        targetStudents: a.targetStudents,
        excludedTargets: a.excludedTargets,
      }}
      docs={quizPassDocs(a.teacherUid, a.id)}
      hold={a.passHold}
      rosters={rosters}
      step={step}
      scheduleOnly={scheduleOnly}
      beforeSchedule={beforeSchedule}
      afterSchedule={afterSchedule}
      onNobody={onNobody}
      close={close}
      onDone={onDone}
    />
  );
};
