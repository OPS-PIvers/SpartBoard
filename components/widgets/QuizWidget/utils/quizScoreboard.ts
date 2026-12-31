import { roundScore } from '@/utils/formatScore';
import { questionForResponse } from '@/utils/quizCalcResponse';
import {
  QuizResponse,
  QuizQuestion,
  ClassRoster,
  Student,
  ScoreboardTeam,
  QuizSession,
  QuizLeaderboardEntry,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import {
  gradeAnswer,
  isPaperWrittenSlotAwaiting,
} from '@/hooks/useQuizSession';
import { gradingPaperTranscript } from '@/utils/paperWritten';
import {
  fibAnswersForResponse,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import { SCOREBOARD_COLORS } from '@/config/scoreboard';
import { gradableAnswers, isTeacherScored } from '@/utils/quizTeacherScored';
import {
  awardFor,
  hasNotScored,
  isNotScoredFor,
} from '@/utils/quizSectionScoring';
import {
  applyMediaSlots,
  collectMediaSlots,
  questionPointsFor,
  resolveSlotState,
  scoringGradeFor,
} from '@/utils/mediaGrading';
import type { StudentName } from '@/hooks/useAssignmentPseudonyms';
import { LEGACY_FORMER_PINS_AT } from '@/utils/rosterPins';
import { gameDisplayPoints } from '@/utils/quizGame';
import { quizPinKeySegment } from '@/utils/quizResponseKey';
import {
  resolveResponseDisplayName,
  responseColorIndex,
  responseTeamId,
} from './resolveDisplayName';
import { lastFirst } from '@/functions/src/shared/studentName';

type QuizScoringSession =
  | (Partial<Pick<QuizSession, 'speedBonusEnabled' | 'streakBonusEnabled'>> &
      Partial<Pick<QuizSession, 'paperWrittenQuestionIds'>>)
  | null
  | undefined;

function streakMultiplier(consecutiveCorrect: number): number {
  if (consecutiveCorrect >= 3) return 2;
  if (consecutiveCorrect === 2) return 1.5;
  return 1;
}

export function getEarnedPoints(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession,
  fibGrading?: FibGradingContext | null
): number {
  const speedEnabled = session?.speedBonusEnabled ?? false;
  const streakEnabled = session?.streakBonusEnabled ?? false;

  const qMap = new Map(questions.map((q) => [q.id, q]));

  const representative = gradableAnswers(r, questions);
  const sortedAnswers = [...representative.values()].sort(
    (a, b) => (a.answeredAt ?? 0) - (b.answeredAt ?? 0)
  );

  let totalPoints = awardFor(r);
  let streak = 0;

  for (const ans of sortedAnswers) {
    const q = qMap.get(ans.questionId);
    if (!q || r[NOT_CHOSEN]?.includes(q.id)) continue;

    const manualGrade = scoringGradeFor(r.grading, q);
    const grade = applyMediaSlots(
      q,
      r,
      gradeAnswer(
        questionForResponse(q, r, { ...fibGrading, questions }),
        ans.answer,
        manualGrade,
        fibAnswersForResponse(fibGrading, r, q.id),
        gradingPaperTranscript(q, r, ans)
      )
    );

    if (grade.excused || grade.pointsMax === 0) continue;
    if (grade.state === 'awaiting-grade') continue;
    if (isTeacherScored(q)) {
      totalPoints += grade.pointsEarned;
      continue;
    }
    if (grade.pointsEarned <= 0) {
      streak = 0;
      continue;
    }

    if (grade.isCorrect) {
      streak++;
    }

    let pts = grade.pointsEarned;

    if (speedEnabled && q.timeLimit > 0 && ans.speedBonus) {
      const clamped = Math.min(50, Math.max(0, ans.speedBonus));
      pts *= 1 + clamped / 100;
    }

    if (streakEnabled) {
      pts *= streakMultiplier(streak);
    }

    totalPoints += pts;
  }

  return speedEnabled || streakEnabled
    ? Math.round(totalPoints)
    : roundScore(totalPoints);
}

export function getMaxAnsweredPoints(
  r: QuizResponse,
  questions: QuizQuestion[]
): number {
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const representative = gradableAnswers(r, questions);
  const awaiting = awaitingGradeQuestionIds(r, questions);
  let total = awardFor(r);
  for (const a of representative.values()) {
    const q = qMap.get(a.questionId);
    if (q && !awaiting.has(q.id)) total += questionPointsFor(q, r);
  }
  return total;
}

export function isGamificationActive(session?: QuizScoringSession): boolean {
  return (
    (session?.speedBonusEnabled ?? false) ||
    (session?.streakBonusEnabled ?? false)
  );
}

export interface ResponseScoreBreakdown {
  earned: number;
  possible: number;
  awaitingPossible: number;
  percent: number | null;
}

export function getResponseScoreBreakdown(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession,
  fibGrading?: FibGradingContext | null
): ResponseScoreBreakdown {
  const awaiting = awaitingGradeQuestionIds(
    r,
    questions,
    session?.paperWrittenQuestionIds,
    fibGrading
  );
  const seenIds = new Set<string>();
  const award = awardFor(r);
  let possible = award;
  let awaitingPossible = 0;
  for (const q of questions) {
    if (seenIds.has(q.id)) continue;
    seenIds.add(q.id);
    const pts = questionPointsFor(q, r);
    possible += pts;
    if (awaiting.has(q.id)) awaitingPossible += pts;
  }
  const earned = getEarnedPoints(r, questions, session, fibGrading);
  const percent =
    awaitingPossible > 0 && possible - award <= awaitingPossible
      ? null
      : possible > 0
        ? Math.round((earned / possible) * 100)
        : hasNotScored(r)
          ? null
          : 0;
  return { earned, possible, awaitingPossible, percent };
}

export function getResponseScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession,
  fibGrading?: FibGradingContext | null
): number {
  return (
    getResponseScoreBreakdown(r, questions, session, fibGrading).percent ?? 0
  );
}

export function hasNoGradedScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession
): boolean {
  return getResponseScoreBreakdown(r, questions, session).percent === null;
}

