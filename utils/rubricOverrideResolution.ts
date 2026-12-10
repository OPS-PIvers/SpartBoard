/** Per-student rubric override resolution for the grader (M17 spec §5 C4). */

import type { QuizModifiedLevel2, Rubric, StudentOverride } from '@/types';
import {
  modifiedPartsFor,
  servedLevelOf,
} from '@/utils/quizModificationLevels';

export interface ResolvedQuestionRubric {
  /** Effective rubric to render/score with, or `undefined` if the question has none. */
  rubric: Rubric | undefined;
  /** True when a per-student override changed the effective rubric/mode. */
  isOverridden: boolean;
  /** `'rubric'` = alternate rubric swapped in; `'points'` = raw points, ignore any rubric. */
  overrideMode: 'rubric' | 'points' | null;
}

/**
 * Resolve the rubric a written response should be graded against, honoring
 * a per-student `rubricOverrideByQuestion` entry on the teacher's assignment
 * doc when one matches. Falls back to the question's base `rubricSnapshot`
 * whenever the response can't be matched to an override (no studentUid, no
 * pseudonym resolution yet, unmatched uid, or no override for this question)
 * — this is the "no overrides configured" and "unmatched uid" fallback path.
 */
export function resolveRubricForResponse(
  question: {
    id: string;
    rubricSnapshot?: Rubric;
    modifiedRubricSnapshot?: Rubric;
    modifiedLevel2?: QuizModifiedLevel2;
  },
  responseStudentUid: string | null | undefined,
  overridesBySourcedId: Record<string, StudentOverride> | null | undefined,
  targetRefKeyByStudentUid: Map<string, string> | null | undefined,
  /** The level saved on the response when the student started. */
  savedLevel?: unknown
): ResolvedQuestionRubric {
  const baseRubric = question.rubricSnapshot;
  const fallback: ResolvedQuestionRubric = {
    rubric: baseRubric,
    isOverridden: false,
    overrideMode: null,
  };
  if (
    !overridesBySourcedId ||
    !targetRefKeyByStudentUid ||
    !responseStudentUid
  ) {
    return fallback;
  }
  const targetRefKey = targetRefKeyByStudentUid.get(responseStudentUid);
  if (!targetRefKey) return fallback;
  const override = overridesBySourcedId[targetRefKey];
  const questionOverride = override?.rubricOverrideByQuestion?.[question.id];
  if (questionOverride === undefined) {
    // A student-specific rubric wins; otherwise a modified-questions group gets their level's rubric.
    const level = servedLevelOf({ modificationLevel: savedLevel }, override);
    const levelRubric =
      level === 0
        ? undefined
        : modifiedPartsFor(question, level).rubricSnapshot;
    if (baseRubric && levelRubric) {
      return {
        rubric: levelRubric,
        isOverridden: true,
        overrideMode: 'rubric',
      };
    }
    return fallback;
  }
  if (questionOverride === 'points') {
    return { rubric: undefined, isOverridden: true, overrideMode: 'points' };
  }
  return {
    rubric: questionOverride,
    isOverridden: true,
    overrideMode: 'rubric',
  };
}

/** A modified rubric started from the main one gets fresh criterion ids, so a score set always names the rubric it was graded on. */
export function withOwnCriterionIds(
  modified: Rubric,
  main: Rubric | undefined
): Rubric {
  const taken = new Set((main?.criteria ?? []).map((c) => c.id));
  if (!modified.criteria.some((c) => taken.has(c.id))) return modified;
  return {
    ...modified,
    criteria: modified.criteria.map((c) =>
      taken.has(c.id)
        ? { ...c, id: `${c.id}-mod-${crypto.randomUUID().slice(0, 8)}` }
        : c
    ),
  };
}

/** The stimuli this response's student saw: the modified version's when they get modified questions. */
export function stimulusIdsForResponse(
  question: {
    stimulusIds?: string[];
    modifiedStimulusIds?: string[];
    modifiedLevel2?: QuizModifiedLevel2;
  },
  responseStudentUid: string | null | undefined,
  overridesBySourcedId: Record<string, StudentOverride> | null | undefined,
  targetRefKeyByStudentUid: Map<string, string> | null | undefined,
  /** The level saved on the response when the student started. */
  savedLevel?: unknown
): string[] | undefined {
  if (!responseStudentUid) return question.stimulusIds;
  const targetRefKey = targetRefKeyByStudentUid?.get(responseStudentUid);
  const level = servedLevelOf(
    { modificationLevel: savedLevel },
    targetRefKey ? overridesBySourcedId?.[targetRefKey] : undefined
  );
  const modified =
    level === 0 ? undefined : modifiedPartsFor(question, level).stimulusIds;
  return modified?.length ? modified : question.stimulusIds;
}
