import * as admin from '../firebaseAdmin';
import type { McpServer } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { STATUS_CACHE_MS } from './config';
import { staffNameForUid } from '../staffName';
import {
  ToolError,
  logActivity,
  reserveWrite,
  snapshotRevision,
  type DocWriter,
  type ToolContext,
} from './activity';
import { CREATES, OVERWRITES, READ_ONLY, iso, run } from './toolKit';
import { isGlobalFeatureGranted } from '../featureGrant';
import { plCanEdit, plEditorRole, type PlEditorRole } from '../plRoles';
import { readPath, PATH_TYPE } from '../plPathLogic';
import { curatePath } from '../plPaths';
import {
  PL_ACTIVITY_KINDS,
  PL_CATEGORIES,
  PL_FORMATS,
  PL_LEVELS,
  PL_LIBRARY,
  PL_MAX_BRANCHES,
  PL_MAX_HOURS,
  PL_MAX_PARTS,
  PL_MAX_TEXT,
  PL_MAX_TITLE,
  PL_PART_KINDS,
  PL_TOPICS,
  buildDetails,
  buildNodes,
  buildParts,
  isActivityKind,
  quarterHours,
  readPlConfig,
  readStoredParts,
  stepsOf,
  type DetailsInput,
  type PartInput,
  type PlConfig,
  type StepInput,
  type StepModule,
  type StoredPart,
} from '../plAuthoring';
import { stringsIn } from '../utils/guards';
import { MAX_ATTEMPTS, MAX_WAIT_HOURS } from '../plProgressLogic';
import { MAX_STATEMENTS, MAX_STATEMENT_TEXT } from '../shared/learningFeedback';

export const LEARNING_TOOLS = [
  'list_learning_modules',
  'get_learning_module',
  'get_learning_path',
  'create_learning_module',
  'update_learning_module',
  'create_learning_path',
  'update_learning_path',
] as const;

const COLLECTION = 'pl_modules';
const MAX_LIST = 200;
const WHERE = 'Spartboard > Professional Learning > Manage';
const CHECK =
  'It is saved as a draft. The author checks it, publishes it and assigns it in Spartboard.';
const NO_FREE_RESPONSE =
  'No one grades staff answers, so a quiz or video activity made for a Part has no free_response questions unless the author asks for them.';

interface Access {
  flag: boolean;
  role: PlEditorRole | null;
}

const accessCache = new Map<string, { at: number; access: Access }>();

export const resetLearningAccessCacheForTests = () => accessCache.clear();

async function loadAccess(ctx: ToolContext, now = Date.now()): Promise<Access> {
  const hit = accessCache.get(ctx.uid);
  if (hit && now - hit.at < STATUS_CACHE_MS) return hit.access;
  const [flag, role] = await Promise.all([
    isGlobalFeatureGranted(ctx.db, 'professional-learning', ctx.email, ctx.uid),
    plEditorRole(ctx.db, ctx.email),
  ]);
  const access = { flag, role };
  accessCache.set(ctx.uid, { at: now, access });
  return access;
}

export async function learningOn(ctx: ToolContext): Promise<boolean> {
  const { flag, role } = await loadAccess(ctx);
  return flag && role !== null;
}

async function assertAuthor(ctx: ToolContext): Promise<PlEditorRole> {
  const { flag, role } = await loadAccess(ctx);
  if (!flag)
    throw new ToolError(
      "Professional Learning isn't turned on for this account yet."
    );
  if (!role)
    throw new ToolError(
      'Only Professional Learning Authors and Managers can build modules and paths.'
    );
  return role;
}