export function getDisplayScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession,
  fibGrading?: FibGradingContext | null
): number {
  if (isGamificationActive(session)) {
    return getEarnedPoints(r, questions, session, fibGrading);
  }
  return getResponseScore(r, questions, session, fibGrading);
}

export function getScoreSuffix(session?: QuizScoringSession): string {
  return isGamificationActive(session) ? ' pts' : '%';
}

export function canScoreResponse(
  r: QuizResponse,
  questions: QuizQuestion[]
): boolean {
  if (questions.length === 0) return false;
  const answers = r.answers ?? [];
  if (answers.length === 0) return true;
  const ids = new Set(questions.map((q) => q.id));
  return answers.some((a) => ids.has(a.questionId));
}

export function hasNothingScored(
  r: QuizResponse,
  questions: readonly QuizQuestion[]
): boolean {
  return (
    hasNotScored(r) &&
    awardFor(r) === 0 &&
    questions.every((q) => questionPointsFor(q, r) === 0)
  );
}

export function awaitingGradeQuestionIds(
  r: QuizResponse,
  questions: QuizQuestion[],
  paperWrittenQuestionIds?: readonly string[],
  fibGrading?: FibGradingContext | null
): Set<string> {
  const out = new Set<string>();
  if (paperWrittenQuestionIds?.length) {
    for (const q of questions) {
      if (isPaperWrittenSlotAwaiting(r, q.id, paperWrittenQuestionIds))
        out.add(q.id);
    }
  }
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const representative = gradableAnswers(r, questions);
  for (const ans of representative.values()) {
    const q = qMap.get(ans.questionId);
    if (!q || out.has(q.id) || r[NOT_CHOSEN]?.includes(q.id)) continue;
    const manualGrade = scoringGradeFor(r.grading, q);
    const grade = applyMediaSlots(
      q,
      r,
      gradeAnswer(
        questionForResponse(q, r, { ...fibGrading, questions }),
        ans.answer,
        manualGrade,
        fibAnswersForResponse(fibGrading, r, q.id),
        gradingPaperTranscript(q, r, ans)
      )
    );
    if (grade.state === 'awaiting-grade') out.add(q.id);
  }
  for (const q of questions) {
    if (
      q.recording &&
      !out.has(q.id) &&
      !isNotScoredFor(r, q.id) &&
      collectMediaSlots(q, r).some(
        (slot) => resolveSlotState(slot) === 'awaiting-grade'
      )
    )
      out.add(q.id);
  }
  return out;
}

export function isResponseAwaitingGrade(
  r: QuizResponse,
  questions: QuizQuestion[],
  paperWrittenQuestionIds?: readonly string[]
): boolean {
  return (
    awaitingGradeQuestionIds(r, questions, paperWrittenQuestionIds).size > 0
  );
}

