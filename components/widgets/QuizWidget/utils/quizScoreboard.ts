/**
 * Shared utilities for quiz-to-scoreboard integration.
 * Used by QuizResults (one-time send) and live scoreboard sync.
 */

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
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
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
import { lastFirst } from '@/utils/studentName';

type QuizScoringSession =
  | (Partial<Pick<QuizSession, 'speedBonusEnabled' | 'streakBonusEnabled'>> &
      Partial<Pick<QuizSession, 'paperWrittenQuestionIds'>>)
  | null
  | undefined;

/**
 * Compute the streak multiplier for the i-th answer in a sequence.
 * Returns 1x for streak<2, 1.5x for streak==2, 2x for streak>=3.
 */
function streakMultiplier(consecutiveCorrect: number): number {
  if (consecutiveCorrect >= 3) return 2;
  if (consecutiveCorrect === 2) return 1.5;
  return 1;
}

/**
 * Compute the raw points a student earned, optionally including
 * speed bonus and streak multiplier when the session has them enabled.
 */
export function getEarnedPoints(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession,
  /** Translated FIB answer keys + the overrides that name each student's served locale. */
  fibGrading?: FibGradingContext | null
): number {
  const speedEnabled = session?.speedBonusEnabled ?? false;
  const streakEnabled = session?.streakBonusEnabled ?? false;

  // Precompute question lookup map for O(1) access
  const qMap = new Map(questions.map((q) => [q.id, q]));

  // Deduplicate by questionId: highest takeIndex wins, ties (equal or absent
  // takeIndex — e.g. a Firestore arrayUnion race or Drive-sync double-write)
  // broken by earliest answeredAt. Without this guard a student's score is
  // inflated (same fix applied to computeVideoActivityScorePct, #1728/#1777).
  // Then re-sort the survivors chronologically so streaks compute in
  // answer order.
  const representative = selectRepresentativeAnswers(r.answers);
  const sortedAnswers = [...representative.values()].sort(
    (a, b) => (a.answeredAt ?? 0) - (b.answeredAt ?? 0)
  );

  let totalPoints = 0;
  let streak = 0;

  for (const ans of sortedAnswers) {
    const q = qMap.get(ans.questionId);
    // A question left out of a choose-N section earns nothing (E14).
    if (!q || r[NOT_CHOSEN]?.includes(q.id)) continue;

    // Written types (`short`/`essay`) get their points from the response's
    // top-level `grading` map. Without this thread-through, scoreboard
    // totals and streaks treat every essay as 0 points / incorrect, which
    // would break a student's streak any time their quiz mixes auto-graded
    // and written items.
    const manualGrade = scoringGradeFor(r.grading, q);
    // Media slots fold in here (and only for questions with a `recording`
    // block) so a recorded answer isn't scored as a silent 0.
    const grade = applyMediaSlots(
      q,
      r,
      gradeAnswer(
        questionForResponse(q, r, fibGrading),
        ans.answer,
        manualGrade,
        fibAnswersForResponse(fibGrading, r, q.id),
        gradingPaperTranscript(q, r, ans)
      )
    );

    // An excused question is worth 0 of 0; it must not break the streak.
    if (grade.excused || grade.pointsMax === 0) continue;
    // An ungraded answer counts for nothing until graded, and never breaks the streak.
    if (grade.state === 'awaiting-grade') continue;
    if (grade.pointsEarned <= 0) {
      streak = 0;
      continue;
    }

    // Streak only advances on full credit. Partial credit holds the streak
    // (neither extends nor resets) — the student earned some credit, so
    // they shouldn't lose their multiplier; but a partly-wrong answer also
    // shouldn't compound the multiplier on a half-right answer.
    if (grade.isCorrect) {
      streak++;
    }

    let pts = grade.pointsEarned;

    // Speed bonus: up to 50% extra for fast answers (clamp untrusted client data)
    if (speedEnabled && q.timeLimit > 0 && ans.speedBonus) {
      const clamped = Math.min(50, Math.max(0, ans.speedBonus));
      pts *= 1 + clamped / 100;
    }

    // Streak multiplier
    if (streakEnabled) {
      pts *= streakMultiplier(streak);
    }

    totalPoints += pts;
  }

  // Leaderboard totals with a speed or streak bonus stay whole numbers.
  return speedEnabled || streakEnabled
    ? Math.round(totalPoints)
    : roundScore(totalPoints);
}

