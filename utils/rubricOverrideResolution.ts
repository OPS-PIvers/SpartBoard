import type { QuizModifiedLevel2, Rubric, StudentOverride } from '@/types';
import {
  modifiedPartsFor,
  servedLevelOf,
} from '@/functions/src/shared/quizModificationLevels';

export interface ResolvedQuestionRubric {
  rubric: Rubric | undefined;
  isOverridden: boolean;
  overrideMode: 'rubric' | 'points' | null;
}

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

export function stimulusIdsForResponse(
  question: {
    stimulusIds?: string[];
    modifiedStimulusIds?: string[];
    modifiedLevel2?: QuizModifiedLevel2;
  },
  responseStudentUid: string | null | undefined,
  overridesBySourcedId: Record<string, StudentOverride> | null | undefined,
  targetRefKeyByStudentUid: Map<string, string> | null | undefined,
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
