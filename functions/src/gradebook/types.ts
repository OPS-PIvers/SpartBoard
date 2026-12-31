import type {
  GradeAttempt,
  GradeIndexRow,
  GradebookKind,
  TargetEvidence,
} from '../shared/gradebookCore';

export type GradeKind = GradebookKind;

export type BuildState =
  'scored' | 'awaiting-grade' | 'not-attempted' | 'in-progress';

export interface IndexAttempt extends GradeAttempt {
  n: number;
}

export interface IndexRow extends GradeIndexRow {
  attempts: IndexAttempt[];
  assignmentId: string;
  classId: string | null;
  rosterId: string | null;
  schemaVersion: number;
}

export interface RowScore {
  rawPct: number | null;
  points: number | null;
  max: number | null;
  state: BuildState;
  submittedAt: number | null;
  targetEvidence: TargetEvidence[];
  published: boolean;
  classId: string | null;
  attemptNumber: number | null;
  gradedBy?: 'server' | 'app';
  excused?: true;
  onPaper?: true;
}

export interface SessionMeta {
  kind: GradeKind;
  sessionId: string;
  assignmentId: string;
  ownerUid: string;
  title: string;
  studentTitle?: string;
  rosterIds: string[];
  classIds: string[];
  openAt: number | null;
  dueAt: number | null;
  closeAt: number | null;
  createdAt: number | null;
  individualTargeting: boolean;
  studentWindows?: boolean;
  viewOnly?: boolean;
  passUntilByUid?: Record<string, number>;
  ownTimes?: { ownTimesTaken: unknown; studentOwnTimes: unknown };
  openPeriodCloseAt?: Record<string, number | null>;
  rosterIdByClassId: Record<string, string>;
  dueAtByRosterId: Record<string, number>;
  dueAtByClassId: Record<string, number>;
}
