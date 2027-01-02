import { countTextBlanks } from './quizFibBlanks';

import type {
  LocalizedQuestionStrings,
  QuizPublicQuestion,
  QuizStimulus,
  RevealedRubrics,
  StudentOverride,
} from '@/types';
import type { StudentVersionServed } from '@/functions/src/shared/supportStaff';
import { storedImageSize } from './imageSize';
import { isTranslatableQuestionType } from '@/config/quizTranslation';
import { reindexChoiceArray } from './quizLocalizedArrays';
import {
  modifiedPartsFor,
  withModificationLevel,
  type ServedModificationLevel,
} from '@/functions/src/shared/quizModificationLevels';

export function serveQuestionSubset(
  publicQuestions: QuizPublicQuestion[],
  questionIds: string[] | undefined
): QuizPublicQuestion[] {
  if (!questionIds) return publicQuestions;
  const idSet = new Set(questionIds);
  return publicQuestions.filter((q) => idSet.has(q.id));
}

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
    return question.modifiedPromptAudio
      ? { ...out, promptAudio: question.modifiedPromptAudio }
      : out;
  }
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

export function applyRevealedRubric(
  question: QuizPublicQuestion,
  revealed: RevealedRubrics[string] | undefined
): QuizPublicQuestion {
  if (!revealed || !question.rubricSnapshot) return question;
  return { ...question, rubricSnapshot: revealed.rubric };
}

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
  'categories',
  'categoryCards',
] as const;

export function serveLocalizedQuestion(
  q: QuizPublicQuestion,
  locale: string | undefined
): LocalizedQuestionStrings | null {
  if (!locale) return null;
  if (!isTranslatableQuestionType(q.type)) return null;
  const entry = q.localized?.[locale];
  if (!entry) return null;
  if (!entry.text?.trim() && q.text.trim()) return null;
  for (const field of LOCALIZED_ARRAY_FIELDS) {
    if (q[field]?.length && !entry[field]?.length) return null;
  }
  if (q.placeholder && !entry.placeholder) return null;
  if (q.rubricSnapshot && !entry.rubricSnapshot) return null;
  return entry;
}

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
  const { promptAudio: _recording, ...rest } = out;
  out = { ...rest, text, ...(localized ? { localized } : {}) };
  return out;
}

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
      ...storedImageSize(s),
    }))
  );
  return extra.length ? [...(stimuli ?? []), ...extra] : stimuli;
}
