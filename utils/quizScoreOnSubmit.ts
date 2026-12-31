import { calcModifiedNeedsAnswer } from '@/functions/src/shared/quizCalculated';
import { isFreeResponseType, type CalcSpec, type QuizQuestion } from '@/types';
import { isTeacherScored } from '@/utils/quizTeacherScored';
import { questionHasRecordingSlot } from '@/utils/mediaGrading';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import { modifiedPartsFor } from '@/functions/src/shared/quizModificationLevels';

export const SCORE_ON_SUBMIT_KEY_DOC = 'answers';

export interface ScoreOnSubmitKeyQuestion {
  id: string;
  type: QuizQuestion['type'];
  points: number;
  correctAnswer: string;
  incorrectAnswers: string[];
  alternateAnswers?: string[];
  blankAlternates?: QuizQuestion['blankAlternates'];
  allowPartialCredit?: boolean;
  partGroup?: string;
  needsPartA?: true;
  orderingCredit?: 'position';
  recording?: true;
  teacherScored?: true;
  calc?: QuizQuestion['calc'];
}

export function questionNeedsManualGrading(
  q: Pick<QuizQuestion, 'type' | 'recording'>
): boolean {
  return isFreeResponseType(q.type) || questionHasRecordingSlot(q);
}

export function quizNeedsManualGrading(
  questions: readonly Pick<QuizQuestion, 'type' | 'recording'>[]
): boolean {
  return questions.some(questionNeedsManualGrading);
}

export function buildScoreOnSubmitKey(
  questions: QuizQuestion[]
): ScoreOnSubmitKeyQuestion[] {
  return dedupeQuestionsById(questions).map((q) => ({
    id: q.id,
    type: q.type,
    points: q.points ?? 1,
    correctAnswer: q.correctAnswer ?? '',
    incorrectAnswers: q.incorrectAnswers ?? [],
    ...(q.alternateAnswers && q.alternateAnswers.length > 0
      ? { alternateAnswers: q.alternateAnswers }
      : {}),
    ...(q.blankAlternates && q.blankAlternates.length > 0
      ? { blankAlternates: q.blankAlternates }
      : {}),
    ...(q.allowPartialCredit ? { allowPartialCredit: true } : {}),
    ...(q.partGroup ? { partGroup: q.partGroup } : {}),
    ...(q.needsPartA ? { needsPartA: true as const } : {}),
    ...(q.orderingCredit ? { orderingCredit: q.orderingCredit } : {}),
    ...(questionHasRecordingSlot(q) ? { recording: true as const } : {}),
    ...(isTeacherScored(q) ? { teacherScored: true as const } : {}),
    ...(q.type === 'FIB' && q.calc ? { calc: calcForKey(q.calc, q) } : {}),
  }));
}

export function mergeScoreOnSubmitKey(
  existing: unknown,
  questions: QuizQuestion[]
): unknown[] {
  const fresh = new Map(buildScoreOnSubmitKey(questions).map((k) => [k.id, k]));
  return (Array.isArray(existing) ? existing : []).map((entry: unknown) => {
    const id =
      typeof entry === 'object' && entry !== null
        ? (entry as { id?: unknown }).id
        : undefined;
    return (typeof id === 'string' ? fresh.get(id) : undefined) ?? entry;
  });
}

function calcForKey(
  calc: CalcSpec,
  q: Pick<
    QuizQuestion,
    | 'text'
    | 'modifiedText'
    | 'modifiedStimulusIds'
    | 'modifiedPromptAudio'
    | 'modifiedRubricSnapshot'
    | 'modifiedRubricId'
    | 'calc'
    | 'modifiedLevel2'
  >
): CalcSpec {
  const { modifiedAnswer, level2Answer: _stale, ...rest } = calc;
  const level2 = modifiedPartsFor(q, 2);
  return {
    ...rest,
    ...(modifiedAnswer && calcModifiedNeedsAnswer(q.modifiedText, calc, q.text)
      ? { modifiedAnswer }
      : {}),
    ...(level2.answer && calcModifiedNeedsAnswer(level2.text, calc, q.text)
      ? { level2Answer: level2.answer }
      : {}),
  };
}