interface Loaded {
  id: string;
  data: Record<string, unknown>;
  isPath: boolean;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

async function readEditable(
  ctx: ToolContext,
  role: PlEditorRole,
  id: string
): Promise<Loaded> {
  const snap = await ctx.db.doc(`${COLLECTION}/${id}`).get();
  const data = snap.exists ? (snap.data() ?? {}) : null;
  if (!data || !plCanEdit(role, ctx.email, str(data.ownerEmail)))
    throw new ToolError(`${id} was not found.`);
  return { id, data, isPath: data.type === PATH_TYPE };
}

function assertDraft(item: Loaded, word: 'module' | 'path') {
  if (item.data.staffLink === true)
    throw new ToolError(
      'This module was made from Assign to staff. Edit it in Spartboard.'
    );
  if (item.data.status === 'published')
    throw new ToolError(`This ${word} is published. Edit it in Spartboard.`);
}

async function loadConfig(ctx: ToolContext): Promise<PlConfig> {
  const snap = await ctx.db.doc('pl_config/settings').get();
  return readPlConfig(snap.data());
}

async function ownerName(ctx: ToolContext): Promise<string> {
  const name = await staffNameForUid(ctx.db, admin.auth(), ctx.uid);
  return name.slice(0, PL_MAX_TITLE);
}

function partView(p: StoredPart) {
  return {
    id: p.id,
    kind: p.kind,
    title: p.title,
    ...(p.itemId ? { item_id: p.itemId } : {}),
    ...(p.url ? { url: p.url } : {}),
    ...(p.prompt ? { prompt: p.prompt } : {}),
    ...(p.statements ? { statements: p.statements } : {}),
    requirement:
      p.requirement.kind === 'score'
        ? {
            kind: 'score' as const,
            min_percent: p.requirement.minPercent,
            ...(p.requirement.maxAttempts
              ? { max_attempts: p.requirement.maxAttempts }
              : {}),
            ...(p.requirement.waitHours
              ? { wait_hours: p.requirement.waitHours }
              : {}),
          }
        : { kind: p.requirement.kind },
  };
}

function detailsView(data: Record<string, unknown>) {
  return {
    title: str(data.title),
    status: data.status === 'published' ? 'published' : 'draft',
    objective: str(data.objective),
    category: str(data.category),
    topics: stringsIn(data.topics),
    format: str(data.format) || 'online',
    position_ids: stringsIn(data.positionIds),
    building_levels: stringsIn(data.buildingLevels),
    tags: stringsIn(data.tags),
    catalog: data.catalog === true,
    owner_name: str(data.ownerName),
    owner_email: str(data.ownerEmail),
    updated_at: iso(data.updatedAt),
  };
}

function moduleView(id: string, data: Record<string, unknown>) {
  return {
    module_id: id,
    ...detailsView(data),
    hours: typeof data.hours === 'number' ? data.hours : 0,
    min_minutes: typeof data.minMinutes === 'number' ? data.minMinutes : 0,
    ...(data.staffLink === true ? { from_assign_to_staff: true } : {}),
    parts: readStoredParts(data).map(partView),
  };
}

function pathView(
  id: string,
  data: Record<string, unknown>,
  titles: ReadonlyMap<string, string>
) {
  const nodes = readPath(data)?.nodes ?? [];
  return {
    path_id: id,
    ...detailsView(data),
    steps: stepsOf(nodes).map((s) => ({
      ...s,
      module_title: titles.get(s.module_id) ?? '',
    })),
  };
}

function summary(id: string, data: Record<string, unknown>) {
  const isPath = data.type === PATH_TYPE;
  return {
    id,
    kind: isPath ? 'path' : 'module',
    title: str(data.title),
    status: data.status === 'published' ? 'published' : 'draft',
    ...(isPath
      ? { module_count: stringsIn(data.moduleIds).length }
      : {
          hours: typeof data.hours === 'number' ? data.hours : 0,
          part_count: readStoredParts(data).length,
        }),
    owner_name: str(data.ownerName),
    updated_at: iso(data.updatedAt),
  };
}

async function assertLibraryItems(
  ctx: ToolContext,
  parts: readonly StoredPart[],
  previous: readonly StoredPart[]
) {
  const before = new Set(previous.map((p) => `${p.kind}:${p.itemId ?? ''}`));
  const checks = parts.flatMap((p, i) =>
    isActivityKind(p.kind) && p.itemId && !before.has(`${p.kind}:${p.itemId}`)
      ? [{ n: i + 1, kind: p.kind, itemId: p.itemId }]
      : []
  );
  const found = await Promise.all(
    checks.map(async (c) =>
      c.itemId.startsWith('tour-sandbox-') ||
      !isActivityKind(c.kind) ||
      c.itemId.includes('/')
        ? false
        : (
            await ctx.db
              .doc(`users/${ctx.uid}/${PL_LIBRARY[c.kind]}/${c.itemId}`)
              .get()
          ).exists
    )
  );
  const missing = checks.filter((_, i) => !found[i]);
  if (missing.length > 0)
    throw new ToolError(
      missing
        .map(
          (c) =>
            `Part ${c.n}: ${c.itemId} isn't in your ${c.kind} library. Use an id from its list tool.`
        )
        .join(' ')
    );
}

function fail(problems: string[]): never {
  throw new ToolError(problems.join(' '));
}

async function saveItem(
  ctx: ToolContext,
  id: string,
  doc: Record<string, unknown>,
  itemType: 'learning_module' | 'learning_path',
  previous: Record<string, unknown> | null,
  action: 'create' | 'update' | 'restore'
): Promise<string | null> {
  const ref = ctx.db.doc(`${COLLECTION}/${id}`);
  const write = (
    writer: DocWriter,
    replaced: Record<string, unknown> | null
  ): string | null => {
    const revisionId = replaced
      ? snapshotRevision(ctx, writer, {
          itemType,
          itemId: id,
          title: str(replaced.title),
          data: replaced,
        })
      : null;
    writer.set(ref, doc);
    logActivity(ctx, writer, {
      action,
      itemType,
      itemId: id,
      title: str(doc.title),
      revisionId,
    });
    return revisionId;
  };
  if (!previous) {
    const batch = ctx.db.batch();
    const revisionId = write(batch, null);
    await batch.commit();
    return revisionId;
  }
  return ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const live = snap.exists ? snap.data() : undefined;
    if (!live) throw new ToolError(`${id} was not found.`);
    assertDraft(
      { id, data: live, isPath: itemType === 'learning_path' },
      itemType === 'learning_path' ? 'path' : 'module'
    );
    return write(tx, live);
  });
}

