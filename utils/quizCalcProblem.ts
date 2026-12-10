// Editor and assign checks for a random-number question's formula.
import type { QuizQuestion } from '@/types';
import { withModificationLevel } from '@/utils/quizModificationLevels';
import {
  calcModifiedNeedsAnswer,
  calcModifiedValue,
  evaluateFormula,
  formulaVariables,
  type CalcSpec,
} from '@/utils/quizCalculated';

/** Why a random-number formula can't grade yet, as a lowercase phrase; null when it can. */
export function calcFormulaProblem(calc: CalcSpec): string | null {
  if (!calc.formula.trim()) return 'add a formula';
  let names: string[];
  try {
    names = formulaVariables(calc.formula);
  } catch {
    return "the formula can't be read";
  }
  const known = new Set(calc.variables.map((v) => v.name));
  const unknown = names.find((n) => !known.has(n));
  if (unknown) return `there is no number named ${unknown}`;
  const mid = Object.fromEntries(
    calc.variables.map((v) => [v.name, (v.min + v.max) / 2 || 1])
  );
  return evaluateFormula(calc.formula, mid) === null
    ? "the formula can't be worked out"
    : null;
}

/** Why the modified version can't grade yet, as a lowercase phrase; null when it can or isn't needed. */
export function calcModifiedProblem(
  calc: CalcSpec,
  modifiedText: string | undefined,
  text?: string
): string | null {
  if (!calcModifiedNeedsAnswer(modifiedText, calc, text)) return null;
  if (!calc.modifiedAnswer?.trim()) return 'add the modified answer';
  return calcModifiedValue(calc) === null
    ? "the modified answer isn't a number"
    : null;
}

/** Why Level 2's own wording can't grade yet; null when it can, isn't needed or falls back to Level 1. */
export function calcLevel2Problem(
  q: Pick<
    QuizQuestion,
    'text' | 'calc' | 'modifiedText' | 'modifiedLevel2' | 'modifiedPromptAudio'
  >
): string | null {
  const level2 = q.modifiedLevel2;
  if (!q.calc || !level2 || (!level2.text?.trim() && !level2.promptAudio))
    return null;
  const levelled = withModificationLevel(q, 2);
  if (!levelled.calc) return null;
  const problem = calcModifiedProblem(
    levelled.calc,
    levelled.modifiedText,
    q.text
  );
  if (!problem) return null;
  return problem === 'add the modified answer'
    ? 'add the Level 2 answer'
    : "the Level 2 answer isn't a number";
}
