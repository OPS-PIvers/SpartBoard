import { beforeAll, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ToolContext } from './activity';
import { registerBoardTools } from './boardTools';
import { loadWidgetSchemas } from './widgetConfigValidator';
import {
  inUseNote,
  fillSlimMiniApps,
  summarizeSettings,
  zoneOf,
  IN_USE_WINDOW_MS,
} from './boardStore';
import { BOARD_TEMPLATES } from '../shared/boardLayout/boardTemplates';
import { DEFAULT_SCREEN, placeInZone } from '../shared/boardLayout/geometry';
import { SNAP_ZONE_LAYOUTS } from '../shared/boardLayout/snapZones';

vi.mock('../featureGrant', () => ({
  deriveTeacherTier: vi.fn(() => Promise.resolve('internal')),
  isBetaTeacher: vi.fn(() => Promise.resolve(false)),
  isGlobalFeatureGranted: vi.fn(() => Promise.resolve(false)),
  meetsMinTierServer: () => true,
}));

type Data = Record<string, unknown>;

function fakeDb(seed: Record<string, Data> = {}) {
  const docs = new Map(Object.entries(seed));
  const reads: string[] = [];
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    exists: docs.has(path),
    data: () => docs.get(path),
    get: (k: string) => docs.get(path)?.[k],
  });
  const docRef = (path: string) => ({
    path,
    id: path.split('/').pop(),
    get: () => {
      reads.push(path);
      return Promise.resolve(snap(path));
    },
  });
  const collection = (path: string) => {
    const query = {
      select: () => query,
      limit: () => query,
      orderBy: () => query,
      get: () => {
        const rows = [...docs.keys()]
          .filter(
            (k) =>
              k.startsWith(`${path}/`) &&
              k.split('/').length === path.split('/').length + 1
          )
          .map(snap);
        return Promise.resolve({ docs: rows, size: rows.length });
      },
    };
    return { ...query, doc: (id: string) => docRef(`${path}/${id}`) };
  };
  const db = {
    collection,
    doc: docRef,
    getAll: (...args: unknown[]) =>
      Promise.resolve(
        args
          .filter((a): a is { path: string } => !!(a as Data)?.path)
          .map((ref) => snap(ref.path))
      ),
  };
  return { db, docs, reads };
}

const ctxFor = (db: unknown): ToolContext =>
  ({ db, uid: 'u1', email: 'u1@example.org', grantId: 'g' }) as ToolContext;

async function connect(db: unknown) {
  const server = new McpServer({ name: 't', version: '1' });
  registerBoardTools(server, ctxFor(db));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'c', version: '1' });
  await client.connect(b);
  return async (name: string, args: Data = {}): Promise<Data> => {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { type: string; text?: string; mimeType?: string }[];
    };
    const text = res.content.find((c) => c.type === 'text')?.text ?? '';
    const image = res.content.find((c) => c.type === 'image');
    const out: Data = res.isError
      ? { error: text }
      : { ...(JSON.parse(text) as Data), _image: image?.mimeType ?? null };
    return out;
  };
}

const placed = (where: unknown) => {
  const { layout_id, zone_id } = where as {
    layout_id: string;
    zone_id: string;
  };
  const z = SNAP_ZONE_LAYOUTS.find((l) => l.id === layout_id)?.zones.find(
    (x) => x.id === zone_id
  );
  if (!z) throw new Error(`no zone ${layout_id}/${zone_id}`);
  return placeInZone(z, DEFAULT_SCREEN);
};

const now = Date.now();
const template = BOARD_TEMPLATES[0];
const [z0, z1] = template.zones.map((z) => placeInZone(z, DEFAULT_SCREEN));

