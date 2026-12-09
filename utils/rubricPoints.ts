import {
  isFreeResponseType,
  type QuizQuestionType,
  type Rubric,
  type RubricCriterion,
  type RubricLevel,
  type RubricLevelOrder,
  type WrittenAnswerGrade,
  type WrittenAnswerRubricScore,
} from '@/types';
import { roundScore } from '@/utils/formatScore';

/** Sum of each criterion's highest level points — a rubric-scored question's max points. */
export const rubricMaxPoints = (rubric: Rubric): number =>
  rubric.criteria.reduce(
    (sum, c) => sum + c.levels.reduce((max, l) => Math.max(max, l.points), 0),
    0
  );

/** Reads a stored rubric snapshot tolerantly, as `paperRubricOf` in functions/src/paperRubricPlan.ts does; null when malformed or empty. */
export function paperRubricOf(raw: unknown): Rubric | null {
  if (!raw || typeof raw !== 'object') return null;
  const criteria = (raw as { criteria?: unknown }).criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) return null;
  const out: RubricCriterion[] = [];
  for (const c of criteria) {
    if (!c || typeof c !== 'object') return null;
    const { id, name, description, levels, guide } = c as Record<
      string,
      unknown
    >;
    if (typeof id !== 'string' || !Array.isArray(levels) || levels.length === 0)
      return null;
    const parsed: RubricLevel[] = [];
    for (const l of levels) {
      if (!l || typeof l !== 'object') return null;
      const r = l as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.points !== 'number') return null;
      parsed.push({
        id: r.id,
        label: typeof r.label === 'string' ? r.label : '',
        points: r.points,
        ...(typeof r.description === 'string'
          ? { description: r.description }
          : {}),
      });
    }
    out.push({
      id,
      name: typeof name === 'string' ? name : '',
      ...(typeof description === 'string' ? { description } : {}),
      levels: parsed,
      ...(guide && typeof guide === 'object'
        ? {
            guide: {
              examples: Array.isArray(
                (guide as { examples?: unknown }).examples
              )
                ? (guide as { examples: unknown[] }).examples.filter(
                    (e): e is string => typeof e === 'string'
                  )
                : [],
            },
          }
        : {}),
    });
  }
  return { ...(raw as Rubric), criteria: out };
}

/** Running total of selected criterion levels; non-finite points count as 0. */
export const sumRubricScorePoints = (
  scores: WrittenAnswerRubricScore[] | undefined
): number =>
  (scores ?? []).reduce(
    (total, s) => total + (Number.isFinite(s.points) ? s.points : 0),
    0
  );

const isTotalPoints = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1;

/** What the rubric is worth: the teacher's Total points, else the criteria total. */
export const rubricTotalPoints = (rubric: Rubric): number =>
  isTotalPoints(rubric.totalPoints)
    ? rubric.totalPoints
    : rubricMaxPoints(rubric);

/** The Scale when it is usable: a scoring guide's, one percent from 0 to 100 per possible Rubric score. */
export const rubricScale = (rubric: Rubric): number[] | null => {
  const { scale } = rubric;
  if (!Array.isArray(scale) || !rubric.criteria.some((c) => c.guide))
    return null;
  if (scale.length !== rubricMaxPoints(rubric) + 1) return null;
  return scale.every(
    (p) => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 100
  )
    ? scale
    : null;
};

/** The percent each Rubric score from 0 to max is worth with no Scale. */
export const plainScale = (max: number): number[] =>
  Array.from({ length: max + 1 }, (_, n) =>
    max > 0 ? roundScore((n / max) * 100) : 0
  );

/** The Scale's rows as the editor shows them: saved rows kept, rows for new totals at plain percent (D7). Null with no Scale. */
export const scaleRows = (rubric: Rubric): number[] | null => {
  if (!Array.isArray(rubric.scale) || !rubric.criteria.some((c) => c.guide))
    return null;
  const saved = rubric.scale;
  return plainScale(rubricMaxPoints(rubric)).map((plain, n) =>
    n < saved.length && typeof saved[n] === 'number' ? saved[n] : plain
  );
};

/** The rubric with its Scale fitted to its parts, or dropped when it is not a scoring guide. */
export const withFittedScale = (rubric: Rubric): Rubric => {
  if (rubric.scale === undefined) return rubric;
  const rows = scaleRows(rubric);
  const { scale: _scale, ...rest } = rubric;
  return rows ? { ...rest, scale: rows } : rest;
};

