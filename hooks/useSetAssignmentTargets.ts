import { useCallback } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { StudentOverride, StudentTargetRef } from '@/types';

export type AssignmentTargetKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing';

export interface SetAssignmentTargetsCallInput {
  assignmentId: string;
  kind: AssignmentTargetKind;
  sessionId: string;
  targetMode?: 'class' | 'students';
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  studentTargetClassIds?: string[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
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