function seed(): Record<string, Data> {
  return {
    'users/u1/collections/c1': { name: 'Science', parentCollectionId: null },
    'users/u1/collections/c2': { name: 'Unit 3', parentCollectionId: 'c1' },
    'users/u1/dashboards/b1': {
      name: 'Period 2',
      updatedAt: now - 60 * 60 * 1000,
      collectionId: 'c2',
      widgets: [
        {
          id: 'w1',
          type: 'time-tool',
          ...z0,
          config: { duration: 300, mode: 'timer' },
        },
        {
          id: 'w2',
          type: 'random',
          customTitle: 'Pick a reader',
          ...z1,
          config: {
            firstNames: 'Ada\nGrace',
            lastResult: 'Ada',
            remainingStudents: ['Grace'],
            rosterMode: 'class',
            mode: 'single',
          },
        },
        {
          id: 'w3',
          type: 'quiz',
          ...z1,
          config: {
            selectedQuizId: 'quiz-9',
            activeAssignmentId: 'a1',
            plcSheetUrl: 'https://docs.google.com/spreadsheets/d/results',
            plcMemberEmails: ['colleague@example.org'],
            periodName: 'Hour 3',
          },
        },
        {
          id: 'w4',
          type: 'seating-chart',
          minimized: true,
          config: {
            seatingRules: { keepApart: [{ a: 'Ada', b: 'Grace' }] },
          },
        },
        {
          id: 'w5',
          type: 'nextUp',
          minimized: true,
          config: { subShareQueue: [{ id: 'q', name: 'Grace Hopper' }] },
        },
        {
          id: 'w7',
          type: 'scoreboard',
          minimized: true,
          config: {
            liveQuizWidgetId: 'w3',
            teams: [{ id: 't1', name: 'Katherine Johnson', score: 4 }],
          },
        },
        {
          id: 'w8',
          type: 'scoreboard',
          minimized: true,
          config: {
            teams: [
              { id: 't2', name: 'Red team', score: 1 },
              {
                id: 't3',
                name: 'Dorothy Vaughan',
                score: 2,
                memberStudentIds: ['s1'],
              },
            ],
          },
        },
        {
          id: 'w6',
          type: 'poll',
          minimized: true,
          config: { joinCode: 'ZX9Q' },
        },
      ],
    },
    'users/u1/dashboards/b2': {
      name: 'Morning',
      updatedAt: now - 60 * 1000,
      widgets: [],
    },
    'users/u1/dashboards/b3': {
      name: 'Old',
      createdAt: now - 10 * 24 * 60 * 60 * 1000,
      widgets: [{ id: 'x', type: 'clock', config: {} }],
    },
    'users/u2/dashboards/secret': { name: 'Not mine', widgets: [] },
  };
}

describe('list_boards', () => {
  it("lists the teacher's boards newest first with collection paths and counts", async () => {
    const call = await connect(fakeDb(seed()).db);
    const res = (await call('list_boards')) as { boards: Data[] };
    expect(res.boards.map((b) => b.name)).toEqual([
      'Morning',
      'Period 2',
      'Old',
    ]);
    const p2 = res.boards[1];
    expect(p2).toMatchObject({
      board_id: 'b1',
      widget_count: 8,
      collection: 'Science / Unit 3',
      in_use: false,
    });
    expect(res.boards[0].in_use).toBe(true);
    expect(res.boards.some((b) => b.name === 'Not mine')).toBe(false);
  });

  it('filters by name and by collection', async () => {
    const call = await connect(fakeDb(seed()).db);
    const byName = (await call('list_boards', { search: 'period' })) as {
      boards: Data[];
    };
    expect(byName.boards.map((b) => b.board_id)).toEqual(['b1']);
    const root = (await call('list_boards', { collection_id: 'root' })) as {
      boards: Data[];
    };
    expect(root.boards.map((b) => b.board_id)).toEqual(['b2', 'b3']);
  });

  it('pages with next_cursor', async () => {
    const many: Record<string, Data> = {};
    for (let i = 0; i < 30; i++)
      many[`users/u1/dashboards/b${i}`] = {
        name: `B${i}`,
        updatedAt: i,
        widgets: [],
      };
    const call = await connect(fakeDb(many).db);
    const first = (await call('list_boards')) as {
      boards: Data[];
      next_cursor: string;
    };
    expect(first.boards).toHaveLength(25);
    const second = (await call('list_boards', {
      cursor: first.next_cursor,
    })) as { boards: Data[]; next_cursor: string | null };
    expect(second.boards).toHaveLength(5);
    expect(second.next_cursor).toBeNull();
  });
});

