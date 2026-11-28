// Writing assignment tools (plan 028). Mirrors saveAssignment in hooks/useWritingAssignmentLibrary.ts.
import type * as admin from '../firebaseAdmin';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PAGE_SIZE, STATUS_CACHE_MS } from './config';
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
  assertFolder,
  iso,
  pageByUpdatedAt,
  run,
  titleAndFolderFilter,
} from './toolKit';
import { readRubric, rubricDoc, type Rubric } from './rubricShape';
import { canUseWidget, loadWidgetAccessContext } from './boardConfig';
import { moreCardsOn } from './apps';

export const WRITING_TOOLS = [
  'list_writing_assignments',
  'get_writing_assignment',
  'create_writing_assignment',
  'update_writing_assignment',
] as const;

export const MAX_WRITING_STIMULI = 10;
export const MAX_WRITING_POINTS = 1000;
export const UNTITLED_WRITING_ASSIGNMENT = 'Untitled writing assignment';
const MAX_WORDS = 10_000;

/** QuizStimulus in types.ts; only `text` sources are written here. */
export interface WritingStimulus {
  id: string;
  type: string;
  url: string;
  label: string;
  text?: string;
  [key: string]: unknown;
}

export type WritingGrading =
  | { mode: 'ungraded' }
  | { mode: 'points'; points: number }
  | { mode: 'rubric'; rubricId: string; rubricSnapshot: Rubric };

