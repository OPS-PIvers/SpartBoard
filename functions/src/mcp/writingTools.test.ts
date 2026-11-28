import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type * as admin from '../firebaseAdmin';
import type { ToolContext } from './activity';
import {
  WRITING_TOOLS,
  mergeSources,
  normalizeWriting,
  registerWritingTools,
  resetWritingAccessCacheForTests,
  restoreWritingRevision,
  toFriendly,
  writingOn,
  type WritingDoc,
  type WritingStimulus,
} from './writingTools';

const access = vi.hoisted(() => ({
  canUse: vi.fn(),
  load: vi.fn(),
}));
vi.mock('./boardConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./boardConfig')>()),
  loadWidgetAccessContext: access.load,
  canUseWidget: access.canUse,
}));
const cards = vi.hoisted(() => ({ on: vi.fn() }));
vi.mock('./apps', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./apps')>()),
  moreCardsOn: cards.on,
}));

type Data = Record<string, unknown>;
type Raw = { isError?: boolean; content: { text: string }[] };

function fakeDb(seed: Record<string, Data> = {}) {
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
  const db = {
    doc: docRef,
    collection: (path: string) => ({
      doc: (id?: string) => docRef(`${path}/${id ?? `auto${(seq += 1)}`}`),
    }),
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>) =>
      fn({
        get: (ref: Data) => Promise.resolve(snap(ref.path as string)),
        set: (ref: Data, data: Data) =>
          docs.set(ref.path as string, {
            ...(docs.get(ref.path as string) ?? {}),
            ...data,
          }),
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

const RUBRIC = {
  id: 'r1',
  title: 'Claim and evidence',
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      levels: [
        { id: 'l1', label: 'Missing', points: 0 },
        { id: 'l2', label: 'Clear', points: 4 },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const PDF: WritingStimulus = {
  id: 'f1',
  type: 'pdf',
  url: 'https://drive.example/secret.pdf',
  driveFileId: 'drive1',
  label: 'Article',
};
const TEXT: WritingStimulus = {
  id: 't1',
  type: 'text',
  url: '',
  text: 'Once upon a time.',
  label: 'Story',
};

const base = (extra: Partial<WritingDoc> = {}): WritingDoc => ({
  id: 'w1',
  title: 'Essay',
  prompt: 'Argue a claim.',
  grading: { mode: 'ungraded' },
  createdAt: 100,
  updatedAt: 100,
  ...extra,
});

const ctxFor = (db: unknown) =>
  ({ db, uid: 'u1', email: 'u1@example.org', grantId: 'g' }) as ToolContext;

async function connect(seed: Record<string, Data> = {}) {
  const fx = fakeDb({ 'users/u1/rubrics/r1': RUBRIC, ...seed });
  const ctx = ctxFor(fx.db);
  const server = new McpServer({ name: 't', version: '1' });
  registerWritingTools(server, ctx);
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

const entries = (docs: Map<string, Data>, prefix: string) =>
  [...docs.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);

beforeEach(() => {
  resetWritingAccessCacheForTests();
  access.load.mockReset();
  access.canUse.mockReset();
  access.load.mockResolvedValue({});
  access.canUse.mockResolvedValue({ ok: true });
  cards.on.mockReset();
  cards.on.mockResolvedValue(true);
});

describe('normalizeWriting', () => {
  it('trims the title and falls back when blank', () => {
    expect(normalizeWriting(base({ title: '  Essay  ' }), 5).title).toBe(
      'Essay'
    );
    expect(normalizeWriting(base({ title: '   ' }), 5).title).toBe(
      'Untitled writing assignment'
    );
  });

  it('caps stimuli at 10', () => {
    const stimuli = Array.from({ length: 12 }, (_, i) => ({
      ...TEXT,
      id: `t${i}`,
    }));
    expect(normalizeWriting(base({ stimuli }), 5).stimuli).toHaveLength(10);
  });

  it('drops maxWords when the range is invalid', () => {
    const out = normalizeWriting(base({ minWords: 300, maxWords: 100 }), 5);
    expect(out.minWords).toBe(300);
    expect(out.maxWords).toBeUndefined();
  });

  it('sets enforceWordLimit only with a limit', () => {
    expect(
      normalizeWriting(base({ enforceWordLimit: true }), 5).enforceWordLimit
    ).toBeUndefined();
    expect(
      normalizeWriting(base({ enforceWordLimit: true, maxWords: 50 }), 5)
        .enforceWordLimit
    ).toBe(true);
  });

  it('clamps points and turns a rubric with no snapshot into ungraded', () => {
    expect(
      normalizeWriting(base({ grading: { mode: 'points', points: 5000 } }), 5)
        .grading
    ).toEqual({ mode: 'points', points: 1000 });
    expect(
      normalizeWriting(
        base({
          grading: { mode: 'rubric', rubricId: 'r1' } as WritingDoc['grading'],
        }),
        5
      ).grading
    ).toEqual({ mode: 'ungraded' });
  });

  it('keeps order and archivedAt and stamps updatedAt', () => {
    const out = normalizeWriting(base({ order: 3, archivedAt: 9 }), 77);
    expect(out).toMatchObject({ order: 3, archivedAt: 9, updatedAt: 77 });
    expect(out.folderId).toBeNull();
  });
});

describe('mergeSources', () => {
  let n = 0;
  const newId = () => `new${(n += 1)}`;
  beforeEach(() => {
    n = 0;
  });

  it('keeps file sources in place and known text ids', () => {
    const out = mergeSources(
      [TEXT, PDF],
      [
        { id: 't1', label: 'Story', text: 'Edited.' },
        { label: 'Poem', text: 'Roses.' },
      ],
      newId
    );
    expect(out.map((s) => s.id)).toEqual(['t1', 'f1', 'new1']);
    expect(out[1]).toBe(PDF);
    expect(out[0]).toEqual({ ...TEXT, text: 'Edited.' });
  });

  it('gives an unknown id a new one', () => {
    const out = mergeSources(
      [],
      [{ id: 'nope', label: 'A', text: 'B' }],
      newId
    );
    expect(out[0].id).toBe('new1');
  });

  it('refuses an eleventh source', () => {
    const files = Array.from({ length: 9 }, (_, i) => ({
      ...PDF,
      id: `f${i}`,
    }));
    expect(() =>
      mergeSources(
        files,
        [
          { label: 'A', text: 'a' },
          { label: 'B', text: 'b' },
        ],
        newId
      )
    ).toThrow(/limit reached/);
  });
});

describe('toFriendly', () => {
  it('counts file sources and never returns their URLs', () => {
    const out = toFriendly(base({ stimuli: [TEXT, PDF] }));
    expect(out.other_sources).toBe(1);
    expect(out.reading_sources).toEqual([
      { id: 't1', label: 'Story', text: 'Once upon a time.' },
    ]);
    expect(JSON.stringify(out)).not.toContain('secret.pdf');
  });

  it('shows only the rubric id and title', () => {
    const out = toFriendly(
      base({
        grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: RUBRIC },
      })
    );
    expect(out.grading).toEqual({
      mode: 'rubric',
      rubric_id: 'r1',
      rubric_title: 'Claim and evidence',
    });
  });
});

describe('writing tools', () => {
  it('creates the doc and one activity entry', async () => {
    const { call, docs } = await connect();
    const out = await call('create_writing_assignment', {
      title: 'Persuasive essay',
      prompt: 'Should school start later?',
      reading_sources: [{ label: 'Article', text: 'Teens sleep late.' }],
      min_words: 200,
      max_words: 400,
      enforce_word_limit: true,
      grading: { mode: 'rubric', rubric_id: 'r1' },
    });
    expect(out.error).toBeUndefined();
    const saved = docs.get(
      `users/u1/writing_assignments/${String(out.assignment_id)}`
    ) as unknown as WritingDoc;
    expect(saved).toMatchObject({
      title: 'Persuasive essay',
      minWords: 200,
      maxWords: 400,
      enforceWordLimit: true,
      folderId: null,
      grading: { mode: 'rubric', rubricId: 'r1' },
    });
    expect(saved.stimuli?.[0]).toMatchObject({
      type: 'text',
      url: '',
      text: 'Teens sleep late.',
    });
    const log = entries(docs, 'users/u1/claude_activity/');
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      action: 'create',
      itemType: 'writing_assignment',
    });
    expect(out.where_to_find_it).toBe('SpartBoard > Writing widget > library');
  });

  it('refuses min_words above max_words and an unknown rubric', async () => {
    const { call } = await connect();
    const range = await call('create_writing_assignment', {
      title: 'T',
      prompt: 'P',
      min_words: 500,
      max_words: 100,
    });
    expect(range.error).toMatch(/min_words/);
    const rubric = await call('create_writing_assignment', {
      title: 'T',
      prompt: 'P',
      grading: { mode: 'rubric', rubric_id: 'missing' },
    });
    expect(rubric.error).toMatch(/list_rubrics/);
  });

  it('updates, snapshots the previous doc, and restores it', async () => {
    const original = base({
      stimuli: [TEXT, PDF],
      order: 2,
      grading: { mode: 'points', points: 10 },
    });
    const { call, docs, ctx } = await connect({
      'users/u1/writing_assignments/w1': { ...original },
    });
    const out = await call('update_writing_assignment', {
      assignment_id: 'w1',
      title: 'Revised essay',
      reading_sources: [],
    });
    expect(out.error).toBeUndefined();
    const saved = docs.get(
      'users/u1/writing_assignments/w1'
    ) as unknown as WritingDoc;
    expect(saved).toMatchObject({
      title: 'Revised essay',
      order: 2,
      createdAt: 100,
      grading: { mode: 'points', points: 10 },
    });
    expect(saved.stimuli).toEqual([PDF]);
    const revPath = `users/u1/claude_revisions/${String(out.previous_version_revision_id)}`;
    expect(docs.get(revPath)).toMatchObject({
      itemType: 'writing_assignment',
      itemId: 'w1',
      data: { title: 'Essay' },
    });
    const rev = {
      get: (k: string) => docs.get(revPath)?.[k],
    } as unknown as admin.firestore.DocumentSnapshot;
    await restoreWritingRevision(ctx, rev);
    const restored = docs.get(
      'users/u1/writing_assignments/w1'
    ) as unknown as WritingDoc;
    expect(restored).toMatchObject({ title: 'Essay', createdAt: 100 });
    expect(restored.stimuli).toEqual([TEXT, PDF]);
  });

  it('reads one and reports a missing id', async () => {
    const { call } = await connect({
      'users/u1/writing_assignments/w1': { ...base({ stimuli: [PDF] }) },
    });
    const got = await call('get_writing_assignment', { assignment_id: 'w1' });
    expect(got).toMatchObject({ assignment_id: 'w1', other_sources: 1 });
    const missing = await call('get_writing_assignment', {
      assignment_id: 'nope',
    });
    expect(missing.error).toBe('Writing assignment nope was not found.');
  });

  it('refuses every tool when the Writing widget is off', async () => {
    access.canUse.mockResolvedValue({
      ok: false,
      reason: 'no-access',
      message: 'x',
    });
    const { call } = await connect({
      'users/u1/writing_assignments/w1': { ...base() },
    });
    const args: Record<string, Data> = {
      list_writing_assignments: {},
      get_writing_assignment: { assignment_id: 'w1' },
      create_writing_assignment: { title: 'T', prompt: 'P' },
      update_writing_assignment: { assignment_id: 'w1', title: 'X' },
    };
    for (const name of WRITING_TOOLS) {
      const out = await call(name, args[name]);
      expect(out.error).toBe(
        "The Writing widget isn't turned on for this account yet."
      );
    }
  });
});

describe('writingOn', () => {
  it('is off without the preview flag even with the widget', async () => {
    cards.on.mockResolvedValue(false);
    expect(await writingOn(ctxFor(fakeDb().db), 1000)).toBe(false);
  });

  it('caches the answer per uid for a minute', async () => {
    const ctx = ctxFor(fakeDb().db);
    expect(await writingOn(ctx, 1000)).toBe(true);
    access.canUse.mockResolvedValue({ ok: false });
    expect(await writingOn(ctx, 30_000)).toBe(true);
    expect(await writingOn(ctx, 62_000)).toBe(false);
    expect(access.canUse).toHaveBeenCalledWith({}, 'writing');
  });

  it('the real widget check knows Writing for an admin', async () => {
    const real =
      await vi.importActual<typeof import('./boardConfig')>('./boardConfig');
    const result = await real.canUseWidget(
      {
        db: fakeDb().db,
        uid: 'u1',
        email: 'a@example.org',
        isAdmin: true,
        featurePermissions: [],
        selectedBuildings: [],
        savedWidgetConfigs: {},
      } as unknown as Parameters<typeof real.canUseWidget>[0],
      'writing'
    );
    expect(result).toEqual({ ok: true });
  });
});