/** True when a Rubric score is not already the Score. */
export const rubricConverts = (rubric: Rubric): boolean =>
  rubricScale(rubric) !== null ||
  rubricTotalPoints(rubric) !== rubricMaxPoints(rubric);

/** The percent a Rubric score is worth: the Scale's row, else the plain ratio. */
export const rubricScorePercent = (
  rubric: Rubric,
  rubricScore: number
): number => {
  const max = rubricMaxPoints(rubric);
  if (max <= 0 || !Number.isFinite(rubricScore)) return 0;
  const clamped = Math.max(0, Math.min(max, rubricScore));
  const scale = rubricScale(rubric);
  if (!scale) return (clamped / max) * 100;
  const low = Math.floor(clamped);
  const high = Math.ceil(clamped);
  // A typed half point sits between its two rows.
  return scale[low] + (scale[high] - scale[low]) * (clamped - low);
};

/** A Rubric score converted to the Score, out of the rubric's Total points. */
export const rubricScoreToScore = (
  rubric: Rubric,
  rubricScore: number
): number =>
  rubricConverts(rubric)
    ? roundScore(
        (rubricScorePercent(rubric, rubricScore) / 100) *
          rubricTotalPoints(rubric)
      )
    : rubricScore;

/** The Score for the picked levels; nothing picked is 0, whatever the Scale's 0 row says. */
export const rubricScoresToScore = (
  rubric: Rubric,
  scores: WrittenAnswerRubricScore[] | undefined
): number =>
  scores?.length ? rubricScoreToScore(rubric, sumRubricScorePoints(scores)) : 0;

/** Levels in the teacher's order, by points; ties keep their saved order. */
export const orderRubricLevels = (
  levels: RubricLevel[],
  order: RubricLevelOrder
): RubricLevel[] => {
  const sign = order === 'high-first' ? -1 : 1;
  return levels
    .map((level, i) => ({ level, i }))
    .sort((a, b) => sign * (a.level.points - b.level.points) || a.i - b.i)
    .map((x) => x.level);
};

export const criterionMaxPoints = (criterion: RubricCriterion): number =>
  criterion.levels.reduce((max, l) => Math.max(max, l.points), 0);

// Same rubric and same criteria: a modified copy of one library rubric shares its id but renames criteria.
export const sameRubric = (a: Rubric | undefined, b: Rubric): boolean =>
  a?.id === b.id &&
  a.criteria.length === b.criteria.length &&
  a.criteria.every((c) => b.criteria.some((d) => d.id === c.id));

/** Swaps an edited rubric into every question that carries it, keeping a rubric question's points equal to its max. */
export const applyRubricEdit = <
  Q extends {
    rubricId?: string;
    rubricSnapshot?: Rubric;
    modifiedRubricId?: string;
    modifiedRubricSnapshot?: Rubric;
    modifiedLevel2?: { rubricSnapshot?: Rubric; rubricId?: string };
    points?: number;
  },
>(
  questions: Q[],
  rubric: Rubric
): {
  questions: Q[];
  changed: boolean;
  libraryIds: string[];
  before?: Rubric;
  requiredTotal?: number;
} => {
  let changed = false;
  let mainBefore: Rubric | undefined;
  let modifiedBefore: Rubric | undefined;
  let requiredTotal: number | undefined;
  const total = rubricTotalPoints(rubric);
  const libraryIds = new Set<string>();
  const next = questions.map((q) => {
    let out = q;
    const isMain = sameRubric(q.rubricSnapshot, rubric);
    const isModified = sameRubric(q.modifiedRubricSnapshot, rubric);
    const level2 = q.modifiedLevel2?.rubricSnapshot;
    const isLevel2 = sameRubric(level2, rubric);
    if (isMain) {
      mainBefore ??= q.rubricSnapshot;
      out = { ...out, rubricSnapshot: rubric, points: total };
      // Only the main rubric goes back to the library; a modified copy shares its id.
      if (q.rubricId) libraryIds.add(q.rubricId);
    }
    if (isModified) {
      modifiedBefore ??= q.modifiedRubricSnapshot;
      out = { ...out, modifiedRubricSnapshot: rubric };
    }
    if (isLevel2) {
      modifiedBefore ??= level2;
      out = {
        ...out,
        modifiedLevel2: { ...q.modifiedLevel2, rubricSnapshot: rubric },
      };
    }
    const slots = [
      [isMain, q.rubricSnapshot],
      [isModified, q.modifiedRubricSnapshot],
      [isLevel2, level2],
    ] as const;
    const editedSlots = slots.filter(([hit, r]) => hit && r);
    const otherSlots = slots.filter(([hit, r]) => !hit && r);
    const [edited, other] =
      editedSlots.length > 0 && otherSlots.length > 0
        ? [editedSlots[0][1], otherSlots[0][1]]
        : [undefined, undefined];
    // Only totals that matched must keep matching; legacy questions that already differ stay editable.
    if (
      edited &&
      other &&
      rubricTotalPoints(other) !== total &&
      rubricTotalPoints(other) === rubricTotalPoints(edited)
    )
      requiredTotal ??= rubricTotalPoints(other);
    if (out !== q) changed = true;
    return out;
  });
  return {
    questions: next,
    changed,
    libraryIds: [...libraryIds],
    // The library holds the main rubric, so a modified copy is only the fallback.
    before: mainBefore ?? modifiedBefore,
    requiredTotal,
  };
};

