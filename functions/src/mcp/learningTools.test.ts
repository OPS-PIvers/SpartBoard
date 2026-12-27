import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ToolContext } from './activity';
import {
  learningOn,
  registerLearningTools,
  resetLearningAccessCacheForTests,
} from './learningTools';

const grant = vi.hoisted(() => ({ on: vi.fn() }));
vi.mock('../featureGrant', () => ({ isGlobalFeatureGranted: grant.on }));
vi.mock('../firebaseAdmin', () => ({
  auth: () => ({
    getUser: () =>
      Promise.resolve({
        displayName: 'Principal Smith',
        providerData: [{ providerId: 'google.com', displayName: 'Ada Author' }],
      }),
  }),
  firestore: { Timestamp: { fromMillis: (ms: number) => ms } },
}));

type Data = Record<string, unknown>;
type Raw = { isError?: boolean; content: { text: string }[] };

function fakeDb(seed: Record<string, Data>) {
  const docs = new Map(Object.entries(seed));
  let seq = 0;
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    exists: docs.has(path),
    data: () => docs.get(path),
    get: (k: string) => docs.get(path)?.[k],
  });
  const docRef = (path: string): Data => ({
    path,
    id: path.split('/').pop(),
    get: () => Promise.resolve(snap(path)),
  });
  const query = (path: string, keep: (d: Data) => boolean) => ({
    get: () =>
      Promise.resolve({
        docs: [...docs.entries()]
          .filter(
            ([k, v]) =>
              k.startsWith(`${path}/`) &&
              !k.slice(path.length + 1).includes('/') &&
              keep(v)
          )
          .map(([k, v]) => ({ id: k.split('/').pop(), data: () => v })),
      }),
  });
  const db = {
    doc: docRef,
    collection: (path: string) => ({
      doc: (id?: string) => docRef(`${path}/${id ?? `auto${(seq += 1)}`}`),
      where: (field: string, _op: string, value: unknown) =>
        query(path, (d) => d[field] === value),
      orderBy: () => ({ limit: () => query(path, () => true) }),
    }),
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>) =>
      fn({
        get: (ref: Data) => Promise.resolve(snap(ref.path as string)),
        set: (ref: Data, data: Data) => docs.set(ref.path as string, data),
      }),
    batch: () => {
      const staged: [Data, Data][] = [];
      return {
        set: (ref: Data, data: Data) => staged.push([ref, data]),
        commit: () => {
          staged.forEach(([r, d]) => docs.set(r.path as string, d));
          return Promise.resolve();
        },
      };
    },
  };
  return { db, docs };
}

const ME = 'ada@orono.k12.mn.us';
const OTHER = 'bo@orono.k12.mn.us';

const module = (owner: string, extra: Data = {}): Data => ({
  ownerEmail: owner,
  ownerName: 'Someone',
  title: 'Restorative circles',
  objective: '',
  hours: 1,
  minMinutes: 0,
  category: '',
  topics: [],
  format: 'online',
  positionIds: [],
  buildingLevels: [],
  tags: [],
  parts: [
    {
      id: 'p1',
      kind: 'quiz',
      title: 'Check',
      itemId: 'q1',
      requirement: { kind: 'score', minPercent: 80 },
    },
  ],
  status: 'draft',
  catalog: false,
  version: 2,
  createdAt: 5,
  updatedAt: 5,
  ...extra,
});

const SEED: Record<string, Data> = {
  'pl_config/settings': {
    positions: [{ id: 'teacher', name: 'Teacher' }],
    tags: ['Behavior'],
  },
  'users/u1/quizzes/q1': { title: 'Circles quiz' },
  'pl_modules/mine': module(ME),
  'pl_modules/mine2': module(ME, { title: 'Follow up', parts: [] }),
  'pl_modules/theirs': module(OTHER, { title: 'Their draft' }),
  'pl_modules/live': module(ME, { status: 'published' }),
};

async function connect(role: 'author' | 'manager' | null, flag = true) {
  grant.on.mockResolvedValue(flag);
  const fx = fakeDb({
    ...SEED,
    ...(role ? { [`pl_roles/${ME}`]: { role } } : {}),
  });
  const ctx = {
    db: fx.db,
    uid: 'u1',
    email: ME,
    grantId: 'g',
  } as unknown as ToolContext;
  const server = new McpServer({ name: 't', version: '1' });
  registerLearningTools(server, ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Data) => {
    const res = (await client.callTool({ name, arguments: args })) as Raw;
    const text = res.content[0].text;
    return res.isError ? { error: text } : (JSON.parse(text) as Data);
  };
  return { ...fx, ctx, call };
}

