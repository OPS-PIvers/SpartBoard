import { countTextBlanks } from './quizFibBlanks';
/**
 * Student-side application of a `StudentOverride` to a quiz session's public
 * questions (M17 spec §5 C3). Kept out of `QuizStudentApp.tsx` so the subset
 * math is independently unit-testable.
 */

import type {
  LocalizedQuestionStrings,
  QuizPublicQuestion,
  QuizStimulus,
  RevealedRubrics,
  StudentOverride,
} from '@/types';
import type { StudentVersionServed } from '@/utils/supportStaff/contract';
import { isTranslatableQuestionType } from '@/config/quizTranslation';
import { reindexChoiceArray } from './quizLocalizedArrays';
import {
  modifiedPartsFor,
  withModificationLevel,
  type ServedModificationLevel,
} from './quizModificationLevels';

/**
 * Filter `publicQuestions` down to the student's served subset. Preserves
 * the original order; returns the input array unchanged when no subset
 * override is set (the common, unmodified-assignment case).
 */
export function serveQuestionSubset(
  publicQuestions: QuizPublicQuestion[],
  questionIds: string[] | undefined
): QuizPublicQuestion[] {
  if (!questionIds) return publicQuestions;
  const idSet = new Set(questionIds);
  return publicQuestions.filter((q) => idSet.has(q.id));
}

/**
 * Remove hidden MC choices from a served question. `QuizPublicQuestion.choices`
 * carries no stable per-option id (choices are pre-shuffled server-side with
 * the correct answer's identity deliberately unknown), so
 * `StudentOverride.hiddenOptionIdsByQuestion` values are the option's literal
 * text — the teacher client translates the B2 editor's structured option ids
 * to text at save time (`utils/quizHiddenOptions.ts`), which is also where
 * hiding the correct answer is refused. Nothing to re-check here.
 */
export function applyHiddenOptions(
  question: QuizPublicQuestion,
  hiddenOptionIdsByQuestion: StudentOverride['hiddenOptionIdsByQuestion']
): QuizPublicQuestion {
  const hidden = hiddenOptionIdsByQuestion?.[question.id];
  if (!hidden || hidden.length === 0 || !question.choices) return question;
  const hiddenSet = new Set(hidden);
  const kept = question.choices
    .map((c, i) => (hiddenSet.has(c) ? -1 : i))
    .filter((i) => i >= 0);
  if (kept.length === question.choices.length) return question;
  return reindexChoiceArray(question, 'choices', kept);
}

/** The student's level's modified prompt, recording and stimuli in place of the originals, in every language until it has its own translation. */
export function applyModifiedWording(
  original: QuizPublicQuestion,
  level: ServedModificationLevel
): QuizPublicQuestion {
  if (level === 0) return original;
  const question = withModificationLevel(original, level);
  let out = question.modifiedStimulusIds?.length
    ? { ...question, stimulusIds: question.modifiedStimulusIds }
    : question;
  const text = question.modifiedText;
  if (!text) {
    // A recording-only modified prompt keeps the original words.
    return question.modifiedPromptAudio
      ? { ...out, promptAudio: question.modifiedPromptAudio }
      : out;
  }
  // Fill-in-the-blank wording must keep the same blanks, or the boxes misnumber.
  if (
    question.type === 'FIB' &&
    countTextBlanks(text) !== countTextBlanks(question.text)
  )
    return out;
  const localized = question.localized
    ? Object.fromEntries(
        Object.entries(question.localized).map(([loc, strings]) => [
          loc,
          { ...strings, text },
        ])
      )
    : undefined;
  // The original recording speaks the original words, so it never plays over modified ones.
  const { promptAudio: _original, ...rest } = out;
  out = {
    ...rest,
    text,
    ...(localized ? { localized } : {}),
    ...(question.modifiedPromptAudio
      ? { promptAudio: question.modifiedPromptAudio }
      : {}),
  };
  return out;
}

/** Swaps in the full rubric published with results for one the teacher hid while answering. */
export function applyRevealedRubric(
  question: QuizPublicQuestion,
  revealed: RevealedRubrics[string] | undefined
): QuizPublicQuestion {
  if (!revealed || !question.rubricSnapshot) return question;
  return { ...question, rubricSnapshot: revealed.rubric };
}

