// Rubric tools (plan: "Tools", PR 3). Mirrors useRubrics.saveRubric and RubricBuilderPanel validation.
import type * as admin from '../firebaseAdmin';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PAGE_SIZE } from './config';
import {
  ToolError,
  logActivity,
  reserveWrite,
  snapshotRevision,
  type ToolContext,
} from './activity';
import {
  CREATES,
  OVERWRITES,
  READ_ONLY,
  iso,
  pageByUpdatedAt,
  run,
  titleAndFolderFilter,
} from './toolKit';
import {
  readRubric,
  rubricDoc,
  rubricMaxPoints,
  rubricPath,
  type Rubric,
  type RubricCriterion,
  type RubricLevel,
} from './rubricShape';
import { previewMeta, rubricView, runWithPreview } from './apps';
import { isGlobalFeatureGranted } from '../featureGrant';
import { rubricTotalPointsOf } from '../rubricScore';

export {
  rubricDoc,
  rubricMaxPoints,
  type Rubric,
  type RubricCriterion,
  type RubricLevel,
};

export const MIN_LEVELS = 2;
export const MAX_LEVELS = 6;
export const MAX_CRITERIA = 12;

export interface CriterionInput {
  id?: string;
  name: string;
  description?: string;
  examples?: string[];
  levels: {
    id?: string;
    label: string;
    points: number;
    description?: string;
  }[];
}

const optionalText = (value: string | undefined): string | undefined =>
  value?.trim() ? value.trim() : undefined;

/** Tool input → stored criteria, reusing ids the teacher's grades point at. */
export function buildCriteria(
  inputs: CriterionInput[],
  previous: RubricCriterion[],
  newId: () => string
): RubricCriterion[] {
  const prevById = new Map(previous.map((c) => [c.id, c]));
  const used = new Set<string>();
  return inputs.map((input, i) => {
    const n = i + 1;
    const name = input.name.trim();
    if (!name) throw new ToolError(`Criterion ${n}: name is required.`);
    if (input.levels.length < MIN_LEVELS || input.levels.length > MAX_LEVELS) {
      throw new ToolError(
        `Criterion ${n}: needs ${MIN_LEVELS} to ${MAX_LEVELS} levels.`
      );
    }
    const prior =
      input.id && !used.has(input.id) ? prevById.get(input.id) : undefined;
    if (prior) used.add(prior.id);
    const priorLevels = new Map((prior?.levels ?? []).map((l) => [l.id, l]));
    const seen = new Set<number>();
    const usedLevels = new Set<string>();
    const levels = input.levels.map((level) => {
      const label = level.label.trim();
      if (!label)
        throw new ToolError(`Criterion ${n}: every level needs a label.`);
      if (!Number.isInteger(level.points) || level.points < 0) {
        throw new ToolError(
          `Criterion ${n}: level points must be whole numbers of 0 or more.`
        );
      }
      if (seen.has(level.points)) {
        throw new ToolError(
          `Criterion ${n}: two levels can't have the same points.`
        );
      }
      seen.add(level.points);
      const out: RubricLevel = {
        id:
          level.id && priorLevels.has(level.id) && !usedLevels.has(level.id)
            ? level.id
            : newId(),
        label,
        points: level.points,
      };
      usedLevels.add(out.id);
      const description = optionalText(level.description);
      if (description) out.description = description;
      return out;
    });
    levels.sort((a, b) => a.points - b.points);
    const criterion: RubricCriterion = {
      id: prior ? prior.id : newId(),
      name,
      levels,
    };
    const description = optionalText(input.description);
    if (description) criterion.description = description;
    if (input.examples !== undefined) {
      criterion.guide = {
        examples: input.examples.map((e) => e.trim()).filter(Boolean),
      };
    } else if (prior?.guide) {
      criterion.guide = prior.guide;
    }
    return criterion;
  });
}

function summarize(id: string, data: Record<string, unknown>) {
  const criteria = Array.isArray(data.criteria)
    ? (data.criteria as RubricCriterion[])
    : [];
  return {
    rubric_id: id,
    title: data.title,
    criteria_count: criteria.length,
    max_points: rubricMaxPoints(criteria),
    total_points: rubricTotalPointsOf(data),
    ...(Array.isArray(data.scale) ? { scale: data.scale } : {}),
    updated_at: iso(data.updatedAt),
  };
}

async function saveRubricEdit(
  ctx: ToolContext,
  previous: Rubric,
  next: Rubric,
  action: 'update' | 'restore',
  now = Date.now()
) {
  const batch = ctx.db.batch();
  const revisionId = snapshotRevision(ctx, batch, {
    itemType: 'rubric',
    itemId: previous.id,
    title: previous.title,
    data: { ...rubricDoc(previous) },
  });
  const doc = rubricDoc({ ...next, updatedAt: now });
  batch.set(ctx.db.doc(rubricPath(ctx.uid, doc.id)), doc);
  logActivity(ctx, batch, {
    action,
    itemType: 'rubric',
    itemId: doc.id,
    title: doc.title,
    revisionId,
  });
  await batch.commit();
  return {
    ...summarize(doc.id, { ...doc }),
    previous_version_revision_id: revisionId,
    note: 'Quiz questions already using this rubric keep their copy until the teacher reattaches it in the quiz editor.',
  };
}