export function selectPushableResponses(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  paperWrittenQuestionIds?: readonly string[]
): QuizResponse[] {
  return responses.filter(
    (r) =>
      canScoreResponse(r, questions) &&
      !hasNothingScored(r, questions) &&
      !isResponseAwaitingGrade(r, questions, paperWrittenQuestionIds)
  );
}

const PIN_KEY_SEP = '';

function makePinKey(classPeriod: string, pin: string): string {
  return `${classPeriod}${PIN_KEY_SEP}${pin}`;
}

const FORMER = '\u0002';
const formerCutoff = (server?: number, own?: number): number =>
  server !== undefined && own !== undefined
    ? Math.min(server, own)
    : (server ?? own ?? LEGACY_FORMER_PINS_AT);

function formerName(
  value: string | undefined,
  joinedAt: number | null | undefined
): string | undefined {
  if (!value || typeof joinedAt !== 'number') return undefined;
  const sep = value.indexOf(FORMER);
  return joinedAt < Number(value.slice(0, sep))
    ? value.slice(sep + 1)
    : undefined;
}

const isShortPin = (pin: string) => pin.replace(/[^a-z0-9]/gi, '').length < 6;

const warnedAmbiguities = new Set<string>();

export function __resetPinNameWarnDedupe(): void {
  warnedAmbiguities.clear();
}

export function resolvePinName(
  map: Record<string, string>,
  classPeriod: string | null | undefined,
  pin: string | null | undefined,
  joinedAt?: number | null
): string | undefined {
  if (!pin) return undefined;
  const stripped = pin.replace(/^0+/, '');
  const variants = stripped && stripped !== pin ? [pin, stripped] : [pin];

  if (classPeriod) {
    for (const v of variants) {
      const hit = map[makePinKey(classPeriod, v)];
      if (hit) return hit;
    }
    for (const v of variants) {
      const hit = formerName(
        map[FORMER + makePinKey(classPeriod, v)],
        joinedAt
      );
      if (hit) return hit;
    }
    return undefined;
  }

  const seen = new Set<string>();
  let firstHit: string | undefined;
  for (const v of variants) {
    const suffix = `${PIN_KEY_SEP}${v}`;
    for (const k in map) {
      if (k.endsWith(suffix)) {
        const name = k.startsWith(FORMER)
          ? formerName(map[k], joinedAt)
          : map[k];
        if (!name) continue;
        firstHit ??= name;
        seen.add(name);
      }
    }
  }
  if (seen.size > 1) {
    const dedupeKey = `${pin}:${Array.from(seen).sort().join('|')}`;
    if (!warnedAmbiguities.has(dedupeKey)) {
      warnedAmbiguities.add(dedupeKey);
      console.warn(
        `[resolvePinName] Ambiguous PIN ${pin} matched ${seen.size} rosters with no classPeriod; returning first match. Candidates: ${Array.from(
          seen
        ).join(', ')}`
      );
    }
  }
  if (firstHit) return firstHit;

  for (const v of variants) {
    const hit = map[v];
    if (hit) return hit;
  }

  return undefined;
}

export function buildPinToNameMap(
  rosters: ClassRoster[],
  periodNames?: string[]
): Record<string, string> {
  return buildRosterPinMap(rosters, periodNames, (s) =>
    [s.firstName, s.lastName].filter(Boolean).join(' ')
  );
}

export function buildPinToExportNameMap(
  rosters: ClassRoster[],
  periodNames?: string[]
): Record<string, string> {
  return buildRosterPinMap(rosters, periodNames, lastFirst);
}

function buildRosterPinMap(
  rosters: ClassRoster[],
  periodNames: string[] | undefined,
  nameOf: (s: Student) => string
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!periodNames || periodNames.length === 0) return map;
  for (const pName of periodNames) {
    const roster = rosters.find((r) => r.name === pName);
    if (!roster?.students) continue;
    for (const s of roster.students) {
      if (!s.firstName && !s.lastName) continue;
      const name = nameOf(s);
      const put = (pin: string, former: boolean) => {
        const forms = [pin];
        const stripped = pin.replace(/^0+/, '');
        if (stripped && stripped !== pin && isShortPin(pin))
          forms.push(stripped);
        for (const form of forms) {
          const key = makePinKey(pName, form);
          if (!former) map[key] = name;
          else
            map[FORMER + key] ??=
              `${formerCutoff(roster.retiredPinsAt?.[quizPinKeySegment(pin)], s.formerPinsAt)}${FORMER}${name}`;
        }
      };
      if (s.pin) put(s.pin, false);
      for (const pin of s.formerPins ?? []) put(pin, true);
    }
  }
  return map;
}