/** The student's level's modified rubric in place of the original, in every language until it has its own translation. */
export function applyModifiedRubric(
  question: QuizPublicQuestion,
  level: ServedModificationLevel
): QuizPublicQuestion {
  if (level === 0) return question;
  const rubric = modifiedPartsFor(question, level).rubricSnapshot;
  if (!rubric || !question.rubricSnapshot) return question;
  const localized = question.localized
    ? Object.fromEntries(
        Object.entries(question.localized).map(([loc, strings]) => [
          loc,
          strings.rubricSnapshot
            ? { ...strings, rubricSnapshot: rubric }
            : strings,
        ])
      )
    : undefined;
  return {
    ...question,
    rubricSnapshot: rubric,
    ...(localized ? { localized } : {}),
  };
}

const LOCALIZED_ARRAY_FIELDS = [
  'choices',
  'matchingLeft',
  'matchingRight',
  'orderingItems',
] as const;

/**
 * The active locale's display strings, or `null` to render English. Staleness
 * and review are gated at publish; this rejects what would render half-English.
 */
export function serveLocalizedQuestion(
  q: QuizPublicQuestion,
  locale: string | undefined
): LocalizedQuestionStrings | null {
  if (!locale) return null;
  // Serve nothing for a type excluded from translation (FIB is now included).
  if (!isTranslatableQuestionType(q.type)) return null;
  const entry = q.localized?.[locale];
  if (!entry) return null;
  // An empty stem is a half-translation; the server rejects it too.
  if (!entry.text?.trim() && q.text.trim()) return null;
  // Whole-question fallback (§4.6): a translated stem over English options is worse than English.
  for (const field of LOCALIZED_ARRAY_FIELDS) {
    if (q[field]?.length && !entry[field]?.length) return null;
  }
  // Free response: an untranslated rubric or placeholder is the same half-English mix.
  if (q.placeholder && !entry.placeholder) return null;
  if (q.rubricSnapshot && !entry.rubricSnapshot) return null;
  return entry;
}

/**
 * Apply a per-student extended-time multiplier to a question's time limit.
 * `0` (no limit) is always left alone — extending "unlimited" is a no-op.
 */
export function applyTimeMultiplier(
  seconds: number,
  multiplier: StudentOverride['timeMultiplier']
): number {
  if (!seconds || seconds <= 0) return seconds;
  if (multiplier === 'unlimited') return 0;
  if (multiplier === 1.5 || multiplier === 2)
    return Math.round(seconds * multiplier);
  return seconds;
}

/** "40 of 60 questions" for a student served a teacher-cut subset; null for the full quiz or a bank-drawn version. */
export function reducedQuestionsLabel(
  servedQuestionIds: readonly string[] | undefined,
  questions: readonly { id: string }[],
  hasBankSlots: boolean
): string | null {
  if (hasBankSlots || !servedQuestionIds?.length) return null;
  const all = new Set(questions.map((q) => q.id));
  const served = new Set(servedQuestionIds.filter((id) => all.has(id)));
  if (served.size === 0 || served.size >= all.size) return null;
  return `${served.size} of ${all.size} questions`;
}

/** S16: a support staff or teacher Student version in place of the wording and stimuli; it sits over the modified version. */
export function applyStudentVersion(
  question: QuizPublicQuestion,
  served: StudentVersionServed | undefined
): QuizPublicQuestion {
  const v = served?.[question.id];
  if (!v) return question;
  let out = v.stimuli.length
    ? { ...question, stimulusIds: v.stimuli.map((s) => s.id) }
    : question;
  const text = v.text;
  if (!text) return out;
  if (
    question.type === 'FIB' &&
    countTextBlanks(text) !== countTextBlanks(question.text)
  )
    return out;
  const localized = question.localized
    ? Object.fromEntries(
        Object.entries(question.localized).map(([loc, strings]) => [
          loc,
          { ...strings, text },
        ])
      )
    : undefined;
  // A recording of other words never plays over the Student version.
  const { promptAudio: _recording, ...rest } = out;
  out = { ...rest, text, ...(localized ? { localized } : {}) };
  return out;
}

/** The session's stimuli plus this student's Student version pictures and passages. */
export function withStudentVersionStimuli(
  stimuli: QuizStimulus[] | undefined,
  served: StudentVersionServed | undefined
): QuizStimulus[] | undefined {
  if (!served) return stimuli;
  const extra: QuizStimulus[] = Object.values(served).flatMap((v) =>
    v.stimuli.map((s) => ({
      id: s.id,
      type: s.type,
      url: s.url,
      label: '',
      ...(s.type === 'text' ? { text: s.text ?? '' } : {}),
    }))
  );
  return extra.length ? [...(stimuli ?? []), ...extra] : stimuli;
}