interface ModuleFields extends DetailsInput {
  hours: number;
  min_minutes?: number;
  parts: PartInput[];
}

async function moduleDoc(
  ctx: ToolContext,
  input: ModuleFields,
  previous: Record<string, unknown> | null,
  now: number
): Promise<Record<string, unknown>> {
  const config = await loadConfig(ctx);
  const details = buildDetails(input, config);
  const prevParts = previous ? readStoredParts(previous) : [];
  const built = buildParts(input.parts, prevParts, randomUUID);
  const hours = quarterHours(input.hours);
  const problems = [
    ...details.problems,
    ...(hours > 0 ? [] : ['Set the hours.']),
    ...built.problems,
  ];
  if (problems.length > 0) fail(problems);
  await assertLibraryItems(ctx, built.parts, prevParts);
  return {
    ownerEmail: previous ? str(previous.ownerEmail) : ctx.email.toLowerCase(),
    ownerName: previous ? str(previous.ownerName) : await ownerName(ctx),
    ...details.fields,
    hours,
    minMinutes: Math.round(
      Math.min(PL_MAX_HOURS * 60, Math.max(0, input.min_minutes ?? 0))
    ),
    parts: built.parts,
    status: 'draft',
    version: previous
      ? (typeof previous.version === 'number' ? previous.version : 1) + 1
      : 1,
    createdAt:
      previous && typeof previous.createdAt === 'number'
        ? previous.createdAt
        : now,
    updatedAt: now,
  };
}

interface PathFields extends DetailsInput {
  steps: StepInput[];
}

