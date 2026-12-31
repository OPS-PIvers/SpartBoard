import { compactLevel2 } from '@/functions/src/shared/quizModificationLevels';
import {
  type QuizQuestion,
  type QuizQuestionType,
  isFreeResponseType,
} from '@/types';
import { canNeedPartA } from '@/utils/quizPartGroups';
import {
  countTextBlanks,
  fibBlankCount,
  isMultiBlank,
  joinBlanks,
  reshapeFibBlanks,
} from '@/utils/quizFibBlanks';

export const QUESTION_TYPES: {
  value: QuizQuestionType;
  label: string;
}[] = [
  {
    value: 'MC',
    label: 'Multiple Choice',
  },
  {
    value: 'FIB',
    label: 'Fill in the Blank',
  },
  {
    value: 'MA',
    label: 'Choose All That Apply',
  },
  {
    value: 'Matching',
    label: 'Matching',
  },
  {
    value: 'Ordering',
    label: 'Ordering',
  },
  {
    value: 'Categorize',
    label: 'Categorize',
  },
  {
    value: 'free-response',
    label: 'Free Response',
  },
];

export function fibPromptUpdate(
  q: QuizQuestion,
  text: string
): Partial<QuizQuestion> {
  if (q.type !== 'FIB') return { text };
  const blanks = countTextBlanks(text);
  if (isMultiBlank(q)) {
    return blanks === fibBlankCount(q)
      ? { text }
      : { text, ...reshapeFibBlanks(q, blanks), ...reshapeChoices(q, blanks) };
  }
  const grew = blanks > countTextBlanks(q.text);
  if (blanks < 2 || !grew) return { text };
  return { text, ...reshapeFibBlanks(q, blanks), ...reshapeChoices(q, blanks) };
}

function reshapeChoices(
  q: QuizQuestion,
  blanks: number
): Partial<QuizQuestion> {
  if (q.blankType !== 'dropdown') return {};
  const count = Math.max(1, blanks);
  return {
    blankChoices: Array.from(
      { length: count },
      (_, i) => q.blankChoices?.[i] ?? { choices: ['', ''] }
    ),
  };
}

export function questionTypeChangeUpdates(
  q: QuizQuestion,
  nextType: QuizQuestionType,
  {
    mediaResponseAllowed,
    stashedPoints,
  }: { mediaResponseAllowed: boolean; stashedPoints?: number }
): Partial<QuizQuestion> | null {
  if (nextType === 'MC' && q.type === 'MA') return null;
  const isWritten = isFreeResponseType(nextType);
  const droppingRubric = !isWritten && !!q.rubricSnapshot;
  const droppingRecording = mediaResponseAllowed && !isWritten && !!q.recording;
  return {
    type: nextType,
    teacherScored: undefined,
    incorrectAnswers: nextType === 'MC' || nextType === 'MA' ? ['', ''] : [],
    alternateAnswers: undefined,
    blankAlternates: undefined,
    calc: undefined,
    optionOrder: undefined,
    ...(nextType === 'MC' || nextType === 'MA'
      ? {}
      : { keepOptionOrder: undefined }),
    correctAnswer:
      nextType === 'FIB' && countTextBlanks(q.text) >= 2
        ? joinBlanks(Array(countTextBlanks(q.text)).fill(''))
        : '',
    matchingDistractors: undefined,
    ...(canNeedPartA({ type: nextType }) ? {} : { needsPartA: undefined }),
    orderingCredit: undefined,
    selectCount: undefined,
    categories:
      nextType === 'Categorize' ? ['Category 1', 'Category 2'] : undefined,
    orderingImages: undefined,
    answerImages: undefined,
    matchingTermImages: undefined,
    imageOnlyAnswers: undefined,
    placeholder: isWritten ? q.placeholder : undefined,
    maxWords: isWritten ? q.maxWords : undefined,
    noSpellCheck: isWritten ? q.noSpellCheck : undefined,
    answerKeyboard:
      isWritten || nextType === 'FIB' ? q.answerKeyboard : undefined,
    rubricId: isWritten ? q.rubricId : undefined,
    rubricSnapshot: isWritten ? q.rubricSnapshot : undefined,
    rubricVisibleToStudents: isWritten ? q.rubricVisibleToStudents : undefined,
    modifiedRubricId: isWritten ? q.modifiedRubricId : undefined,
    modifiedRubricSnapshot: isWritten ? q.modifiedRubricSnapshot : undefined,
    modifiedLevel2: isWritten
      ? q.modifiedLevel2
      : compactLevel2({
          ...q.modifiedLevel2,
          rubricSnapshot: undefined,
          rubricId: undefined,
        }),
    ...(droppingRubric ? { points: stashedPoints ?? q.points ?? 1 } : {}),
    ...(droppingRecording
      ? {
          recording: undefined,
          timeLimit: q.recording?.priorTimeLimit ?? q.timeLimit,
        }
      : {}),
  };
}

export function teacherScoredUpdates(
  q: QuizQuestion,
  stashedPoints?: number
): Partial<QuizQuestion> {
  return {
    ...questionTypeChangeUpdates(q, 'free-response', {
      mediaResponseAllowed: true,
      stashedPoints,
    }),
    teacherScored: true,
    timeLimit: 0,
    recording: undefined,
    placeholder: undefined,
    minWords: undefined,
    maxWords: undefined,
    enforceWordLimit: undefined,
    noSpellCheck: undefined,
    answerKeyboard: undefined,
  };
}

export function teacherScoredQuestion(): QuizQuestion {
  return {
    id: crypto.randomUUID(),
    timeLimit: 0,
    text: '',
    type: 'free-response',
    teacherScored: true,
    correctAnswer: '',
    incorrectAnswers: [],
    points: 1,
  };
}
