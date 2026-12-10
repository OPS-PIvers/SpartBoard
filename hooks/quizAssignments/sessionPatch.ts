import { deleteField } from 'firebase/firestore';
import type { QuizScoreVisibility } from '@/types';
import { clampQuizTimeLimitMinutes } from '@/utils/quizTimeLimit';
import { isFocusLevel } from '@/utils/pageProtections';
import {
  RESULTS_PROTECTION_DEFAULTS,
  type QuizResponse,
  type QuizSessionOptions,
  type ResultsProtection,
} from '@/types';

export const HAND_RAISE_GATE_TIMEOUT_MS = 5000;

/** True while a signed-in teacher's profile, org membership or permissions are still loading. */
export function isHandRaiseGatePending(
  ctx:
    | {
        user?: unknown;
        profileLoaded?: boolean;
        roleResolved?: boolean;
        featurePermissionsLoaded?: boolean;
      }
    | null
    | undefined
): boolean {
  if (!ctx?.user) return false;
  return (
    ctx.profileLoaded === false ||
    ctx.roleResolved === false ||
    ctx.featurePermissionsLoaded === false
  );
}

type SessionGates = {
  timeLimitOn: boolean;
  scoreOnSubmitOn: boolean;
  stimulusQuotesOn: boolean;
  /** Flag quiz-passage-tools; absent reads as off. */
  passageToolsOn?: boolean;
  pageProtectionsOn: boolean;
  /** Flag previous-attempt-answers; absent reads as off. */
  previousAnswersOn?: boolean;
  /** False for a Quiz assessment: game extras are written off. */
  reviewGame: boolean;
};

/** Options mirrored onto the session doc; a `gate` limits writing only, since a clear always moves toward off. */
const MIRRORED_OPTIONS: ReadonlyArray<{
  key: keyof QuizSessionOptions;
  gate?:
    | 'stimulusQuotesOn'
    | 'passageToolsOn'
    | 'scoreOnSubmitOn'
    | 'previousAnswersOn'
    | 'reviewGame';
}> = [
  { key: 'tabWarningsEnabled' },
  { key: 'tabWarningThreshold' },
  { key: 'tabAwayLimitSeconds' },
  { key: 'tabAwayAutoSubmit' },
  { key: 'blockCopyPaste' },
  { key: 'allowStimulusQuotes', gate: 'stimulusQuotesOn' },
  { key: 'allowStimulusHighlights', gate: 'passageToolsOn' },
  { key: 'allowLineReader', gate: 'passageToolsOn' },
  { key: 'showResultToStudent' },
  { key: 'showCorrectAnswerToStudent' },
  { key: 'showCorrectOnBoard' },
  { key: 'showLearningTargets' },
  { key: 'showExplanations' },
  { key: 'speedBonusEnabled', gate: 'reviewGame' },
  { key: 'streakBonusEnabled', gate: 'reviewGame' },
  { key: 'showPodiumBetweenQuestions', gate: 'reviewGame' },
  { key: 'soundEffectsEnabled', gate: 'reviewGame' },
  { key: 'shuffleQuestions' },
  { key: 'shuffleAnswerOptions' },
  { key: 'readAloudAll' },
  { key: 'showScoreOnSubmit', gate: 'scoreOnSubmitOn' },
  { key: 'showRightWrongOnSubmit', gate: 'scoreOnSubmitOn' },
  { key: 'showPreviousAnswers', gate: 'previousAnswersOn' },
  { key: 'showPreviousVerdicts', gate: 'previousAnswersOn' },
  { key: 'allowPreviousAnswerCopy', gate: 'previousAnswersOn' },
];

/** Flatten session-option toggles onto the session doc's mirror fields. */
export function sessionOptionsToSessionPatch(
  o: QuizSessionOptions,
  gates: SessionGates,
  /** Edit path: a key present with no value clears the session field. */
  clearRemoved = false
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const { key, gate } of MIRRORED_OPTIONS) {
    const value = o[key];
    if (value === undefined) continue;
    if (gate === 'reviewGame') patch[key] = gates.reviewGame && !!value;
    else if (!gate || gates[gate]) patch[key] = value;
  }
  if (gates.pageProtectionsOn) {
    if (o.blockCopyPaste !== undefined) patch.blockPrint = o.blockCopyPaste;
    // Turning "Require fullscreen" off sends the key as undefined.
    if ('focusLevel' in o)
      patch.focusLevel = isFocusLevel(o.focusLevel)
        ? o.focusLevel
        : deleteField();
  }
  if (o.timeLimitMinutes != null && gates.timeLimitOn)
    patch.timeLimitMinutes = clampQuizTimeLimitMinutes(o.timeLimitMinutes);
  else if (
    clearRemoved &&
    gates.timeLimitOn &&
    'timeLimitMinutes' in o &&
    o.timeLimitMinutes == null
  )
    patch.timeLimitMinutes = deleteField();
  if (clearRemoved) {
    for (const { key } of MIRRORED_OPTIONS)
      if (key in o && o[key] == null) patch[key] = deleteField();
    if (
      gates.pageProtectionsOn &&
      'blockCopyPaste' in o &&
      o.blockCopyPaste == null
    )
      patch.blockPrint = deleteField();
  }
  // `handRaiseEnabled` is deliberately NOT mirrored: it is resolved against the
  // admin gate at create time only, so a later patch (e.g. a PLC sync) can't
  // switch raise hand on inside a force-off building. Running sessions keep
  // the value they were created with.
  return patch;
}