const rubricContent = (r: Rubric): string =>
  JSON.stringify({
    title: r.title,
    description: r.description ?? '',
    totalPoints: r.totalPoints ?? null,
    scale: r.scale ?? null,
    criteria: r.criteria.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      examples: c.guide?.examples ?? [],
      levels: c.levels.map((l) => [
        l.id,
        l.label,
        l.points,
        l.description ?? '',
      ]),
    })),
  });

/** Same title, criteria and levels, ignoring ids of the rubric itself and timestamps. */
export const sameRubricContent = (a: Rubric, b: Rubric): boolean =>
  rubricContent(a) === rubricContent(b);

const levelPointsKey = (r: Rubric): string =>
  JSON.stringify(
    r.criteria.flatMap((c) => c.levels.map((l) => [c.id, l.id, l.points]))
  );

/** False for an edit that keeps every level's points, such as a label-only edit. */
export const rubricPointsChanged = (before: Rubric, after: Rubric): boolean =>
  rubricMaxPoints(before) !== rubricMaxPoints(after) ||
  rubricTotalPoints(before) !== rubricTotalPoints(after) ||
  JSON.stringify(rubricScale(before)) !== JSON.stringify(rubricScale(after)) ||
  levelPointsKey(before) !== levelPointsKey(after);

/** Grades whose picked levels changed points; typed overrides (points matching no earlier version of the level) are left alone. */
export const rescoreRubricGrades = (
  before: Rubric | Rubric[],
  after: Rubric,
  grading: Record<string, WrittenAnswerGrade>
): Array<[string, WrittenAnswerGrade]> => {
  const levelPoints = (r: Rubric) =>
    new Map(
      r.criteria.flatMap((c) =>
        c.levels.map((l): [string, number] => [`${c.id}|${l.id}`, l.points])
      )
    );
  const oldPoints = (Array.isArray(before) ? before : [before]).map(
    levelPoints
  );
  const befores = Array.isArray(before) ? before : [before];
  const converts = rubricConverts(after) || befores.some(rubricConverts);
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const newPoints = levelPoints(after);
  const newMax = new Map(
    after.criteria.map((c) => [c.id, criterionMaxPoints(c)])
  );
  const out: Array<[string, WrittenAnswerGrade]> = [];
  for (const [key, grade] of Object.entries(grading)) {
    if (!grade.rubricScores?.length) continue;
    let delta = 0;
    const rubricScores = grade.rubricScores.map((s) => {
      const id = `${s.criterionId}|${s.levelId}`;
      const now = newPoints.get(id);
      const max = newMax.get(s.criterionId);
      // A score on a removed level stays as a typed score, capped at the row's new max.
      if (now === undefined && max !== undefined && s.points > max) {
        delta += max - s.points;
        return { ...s, points: max };
      }
      if (
        now === undefined ||
        now === s.points ||
        !oldPoints.some((m) => m.get(id) === s.points)
      )
        return s;
      delta += now - s.points;
      return { ...s, points: now };
    });
    const unchanged = rubricScores.every(
      (s, i) => s === grade.rubricScores?.[i]
    );
    if (!converts) {
      if (delta === 0 && unchanged) continue;
      out.push([
        key,
        {
          ...grade,
          rubricScores,
          pointsAwarded: Math.max(0, grade.pointsAwarded + delta),
        },
      ]);
      continue;
    }
    // A Score that came from the picked levels follows the rubric; a typed one stays (D9).
    const oldSum = sumRubricScorePoints(grade.rubricScores);
    const derived =
      same(grade.pointsAwarded, oldSum) ||
      befores.some((b) =>
        same(grade.pointsAwarded, rubricScoreToScore(b, oldSum))
      );
    const pointsAwarded = derived
      ? rubricScoresToScore(after, rubricScores)
      : grade.pointsAwarded;
    if (unchanged && same(pointsAwarded, grade.pointsAwarded)) continue;
    out.push([key, { ...grade, rubricScores, pointsAwarded }]);
  }
  return out;
};