const MODULE_INPUT = {
  title: 'Trauma-informed classrooms',
  hours: 1.5,
  topics: ['mental-health'],
  position_ids: ['teacher'],
  tags: ['Behavior'],
  parts: [
    {
      kind: 'quiz',
      title: 'Check',
      item_id: 'q1',
      requirement: { kind: 'score', min_percent: 70 },
    },
    {
      kind: 'reflection',
      title: 'Reflect',
      prompt: 'What will you try?',
      requirement: { kind: 'submit' },
    },
  ],
};

beforeEach(() => {
  resetLearningAccessCacheForTests();
  grant.on.mockReset();
});

describe('who can use the learning tools', () => {
  it('refuses everything without the flag', async () => {
    const { call, ctx } = await connect('manager', false);
    expect(await learningOn(ctx)).toBe(false);
    expect(await call('list_learning_modules', {})).toEqual({
      error: "Professional Learning isn't turned on for this account yet.",
    });
  });

  it('refuses everything without an Author or Manager role', async () => {
    const { call, ctx } = await connect(null);
    expect(await learningOn(ctx)).toBe(false);
    const res = await call('create_learning_module', MODULE_INPUT);
    expect(res.error).toBe(
      'Only Professional Learning Authors and Managers can build modules and paths.'
    );
  });

  it("shows an Author only their own work and keeps others' work out of reach", async () => {
    const { call, docs } = await connect('author');
    const list = await call('list_learning_modules', {});
    expect((list.items as Data[]).map((i) => i.id).sort()).toEqual([
      'live',
      'mine',
      'mine2',
    ]);
    expect(list.positions).toEqual([{ id: 'teacher', name: 'Teacher' }]);
    expect(await call('get_learning_module', { module_id: 'theirs' })).toEqual({
      error: 'theirs was not found.',
    });
    const res = await call('update_learning_module', {
      module_id: 'theirs',
      ...MODULE_INPUT,
    });
    expect(res.error).toBe('theirs was not found.');
    expect(docs.get('pl_modules/theirs')?.title).toBe('Their draft');
  });

  it("lets a Manager edit another author's draft and keeps its owner", async () => {
    const { call, docs } = await connect('manager');
    const res = await call('update_learning_module', {
      module_id: 'theirs',
      ...MODULE_INPUT,
      parts: [{ id: 'p1', ...MODULE_INPUT.parts[0] }],
    });
    expect(res.error).toBeUndefined();
    const saved = docs.get('pl_modules/theirs') as Data;
    expect(saved.ownerEmail).toBe(OTHER);
    expect(saved.version).toBe(3);
    expect((saved.parts as Data[])[0].id).toBe('p1');
  });
});

describe('modules', () => {
  it('creates a draft owned by the caller with a revision-free activity entry', async () => {
    const { call, docs } = await connect('author');
    const res = await call('create_learning_module', MODULE_INPUT);
    expect(res.error).toBeUndefined();
    const saved = docs.get(`pl_modules/${String(res.module_id)}`) as Data;
    expect(saved).toMatchObject({
      ownerEmail: ME,
      ownerName: 'Ada Author',
      status: 'draft',
      hours: 1.5,
      version: 1,
      topics: ['mental-health'],
    });
    expect((saved.parts as Data[])[0]).toMatchObject({
      kind: 'quiz',
      itemId: 'q1',
      requirement: { kind: 'score', minPercent: 70 },
    });
    const log = [...docs.entries()].find(([k]) =>
      k.startsWith('users/u1/claude_activity/')
    )?.[1];
    expect(log).toMatchObject({
      action: 'create',
      itemType: 'learning_module',
    });
  });

  it('refuses a published module', async () => {
    const { call } = await connect('author');
    const res = await call('update_learning_module', {
      module_id: 'live',
      ...MODULE_INPUT,
    });
    expect(res.error).toBe('This module is published. Edit it in SpartBoard.');
  });

  it("refuses an activity that isn't in the caller's Library and lists every problem", async () => {
    const { call } = await connect('author');
    const missing = await call('create_learning_module', {
      ...MODULE_INPUT,
      parts: [{ kind: 'quiz', title: 'X', item_id: 'nope' }],
    });
    expect(missing.error).toContain("Part 1: nope isn't in your quiz library.");
    const bad = await call('create_learning_module', {
      ...MODULE_INPUT,
      tags: ['Unknown'],
      parts: [
        { kind: 'link', title: 'L', url: 'http://x.org' },
        { kind: 'flashcards', title: 'F', requirement: { kind: 'score' } },
      ],
    });
    expect(bad.error).toContain('Unknown tags: Unknown.');
    expect(bad.error).toContain(
      'Part 1 needs a link that starts with https://.'
    );
    expect(bad.error).toContain(
      "Part 2: a flashcards Part's requirement can be none, view, submit."
    );
    expect(bad.error).toContain('Part 2 needs an activity: set item_id.');
  });
});