/**
 * Denominator for the live "per-question" running-accuracy scoreboard: total
 * point value of every question the student has actually answered so far
 * (not the whole quiz — that's `getResponseScore`'s job for completion mode).
 *
 * Dedupes via `selectRepresentativeAnswers`, the same guard `getEarnedPoints`
 * applies to the numerator. Without it, an arrayUnion-race or Drive-sync
 * duplicate answer for the same question counts its points twice here while
 * `getEarnedPoints` still counts it once, deflating the live running score
 * (e.g. a student who answered the only real question correctly shows 50%
 * instead of 100% while the quiz is in progress). Same bug family as the
 * `getResponseScore` fix above.
 */
export function getMaxAnsweredPoints(
  r: QuizResponse,
  questions: QuizQuestion[]
): number {
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const representative = selectRepresentativeAnswers(r.answers);
  // An ungraded answer leaves the denominator, as it leaves `getEarnedPoints`.
  const awaiting = awaitingGradeQuestionIds(r, questions);
  let total = 0;
  for (const a of representative.values()) {
    const q = qMap.get(a.questionId);
    if (q && !awaiting.has(q.id)) total += questionPointsFor(q, r);
  }
  return total;
}

/**
 * Returns true when the session has speed bonus or streak multiplier enabled,
 * meaning scores can exceed 100% and should be shown as raw points instead.
 */
export function isGamificationActive(session?: QuizScoringSession): boolean {
  return (
    (session?.speedBonusEnabled ?? false) ||
    (session?.streakBonusEnabled ?? false)
  );
}

export interface ResponseScoreBreakdown {
  /** Points earned on graded questions. */
  earned: number;
  /** Points possible on graded questions; ungraded ones are left out until graded. */
  possible: number;
  /** Points held back on questions still awaiting a teacher grade. */
  awaitingPossible: number;
  /** Rounded percent of `possible`, or null while nothing is graded yet. */
  percent: number | null;
}

/**
 * The one client score for a quiz response: earned over possible, with every
 * question still awaiting a teacher grade left out of BOTH sides, so an
 * ungraded written answer never reads as a 0 (mirrors `gradedMax` in
 * functions/src/quizResponseTotal.ts). A blank answer is a genuine 0 and stays in.
 *
 * Questions are deduped by id so a Drive-sync duplicate can't inflate the
 * denominator while `getEarnedPoints` (which dedupes answers) stays correct.
 */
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
  let possible = 0;
  let awaitingPossible = 0;
  for (const q of questions) {
    if (seenIds.has(q.id)) continue;
    seenIds.add(q.id);
    const pts = questionPointsFor(q, r);
    if (awaiting.has(q.id)) awaitingPossible += pts;
    else possible += pts;
  }
  const earned = getEarnedPoints(r, questions, session, fibGrading);
  // Nothing gradable at all (an empty quiz) is the long-standing 0, not "pending".
  const percent =
    possible > 0
      ? Math.round((earned / possible) * 100)
      : awaitingPossible > 0
        ? null
        : 0;
  return { earned, possible, awaitingPossible, percent };
}

/** A student's percentage score; 0 while nothing is graded yet (check `getResponseScoreBreakdown` to tell). */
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

/** True when every scoreable point on the response is still awaiting a teacher grade. */
export function hasNoGradedScore(
  r: QuizResponse,
  questions: QuizQuestion[],
  session?: QuizScoringSession
): boolean {
  return getResponseScoreBreakdown(r, questions, session).percent === null;
}

/**
 * Returns the score value appropriate for display:
 * - When gamification is active: raw earned points (avoids confusing >100% values)
 * - When gamification is off: percentage score (0-100)
 */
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

/**
 * Returns the suffix for displayed scores: "pts" when gamification is active,
 * "%" otherwise.
 */
export function getScoreSuffix(session?: QuizScoringSession): string {
  return isGamificationActive(session) ? ' pts' : '%';
}