/** WritingAssignmentDefinition in types.ts. */
export interface WritingDoc {
  id: string;
  title: string;
  prompt: string;
  stimuli?: WritingStimulus[];
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  grading: WritingGrading;
  folderId?: string | null;
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

export const writingPath = (uid: string, id: string) =>
  `users/${uid}/writing_assignments/${id}`;

const accessCache = new Map<string, { at: number; ok: boolean }>();

export const resetWritingAccessCacheForTests = () => accessCache.clear();

/** Whether this teacher has the Writing widget and the preview flag, cached per uid for a minute. */
export async function writingOn(
  ctx: ToolContext,
  now = Date.now()
): Promise<boolean> {
  const hit = accessCache.get(ctx.uid);
  if (hit && now - hit.at < STATUS_CACHE_MS) return hit.ok;
  const access = await loadWidgetAccessContext(ctx.db, ctx.uid, ctx.email);
  const ok =
    (await canUseWidget(access, 'writing')).ok && (await moreCardsOn(ctx));
  accessCache.set(ctx.uid, { at: now, ok });
  return ok;
}

export async function assertWritingOn(ctx: ToolContext): Promise<void> {
  if (!(await writingOn(ctx)))
    throw new ToolError(
      "The Writing widget isn't turned on for this account yet."
    );
}

/** Mirrors bound in utils/wordLimit.ts. */
const bound = (n: number | undefined): number | undefined =>
  typeof n === 'number' && Number.isFinite(n) && n >= 1
    ? Math.floor(n)
    : undefined;

/** Mirrors clampWritingPoints in utils/writingAssignments.ts. */
const clampPoints = (points: number): number =>
  Number.isFinite(points)
    ? Math.min(MAX_WRITING_POINTS, Math.max(1, Math.round(points)))
    : 1;

/** Mirrors normalizeGrading in utils/writingAssignments.ts. */
export function normalizeGrading(
  grading: WritingGrading | undefined
): WritingGrading {
  if (!grading) return { mode: 'ungraded' };
  switch (grading.mode) {
    case 'ungraded':
      return { mode: 'ungraded' };
    case 'points':
      return { mode: 'points', points: clampPoints(grading.points) };
    case 'rubric':
      return grading.rubricSnapshot
        ? {
            mode: 'rubric',
            rubricId: grading.rubricId || grading.rubricSnapshot.id,
            rubricSnapshot: grading.rubricSnapshot,
          }
        : { mode: 'ungraded' };
  }
}

/** Mirrors normalizeWritingAssignment in utils/writingAssignments.ts. */
export function normalizeWriting(input: WritingDoc, now: number): WritingDoc {
  const min = bound(input.minWords);
  const max = bound(input.maxWords);
  const validRange = !(min !== undefined && max !== undefined && min > max);
  const next: WritingDoc = {
    id: input.id,
    title: input.title.trim() || UNTITLED_WRITING_ASSIGNMENT,
    prompt: input.prompt ?? '',
    stimuli: (input.stimuli ?? []).slice(0, MAX_WRITING_STIMULI),
    grading: normalizeGrading(input.grading),
    folderId: input.folderId ?? null,
    createdAt: input.createdAt,
    updatedAt: now,
  };
  if (min !== undefined) next.minWords = min;
  if (max !== undefined && validRange) next.maxWords = max;
  if (input.enforceWordLimit && (min !== undefined || max !== undefined))
    next.enforceWordLimit = true;
  if (input.order !== undefined) next.order = input.order;
  if (input.archivedAt !== undefined) next.archivedAt = input.archivedAt;
  return next;
}

export interface SourceInput {
  id?: string;
  label: string;
  text: string;
}

/** Replaces the text stimuli with `inputs`, keeping every other stimulus in place. */
export function mergeSources(
  existing: WritingStimulus[],
  inputs: SourceInput[],
  newId: () => string
): WritingStimulus[] {
  const others = existing.filter((s) => s.type !== 'text');
  if (others.length + inputs.length > MAX_WRITING_STIMULI) {
    throw new ToolError(
      `${MAX_WRITING_STIMULI} reading source limit reached. This assignment also has ${others.length} file sources.`
    );
  }
  const known = new Set(
    existing.filter((s) => s.type === 'text').map((s) => s.id)
  );
  const used = new Set<string>();
  const texts = inputs.map((input): WritingStimulus => {
    const id =
      input.id && known.has(input.id) && !used.has(input.id)
        ? input.id
        : newId();
    used.add(id);
    return {
      id,
      type: 'text',
      url: '',
      text: input.text,
      label: input.label.trim(),
    };
  });
  // Text sources fill the slots text sources held, then go after the rest.
  const out: WritingStimulus[] = [];
  for (const s of existing) {
    if (s.type !== 'text') out.push(s);
    else if (texts.length) out.push(texts.shift() as WritingStimulus);
  }
  return [...out, ...texts];
}

function gradingView(grading: WritingGrading) {
  if (grading.mode === 'points')
    return { mode: 'points' as const, points: grading.points };
  if (grading.mode === 'rubric')
    return {
      mode: 'rubric' as const,
      rubric_id: grading.rubricId,
      rubric_title: grading.rubricSnapshot.title,
    };
  return { mode: 'ungraded' as const };
}

function summarize(id: string, data: Record<string, unknown>) {
  return {
    assignment_id: id,
    title: data.title,
    folder_id: (data.folderId as string | null | undefined) ?? null,
    grading: gradingView(normalizeGrading(data.grading as WritingGrading)),
    updated_at: iso(data.updatedAt),
    archived: typeof data.archivedAt === 'number',
  };
}

/** The shape Claude reads; file sources are counted, never shown. */
export function toFriendly(doc: WritingDoc) {
  const stimuli = doc.stimuli ?? [];
  const texts = stimuli.filter((s) => s.type === 'text');
  return {
    ...summarize(doc.id, { ...doc }),
    prompt: doc.prompt,
    ...(doc.minWords !== undefined ? { min_words: doc.minWords } : {}),
    ...(doc.maxWords !== undefined ? { max_words: doc.maxWords } : {}),
    enforce_word_limit: doc.enforceWordLimit === true,
    reading_sources: texts.map((s) => ({
      id: s.id,
      label: s.label,
      text: s.text ?? '',
    })),
    other_sources: stimuli.length - texts.length,
  };
}

async function readWriting(ctx: ToolContext, id: string): Promise<WritingDoc> {
  const snap = await ctx.db.doc(writingPath(ctx.uid, id)).get();
  if (!snap.exists)
    throw new ToolError(`Writing assignment ${id} was not found.`);
  const data = snap.data() as WritingDoc;
  return { ...data, grading: normalizeGrading(data.grading), id };
}

type GradingInput =
  | { mode: 'ungraded' }
  | { mode: 'points'; points: number }
  | { mode: 'rubric'; rubric_id: string };

/** Mirrors the Writing editor's rubric pick: the assignment keeps a frozen copy. */
async function buildGrading(
  ctx: ToolContext,
  input: GradingInput
): Promise<WritingGrading> {
  if (input.mode === 'ungraded') return { mode: 'ungraded' };
  if (input.mode === 'points') return { mode: 'points', points: input.points };
  const rubric = await readRubric(ctx, input.rubric_id);
  return {
    mode: 'rubric',
    rubricId: rubric.id,
    rubricSnapshot: rubricDoc(rubric),
  };
}

function assertWordRange(min: number | undefined, max: number | undefined) {
  if (min !== undefined && max !== undefined && min > max)
    throw new ToolError('min_words must not be more than max_words.');
}

async function saveWritingEdit(
  ctx: ToolContext,
  previous: WritingDoc,
  next: WritingDoc,
  action: 'update' | 'restore',
  now = Date.now()
) {
  const batch = ctx.db.batch();
  const revisionId = snapshotRevision(ctx, batch, {
    itemType: 'writing_assignment',
    itemId: previous.id,
    title: previous.title,
    data: { ...previous },
  });
  const doc = normalizeWriting(next, now);
  batch.set(ctx.db.doc(writingPath(ctx.uid, doc.id)), doc);
  logActivity(ctx, batch, {
    action,
    itemType: 'writing_assignment',
    itemId: doc.id,
    title: doc.title,
    revisionId,
  });
  await batch.commit();
  return { ...toFriendly(doc), previous_version_revision_id: revisionId };
}

/** restore_revision for Writing assignments; called from tools.ts. */
export async function restoreWritingRevision(
  ctx: ToolContext,
  rev: admin.firestore.DocumentSnapshot
) {
  await assertWritingOn(ctx);
  const id = String(rev.get('itemId'));
  const current = await readWriting(ctx, id);
  await reserveWrite(ctx);
  const data = rev.get('data') as WritingDoc;
  return saveWritingEdit(
    ctx,
    current,
    { ...data, id, createdAt: current.createdAt },
    'restore'
  );
}

const sourceSchema = z.object({
  id: z.string().optional().describe('Keep from get_writing_assignment.'),
  label: z.string().trim().min(1).max(100),
  text: z.string().min(1).max(20_000).describe('The passage students read.'),
});

const gradingSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('ungraded') }),
  z.object({
    mode: z.literal('points'),
    points: z.number().int().min(1).max(MAX_WRITING_POINTS),
  }),
  z.object({
    mode: z.literal('rubric'),
    rubric_id: z.string().min(1).describe('From list_rubrics.'),
  }),
]);

