import type {
  PaperRubricScore,
  Rubric,
  WrittenAnswerRubricScore,
} from '@/types';

/** True when the picked levels are exactly the bubbled ones, category by category. */
export function rubricMatchesPaper(
  scores: readonly WrittenAnswerRubricScore[] | undefined,
  paper: PaperRubricScore
): boolean {
  const picked = scores ?? [];
  if (picked.length !== paper.levels.length) return false;
  const bubbled = new Map(paper.levels.map((l) => [l.criterionId, l.levelId]));
  return picked.every((s) => bubbled.get(s.criterionId) === s.levelId);
}

/** The bubbled levels as rubric scores in rubric order, keeping any category notes. */
export function paperRubricScores(
  rubric: Rubric,
  paper: PaperRubricScore,
  current: readonly WrittenAnswerRubricScore[] = []
): WrittenAnswerRubricScore[] {
  const bubbled = new Map(paper.levels.map((l) => [l.criterionId, l.levelId]));
  const notes = new Map(
    current.filter((s) => s.note).map((s) => [s.criterionId, s.note])
  );
  const out: WrittenAnswerRubricScore[] = [];
  for (const criterion of rubric.criteria) {
    const level = criterion.levels.find(
      (l) => l.id === bubbled.get(criterion.id)
    );
    if (!level) continue;
    const note = notes.get(criterion.id);
    out.push({
      criterionId: criterion.id,
      levelId: level.id,
      points: level.points,
      ...(note ? { note } : {}),
    });
  }
  return out;
}