/**
 * Whether a response can be meaningfully scored against the given question set.
 *
 * Guards the "false 0" failure mode. Scores are computed on read by grading
 * each answer against `questions[].correctAnswer` — so if the question set is
 * the wrong one, `getEarnedPoints` silently yields 0 (every `qMap.get` misses
 * and the answer is skipped). That 0 then renders as a real "0%"/"0 pts",
 * which reads as a student who failed rather than a scoring artifact. Two
 * cases produce it:
 *
 *   1. **Answer key not loaded** — `questions` is empty. The teacher's view
 *      loads the full quiz (with `correctAnswer`) from Drive asynchronously;
 *      before it resolves (or if the Drive fetch fails / the Google token
 *      lapsed) the array is empty and EVERY completed response scores 0.
 *   2. **Question-id drift** — a completed response's answers reference no
 *      question in the loaded set (e.g. a PLC-synced quiz whose question IDs
 *      were regenerated after the student submitted). Grading skips all of
 *      them and the response scores 0 despite real answers.
 *
 * Callers should render a pending / "—" indicator (not a score) when this
 * returns false, and ranking helpers should keep these out of the numeric
 * leaderboard rather than seating them at 0.
 *
 * A response with zero answers is treated as gradable: its 0 is a genuine
 * "didn't answer", not a missing-key artifact, so the caller can still show 0.
 */
export function canScoreResponse(
  r: QuizResponse,
  questions: QuizQuestion[]
): boolean {
  // Case 1: the answer key hasn't loaded — nothing can be graded yet.
  if (questions.length === 0) return false;
  const answers = r.answers ?? [];
  // A genuine empty submission is scoreable (it's a real 0, not a missing key).
  if (answers.length === 0) return true;
  // Case 2: at least one answer must map to a loaded question. Partial drift
  // (some ids match, some don't) is still gradable — the matched answers score
  // and the unmatched ones are skipped, same as today.
  const ids = new Set(questions.map((q) => q.id));
  return answers.some((a) => ids.has(a.questionId));
}

/**
 * Ids of the questions on this response still owed a teacher grade: an
 * ungraded written answer, a rubric with criteria left unscored (M12 decision
 * 8), a recording slot awaiting a decision, or an unscanned paper answer.
 *
 * Unanswered written questions are NOT included: a blank is a genuine 0, not
 * something the teacher still owes a grade for.
 */
export function awaitingGradeQuestionIds(
  r: QuizResponse,
  questions: QuizQuestion[],
  /** `QuizSession.paperWrittenQuestionIds`: unscanned paper answers are owed a grade. */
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
  // Same shared dedup as getEarnedPoints, so both pick the same representative
  // answer when arrayUnion races (or a genuine retake) duplicate a questionId.
  const representative = selectRepresentativeAnswers(r.answers ?? []);
  for (const ans of representative.values()) {
    const q = qMap.get(ans.questionId);
    if (!q || out.has(q.id) || r[NOT_CHOSEN]?.includes(q.id)) continue;
    const manualGrade = scoringGradeFor(r.grading, q);
    const grade = applyMediaSlots(
      q,
      r,
      gradeAnswer(
        questionForResponse(q, r, fibGrading),
        ans.answer,
        manualGrade,
        fibAnswersForResponse(fibGrading, r, q.id),
        gradingPaperTranscript(q, r, ans)
      )
    );
    if (grade.state === 'awaiting-grade') out.add(q.id);
  }
  // A capture-unavailable slot has an `unresponded` marker, so it is skipped
  // by the representative loop above; it still owes the teacher a decision.
  for (const q of questions) {
    if (
      q.recording &&
      !out.has(q.id) &&
      collectMediaSlots(q, r).some(
        (slot) => resolveSlotState(slot) === 'awaiting-grade'
      )
    )
      out.add(q.id);
  }
  return out;
}

/**
 * Whether any question on the response is still awaiting a teacher grade.
 *
 * Its score leaves those questions out (`getResponseScoreBreakdown`), so the
 * number will change once they're graded. Gradebook pushes must omit these
 * responses entirely (a phantom partial score in a real gradebook is
 * persistent and hard to notice), and every surface that renders the score
 * must mark it.
 */
export function isResponseAwaitingGrade(
  r: QuizResponse,
  questions: QuizQuestion[],
  /** `QuizSession.paperWrittenQuestionIds`: unscanned paper answers are owed a grade. */
  paperWrittenQuestionIds?: readonly string[]
): boolean {
  return (
    awaitingGradeQuestionIds(r, questions, paperWrittenQuestionIds).size > 0
  );
}

/**
 * Responses eligible for a one-time push of FINAL scores (Scoreboard, gradebook).
 * Drops what can't be scored yet and what's still awaiting a teacher grade — a
 * phantom 0 published as final is the failure mode. Live in-session views rank
 * provisional totals instead and must NOT use this.
 */