/** Create path: the previous-answer switches, only with the flag, more than one attempt and the first switch on. */
export function previousAnswersSessionFields(
  on: boolean,
  o: Pick<
    QuizSessionOptions,
    'showPreviousAnswers' | 'showPreviousVerdicts' | 'allowPreviousAnswerCopy'
  >,
  attemptLimit: number | null | undefined
): {
  showPreviousAnswers?: true;
  showPreviousVerdicts?: true;
  allowPreviousAnswerCopy?: true;
} {
  if (!on || attemptLimit === 1 || o.showPreviousAnswers !== true) return {};
  return {
    showPreviousAnswers: true,
    ...(o.showPreviousVerdicts === true ? { showPreviousVerdicts: true } : {}),
    ...(o.allowPreviousAnswerCopy === true
      ? { allowPreviousAnswerCopy: true }
      : {}),
  };
}

/** Protection for results shown on submit: only with per-question results on (flag submit-results-publish). */
export function submitResultsProtection(
  o: Pick<
    QuizSessionOptions,
    'showScoreOnSubmit' | 'showRightWrongOnSubmit' | 'resultsProtection'
  >
): ResultsProtection | null {
  if (o.showScoreOnSubmit !== true || o.showRightWrongOnSubmit !== true)
    return null;
  return o.resultsProtection ?? RESULTS_PROTECTION_DEFAULTS;
}

/** Create path: the session's `protection` field for on-submit results, or nothing. */
export function submitProtectionField(
  o: Parameters<typeof submitResultsProtection>[0]
): { protection?: ResultsProtection } {
  const protection = submitResultsProtection(o);
  return protection ? { protection } : {};
}

/** Settings edit: the new results protection, a clear, or undefined to leave it alone. */
export function submitProtectionEdit(
  row:
    | {
        sessionOptions?: QuizSessionOptions;
        scoreVisibility?: QuizScoreVisibility;
      }
    | undefined,
  edits: Partial<Record<keyof QuizSessionOptions, unknown>> | undefined,
  on: boolean
): ResultsProtection | ReturnType<typeof deleteField> | undefined {
  if (!on || !row || !edits) return undefined;
  const touched = (
    [
      'showScoreOnSubmit',
      'showRightWrongOnSubmit',
      'resultsProtection',
    ] as const
  ).some((k) => k in edits);
  if (!touched) return undefined;
  const pick = <K extends keyof QuizSessionOptions>(k: K) =>
    (k in edits ? edits[k] : row.sessionOptions?.[k]) as QuizSessionOptions[K];
  const next = submitResultsProtection({
    showScoreOnSubmit: pick('showScoreOnSubmit'),
    showRightWrongOnSubmit: pick('showRightWrongOnSubmit'),
    resultsProtection: pick('resultsProtection'),
  });
  if (next) return next;
  // A published class keeps the protection it was published with.
  const published = (row.scoreVisibility ?? 'none') !== 'none';
  return published ? undefined : deleteField();
}

/** Publish and Unpublish set the matching on-submit switches, so the Results step reads the same level. */
export function publishSubmitLevelWrites(
  visibility: QuizScoreVisibility,
  protection: ResultsProtection | undefined,
  apply: boolean
): { session: Record<string, unknown>; assignment: Record<string, unknown> } {
  if (!apply) return { session: {}, assignment: {} };
  const score = visibility !== 'none';
  const perQuestion =
    visibility === 'score-and-responses' ||
    visibility === 'score-responses-and-answers';
  return {
    session: {
      showScoreOnSubmit: score,
      showRightWrongOnSubmit: perQuestion,
    },
    assignment: {
      'sessionOptions.showScoreOnSubmit': score,
      'sessionOptions.showRightWrongOnSubmit': perQuestion,
      ...(score
        ? { 'sessionOptions.resultsProtection': protection ?? null }
        : {}),
    },
  };
}

/** True when a response holds a handwritten paper answer the worker or an edit can rewrite. */
export function hasPaperWrittenAnswer(data: QuizResponse): boolean {
  return (
    Array.isArray(data.answers) &&
    data.answers.some((a) => a?.paperTranscript !== undefined)
  );
}

/** Handwritten paper answers still waiting on a transcript across a set of responses. */
export function countPendingPaperTranscripts(
  responses: QuizResponse[]
): number {
  let pending = 0;
  for (const r of responses) {
    if (!Array.isArray(r.answers)) continue;
    for (const a of r.answers)
      if (a?.paperTranscript === 'pending') pending += 1;
  }
  return pending;
}