async function stepModules(
  ctx: ToolContext,
  role: PlEditorRole,
  steps: readonly StepInput[]
): Promise<Map<string, StepModule>> {
  const ids = [...new Set(steps.map((s) => s.module_id))].filter(
    (id) => id && !id.includes('/')
  );
  const snaps = await Promise.all(
    ids.map((id) => ctx.db.doc(`${COLLECTION}/${id}`).get())
  );
  const out = new Map<string, StepModule>();
  snaps.forEach((snap, i) => {
    const data = snap.exists ? (snap.data() ?? {}) : null;
    if (!data || data.staffLink === true) return;
    const editable = plCanEdit(role, ctx.email, str(data.ownerEmail));
    if (!editable && data.status !== 'published') return;
    out.set(ids[i], {
      title: str(data.title),
      isPath: data.type === PATH_TYPE,
      editable,
      parts: readStoredParts(data),
    });
  });
  return out;
}

async function pathDoc(
  ctx: ToolContext,
  role: PlEditorRole,
  input: PathFields,
  previous: Record<string, unknown> | null,
  now: number
): Promise<{ doc: Record<string, unknown>; titles: Map<string, string> }> {
  const config = await loadConfig(ctx);
  const details = buildDetails(input, config);
  const modules = await stepModules(ctx, role, input.steps);
  const prevNodes = previous ? (readPath(previous)?.nodes ?? []) : [];
  const built = buildNodes(input.steps, prevNodes, modules, config, () =>
    randomUUID().slice(0, 12)
  );
  const problems = [...details.problems, ...built.problems];
  if (problems.length > 0) fail(problems);
  const titles = new Map([...modules].map(([id, m]) => [id, m.title]));
  return {
    titles,
    doc: {
      type: PATH_TYPE,
      ownerEmail: previous ? str(previous.ownerEmail) : ctx.email.toLowerCase(),
      ownerName: previous ? str(previous.ownerName) : await ownerName(ctx),
      ...details.fields,
      hours:
        previous && typeof previous.hours === 'number' ? previous.hours : 0,
      nodes: built.nodes,
      moduleIds: [...new Set(built.nodes.map((n) => n.moduleId))],
      status: 'draft',
      version: previous
        ? (typeof previous.version === 'number' ? previous.version : 1) + 1
        : 1,
      createdAt:
        previous && typeof previous.createdAt === 'number'
          ? previous.createdAt
          : now,
      updatedAt: now,
    },
  };
}

async function titlesOf(
  ctx: ToolContext,
  data: Record<string, unknown>
): Promise<Map<string, string>> {
  const ids = stringsIn(data.moduleIds).filter((id) => id && !id.includes('/'));
  const snaps = await Promise.all(
    ids.map((id) => ctx.db.doc(`${COLLECTION}/${id}`).get())
  );
  return new Map(
    snaps.flatMap((s, i) =>
      s.exists ? [[ids[i], str(s.data()?.title)] as [string, string]] : []
    )
  );
}

export async function restoreLearningRevision(
  ctx: ToolContext,
  rev: admin.firestore.DocumentSnapshot
) {
  const role = await assertAuthor(ctx);
  const id = String(rev.get('itemId'));
  const current = await readEditable(ctx, role, id);
  assertDraft(current, current.isPath ? 'path' : 'module');
  await reserveWrite(ctx);
  const data = rev.get('data') as Record<string, unknown>;
  const now = Date.now();
  const doc = {
    ...data,
    ownerEmail: current.data.ownerEmail,
    status: 'draft',
    version:
      (typeof current.data.version === 'number' ? current.data.version : 1) + 1,
    updatedAt: now,
  };
  const itemType = current.isPath ? 'learning_path' : 'learning_module';
  const revisionId = await saveItem(
    ctx,
    id,
    doc,
    itemType,
    current.data,
    'restore'
  );
  if (current.isPath)
    await curatePath(
      ctx.db,
      ctx.email,
      id,
      (readPath(doc)?.nodes ?? []).map((n) => n.moduleId)
    );
  return {
    ...(current.isPath
      ? pathView(id, doc, await titlesOf(ctx, doc))
      : moduleView(id, doc)),
    previous_version_revision_id: revisionId,
  };
}

