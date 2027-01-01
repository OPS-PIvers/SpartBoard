import {
  isFreeResponseType,
  type QuizQuestionType,
  type Rubric,
  type RubricCriterion,
  type RubricLevel,
  type RubricLevelOrder,
} from '@/types';
import { roundScore } from '@/utils/formatScore';
import {
  rubricMaxPoints,
  rubricScale,
  rubricTotalPoints,
} from '@/functions/src/shared/rubricRescore';

export {
  criterionMaxPoints,
  rescoreGradeToTotal,
  rescoreRubricGrades,
  rubricConverts,
  rubricMaxPoints,
  rubricScale,
  rubricScorePercent,
  rubricScoresToScore,
  rubricScoreToScore,
  rubricTotalPoints,
  scoredFromLevels,
  scoredFromLevelsAt,
  sumRubricScorePoints,
} from '@/functions/src/shared/rubricRescore';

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

export const plainScale = (max: number): number[] =>
  Array.from({ length: max + 1 }, (_, n) =>
    max > 0 ? roundScore((n / max) * 100) : 0
  );

export const scaleRows = (rubric: Rubric): number[] | null => {
  if (!Array.isArray(rubric.scale)) return null;
  const saved = rubric.scale;
  return plainScale(rubricMaxPoints(rubric)).map((plain, n) =>
    n < saved.length && typeof saved[n] === 'number' ? saved[n] : plain
  );
};

export const withFittedScale = (rubric: Rubric): Rubric => {
  if (rubric.scale === undefined) return rubric;
  const rows = scaleRows(rubric);
  const { scale: _scale, ...rest } = rubric;
  return rows ? { ...rest, scale: rows } : rest;
};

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

export const sameRubric = (a: Rubric | undefined, b: Rubric): boolean =>
  a?.id === b.id &&
  a.criteria.length === b.criteria.length &&
  a.criteria.every((c) => b.criteria.some((d) => d.id === c.id));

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

export const sameRubricContent = (a: Rubric, b: Rubric): boolean =>
  rubricContent(a) === rubricContent(b);

const levelPointsKey = (r: Rubric): string =>
  JSON.stringify(
    r.criteria.flatMap((c) => c.levels.map((l) => [c.id, l.id, l.points]))
  );

export const rubricPointsChanged = (before: Rubric, after: Rubric): boolean =>
  rubricMaxPoints(before) !== rubricMaxPoints(after) ||
  rubricTotalPoints(before) !== rubricTotalPoints(after) ||
  JSON.stringify(rubricScale(before)) !== JSON.stringify(rubricScale(after)) ||
  levelPointsKey(before) !== levelPointsKey(after);

export const RUBRIC_MIN_LEVELS = 2;
export const RUBRIC_MAX_LEVELS = 6;

export class RubricSaveCancelled extends Error {}

export const rubricConversionChanged = (
  before: Rubric,
  after: Rubric
): boolean =>
  rubricTotalPoints(before) !== rubricTotalPoints(after) ||
  JSON.stringify(rubricScale(before)) !== JSON.stringify(rubricScale(after));

export class RubricSavedError extends Error {}

export class RubricLibraryError extends RubricSavedError {}

export const RUBRIC_SCORES_FAILED =
  'Rubric saved, but some scores did not update.';

const unsavedLibraryBaselines = new Map<string, Rubric[]>();

const libraryKey = (source: string, rubricId: string, id: string): string =>
  JSON.stringify([source, rubricId, id]);

export const rememberReplacedRubric = (
  source: string,
  ids: string[],
  before: Rubric
): void => {
  for (const id of ids) {
    const key = libraryKey(source, before.id, id);
    const known = unsavedLibraryBaselines.get(key) ?? [];
    if (!known.some((r) => sameRubricContent(r, before)))
      unsavedLibraryBaselines.set(key, [...known, before]);
  }
};

export const updateLibraryRubrics = async (
  ids: string[],
  edited: Rubric,
  before: Rubric | undefined,
  io: {
    get: (id: string) => Promise<Rubric | null | undefined>;
    save: (
      rubric: Rubric,
      isReplaced: (current: Rubric) => boolean
    ) => Promise<'kept' | void>;
  },
  { source, failed }: { source: string; failed: string }
): Promise<{ kept: boolean }> => {
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const key = libraryKey(source, edited.id, id);
      const baselines = [
        ...(unsavedLibraryBaselines.get(key) ?? []),
        ...(before ? [before] : []),
      ];
      const isReplaced = (current: Rubric) =>
        baselines.some((b) => sameRubricContent(current, b));
      const update = async () => {
        const current = await io.get(id);
        if (!current) return 'skipped';
        if (sameRubricContent(current, edited)) return 'saved';
        if (!isReplaced(current)) return 'kept';
        const saved = await io.save(
          { ...edited, id, createdAt: current.createdAt },
          isReplaced
        );
        return saved ?? 'saved';
      };
      try {
        const result = await update();
        unsavedLibraryBaselines.delete(key);
        return result;
      } catch (err) {
        unsavedLibraryBaselines.set(key, baselines);
        throw err;
      }
    })
  );
  if (results.some((r) => r.status === 'rejected'))
    throw new RubricLibraryError(failed);
  return {
    kept: results.some((r) => r.status === 'fulfilled' && r.value === 'kept'),
  };
};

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

export const fitRubricToPoints = (
  rubric: Rubric,
  points: number
): Rubric | null => {
  if (!Number.isInteger(points) || points < 1) return null;
  if (rubricTotalPoints(rubric) === points) return rubric;
  return { ...rubric, totalPoints: points };
};

export class RubricAlreadyAttachedError extends Error {}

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
