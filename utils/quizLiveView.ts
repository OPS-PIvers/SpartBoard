import { answeredElsewhereIds } from '@/utils/quizTeacherScored';
import type {
  InputSignalCounts,
  QuizLiveState,
  QuizPublicQuestion,
  QuizResponse,
  QuizSession,
  StudentOverride,
} from '@/types';
import { readAttemptSignals } from '@/utils/inputSignals';
import { orderServedQuestions } from '@/utils/questionBanks';
import { countAnsweredQuestions } from '@/utils/quizCompleteness';
import { serveQuestionSubset } from '@/utils/quizOverrideServing';
import { shuffleWithinSections } from '@/utils/quizSections';
import { shufflePublicQuestions } from '@/utils/quizShuffle';
import {
  classPauses,
  resolveAttemptDeadline,
  timestampMillis,
} from '@/utils/quizTimeLimit';
import { describeTabExit, totalAwayMs } from '@/utils/tabExits';

export const QUIZ_LIVE_VIEW_FEATURE = 'quiz-live-view' as const;
export const LIVE_VIEW_NUDGE_FEATURE = 'quiz-live-view-nudge' as const;
export const LIVE_VIEW_NUDGE_NOTE_FEATURE =
  'quiz-live-view-nudge-note' as const;
export const LIVE_VIEW_SCREENSHOT_FEATURE =
  'quiz-live-view-screenshot' as const;
export const LIVE_VIEW_SESSION_ID = 'live-view-mirror';
export const LIVE_VIEW_STAMP_MS = 5 * 60_000;
export const LIVE_VIEW_RENEW_MS = 3 * 60_000;

export const liveViewSupported = (session: QuizSession): boolean =>
  session.sessionMode === 'student';

export function liveViewSession(session: QuizSession): QuizSession {
  const {
    closeAt: _closeAt,
    inputSignals: _inputSignals,
    allowCrossOut: _crossOut,
    allowStimulusHighlights: _highlights,
    allowLineReader: _lineReader,
    timeLimitMinutes: _timeLimit,
    ...rest
  } = session;
  return {
    ...rest,
    id: LIVE_VIEW_SESSION_ID,
    assignmentId: LIVE_VIEW_SESSION_ID,
    status: 'active',
    tabWarningsEnabled: false,
    blockCopyPaste: false,
    handRaiseEnabled: false,
    soundEffectsEnabled: false,
    reviewStep: false,
  };
}

export function liveViewResponse(response: QuizResponse): QuizResponse {
  return { ...response, unlocked: false, unlockKind: undefined };
}

export function newestAnswerQuestionId(response: QuizResponse): string | null {
  let newest: { questionId: string; answeredAt: number } | null = null;
  for (const a of response.answers) {
    if (!newest || a.answeredAt >= newest.answeredAt) newest = a;
  }
  return newest?.questionId ?? null;
}

export const liveViewDrawIds = (
  session: QuizSession,
  response?: QuizResponse
): string[] | undefined =>
  session.bankSlots?.length && response?.servedQuestionIds?.length
    ? response.servedQuestionIds
    : undefined;

export function studentQuestionOrder(
  session: QuizSession,
  response: QuizResponse,
  override?: StudentOverride
): QuizPublicQuestion[] {
  const drawIds = liveViewDrawIds(session, response);
  const served = drawIds
    ? orderServedQuestions(session.publicQuestions, drawIds)
    : serveQuestionSubset(session.publicQuestions, override?.questionIds);
  if (session.sessionMode !== 'student' || session.shuffleQuestions !== true)
    return served;
  return shuffleForStudent(served, response, session.sections);
}

export function shuffleForStudent<
  T extends Pick<
    QuizPublicQuestion,
    'id' | 'stimulusIds' | 'modifiedStimulusIds' | 'modifiedLevel2'
  >,