const ids = (max: number) => z.array(z.string().min(1).max(60)).max(max);
const target = z
  .string()
  .min(1)
  .max(200)
  .describe('A module_id from the steps, or "finish".');

const detailsSchema = {
  title: z.string().trim().min(1).max(PL_MAX_TITLE),
  objective: z
    .string()
    .max(PL_MAX_TEXT)
    .optional()
    .describe('What staff will learn.'),
  category: z
    .enum([...PL_CATEGORIES, ''])
    .optional()
    .describe('PELSB category letter A to I, or "" for none.'),
  topics: z
    .array(z.enum(PL_TOPICS))
    .max(PL_TOPICS.length)
    .optional()
    .describe('Mandatory renewal topics it covers.'),
  format: z.enum(PL_FORMATS).optional(),
  position_ids: ids(50)
    .optional()
    .describe('Positions it suits, from list_learning_modules positions.'),
  building_levels: z.array(z.enum(PL_LEVELS)).max(4).optional(),
  tags: ids(30).optional().describe('Tags from list_learning_modules tags.'),
  catalog: z
    .boolean()
    .optional()
    .describe('List it in the Catalog once published.'),
};

const partSchema = z.object({
  id: z.string().max(60).optional().describe('Keep from get_learning_module.'),
  kind: z.enum(PL_PART_KINDS),
  title: z.string().trim().max(PL_MAX_TITLE),
  item_id: z
    .string()
    .max(200)
    .optional()
    .describe(
      `For ${PL_ACTIVITY_KINDS.join(', ')}: the id from list_quizzes, list_video_activities, list_guided_learning, list_mini_apps or list_flashcard_sets.`
    ),
  url: z.string().max(2000).optional().describe('For link: https:// only.'),
  prompt: z
    .string()
    .max(PL_MAX_TEXT)
    .optional()
    .describe(
      'For reflection and upload: what staff answer or upload. For event: when and where it meets.'
    ),
  statements: z
    .array(
      z.object({
        id: z
          .string()
          .max(60)
          .optional()
          .describe('Keep from get_learning_module.'),
        text: z.string().max(MAX_STATEMENT_TEXT),
      })
    )
    .max(MAX_STATEMENTS)
    .optional()
    .describe(
      'For feedback: the statements staff rate from 1 (Strongly disagree) to 5 (Strongly agree). Reports show averages only.'
    ),
  requirement: z
    .object({
      kind: z.enum(['none', 'view', 'submit', 'score']),
      min_percent: z.number().int().min(1).max(100).optional(),
      max_attempts: z.number().int().min(0).max(MAX_ATTEMPTS).optional(),
      wait_hours: z.number().int().min(0).max(MAX_WAIT_HOURS).optional(),
    })
    .optional()
    .describe(
      'What completes the Part. quiz: submit or score. video-activity: view, submit or score. guided-learning, mini-app, flashcards: view or submit. link: view. upload, reflection, feedback: submit. event: submit, which means attending with both codes. With score, max_attempts caps attempts (0 is unlimited) and wait_hours is the wait after a missed score.'
    ),
});

const moduleSchema = {
  ...detailsSchema,
  hours: z.number().min(0.25).max(PL_MAX_HOURS).describe('Quarter hours.'),
  min_minutes: z
    .number()
    .int()
    .min(0)
    .max(PL_MAX_HOURS * 60)
    .optional()
    .describe('Shortest time on task; 0 for none.'),
  parts: z.array(partSchema).min(1).max(PL_MAX_PARTS),
};

const thenSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('continue'), to: target }),
  z.object({
    kind: z.literal('score'),
    part_id: z.string().min(1).describe('A scored Part of this module.'),
    min_percent: z.number().int().min(1).max(100),
    score_at_least_to: target,
    score_below_to: target,
  }),
  z.object({
    kind: z.literal('position'),
    routes: z
      .array(z.object({ position_ids: ids(50).min(1), to: target }))
      .min(1)
      .max(PL_MAX_BRANCHES),
    everyone_else_to: target,
  }),
  z.object({
    kind: z.literal('building_level'),
    routes: z
      .array(
        z.object({
          building_levels: z.array(z.enum(PL_LEVELS)).min(1),
          to: target,
        })
      )
      .min(1)
      .max(PL_MAX_BRANCHES),
    everyone_else_to: target,
  }),
]);

const stepSchema = z.object({
  module_id: z.string().min(1).max(200),
  then: thenSchema
    .optional()
    .describe(
      'Where staff go after this module. Omit to go on to the next step; the last step then finishes.'
    ),
});

const pathSchema = {
  ...detailsSchema,
  steps: z
    .array(stepSchema)
    .min(1)
    .max(20)
    .describe(
      'Modules in order; the first is where staff start. Every module must be reached and routes only lead forward.'
    ),
};