describe('get_board', () => {
  it('returns widgets, zones, library items, a layout check and a picture', async () => {
    const call = await connect(fakeDb(seed()).db);
    const res = (await call('get_board', { board_id: 'b1' })) as Data & {
      widgets: Data[];
      layout_check: string[];
    };
    expect(res._image).toBe('image/png');
    expect(res.screen).toMatchObject({ w: 1920, h: 1080 });
    expect(res.collection).toBe('Science / Unit 3');
    const [timer, picker, quiz] = res.widgets;
    expect(timer).toMatchObject({
      type: 'time-tool',
      name: 'Timer',
      settings: { duration: 300, mode: 'timer' },
    });
    expect(placed(timer.zone)).toEqual(z0);
    expect(picker.settings).toEqual({ mode: 'single' });
    expect(quiz.library_item).toEqual({ kind: 'quiz', id: 'quiz-9' });
    expect(JSON.stringify(quiz.settings)).not.toContain('a1');
    expect(picker.title).toBe('Pick a reader');
    expect(res.layout_check.join(' ')).toContain('overlaps');
  });

  it('never returns student names, even from a stale board doc', async () => {
    const call = await connect(fakeDb(seed()).db);
    const text = JSON.stringify(await call('get_board', { board_id: 'b1' }));
    for (const leak of [
      'Ada',
      'Grace',
      'spreadsheets',
      'colleague@',
      'Hour 3',
      'ZX9Q',
      'Katherine',
      'Dorothy',
    ])
      expect(text).not.toContain(leak);
  });

  it("uses the teacher's recorded screen, and a requested one over it", async () => {
    const data = seed();
    data['users/u1/userProfile/profile'] = {
      boardScreen: { w: 1024, h: 768, at: now },
    };
    const call = await connect(fakeDb(data).db);
    const recorded = await call('get_board', { board_id: 'b2' });
    expect(recorded.screen).toMatchObject({ w: 1024, h: 768 });
    const asked = await call('get_board', {
      board_id: 'b2',
      screen: { w: 2560, h: 1080 },
    });
    expect(asked.screen).toMatchObject({ w: 2560, h: 1080 });
  });

  it('warns when the board was just changed in Spartboard', async () => {
    const call = await connect(fakeDb(seed()).db);
    const res = await call('get_board', { board_id: 'b2' });
    expect(String(res.in_use)).toContain('may be on screen');
  });

  it('only reads boards under the teacher, and rejects path-like ids', async () => {
    const { db, reads } = fakeDb(seed());
    const call = await connect(db);
    expect(await call('get_board', { board_id: 'secret' })).toEqual({
      error: 'Board secret was not found.',
    });
    expect(
      await call('get_board', { board_id: 'b1/drawings/w1' })
    ).toHaveProperty('error');
    expect(await call('get_board', { board_id: '..' })).toHaveProperty('error');
    expect(reads.every((p) => p.startsWith('users/u1/'))).toBe(true);
  });
});

describe('get_board on a runaway board', () => {
  it('stays bounded with hundreds of stacked widgets', async () => {
    const widgets = Array.from({ length: 400 }, (_, i) => ({
      id: `w${i}`,
      type: 'clock',
      x: 100 + (i % 37) * 13,
      y: 120 + (i % 29) * 17,
      w: 300,
      h: 200,
      config: {},
    }));
    const call = await connect(
      fakeDb({ 'users/u1/dashboards/big': { name: 'Big', widgets } }).db
    );
    const started = Date.now();
    const res = (await call('get_board', { board_id: 'big' })) as {
      widgets: Data[];
      layout_check: string[];
      widgets_not_listed: number;
    };
    expect(Date.now() - started).toBeLessThan(5000);
    expect(res.widgets).toHaveLength(60);
    expect(res.widgets_not_listed).toBe(340);
    expect(res.layout_check.length).toBeLessThanOrEqual(32);
    expect(res.layout_check.at(-1)).toContain('first 100 of 400');
  });
});

