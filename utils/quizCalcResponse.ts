import {
  servedLevelOf,
  withModificationLevel,
  type ServedModificationLevel,
} from '@/functions/src/shared/quizModificationLevels';
import { NOT_CHOSEN, type QuizQuestion, type QuizResponse } from '@/types';
import { gradeAnswer } from '@/hooks/quizSession/grading';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import { gatePartFor } from '@/utils/quizPartGroups';
import { getResponseDocKey } from '@/hooks/quizSession/responseKeys';
import {
  calcAttemptKey,
  calcModifiedNeedsAnswer,
  calcSeed,
  drawCalcValues,
  fillCalcPrompt,
  formatCalcAnswer,
  withCalcValues,
  type CalcSpec,
  type CalcVariable,
} from '@/functions/src/shared/quizCalculated';

export interface ModifiedSource {
  overridesByStudentUid?: Record<
    string,
    {
      modifiedQuestions?: boolean;
      modificationLevel?: 1 | 2;
      questionIds?: string[];
    }
  > | null;
  sessionMode?: string;
  extraPickScoring?: boolean;
  questions?: readonly QuizQuestion[];
}

export function modificationLevelForResponse(
  response: Pick<QuizResponse, 'studentUid' | 'modificationLevel'>,
  source: ModifiedSource | null | undefined
): ServedModificationLevel {
  if (source?.sessionMode !== 'student') return 0;
  return servedLevelOf(
    response,
    source.overridesByStudentUid?.[response.studentUid]
  );
}

export function isPartGateClosed(
  question: {
    id: string;
    type: string;
    partGroup?: string;
    needsPartA?: boolean;
  },
  response: QuizResponse,
  questions: readonly QuizQuestion[] | undefined,
  overrideQuestionIds?: readonly string[]
): boolean {
  const first = gatePartFor(question, questions);
  if (!first?.correctAnswer?.trim()) return false;
  const served = response.servedQuestionIds?.length
    ? response.servedQuestionIds
    : overrideQuestionIds;
  if (served?.length && !served.includes(first.id)) return false;
  if (response[NOT_CHOSEN]?.includes(first.id)) return false;
  const given = selectRepresentativeAnswers(
    Array.isArray(response.answers) ? response.answers : []
  ).get(first.id);
  const manual = response.grading?.[first.id];
  return !gradeAnswer(
    first,
    given && !given.unresponded ? (given.answer ?? '') : '',
    manual?.override === true ? manual : undefined
  ).isCorrect;
}

export function questionForResponse<
  Q extends {
    id: string;
    type: string;
    calc?: CalcSpec;
    modifiedText?: string;
    text?: string;
    modifiedLevel2?: { text?: string; answer?: string; promptAudio?: unknown };
    partGroup?: string;
    needsPartA?: boolean;
  },
>(
  base: Q,
  response: QuizResponse | undefined,
  modified?: ModifiedSource | null
): Q & { calcValues?: Record<string, number>; partGateClosed?: boolean } {
  const picked =
    modified?.extraPickScoring === true && base.type === 'MA'
      ? { ...base, extraPickScoring: true }
      : base;
  if (!response) return picked;
  const q = isPartGateClosed(
    picked,
    response,
    modified?.questions,
    modified?.overridesByStudentUid?.[response.studentUid]?.questionIds
  )
    ? { ...picked, partGateClosed: true }
    : picked;
  const level = modificationLevelForResponse(response, modified);
  const levelled = level === 2 && q.calc ? withModificationLevel(q, 2) : q;
  const fixed =
    !!levelled.calc &&
    level > 0 &&
    calcModifiedNeedsAnswer(
      levelled.modifiedText,
      levelled.calc,
      levelled.text
    );
  return withCalcValues(
    levelled,
    calcAttemptKey(getResponseDocKey(response), response),
    fixed
  );
}

export function fillCalcPublicQuestion<
  Q extends {
    id: string;
    text: string;
    modifiedText?: string;
    modifiedLevel2?: { text?: string };
    calcVariables?: CalcVariable[];
    calcSeed?: string;
    localized?: Record<string, { text: string }>;
  },
>(q: Q, responseKey: string | undefined): Q {
  if (!q.calcVariables?.length || !q.calcSeed || !responseKey) return q;
  const spec = { variables: q.calcVariables };
  const values = drawCalcValues(spec, calcSeed(q.calcSeed, responseKey, q.id));
  const fill = (text: string) => fillCalcPrompt(text, spec, values);
  return {
    ...q,
    calcUnfilled: q,
    text: fill(q.text),
    ...(q.modifiedText ? { modifiedText: fill(q.modifiedText) } : {}),
    ...(q.modifiedLevel2?.text
      ? {
          modifiedLevel2: {
            ...q.modifiedLevel2,
            text: fill(q.modifiedLevel2.text),
          },
        }
      : {}),
    ...(q.localized
      ? {
          localized: Object.fromEntries(
            Object.entries(q.localized).map(([loc, strings]) => [
              loc,
              { ...strings, text: fill(strings.text) },
            ])
          ),
        }
      : {}),
  };
}

export function withAttemptCalcAnswers(
  revealed: Record<string, string> | undefined,
  questions: { id: string; calcVariables?: CalcVariable[] }[] | undefined,
  calcAnswers: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!revealed) return revealed;
  const out = { ...revealed };
  for (const q of questions ?? []) {
    if (!q.calcVariables?.length) continue;
    if (calcAnswers?.[q.id]) out[q.id] = calcAnswers[q.id];
    else delete out[q.id];
  }
  return out;
}

export function sampleCalcQuestion<
  Q extends {
    id: string;
    type: string;
    text: string;
    correctAnswer: string;
    calc?: CalcSpec;
  },
>(q: Q, sampleKey = 'preview'): Q & { calcValues?: Record<string, number> } {
  if (!q.calc) return q;
  const withValues = withCalcValues(q, sampleKey);
  const values = withValues.calcValues;
  if (!values) return q;
  return {
    ...withValues,
    text: fillCalcPrompt(q.text, q.calc, values),
    correctAnswer: formatCalcAnswer(q.calc, values),
  };
}
