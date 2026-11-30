import type {
  PaperRubricScore,
  Rubric,
  WrittenAnswerRubricScore,
} from '@/types';

/** The bubbled levels this rubric still has; undefined when none are left. */
export function resolvePaperRubric(
  rubric: Rubric | undefined,
  paper: PaperRubricScore | undefined
): PaperRubricScore | undefined {
  if (!rubric || !paper) return undefined;
  const levels = paper.levels.filter((l) =>
    rubric.criteria.some(
      (c) => c.id === l.criterionId && c.levels.some((x) => x.id === l.levelId)
    )
  );
  return levels.length > 0 ? { scanId: paper.scanId, levels } : undefined;
}

/** True when every bubbled category still has its bubbled level; categories left blank on paper are the teacher's. */
export function rubricMatchesPaper(
  scores: readonly WrittenAnswerRubricScore[] | undefined,
  paper: PaperRubricScore
): boolean {
  const picked = new Map((scores ?? []).map((s) => [s.criterionId, s.levelId]));
  return paper.levels.every((l) => picked.get(l.criterionId) === l.levelId);
}

/** The current scores with each bubbled category put back to its paper level, in rubric order, keeping notes. */
export function paperRubricScores(
  rubric: Rubric,
  paper: PaperRubricScore,
  current: readonly WrittenAnswerRubricScore[] = []
): WrittenAnswerRubricScore[] {
  const bubbled = new Map(paper.levels.map((l) => [l.criterionId, l.levelId]));
  const byCriterion = new Map(current.map((s) => [s.criterionId, s]));
  const out: WrittenAnswerRubricScore[] = [];
  for (const criterion of rubric.criteria) {
    const existing = byCriterion.get(criterion.id);
    const levelId = bubbled.get(criterion.id) ?? existing?.levelId;
    const level = criterion.levels.find((l) => l.id === levelId);
    if (!level) continue;
    const note = existing?.note;
    out.push({
      criterionId: criterion.id,
      levelId: level.id,
      points: level.points,
      ...(note ? { note } : {}),
    });
  }
  return out;
}