/** restore_revision for rubrics; called from tools.ts. */
export async function restoreRubricRevision(
  ctx: ToolContext,
  rev: admin.firestore.DocumentSnapshot
) {
  const id = String(rev.get('itemId'));
  const current = await readRubric(ctx, id);
  await reserveWrite(ctx);
  const data = rev.get('data') as Rubric;
  return saveRubricEdit(
    ctx,
    current,
    { ...data, id, createdAt: current.createdAt },
    'restore'
  );
}

const TOTAL_POINTS_FEATURE = 'rubric-score-scaling';
const LEVELS_SCALE_FEATURE = 'levels-rubric-scale';

const totalPointsSchema = z
  .number()
  .int()
  .min(1)
  .max(1000)
  .describe(
    'What the rubric is worth when graded, whatever its criteria add up to: 34 of 40 on a rubric worth 20 scores 17. Leave out to use the criteria total.'
  );

const scaleSchema = z
  .array(z.number().min(0).max(100))
  .min(2)
  .max(61)
  .describe(
    'One percent for each possible rubric score, from 0 up to the criteria total, never going down: a 6-point rubric takes 7 numbers, such as [60, 75, 80, 85, 90, 95, 100]. The score is that percent of total_points.'
  );

/** Mirrors withFittedScale in utils/rubricPoints.ts: saved rows kept, new totals at plain percent. */
export function fitScale(
  scale: number[] | undefined,
  criteria: RubricCriterion[]
): number[] | undefined {
  if (!scale) return undefined;
  const max = rubricMaxPoints(criteria);
  return Array.from({ length: max + 1 }, (_, n) =>
    n < scale.length
      ? scale[n]
      : max > 0
        ? Math.round(((n / max) * 100 + Number.EPSILON) * 100) / 100
        : 0
  );
}

/** A Scale must fit the rubric: one row per possible Rubric score, never decreasing. */
function checkScale(scale: number[], criteria: RubricCriterion[]): void {
  const max = rubricMaxPoints(criteria);
  if (scale.length !== max + 1)
    throw new ToolError(
      `This rubric totals ${max} points, so the scale needs ${max + 1} percents, for scores 0 to ${max}.`
    );
  if (scale.some((p, i) => i > 0 && p < scale[i - 1]))
    throw new ToolError(
      "A higher rubric score can't be worth less than a lower one."
    );
}

/** Total points is a preview feature; a teacher without it gets a plain refusal. */
async function assertTotalPointsAllowed(ctx: ToolContext): Promise<void> {
  if (
    !(await isGlobalFeatureGranted(
      ctx.db,
      TOTAL_POINTS_FEATURE,
      ctx.email,
      ctx.uid
    ))
  )
    throw new ToolError(
      'Total points and scales are not turned on for this account yet. Leave out total_points and scale.'
    );
}

const isGuide = (criteria: RubricCriterion[]): boolean =>
  criteria.every((c) => c.guide);

/** A Scale on a Levels rubric is its own preview feature. */
async function levelsScaleAllowed(ctx: ToolContext): Promise<boolean> {
  return isGlobalFeatureGranted(
    ctx.db,
    LEVELS_SCALE_FEATURE,
    ctx.email,
    ctx.uid
  );
}

async function assertScaleAllowed(
  ctx: ToolContext,
  criteria: RubricCriterion[]
): Promise<void> {
  if (!isGuide(criteria) && !(await levelsScaleAllowed(ctx)))
    throw new ToolError(
      'A scale needs a scoring guide on this account: give every criterion examples.'
    );
}

const criterionSchema = z.object({
  id: z.string().optional().describe('Keep from get_rubric; omit if new.'),
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  examples: z
    .array(z.string().max(1000))
    .max(10)
    .optional()
    .describe(
      'Scoring-guide rows only: example responses that earn the points. Setting this makes the row a scoring-guide part, with description as its scoring guidelines and levels from 0 to its points.'
    ),
  levels: z
    .array(
      z.object({
        id: z.string().optional().describe('Keep; omit if new.'),
        label: z.string().min(1).max(100).describe('e.g. "Proficient".'),
        points: z.number().int().min(0).max(100),
        description: z
          .string()
          .max(1000)
          .optional()
          .describe('What work at this level looks like.'),
      })
    )
    .min(MIN_LEVELS)
    .max(MAX_LEVELS)
    .describe(
      `${MIN_LEVELS}-${MAX_LEVELS} levels, each with different whole-number points.`
    ),
});