describe('get_board_guide', () => {
  it('serves templates, widgets with settings, questions and notes', async () => {
    const call = await connect(fakeDb(seed()).db);
    const guide = (await call('get_board_guide', {
      widget_types: ['time-tool', 'stations', 'not-a-widget'],
    })) as Data & {
      templates: Data[];
      widgets: Data[];
      widget_details: Record<string, Data>;
      notes: string[];
      not_available: string[];
    };
    expect(guide.templates).toHaveLength(BOARD_TEMPLATES.length);
    const timer = guide.widgets.find((w) => w.type === 'time-tool');
    expect(timer).toMatchObject({ name: 'Timer' });
    expect(guide.widgets.find((w) => w.type === 'quiz')).toMatchObject({
      library_item: { kind: 'quiz', setting: 'selectedQuizId' },
    });
    expect(guide.widget_details['time-tool'].settings_schema).toHaveProperty(
      'properties.duration'
    );
    expect(guide.not_available).toHaveLength(1);
    const stations = JSON.stringify(guide.widget_details.stations);
    for (const key of ['customRoster', 'assignments', 'rosterMode'])
      expect(stations).not.toContain(`"${key}"`);
    expect(guide.notes.join(' ')).toContain('view access');
    expect(JSON.stringify(guide).length).toBeLessThan(120_000);
  });

  it('leaves out widgets the district turned off', async () => {
    const data = seed();
    data['feature_permissions/time-tool'] = {
      widgetType: 'time-tool',
      enabled: false,
      accessLevel: 'public',
    };
    const call = await connect(fakeDb(data).db);
    const guide = (await call('get_board_guide')) as { widgets: Data[] };
    expect(guide.widgets.some((w) => w.type === 'time-tool')).toBe(false);
  });
});

describe('board helpers', () => {
  beforeAll(async () => {
    await loadWidgetSchemas();
  });

  it('summarizes settings without student or class state', () => {
    expect(
      summarizeSettings('random', {
        firstNames: 'Ada',
        rosterMode: 'class',
        lastResult: 'Ada',
        mode: 'single',
        notAKey: 1,
      })
    ).toEqual({ mode: 'single' });
    expect(
      summarizeSettings('text', { content: 'x'.repeat(5000) }).content
    ).toMatch(/… \(5000 characters\)$/);
    expect(
      summarizeSettings('text', { content: 'data:image/png;base64,AAAA' })
    ).toEqual({ content: '[embedded file]' });
  });

  it('never shows a quiz-built scoreboard team, live or not', () => {
    const teams = [
      { id: 'pin-0042', name: 'PIN 0042', score: 9 },
      { id: 'uid-kid1', name: 'Ada Lovelace', score: 7 },
      { id: 'team-a', name: 'Team A', score: 1 },
    ];
    for (const config of [{ teams }, { teams, liveQuizWidgetId: 'q' }]) {
      const text = JSON.stringify(summarizeSettings('scoreboard', config));
      expect(text).not.toMatch(/Ada|PIN|pin-|uid-/);
    }
    expect(summarizeSettings('scoreboard', { teams }).teams).toEqual([
      { id: 'team-a', name: 'Team A' },
    ]);
  });

  it('finds the zone a widget sits on and none for a hand-placed one', () => {
    for (const layout of SNAP_ZONE_LAYOUTS)
      for (const z of layout.zones) {
        const r = placeInZone(z, DEFAULT_SCREEN);
        expect(placed(zoneOf(r, DEFAULT_SCREEN))).toEqual(r);
      }
    expect(zoneOf({ x: 500, y: 300, w: 211, h: 97 }, DEFAULT_SCREEN)).toBe(
      null
    );
  });

  it('reports in use only for recent edits Claude did not make', () => {
    const t = 1_000_000_000;
    expect(inUseNote({ updatedAt: t - 1000 }, t)).toContain('1 minute');
    expect(inUseNote({ updatedAt: t - IN_USE_WINDOW_MS - 1 }, t)).toBeNull();
    expect(inUseNote({ updatedAt: t + 3 * 60000 }, t)).not.toBeNull();
    expect(
      inUseNote({ updatedAt: t - 1000, claudeEditedAt: t - 1000 }, t)
    ).toBeNull();
  });
});