export function registerLearningTools(
  server: McpServer,
  ctx: ToolContext
): void {
  server.registerTool(
    'list_learning_modules',
    {
      title: 'List Professional Learning modules and paths',
      description: `Lists the staff learning modules and paths this person can edit, newest first, up to ${MAX_LIST}. Also returns the district's positions and tags.`,
      inputSchema: z.object({
        search: z.string().max(100).optional(),
        kind: z.enum(['module', 'path']).optional(),
      }),
      annotations: READ_ONLY,
    },
    ({ search, kind }) =>
      run('list_learning_modules', ctx, async () => {
        const role = await assertAuthor(ctx);
        const coll = ctx.db.collection(COLLECTION);
        const snap = await (
          role === 'author'
            ? coll.where('ownerEmail', '==', ctx.email.toLowerCase())
            : coll.orderBy('updatedAt', 'desc').limit(MAX_LIST)
        ).get();
        const q = (search ?? '').trim().toLowerCase();
        const items = snap.docs
          .map((d) => ({ id: d.id, data: d.data() }))
          .filter(
            ({ data }) =>
              data.staffLink !== true &&
              (!kind || (data.type === PATH_TYPE) === (kind === 'path')) &&
              (!q || str(data.title).toLowerCase().includes(q))
          )
          .sort(
            (a, b) =>
              Number(b.data.updatedAt ?? 0) - Number(a.data.updatedAt ?? 0)
          )
          .slice(0, MAX_LIST);
        const config = await loadConfig(ctx);
        return {
          items: items.map(({ id, data }) => summary(id, data)),
          positions: config.positions,
          tags: config.tags,
        };
      })
  );

  server.registerTool(
    'get_learning_module',
    {
      title: 'Get a Professional Learning module',
      description: 'Returns a staff learning module with its Parts.',
      inputSchema: z.object({ module_id: z.string().min(1).max(200) }),
      annotations: READ_ONLY,
    },
    ({ module_id }) =>
      run('get_learning_module', ctx, async () => {
        const role = await assertAuthor(ctx);
        const item = await readEditable(ctx, role, module_id);
        if (item.isPath)
          throw new ToolError('That is a path. Use get_learning_path.');
        return moduleView(item.id, item.data);
      })
  );

  server.registerTool(
    'get_learning_path',
    {
      title: 'Get a Professional Learning path',
      description:
        'Returns a learning path as steps: each module and where staff go after it.',
      inputSchema: z.object({ path_id: z.string().min(1).max(200) }),
      annotations: READ_ONLY,
    },
    ({ path_id }) =>
      run('get_learning_path', ctx, async () => {
        const role = await assertAuthor(ctx);
        const item = await readEditable(ctx, role, path_id);
        if (!item.isPath)
          throw new ToolError('That is a module. Use get_learning_module.');
        return pathView(item.id, item.data, await titlesOf(ctx, item.data));
      })
  );

  server.registerTool(
    'create_learning_module',
    {
      title: 'Create a Professional Learning module',
      description: `Creates a draft staff learning module made of Parts. ${CHECK} ${NO_FREE_RESPONSE}`,
      inputSchema: z.object(moduleSchema),
      annotations: CREATES,
    },
    (input) =>
      run('create_learning_module', ctx, async () => {
        await assertAuthor(ctx);
        const now = Date.now();
        const doc = await moduleDoc(ctx, input, null, now);
        await reserveWrite(ctx);
        const id = randomUUID();
        await saveItem(ctx, id, doc, 'learning_module', null, 'create');
        return { ...moduleView(id, doc), where_to_find_it: WHERE, next: CHECK };
      })
  );

  server.registerTool(
    'update_learning_module',
    {
      title: 'Edit a Professional Learning module',
      description:
        'Replaces a draft module with the content sent. Send every Part to keep, with its id. Published modules are edited in Spartboard.',
      inputSchema: z.object({
        module_id: z.string().min(1).max(200),
        ...moduleSchema,
      }),
      annotations: OVERWRITES,
    },
    ({ module_id, ...input }) =>
      run('update_learning_module', ctx, async () => {
        const role = await assertAuthor(ctx);
        const item = await readEditable(ctx, role, module_id);
        if (item.isPath)
          throw new ToolError('That is a path. Use update_learning_path.');
        assertDraft(item, 'module');
        const doc = await moduleDoc(ctx, input, item.data, Date.now());
        await reserveWrite(ctx);
        const revisionId = await saveItem(
          ctx,
          item.id,
          doc,
          'learning_module',
          item.data,
          'update'
        );
        return {
          ...moduleView(item.id, doc),
          previous_version_revision_id: revisionId,
        };
      })
  );

  server.registerTool(
    'create_learning_path',
    {
      title: 'Create a Professional Learning path',
      description: `Creates a draft learning path that joins modules, with optional splits by score, position or building level. ${CHECK}`,
      inputSchema: z.object(pathSchema),
      annotations: CREATES,
    },
    (input) =>
      run('create_learning_path', ctx, async () => {
        const role = await assertAuthor(ctx);
        const now = Date.now();
        const { doc, titles } = await pathDoc(ctx, role, input, null, now);
        await reserveWrite(ctx);
        const id = randomUUID();
        await saveItem(ctx, id, doc, 'learning_path', null, 'create');
        await curatePath(ctx.db, ctx.email, id, stringsIn(doc.moduleIds));
        return {
          ...pathView(id, doc, titles),
          where_to_find_it: WHERE,
          next: CHECK,
        };
      })
  );

  server.registerTool(
    'update_learning_path',
    {
      title: 'Edit a Professional Learning path',
      description:
        'Replaces a draft path with the steps sent. Published paths are edited in Spartboard.',
      inputSchema: z.object({
        path_id: z.string().min(1).max(200),
        ...pathSchema,
      }),
      annotations: OVERWRITES,
    },
    ({ path_id, ...input }) =>
      run('update_learning_path', ctx, async () => {
        const role = await assertAuthor(ctx);
        const item = await readEditable(ctx, role, path_id);
        if (!item.isPath)
          throw new ToolError('That is a module. Use update_learning_module.');
        assertDraft(item, 'path');
        const { doc, titles } = await pathDoc(
          ctx,
          role,
          input,
          item.data,
          Date.now()
        );
        await reserveWrite(ctx);
        const revisionId = await saveItem(
          ctx,
          item.id,
          doc,
          'learning_path',
          item.data,
          'update'
        );
        await curatePath(ctx.db, ctx.email, item.id, stringsIn(doc.moduleIds));
        return {
          ...pathView(item.id, doc, titles),
          previous_version_revision_id: revisionId,
        };
      })
  );
}
