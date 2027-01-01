import type { WritingAssignmentSession, WritingResponse } from '@/types';
import { studentAccess } from '@/functions/src/shared/studentAccess';
import { countWords } from '@/utils/wordCount';
import { wordLimitBounds } from '@/utils/wordLimit';
import {
  WRITING_CLOSE_GRACE_MS,
  deriveWritingStatus,
  isWritingUnlocked,
  resolveWritingCloseAt,
  resolveWritingDueAt,
  takeBackBlock,
  type WritingResponseStatus,
} from '@/functions/src/shared/writingResponseState';
import { saveStateOf, type WritingSaveState } from '@/utils/writingSaveFlow';

export type WritingPageMode =
  | 'loading'
  | 'not-started'
  | 'writing'
  | 'taken-over'
  | 'turned-in'
  | 'returned'
  | 'closed';

export type { WritingSaveState };

export interface WritingTabFacts {
  myTabId: string;
  holding: boolean;
  claiming: boolean;
  online: boolean;
  dirty: boolean;
  slow: boolean;
  refused: boolean;
  copyOk: boolean;
  turningIn: boolean;
  html: string;
}

export interface WritingPointerFacts {
  closeAt?: number | null;
  dueAt?: number | null;
  classId?: string | null;
  letInUntil?: number | null;
  letInFrom?: number | null;
}

export type WritingSessionFacts = Pick<
  WritingAssignmentSession,
  | 'status'
  | 'accessMode'
  | 'periodAccess'
  | 'closeAt'
  | 'dueAt'
  | 'dueAtByClassId'
  | 'minWords'
  | 'maxWords'
  | 'enforceWordLimit'
  | 'timeLimitMinutes'
  | 'endedAt'
> & { studentWindows?: unknown };

export type WritingResponseFacts = Pick<
  WritingResponse,
  'status' | 'tabId' | 'classId'
> &
  Partial<Pick<WritingResponse, 'turnedInAt' | 'deadlineAt'>>;

export interface WritingPageView {
  mode: WritingPageMode;
  status: WritingResponseStatus | null;
  editable: boolean;
  wordCount: number;
  showTurnIn: boolean;
  turnInBlockedBy: 'empty' | 'too-short' | 'too-long' | 'offline' | null;
  wordGap: number;
  showTakeBack: boolean;
  submitIsFinal: boolean;
  saveState: WritingSaveState | null;
}

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function writingClosed(
  session: WritingSessionFacts,
  pointer: WritingPointerFacts | null,
  now: number
): boolean {
  if (session.status === 'ended') return true;
  const own = resolveWritingCloseAt(session, pointer?.closeAt);
  const row =
    session.accessMode === 'assignment' && pointer?.classId
      ? session.periodAccess?.[pointer.classId]
      : undefined;
  const letIn =
    isNum(pointer?.letInUntil) &&
    pointer.letInUntil > now &&
    (!isNum(pointer?.letInFrom) || pointer.letInFrom <= now + 120_000);
  if (!letIn && row?.state === 'closed' && row.closedAt != null) return true;
  const rowClose = !letIn && isNum(row?.closeAt) ? row.closeAt : null;
  const closeAt =
    own === null ? rowClose : rowClose === null ? own : Math.min(own, rowClose);
  return closeAt !== null && now > closeAt + WRITING_CLOSE_GRACE_MS;
}

const HELD_REASONS = new Set([
  'student-paused',
  'class-paused',
  'class-not-open',
]);

export function writingPaused(
  session: Pick<
    WritingAssignmentSession,
    'periodAccess' | 'studentAccess' | 'studentAccessFrom' | 'pausedStudents'
  >,
  studentUid: string,
  classId: string | null,
  now: number
): boolean {
  const { reason } = studentAccess({
    session: {
      periodAccess: session.periodAccess,
      studentAccess: session.studentAccess,
      studentAccessFrom: session.studentAccessFrom,
      pausedStudents: session.pausedStudents,
    },
    uid: studentUid,
    classKeys: classId ? [classId] : [],
    now,
  });
  return (
    HELD_REASONS.has(reason) ||
    (reason === 'class-closed' &&
      session.periodAccess?.[classId ?? '']?.state === 'closed')
  );
}

export function deriveWritingView(args: {
  session: WritingSessionFacts | null;
  response: WritingResponseFacts | null | undefined;
  pointer: WritingPointerFacts | null;
  tab: WritingTabFacts;
  now: number;
  paused?: boolean;
}): WritingPageView {
  const { session, response, pointer, tab, now, paused = false } = args;
  const wordCount = countWords(tab.html);
  const base: WritingPageView = {
    mode: 'loading',
    status: null,
    editable: false,
    wordCount,
    showTurnIn: false,
    turnInBlockedBy: null,
    wordGap: 0,
    showTakeBack: false,
    submitIsFinal: false,
    saveState: null,
  };
  if (!session || response === undefined) return base;
  const closed = writingClosed(session, pointer, now);
  if (response === null)
    return { ...base, mode: closed ? 'closed' : 'not-started' };
  const status = deriveWritingStatus(response);
  const takeBackBlocked =
    takeBackBlock('turned-in', {
      now,
      dueAt: resolveWritingDueAt(session, response.classId, pointer?.dueAt),
      hasFeedback: false,
      timed: isNum(response.deadlineAt),
      closeAt: resolveWritingCloseAt(session, pointer?.closeAt),
    }) !== null;
  if (status === 'turned-in') {
    return {
      ...base,
      mode: 'turned-in',
      status,
      showTakeBack: !takeBackBlocked,
    };
  }
  if (status === 'returned') return { ...base, mode: 'returned', status };
  if (closed) return { ...base, mode: 'closed', status };
  const mine = response.tabId === tab.myTabId || tab.claiming;
  if (!isWritingUnlocked(status) || !(tab.holding && mine))
    return {
      ...base,
      mode: mine || paused ? 'loading' : 'taken-over',
      status,
    };
  const { min, max } = wordLimitBounds(session);
  const tooShort =
    session.enforceWordLimit === true && min !== undefined && wordCount < min;
  const tooLong =
    session.enforceWordLimit === true && max !== undefined && wordCount > max;
  return {
    ...base,
    mode: 'writing',
    status,
    editable: !tab.turningIn && !paused,
    showTurnIn: true,
    submitIsFinal: takeBackBlocked,
    turnInBlockedBy:
      wordCount === 0
        ? 'empty'
        : tooShort
          ? 'too-short'
          : tooLong
            ? 'too-long'
            : !tab.online
              ? 'offline'
              : null,
    wordGap:
      tooShort && min !== undefined
        ? min - wordCount
        : tooLong && max !== undefined
          ? wordCount - max
          : 0,
    saveState: saveStateOf(tab),
  };
}