export function buildScoreboardTeams(
  completedResponses: QuizResponse[],
  questions: QuizQuestion[],
  mode: 'pin' | 'name',
  pinToName: Record<string, string>,
  session?: QuizSession | null,
  byStudentUid?: Map<string, StudentName>,
  fibGrading?: FibGradingContext | null
): ScoreboardTeam[] {
  const isGame = session?.sessionMode === 'game';
  return (
    completedResponses
      // Keep responses that can't be scored yet (answer key not loaded, or
      // question-id drift) off the board entirely rather than seating them at a
      // phantom 0 — see `canScoreResponse`.
      .filter((r) => isGame || canScoreResponse(r, questions))
      .map((r) => ({
        response: r,
        score: isGame
          ? gameDisplayPoints(r.game?.points ?? 0)
          : getDisplayScore(r, questions, session, fibGrading),
      }))
      .sort((a, b) => b.score - a.score)
      .map(({ response, score }) => {
        const resolvedName = resolveResponseDisplayName(
          response,
          pinToName,
          byStudentUid
        );
        const pinModeName = response.pin ? `PIN ${response.pin}` : resolvedName;
        return {
          id: responseTeamId(response),
          name: mode === 'name' ? resolvedName : pinModeName,
          score,
          color:
            SCOREBOARD_COLORS[
              responseColorIndex(response, SCOREBOARD_COLORS.length)
            ],
        };
      })
  );
}

export function buildLiveLeaderboard(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  session: QuizScoringSession,
  pinToName: Record<string, string>,
  byStudentUid?: Map<string, StudentName>,
  fibGrading?: FibGradingContext | null,
  limit: number | null = 10
): QuizLeaderboardEntry[] {
  return (
    responses
      .filter((response) => response.status !== 'joined')
      // Drop responses we can't score yet (answer key not loaded, or question-id
      // drift) so the leaderboard never ranks a real submission at a phantom 0.
      // Legitimately-empty in-progress responses still score 0 as before.
      .filter((response) => canScoreResponse(response, questions))
      .map((response) => ({
        ...(response.pin ? { pin: response.pin } : {}),
        studentUid: response.studentUid,
        name: resolveResponseDisplayName(response, pinToName, byStudentUid),
        score: getDisplayScore(response, questions, session, fibGrading),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit ?? undefined)
      .map((entry, index) => ({
        ...entry,
        rank: index + 1,
      }))
  );
}

export function buildGameLeaderboard(
  responses: QuizResponse[],
  pinToName: Record<string, string>,
  byStudentUid?: Map<string, StudentName>
): QuizLeaderboardEntry[] {
  return responses
    .filter((response) => response.status !== 'joined' || !!response.game)
    .map((response) => ({
      ...(response.pin ? { pin: response.pin } : {}),
      studentUid: response.studentUid,
      name: resolveResponseDisplayName(response, pinToName, byStudentUid),
      score: gameDisplayPoints(response.game?.points ?? 0),
    }))
    .sort((a, b) => b.score - a.score)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function toBroadcastLeaderboard(
  entries: QuizLeaderboardEntry[]
): QuizLeaderboardEntry[] {
  return entries.map(({ pin, name, ...rest }) =>
    rest.rank <= 10 && name && !(pin && name === `PIN ${pin}`)
      ? { ...rest, name }
      : rest
  );
}

export const liveScoreboardTarget = <
  W extends { id: string; type: string; config?: unknown },
>(
  widgets: readonly W[] | undefined,
  connectedId: string | undefined,
  rememberedId: string | undefined,
  takenIds?: ReadonlySet<string>,
  ownerId?: string
): W | undefined => {
  if (connectedId) return widgets?.find((w) => w.id === connectedId);
  const free = (w: W) => w.type === 'scoreboard' && !takenIds?.has(w.id);
  if (!rememberedId) return widgets?.find(free);
  if (!takenIds?.has(rememberedId))
    return widgets?.find((w) => w.id === rememberedId);
  return widgets?.find(
    (w) =>
      free(w) &&
      !!ownerId &&
      (w.config as { liveQuizWidgetId?: string } | undefined)
        ?.liveQuizWidgetId === ownerId
  );
};