describe('fillSlimMiniApps', () => {
  const widget = (id: string, activeApp: Data | null): Data => ({
    id,
    type: 'miniApp',
    config: { activeApp },
  });
  const lib = (): Record<string, Data> => ({
    'users/u1/miniapps/m1': {
      title: 'Sorter',
      html: '<p>hi</p>',
      htmlFile: { url: 'https://x/y.html' },
    },
    'users/u1/miniapps/m2': { title: 'File', html: '', htmlFile: { url: 'u' } },
  });
  const run = async (widgets: Data[], db: unknown = fakeDb(lib()).db) =>
    (await fillSlimMiniApps(ctxFor(db), widgets)).map(
      (w) => (w.config as Data).activeApp as Data | null
    );

  it('fills html and htmlFile for a slim activeApp', async () => {
    const [app] = await run([widget('a', { id: 'm1', title: 'Sorter' })]);
    expect(app).toMatchObject({
      id: 'm1',
      html: '<p>hi</p>',
      htmlFile: { url: 'https://x/y.html' },
    });
  });

  it('fills htmlFile when the library doc has no html', async () => {
    const [app] = await run([widget('a', { id: 'm2' })]);
    expect(app).toEqual({ id: 'm2', html: '', htmlFile: { url: 'u' } });
  });

  it('leaves html empty when the library doc is missing', async () => {
    expect(await run([widget('a', { id: 'gone' })])).toEqual([
      { id: 'gone', html: '' },
    ]);
  });

  it('keeps inline apps and other widgets as they are', async () => {
    const inline = { id: 'm1', html: '<b>old</b>' };
    expect(await run([widget('a', inline), widget('b', null)])).toEqual([
      inline,
      null,
    ]);
  });

  it('falls back to the share inline html when the library has none', async () => {
    const shareWidgets = [
      widget('a', { id: 'gone', title: 'T', html: '<p>kept</p>' }),
    ];
    const out = await fillSlimMiniApps(
      ctxFor(fakeDb(lib()).db),
      [widget('a', { id: 'gone', title: 'T' })],
      undefined,
      shareWidgets
    );
    expect((out[0].config as Data).activeApp).toMatchObject({
      html: '<p>kept</p>',
    });
  });

  it('falls back to the share inline html when the library read fails', async () => {
    const fake = fakeDb(lib());
    const db = { ...fake.db, getAll: () => Promise.reject(new Error('down')) };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await fillSlimMiniApps(
      ctxFor(db),
      [widget('a', { id: 'm1', title: 'T' })],
      undefined,
      [widget('a', { id: 'm1', title: 'T', html: '<p>kept</p>' })]
    );
    err.mockRestore();
    expect((out[0].config as Data).activeApp).toMatchObject({
      html: '<p>kept</p>',
    });
  });

  it('keeps the slim widgets and reports it whenever the filled board is over budget', async () => {
    const db = fakeDb({
      'users/u1/miniapps/m1': { title: 'S', html: 'x'.repeat(2000) },
    }).db;
    const onOver = vi.fn();
    const slim = [widget('a', { id: 'm1', title: 'S' })];
    const out = await fillSlimMiniApps(ctxFor(db), slim, {
      bytes: 500,
      onOver,
    });
    expect(out).toBe(slim);
    expect(onOver).toHaveBeenCalledTimes(1);
  });

  it('takes the results fields from the library doc and keeps the slim ones when it is gone', async () => {
    const db = fakeDb({
      'users/u1/miniapps/m1': {
        title: 'S',
        html: '<p>x</p>',
        collectsResults: false,
        submitCheck: { len: 9 },
      },
    }).db;
    const stale = { id: 'm1', collectsResults: true, manifest: { q: 1 } };
    const goneStale = { id: 'gone', collectsResults: true };
    const out = await fillSlimMiniApps(ctxFor(db), [
      widget('a', stale),
      widget('b', goneStale),
    ]);
    expect((out[0].config as Data).activeApp).toEqual({
      id: 'm1',
      html: '<p>x</p>',
      collectsResults: false,
      submitCheck: { len: 9 },
    });
    expect((out[1].config as Data).activeApp).toMatchObject({
      id: 'gone',
      collectsResults: true,
    });
  });

  it('reads each id once and never reads a slash or .. id', async () => {
    const fake = fakeDb(lib());
    const getAll = vi.fn(fake.db.getAll);
    const db = { ...fake.db, getAll };
    await run(
      [
        widget('a', { id: 'm1' }),
        widget('b', { id: 'm1' }),
        widget('c', { id: 'x/y' }),
        widget('d', { id: '..' }),
      ],
      db
    );
    const refs = getAll.mock.calls[0] as { path: string }[];
    expect(refs.map((r) => r.path)).toEqual(['users/u1/miniapps/m1']);
  });

  it('returns the widgets unchanged when the read fails', async () => {
    const fake = fakeDb(lib());
    const db = {
      ...fake.db,
      getAll: () => Promise.reject(new Error('down')),
    };
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run([widget('a', { id: 'm1' })], db)).toEqual([{ id: 'm1' }]);
    err.mockRestore();
  });
});
