import { useCallback } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { StudentTargetRef } from '@/types';
import type { SetAssignmentTargetsPayload } from '@/utils/studentTargetRef';

export type AssignmentTargetKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing';

export interface SetAssignmentTargetsCallInput extends Pick<
  SetAssignmentTargetsPayload,
  | 'add'
  | 'remove'
  | 'overridesBySourcedId'
  | 'excludedTargets'
  | 'studentTargetClassIds'
  | 'window'
> {
  assignmentId: string;
  kind: AssignmentTargetKind;
  sessionId: string;
  targetMode?: 'class' | 'students';
}

export type SkipReason =
  | 'malformed-ref'
  | 'malformed-override'
  | 'not-in-teacher-classes'
  | 'not-in-assigned-class'
  | 'test-class-not-authorized'
  | 'duplicate'
  | 'over-limit';

export interface SetAssignmentTargetsCallResult {
  written: number;
  updated?: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: SkipReason }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: SkipReason }[];
}

export interface UseSetAssignmentTargetsResult {
  setAssignmentTargets: (
    input: SetAssignmentTargetsCallInput
  ) => Promise<SetAssignmentTargetsCallResult>;
}

export function useSetAssignmentTargets(): UseSetAssignmentTargetsResult {
  const setAssignmentTargets = useCallback(
    async (
      input: SetAssignmentTargetsCallInput
    ): Promise<SetAssignmentTargetsCallResult> => {
      const callable = httpsCallable<
        SetAssignmentTargetsCallInput,
        SetAssignmentTargetsCallResult
      >(functions, 'setAssignmentTargetsV1');
      const res = await callable(input);
      return res.data;
    },
    []
  );

  return { setAssignmentTargets };
}