export function selectPushableResponses(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  paperWrittenQuestionIds?: readonly string[]
): QuizResponse[] {
  return responses.filter(
    (r) =>
      canScoreResponse(r, questions) &&
      !isResponseAwaitingGrade(r, questions, paperWrittenQuestionIds)
  );
}

/**
 * Composite-key separator used by `buildPinToNameMap` /
 * `buildPinToExportNameMap`. Map keys are `${classPeriod}${PIN_KEY_SEP}${pin}`
 * so that the same PIN in two different rosters resolves to two different
 * students. U+0001 (Start of Heading) is highly unlikely to appear in a
 * roster name or a PIN — PINs are zero-padded numerics, and roster name
 * inputs in the SPART Board UIs don't surface control characters. Treat
 * the separator as a soft guarantee, not a hard input invariant; if a
 * pathological roster name ever embeds U+0001 the worst outcome is a
 * lookup miss (resolved as `PIN <n>`), which is the visible-failure mode
 * we already prefer.
 */
const PIN_KEY_SEP = '';

function makePinKey(classPeriod: string, pin: string): string {
  return `${classPeriod}${PIN_KEY_SEP}${pin}`;
}

// Former-PIN entries: key `${FORMER}${pinKey}`, value `${retiredAtMs}${FORMER}${name}`.
const FORMER = '\u0002';
// The earlier of the server and student stamps, since a backfilled server stamp can be late.
const formerCutoff = (server?: number, own?: number): number =>
  server !== undefined && own !== undefined
    ? Math.min(server, own)
    : (server ?? own ?? LEGACY_FORMER_PINS_AT);

/** The name on a former-PIN entry, only for a response joined before that PIN was retired. */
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

/** A sign-in-length PIN must match exactly; zero-stripping would let a shorter typed PIN borrow it. */
const isShortPin = (pin: string) => pin.replace(/[^a-z0-9]/gi, '').length < 6;

/**
 * Module-scoped dedupe for the legacy-fallback ambiguity warn in
 * `resolvePinName`. Without this, a live monitor with many anonymous PIN
 * joiners on a session that pre-dates per-period scoping would emit the
 * warn on every render — hundreds per minute. Cleared between tests via
 * the exported `__resetPinNameWarnDedupe`.
 */
const warnedAmbiguities = new Set<string>();

/** Reset the ambiguity-warn dedupe state. Test-only. */
export function __resetPinNameWarnDedupe(): void {
  warnedAmbiguities.clear();
}

/**
 * Look up the roster name for a `(classPeriod, pin)` pair.
 *
 * Resolution order:
 *   1. Period-scoped composite key — the correct path. When `classPeriod`
 *      is provided we ONLY trust this tier; a miss returns `undefined`
 *      so the caller renders `PIN <n>` rather than risk a wrong-period
 *      collision via suffix scan.
 *   2. Composite-key suffix scan — only when `classPeriod` is missing
 *      (legacy SSO and pre-period-scoping responses). When more than
 *      one distinct candidate matches the same PIN the function still
 *      returns the first hit (preserves pre-PR behavior) but emits a
 *      `console.warn` so observability picks up the ambiguity.
 *   3. Bare-PIN flat lookup — for older callers and tests that build
 *      maps without composite keys. Also gated on missing `classPeriod`.
 *
 * Both zero-padded (`"01"`) and stripped (`"1"`) PIN forms are accepted.
 * A retired PIN (`formerPins`) names its student only when `joinedAt` predates the retirement.
 */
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
    // classPeriod was provided but nothing matched. Don't fall through to
    // the legacy suffix scan: a wrong-period response (typo, deleted
    // roster, drift between periodNames and rosters) would otherwise
    // resolve to whichever student happens to share the PIN in any
    // roster, attributing the wrong name confidently. Returning
    // undefined surfaces the mismatch as `PIN <n>` in the UI.
    return undefined;
  }

  // Tier 2 — legacy / SSO path with no classPeriod. Detect ambiguity so
  // observability can flag PIN collisions across rosters.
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
    // Dedupe by `(pin, sorted-candidates)` so a live monitor with N legacy
    // PIN-only joiners that all hit the same collision warns once, not
    // once per render × per response. The set survives the JS context;
    // tests that need fresh warns should call `__resetPinNameWarnDedupe`.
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

  // Tier 3 — bare-PIN map (hand-built, older callers, tests).
  for (const v of variants) {
    const hit = map[v];
    if (hit) return hit;
  }

  return undefined;
}

