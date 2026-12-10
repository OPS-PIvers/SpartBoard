// The question as one student was given it: their random numbers attached for grading and display.
import {
  servedLevelOf,
  withModificationLevel,
  type ServedModificationLevel,
} from '@/utils/quizModificationLevels';
import type { QuizResponse } from '@/types';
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
} from '@/utils/quizCalculated';

/** Per-student overrides from the assignment doc; only "modified questions" matters here, read by uid as the server grades it. */
export interface ModifiedSource {
  overridesByStudentUid?: Record<
    string,
    { modifiedQuestions?: boolean; modificationLevel?: 1 | 2 }
  > | null;
  /** Only a student-paced session shows the modified prompt. */
  sessionMode?: string;
  /** The assignment uses the extra-pick choose-all rule. */
  extraPickScoring?: boolean;
}

/** The Modified version the teacher gave this student of each question; 0 for the original. */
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

export function questionForResponse<
  Q extends {
    id: string;
    type: string;
    calc?: CalcSpec;
    modifiedText?: string;
    text?: string;
    modifiedLevel2?: { text?: string; answer?: string; promptAudio?: unknown };
  },
>(
  base: Q,
  response: QuizResponse | undefined,
  modified?: ModifiedSource | null
): Q & { calcValues?: Record<string, number> } {
  const q =
    modified?.extraPickScoring === true && base.type === 'MA'
      ? { ...base, extraPickScoring: true }
      : base;
  if (!response) return q;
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

/** A student's public question with their own numbers written into its prompt; other questions unchanged. */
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

/** A published key with each random-number answer swapped for an earlier attempt's own, or dropped. */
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

/** A random-number question as one sample student sees it: numbers in the prompt, its own answer as the key. */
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
