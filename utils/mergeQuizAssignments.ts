import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

/** Mirrors `MergeBlock` in functions/src/mergeQuizAssignments.ts. */
export type MergeBlock =
  | 'not-found'
  | 'different-quiz'
  | 'changed-questions'
  | 'different-settings'
  | 'still-open'
  | 'student-working'
  | 'paper'
  | 'view-only'
  | 'review'
  | 'classroom'
  | 'schoology-link'
  | 'plc'
  | 'plc-norming'
  | 'too-many'
  | 'student-pass'
  | 'schoology-many';

/** Matches the server's limit for one merge. */
export const MAX_MERGE_ASSIGNMENTS = 10;

export interface MergeCell {
  state: string;
  pct: number | null;
  submittedAt: number | null;
  attempts: number;
}

export interface MergeConflict {
  responseKey: string;
  studentUid: string;
  results: Record<string, MergeCell>;
  suggested: string;
}

export interface MergeAssignmentSummary {
  id: string;
  createdAt: number;
  students: number;
  classIds: string[];
  schoology: boolean;
}

export type MergePreview =
  | { ok: false; block: MergeBlock; assignmentId?: string }
  | {
      ok: true;
      targetId: string;
      assignments: MergeAssignmentSummary[];
      conflicts: MergeConflict[];
    };

export interface MergeApplied {
  targetId: string;
  merged: number;
}

// A merge can run as long as the function's 540s limit, well past the SDK's 70s default.
const call = <Req, Res>(data: Req) =>
  httpsCallable<Req, Res>(functions, 'mergeQuizAssignmentsV1', {
    timeout: 540_000,
  })(data).then((r) => r.data);

/** Checks whether these assignments can merge and lists students with results in more than one. */
export const previewQuizMerge = (assignmentIds: string[]) =>
  call<{ assignmentIds: string[] }, MergePreview>({ assignmentIds });

/** Merges into `targetId`; `keep` names the assignment whose result each listed student keeps. */
export const applyQuizMerge = (
  assignmentIds: string[],
  targetId: string,
  keep: Record<string, string>
) =>
  call<
    {
      assignmentIds: string[];
      targetId: string;
      keep: Record<string, string>;
      apply: true;
    },
    MergeApplied
  >({ assignmentIds, targetId, keep, apply: true });