/**
 * Build a (classPeriod, PIN) → student full-name lookup from matching
 * rosters. Accepts an array of period names to support multi-class
 * assignments. Keys are composite (see `PIN_KEY_SEP`); always look up via
 * `resolvePinName`, never index the map directly.
 */
export function buildPinToNameMap(
  rosters: ClassRoster[],
  periodNames?: string[]
): Record<string, string> {
  return buildRosterPinMap(rosters, periodNames, (s) =>
    [s.firstName, s.lastName].filter(Boolean).join(' ')
  );
}

/**
 * Build a (classPeriod, PIN) → student name lookup formatted for spreadsheet
 * export: "Last, First" when both names exist, just first or last name alone
 * otherwise. Keys are composite (see `PIN_KEY_SEP`); always look up via
 * `resolvePinName`.
 */
export function buildPinToExportNameMap(
  rosters: ClassRoster[],
  periodNames?: string[]
): Record<string, string> {
  return buildRosterPinMap(rosters, periodNames, lastFirst);
}

/** Current PINs win; a replaced PIN (`formerPins`) names its student only on responses joined before it was replaced. */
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

/**
 * Build scoreboard teams from quiz responses.
 *
 * `byStudentUid` (optional) supplies ClassLink names for SSO `studentRole`
 * joiners that have no `pin`. When omitted, SSO rows fall back to the
 * generic `Student` label (see `resolveResponseDisplayName`). For pin-mode
 * scoreboards SSO rows render their resolved name regardless of mode,
 * because the literal `PIN undefined` is never useful.
 */
export function buildScoreboardTeams(
  completedResponses: QuizResponse[],
  questions: QuizQuestion[],
  mode: 'pin' | 'name',
  pinToName: Record<string, string>,
  session?: QuizSession | null,
  byStudentUid?: Map<string, StudentName>,
  fibGrading?: FibGradingContext | null
): ScoreboardTeam[] {
  // A Review game ranks by its server-graded points (plan D31).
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

/**
 * Build ranked leaderboard entries for student-facing live leaderboard views.
 *
 * Mirrors `buildScoreboardTeams` for SSO support: `byStudentUid` resolves
 * names for `studentRole` joiners. The leaderboard's `pin` field stays
 * optional in the entry type — students see `name` (or `Student` fallback).
 */
export function buildLiveLeaderboard(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  session: QuizScoringSession,
  pinToName: Record<string, string>,
  byStudentUid?: Map<string, StudentName>,
  fibGrading?: FibGradingContext | null,
  /** Rows kept; null keeps everyone (Review ranks the whole class). */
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
        // `pin` is set only for anonymous joiners; SSO joiners use `studentUid`
        // for self-identification on the student-side leaderboard view.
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

/** Review game ranks from server-graded points (`response.game`), everyone included. */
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

/** Entries safe for the any-reader session doc: no roster PINs, names for the top 10 only. */
export function toBroadcastLeaderboard(
  entries: QuizLeaderboardEntry[]
): QuizLeaderboardEntry[] {
  return entries.map(({ pin, name, ...rest }) =>
    rest.rank <= 10 && name && !(pin && name === `PIN ${pin}`)
      ? { ...rest, name }
      : rest
  );
}

/** Where live scores go: the connected Scoreboard, else the remembered one, else the first free one on the board. */
export const liveScoreboardTarget = <
  W extends { id: string; type: string; config?: unknown },
>(
  widgets: readonly W[] | undefined,
  connectedId: string | undefined,
  rememberedId: string | undefined,
  /** Scoreboards another widget leads through a connection; never taken over. */
  takenIds?: ReadonlySet<string>,
  ownerId?: string
): W | undefined => {
  if (connectedId) return widgets?.find((w) => w.id === connectedId);
  const free = (w: W) => w.type === 'scoreboard' && !takenIds?.has(w.id);
  if (!rememberedId) return widgets?.find(free);
  if (!takenIds?.has(rememberedId))
    return widgets?.find((w) => w.id === rememberedId);
  // A remembered Scoreboard another widget now leads gives way to one this widget made, never someone else's.
  return widgets?.find(
    (w) =>
      free(w) &&
      !!ownerId &&
      (w.config as { liveQuizWidgetId?: string } | undefined)
        ?.liveQuizWidgetId === ownerId
  );
};