>(
  served: readonly T[],
  response: Pick<QuizResponse, 'studentUid' | 'completedAttempts'>,
  sections: QuizSession['sections']
): T[] {
  const seed = `${response.studentUid}:attempt-${response.completedAttempts ?? 0}`;
  return sections?.length
    ? shuffleWithinSections(served, sections, (items, key) =>
        shufflePublicQuestions(items, `${seed}:${key}`)
      )
    : shufflePublicQuestions(served, seed);
}

export interface LiveViewInputTotals {
  keys: number;
  pastes: number;
  pastedChars: number;
  deletions: number;
  clicks: number;
}

export interface LiveViewStats {
  startedAt: number;
  deadline: number | null;
  questionNumber: number | null;
  questionCount: number;
  answeredCount: number;
  lastActivityAt: number | null;
  tabExits: number | null;
  awayMs: number;
  input: LiveViewInputTotals | null;
}

const sumCounts = (
  byQuestion: Record<string, InputSignalCounts>
): LiveViewInputTotals => {
  const total = { keys: 0, pastes: 0, pastedChars: 0, deletions: 0, clicks: 0 };
  for (const c of Object.values(byQuestion)) {
    total.keys += c.keys ?? 0;
    total.pastes += c.pastes ?? 0;
    total.pastedChars += c.pastedChars ?? 0;
    total.deletions += c.dels ?? 0;
    total.clicks += c.clicks ?? 0;
  }
  return total;
};

const lastActivity = (
  activeAt: number | undefined,
  lastWriteAt: number | null,
  now: number
): number | null => {
  const newest = Math.max(activeAt ?? -Infinity, lastWriteAt ?? -Infinity);
  return Number.isFinite(newest) ? Math.min(newest, now) : null;
};

const placeIn = (order: QuizPublicQuestion[], questionId: string | null) => {
  const index = questionId ? order.findIndex((q) => q.id === questionId) : -1;
  return {
    questionNumber: index >= 0 ? index + 1 : null,
    questionCount: order.length,
  };
};

export const liveViewPlace = (
  session: QuizSession,
  response: QuizResponse,
  questionId: string | null,
  override?: StudentOverride
): { questionNumber: number | null; questionCount: number } =>
  placeIn(studentQuestionOrder(session, response, override), questionId);

export function liveViewStats(
  session: QuizSession,
  response: QuizResponse,
  questionId: string | null,
  now: number,
  override?: StudentOverride,
  reported?: QuizLiveState | null
): LiveViewStats {
  const order = studentQuestionOrder(session, response, override);
  const { questionNumber, questionCount } = placeIn(order, questionId);
  const attempt = response.completedAttempts ?? 0;
  const signals = readAttemptSignals(response.inputSignals, attempt);
  const exits = (response.tabExits ?? []).filter((e) => e.attempt === attempt);
  const startedAt =
    timestampMillis(response.attemptStartedAt) ?? response.joinedAt;
  const pauses = classPauses(session, response.classId, {
    uid: response.studentUid,
    now,
  });
  return {
    startedAt,
    deadline: pauses.paused
      ? null
      : resolveAttemptDeadline(
          timestampMillis(response.attemptStartedAt),
          session.timeLimitMinutes,
          override?.timeMultiplier,
          pauses.pauseSpans,
          response.supportRun
        ),
    questionNumber,
    questionCount,
    answeredCount: countAnsweredQuestions(
      response.answers,
      order.map((q) => q.id),
      answeredElsewhereIds(session)
    ),
    lastActivityAt: lastActivity(
      reported?.activeAt,
      timestampMillis(response.lastWriteAt),
      now
    ),
    tabExits:
      session.tabWarningsEnabled !== false || exits.length > 0
        ? exits.length
        : null,
    awayMs: totalAwayMs(
      exits.map((e) =>
        describeTabExit(e, { completed: false, sessionEnded: false, now })
      )
    ),
    input:
      session.inputSignals === true &&
      (session.tabWarningsEnabled !== false || Object.keys(signals).length > 0)
        ? sumCounts(signals)
        : null,
  };
}

export const localFileStamp = (ms: number): string => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())];
  const time = [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())];
  return `${day.join('-')} ${time.join(':')}`;
};

export const liveViewClock = (ms: number): string =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