const words = z.number().int().min(1).max(MAX_WORDS);

const fields = {
  prompt: z
    .string()
    .max(10_000)
    .describe(
      'Marks: **bold**, *italic*, ++underline++, "• " or "1. " list lines.'
    ),
  reading_sources: z
    .array(sourceSchema)
    .max(MAX_WRITING_STIMULI)
    .describe('Text passages shown beside the editor.'),
  min_words: words,
  max_words: words,
  enforce_word_limit: z
    .boolean()
    .describe('Students cannot submit outside the word limits.'),
  grading: gradingSchema,
};

export function registerWritingTools(
  server: McpServer,
  ctx: ToolContext
): void {
  server.registerTool(
    'list_writing_assignments',
    {
      title: 'List Writing assignments',
      description: `Lists Writing assignments, newest first, ${PAGE_SIZE} per page.`,
      inputSchema: {
        search: z.string().max(100).optional(),
        folder_id: z.string().optional().describe('Folder id, or "root".'),
        cursor: z.string().optional().describe('From next_cursor.'),
      },
      annotations: READ_ONLY,
    },
    ({ search, folder_id, cursor }) =>
      run('list_writing_assignments', ctx, async () => {
        await assertWritingOn(ctx);
        const page = await pageByUpdatedAt(
          ctx.db,
          `users/${ctx.uid}/writing_assignments`,
          cursor,
          titleAndFolderFilter(search, folder_id)
        );
        return {
          assignments: page.items.map(({ id, data }) => summarize(id, data)),
          next_cursor: page.next_cursor,
        };
      })
  );

  server.registerTool(
    'get_writing_assignment',
    {
      title: 'Get a Writing assignment',
      description:
        'Returns a Writing assignment with its prompt and reading sources.',
      inputSchema: { assignment_id: z.string().min(1) },
      annotations: READ_ONLY,
    },
    ({ assignment_id }) =>
      run('get_writing_assignment', ctx, async () => {
        await assertWritingOn(ctx);
        return toFriendly(await readWriting(ctx, assignment_id));
      })
  );

  server.registerTool(
    'create_writing_assignment',
    {
      title: 'Create a Writing assignment',
      description:
        "Creates a Writing assignment in the teacher's library. The teacher assigns it in SpartBoard.",
      inputSchema: {
        title: z.string().trim().min(1).max(200),
        prompt: fields.prompt,
        folder_id: z
          .string()
          .optional()
          .describe('From list_folders; omit for top level.'),
        reading_sources: fields.reading_sources.optional(),
        min_words: fields.min_words.optional(),
        max_words: fields.max_words.optional(),
        enforce_word_limit: fields.enforce_word_limit.optional(),
        grading: fields.grading.optional(),
      },
      annotations: CREATES,
    },
    (input) =>
      run('create_writing_assignment', ctx, async () => {
        await assertWritingOn(ctx);
        assertWordRange(input.min_words, input.max_words);
        await assertFolder(ctx, 'writing', input.folder_id);
        const grading = input.grading
          ? await buildGrading(ctx, input.grading)
          : { mode: 'ungraded' as const };
        const stimuli = mergeSources(
          [],
          input.reading_sources ?? [],
          randomUUID
        );
        await reserveWrite(ctx);
        const now = Date.now();
        const doc = normalizeWriting(
          {
            id: randomUUID(),
            title: input.title,
            prompt: input.prompt,
            stimuli,
            minWords: input.min_words,
            maxWords: input.max_words,
            enforceWordLimit: input.enforce_word_limit,
            grading,
            folderId: input.folder_id ?? null,
            createdAt: now,
            updatedAt: now,
          },
          now
        );
        const batch = ctx.db.batch();
        batch.set(ctx.db.doc(writingPath(ctx.uid, doc.id)), doc);
        logActivity(ctx, batch, {
          action: 'create',
          itemType: 'writing_assignment',
          itemId: doc.id,
          title: doc.title,
        });
        await batch.commit();
        return {
          ...toFriendly(doc),
          where_to_find_it: 'SpartBoard > Writing widget > library',
        };
      })
  );

  server.registerTool(
    'update_writing_assignment',
    {
      title: 'Edit a Writing assignment',
      description:
        'Edits a Writing assignment; only passed fields change. `reading_sources` replaces every text source: send each one to keep, with its id.',
      inputSchema: {
        assignment_id: z.string().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        prompt: fields.prompt.optional(),
        folder_id: z
          .string()
          .nullable()
          .optional()
          .describe('Folder id; null for top level.'),
        reading_sources: fields.reading_sources.optional(),
        min_words: fields.min_words.nullable().optional(),
        max_words: fields.max_words.nullable().optional(),
        enforce_word_limit: fields.enforce_word_limit.optional(),
        grading: fields.grading.optional(),
      },
      annotations: OVERWRITES,
    },
    (input) =>
      run('update_writing_assignment', ctx, async () => {
        await assertWritingOn(ctx);
        if (input.folder_id)
          await assertFolder(ctx, 'writing', input.folder_id);
        const existing = await readWriting(ctx, input.assignment_id);
        const minWords =
          input.min_words === undefined
            ? existing.minWords
            : (input.min_words ?? undefined);
        const maxWords =
          input.max_words === undefined
            ? existing.maxWords
            : (input.max_words ?? undefined);
        assertWordRange(minWords, maxWords);
        const grading = input.grading
          ? await buildGrading(ctx, input.grading)
          : existing.grading;
        const stimuli = input.reading_sources
          ? mergeSources(
              existing.stimuli ?? [],
              input.reading_sources,
              randomUUID
            )
          : existing.stimuli;
        await reserveWrite(ctx);
        const next: WritingDoc = {
          ...existing,
          title: input.title ?? existing.title,
          prompt: input.prompt ?? existing.prompt,
          stimuli,
          minWords,
          maxWords,
          enforceWordLimit:
            input.enforce_word_limit ?? existing.enforceWordLimit,
          grading,
          folderId:
            input.folder_id === undefined ? existing.folderId : input.folder_id,
        };
        return saveWritingEdit(ctx, existing, next, 'update');
      })
  );
}