describe('publishing while an edit is in flight', () => {
  it('does not revert a module that was published after it was read', async () => {
    const { call, docs, ctx } = await connect('author');
    const realDoc = ctx.db.doc.bind(ctx.db);
    let reads = 0;
    ctx.db.doc = (path: string) => {
      const ref = realDoc(path);
      if (path !== 'pl_modules/mine') return ref;
      const get = ref.get.bind(ref);
      ref.get = async () => {
        const snap = await get();
        reads += 1;
        if (reads === 1) {
          docs.set(path, { ...(docs.get(path) as Data), status: 'published' });
        }
        return snap;
      };
      return ref;
    };
    const res = await call('update_learning_module', {
      module_id: 'mine',
      ...MODULE_INPUT,
    });
    expect(res.error).toBe('This module is published. Edit it in SpartBoard.');
    expect((docs.get('pl_modules/mine') as Data).status).toBe('published');
    expect((docs.get('pl_modules/mine') as Data).title).toBe(
      'Restorative circles'
    );
  });
});

describe('paths', () => {
  it('builds a score split from steps and reads it back', async () => {
    const { call, docs } = await connect('author');
    const res = await call('create_learning_path', {
      title: 'New teacher onboarding',
      steps: [
        {
          module_id: 'mine',
          then: {
            kind: 'score',
            part_id: 'p1',
            min_percent: 80,
            score_at_least_to: 'finish',
            score_below_to: 'mine2',
          },
        },
        { module_id: 'mine2' },
      ],
    });
    expect(res.error).toBeUndefined();
    const saved = docs.get(`pl_modules/${String(res.path_id)}`) as Data;
    expect(saved).toMatchObject({
      type: 'path',
      status: 'draft',
      moduleIds: ['mine', 'mine2'],
    });
    const nodes = saved.nodes as { id: string; next: Data }[];
    expect(nodes[0].next).toEqual({
      kind: 'score',
      partId: 'p1',
      minPercent: 80,
      pass: '',
      otherwise: nodes[1].id,
    });
    expect(nodes[1].next).toEqual({ kind: 'go', to: '' });
    const read = await call('get_learning_path', { path_id: res.path_id });
    expect(read.steps).toEqual([
      {
        module_id: 'mine',
        module_title: 'Restorative circles',
        then: {
          kind: 'score',
          part_id: 'p1',
          min_percent: 80,
          score_at_least_to: 'finish',
          score_below_to: 'mine2',
        },
      },
      {
        module_id: 'mine2',
        module_title: 'Follow up',
        then: { kind: 'continue', to: 'finish' },
      },
    ]);
  });

  it("refuses another author's module, loops and modules no route reaches", async () => {
    const { call } = await connect('author');
    const theirs = await call('create_learning_path', {
      title: 'P',
      steps: [{ module_id: 'theirs' }],
    });
    expect(theirs.error).toContain('module theirs was not found');
    const loop = await call('create_learning_path', {
      title: 'P',
      steps: [
        { module_id: 'mine' },
        { module_id: 'mine2', then: { kind: 'continue', to: 'mine' } },
      ],
    });
    expect(loop.error).toBe(
      'A route leads back to an earlier module. Routes only lead forward.'
    );
    const stranded = await call('create_learning_path', {
      title: 'P',
      steps: [
        { module_id: 'mine', then: { kind: 'continue', to: 'finish' } },
        { module_id: 'mine2' },
      ],
    });
    expect(stranded.error).toBe('No route leads to Follow up.');
  });
});
