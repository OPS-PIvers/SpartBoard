import { findStoredTake } from '@/utils/answerTakeOrdering';
import { deleteField } from 'firebase/firestore';
import type {
  QuizResponse,
  QuizResponseAnswer,
  ResponseArtifact,
  TakeMicState,
} from '@/types';

const HISTORY_SNAPSHOT_THROTTLE_MS = 5000;

export function quizLedgerKey(
  assignmentId: string,
  studentUid: string
): string {
  return `${assignmentId}__${studentUid}`;
}

export function isAnswerLocked(
  r: Pick<QuizResponse, 'status' | 'unlocked'>
): boolean {
  return r.status === 'completed' && r.unlocked !== true;
}

export function servedSnapshotPatch(
  served: string[] | null | undefined,
  onDoc: string[] | undefined
): { servedQuestionIds?: string[] | ReturnType<typeof deleteField> } {
  if (served === undefined) return {};
  if (served && served.length > 0) {
    const same =
      Array.isArray(onDoc) &&
      onDoc.length === served.length &&
      served.every((id, i) => onDoc[i] === id);
    return same ? {} : { servedQuestionIds: served };
  }
  return Array.isArray(onDoc) && onDoc.length > 0
    ? { servedQuestionIds: deleteField() }
    : {};
}

interface CommitRecordingTakeBase {
  questionId: string;
  noticeAckedAt?: number;
  locale?: string;
  micState?: TakeMicState;
}

export type CommitRecordingTakeInput = CommitRecordingTakeBase &
  (
    | { artifact: ResponseArtifact; artifacts?: never }
    | { artifacts: ResponseArtifact[]; artifact?: never }
  );

export function takeArtifacts(
  input: CommitRecordingTakeInput
): ResponseArtifact[] {
  return input.artifacts ?? [input.artifact];
}

export function storedTake(
  answers: QuizResponseAnswer[] | undefined,
  input: CommitRecordingTakeInput
): { uploadTakeIndex: number | null } | null {
  const stored = findStoredTake(
    answers,
    input.questionId,
    takeArtifacts(input).map((a) => a.id)
  );
  if (!stored) return null;
  return { uploadTakeIndex: stored.needsUpload ? stored.takeIndex : null };
}

export function buildTakeAnswer(
  input: CommitRecordingTakeInput,
  takeIndex: number
): QuizResponseAnswer {
  return {
    questionId: input.questionId,
    answer: '',
    answeredAt: Date.now(),
    status: 'submitted',
    takeIndex,
    artifacts: takeArtifacts(input),
    ...(input.noticeAckedAt ? { noticeAckedAt: input.noticeAckedAt } : {}),
    ...(input.locale ? { locale: input.locale } : {}),
    ...(input.micState ? { micState: input.micState } : {}),
  };
}

export function isUnsafeBlankDraft(
  answer: string,
  isDraft: boolean,
  priorEntry: QuizResponseAnswer | undefined
): boolean {
  return isDraft && answer === '' && !!priorEntry && priorEntry.answer !== '';
}

export interface CommittedAnswers {
  answers: QuizResponseAnswer[];
  status: QuizResponse['status'];
  baseWriteAt: unknown;
}

export function committedFromPatch(
  read: QuizResponse,
  patch: Record<string, unknown>
): CommittedAnswers {
  return {
    answers:
      (patch.answers as QuizResponseAnswer[] | undefined) ?? read.answers ?? [],
    status:
      typeof patch.status === 'string'
        ? (patch.status as QuizResponse['status'])
        : read.status,
    baseWriteAt: read.lastWriteAt,
  };
}

export function settleDraftsWithin(
  drafts: Iterable<Promise<unknown>>,
  ms: number
): Promise<void> {
  const pending = [...drafts];
  if (pending.length === 0) return Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.allSettled(pending).then(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export function isWriteAtAfter(a: unknown, b: unknown): boolean {
  const parts = (t: unknown): [number, number] | null => {
    if (!t || typeof t !== 'object') return null;
    const { seconds, nanoseconds } = t as {
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    return typeof seconds === 'number' && typeof nanoseconds === 'number'
      ? [seconds, nanoseconds]
      : null;
  };
  const pa = parts(a);
  if (!pa) return false;
  const pb = parts(b);
  if (!pb) return true;
  return pa[0] !== pb[0] ? pa[0] > pb[0] : pa[1] > pb[1];
}

export function isUnsafeStatusDowngrade(
  isDraft: boolean,
  priorEntry: QuizResponseAnswer | undefined
): boolean {
  return isDraft && priorEntry !== undefined && priorEntry.status !== 'draft';
}

export function shouldSnapshotHistory(
  priorEntry: QuizResponseAnswer | undefined,
  newAnswer: string,
  newIsDraft: boolean,
  lastSnapshotAt: number,
  now: number,
  throttleMs: number = HISTORY_SNAPSHOT_THROTTLE_MS
): boolean {
  if (!priorEntry) return false;
  if (priorEntry.answer === '') return false;
  const textChanged = priorEntry.answer !== newAnswer;
  const statusDowngrade = priorEntry.status !== 'draft' && newIsDraft;
  if (!textChanged && !statusDowngrade) return false;
  return now - lastSnapshotAt >= throttleMs;
}

export const HISTORY_REMOVAL_WINDOW_SKEW_MS = 60_000;

export function snapshotAtToMillis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    const maybe = value as {
      toMillis?: () => number;
      seconds?: number;
    };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      return maybe.seconds * 1000;
    }
  }
  return null;
}

export function isHistoryDocInRemovalWindow(
  snapshotAtMs: number | null,
  joinedAtMs: number,
  removalTimeMs: number,
  skewMs: number = HISTORY_REMOVAL_WINDOW_SKEW_MS
): boolean {
  if (snapshotAtMs === null) return false;
  const lower = joinedAtMs - skewMs;
  const upper = removalTimeMs + skewMs;
  return snapshotAtMs >= lower && snapshotAtMs <= upper;
}