export function registerRubricTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'list_rubrics',
    {
      title: 'List rubrics',
      description: `Lists rubrics, newest first, ${PAGE_SIZE} per page.`,
      inputSchema: {
        search: z.string().max(100).optional(),
        cursor: z.string().optional().describe('From next_cursor.'),
      },
      annotations: READ_ONLY,
    },
    ({ search, cursor }) =>
      run('list_rubrics', ctx, async () => {
        const page = await pageByUpdatedAt(
          ctx.db,
          `users/${ctx.uid}/rubrics`,
          cursor,
          titleAndFolderFilter(search, undefined)
        );
        return {
          rubrics: page.items.map(({ id, data }) => summarize(id, data)),
          next_cursor: page.next_cursor,
        };
      })
  );

  server.registerTool(
    'get_rubric',
    {
      title: 'Get a rubric',
      description: 'Returns a rubric with criterion and level ids.',
      inputSchema: { rubric_id: z.string().min(1) },
      annotations: READ_ONLY,
      _meta: previewMeta,
    },
    ({ rubric_id }) =>
      runWithPreview('get_rubric', ctx, async () => {
        const rubric = await readRubric(ctx, rubric_id);
        return {
          result: {
            ...summarize(rubric_id, { ...rubric }),
            description: rubric.description ?? '',
            criteria: rubric.criteria,
          },
          view: rubricView(rubric),
        };
      })
  );

  server.registerTool(
    'create_rubric',
    {
      title: 'Create a rubric',
      description:
        "Creates a scoring rubric in the teacher's library, for free-response quiz questions.",
      inputSchema: {
        title: z.string().trim().min(1).max(200),
        description: z.string().max(1000).optional(),
        criteria: z.array(criterionSchema).min(1).max(MAX_CRITERIA),
        total_points: totalPointsSchema.optional(),
        scale: scaleSchema.optional(),
      },
      annotations: CREATES,
      _meta: previewMeta,
    },
    (input) =>
      runWithPreview('create_rubric', ctx, async () => {
        const criteria = buildCriteria(input.criteria, [], randomUUID);
        if (input.scale) checkScale(input.scale, criteria);
        if (input.total_points !== undefined || input.scale)
          await assertTotalPointsAllowed(ctx);
        if (input.scale) await assertScaleAllowed(ctx, criteria);
        await reserveWrite(ctx);
        const now = Date.now();
        const doc = rubricDoc({
          id: randomUUID(),
          title: input.title.trim(),
          description: optionalText(input.description),
          criteria,
          totalPoints: input.total_points,
          scale: input.scale,
          createdAt: now,
          updatedAt: now,
        });
        const batch = ctx.db.batch();
        batch.set(ctx.db.doc(rubricPath(ctx.uid, doc.id)), doc);
        logActivity(ctx, batch, {
          action: 'create',
          itemType: 'rubric',
          itemId: doc.id,
          title: doc.title,
        });
        await batch.commit();
        return {
          result: {
            ...summarize(doc.id, { ...doc }),
            where_to_find_it:
              'SpartBoard > Quiz editor > a Free Response question > Rubric',
            attach_it:
              'Pass rubric_id on a free_response question in update_quiz or update_question_bank.',
          },
          view: rubricView(doc),
        };
      })
  );

  server.registerTool(
    'update_rubric',
    {
      title: 'Edit a rubric',
      description:
        'Edits a rubric; only passed fields change. `criteria` replaces the whole list: send every criterion to keep, with its id.',
      inputSchema: {
        rubric_id: z.string().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(1000).optional(),
        criteria: z.array(criterionSchema).min(1).max(MAX_CRITERIA).optional(),
        total_points: totalPointsSchema
          .nullable()
          .optional()
          .describe(
            'What the rubric is worth when graded. Pass null to go back to the criteria total.'
          ),
        scale: scaleSchema
          .nullable()
          .optional()
          .describe(
            'One percent per possible rubric score, from 0 up, never going down. Pass null to remove the scale. Send it again whenever the criteria total changes.'
          ),
      },
      annotations: OVERWRITES,
      _meta: previewMeta,
    },
    (input) =>
      runWithPreview('update_rubric', ctx, async () => {
        const existing = await readRubric(ctx, input.rubric_id);
        const criteria = input.criteria
          ? buildCriteria(input.criteria, existing.criteria, randomUUID)
          : existing.criteria;
        let scale =
          input.scale === undefined
            ? existing.scale
            : (input.scale ?? undefined);
        if (input.scale) checkScale(input.scale, criteria);
        if (input.total_points != null || input.scale)
          await assertTotalPointsAllowed(ctx);
        if (input.scale) await assertScaleAllowed(ctx, criteria);
        // A guide turned into Levels keeps its Scale only where Levels may have one, as in the editor.
        else if (
          scale &&
          isGuide(existing.criteria) &&
          !isGuide(criteria) &&
          !(await levelsScaleAllowed(ctx))
        )
          scale = undefined;
        await reserveWrite(ctx);
        const next: Rubric = {
          ...existing,
          title: input.title?.trim() || existing.title,
          description:
            input.description === undefined
              ? existing.description
              : optionalText(input.description),
          criteria,
          totalPoints:
            input.total_points === undefined
              ? existing.totalPoints
              : (input.total_points ?? undefined),
          scale: fitScale(scale, criteria),
        };
        // One timestamp, so the card's updated_at equals the saved updatedAt.
        const now = Date.now();
        return {
          result: await saveRubricEdit(ctx, existing, next, 'update', now),
          view: rubricView({ ...next, updatedAt: now }),
        };
      })
  );
}