export const RUBRIC_MIN_LEVELS = 2;
export const RUBRIC_MAX_LEVELS = 6;

/** The teacher backed out of a save; nothing was written and the editor stays open. */
export class RubricSaveCancelled extends Error {}

/** True when the edit changes what a Rubric score converts to, not only level points. */
export const rubricConversionChanged = (
  before: Rubric,
  after: Rubric
): boolean =>
  rubricTotalPoints(before) !== rubricTotalPoints(after) ||
  JSON.stringify(rubricScale(before)) !== JSON.stringify(rubricScale(after));

/** The rubric saved, but something after it did not; scores are still rescored. */
export class RubricSavedError extends Error {}

/** The quiz saved but the library rubric did not. */
export class RubricLibraryError extends RubricSavedError {}

export const RUBRIC_SCORES_FAILED =
  'Rubric saved, but some scores did not update.';

// The library content a failed write meant to replace, per rubric id, so a retry still overwrites it.
const pendingLibraryBaselines = new Map<string, Rubric>();

/** Writes an edit to each library rubric still matching what the quiz held; reports whether any had newer edits. */
export const updateLibraryRubrics = async (
  ids: string[],
  edited: Rubric,
  before: Rubric | undefined,
  io: {
    get: (id: string) => Promise<Rubric | null | undefined>;
    save: (rubric: Rubric) => Promise<void>;
  }
): Promise<{ kept: boolean }> => {
  const pending = pendingLibraryBaselines.get(edited.id);
  const baselines = [pending, before].filter((r): r is Rubric => !!r);
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const current = await io.get(id);
      // Missing (deleted or another teacher's): leave the library alone.
      if (!current) return 'skipped';
      if (sameRubricContent(current, edited)) return 'saved';
      if (!baselines.some((b) => sameRubricContent(current, b))) return 'kept';
      await io.save({ ...edited, id, createdAt: current.createdAt });
      return 'saved';
    })
  );
  if (results.some((r) => r.status === 'rejected')) {
    const baseline = pending ?? before;
    if (baseline) pendingLibraryBaselines.set(edited.id, baseline);
    throw new RubricLibraryError(
      'Saved to this quiz, but your library rubric did not update.'
    );
  }
  pendingLibraryBaselines.delete(edited.id);
  return {
    kept: results.some((r) => r.status === 'fulfilled' && r.value === 'kept'),
  };
};

/** Rescores after a save, even when only the library write failed, then reports that failure. */
export const saveRubricThenRescore = async (
  save: () => Promise<void>,
  rescore: () => Promise<void>
): Promise<void> => {
  let libraryError: RubricSavedError | undefined;
  try {
    await save();
  } catch (err) {
    if (!(err instanceof RubricSavedError)) throw err;
    libraryError = err;
  }
  await rescore();
  if (libraryError) throw libraryError;
};

/** A rubric scored out of the question's points; null when those aren't a whole number of 1 or more. */
export const fitRubricToPoints = (
  rubric: Rubric,
  points: number
): Rubric | null => {
  if (!Number.isInteger(points) || points < 1) return null;
  if (rubricTotalPoints(rubric) === points) return rubric;
  return { ...rubric, totalPoints: points };
};

/** Thrown when a question already holds another rubric. */
export class RubricAlreadyAttachedError extends Error {}

/** Attaches a rubric to the written question with this id; its points never change. A question already holding it is left alone. */
export const attachRubricToQuestion = <
  Q extends {
    id: string;
    type: QuizQuestionType;
    rubricSnapshot?: Rubric;
  },
>(
  questions: Q[],
  questionId: string,
  attach: (q: Q) => Q,
  rubricId: string
): { questions: Q[]; changed: boolean } => {
  let changed = false;
  const next = questions.map((q) => {
    if (q.id !== questionId || !isFreeResponseType(q.type)) return q;
    if (q.rubricSnapshot) {
      if (q.rubricSnapshot.id === rubricId) return q;
      throw new RubricAlreadyAttachedError(
        'This question already has a rubric.'
      );
    }
    changed = true;
    return attach(q);
  });
  return { questions: next, changed };
};
