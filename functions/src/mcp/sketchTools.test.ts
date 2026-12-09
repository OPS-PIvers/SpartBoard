import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ToolContext } from './activity';
import {
  buildSketch,
  canvasComponents,
  componentFromSketch,
  frameOutline,
  placeComponentInSketch,
  registerSketchTools,
  restoreSketchRevision,
  sketchPicturePath,
} from './sketchTools';
import { parseSketch } from './sketchTypes';

const h = vi.hoisted(() => ({
  files: new Map<string, { bytes: Buffer; contentType: string }>(),
  del: { deleteField: true },
}));

vi.mock('../firebaseAdmin', () => ({
  apps: [{}],
  auth: () => ({
    getUser: () => Promise.resolve({ displayName: 'Pat Admin' }),
  }),
  storage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: () => Promise.resolve([h.files.has(path)]),
        getMetadata: () => {
          const f = h.files.get(path);
          return Promise.resolve([
            { contentType: f?.contentType, size: f?.bytes.length },
          ]);
        },
        download: () => Promise.resolve([h.files.get(path)?.bytes]),
      }),
    }),
  }),
  firestore: {
    Timestamp: { fromMillis: (ms: number) => ({ ms }) },
    FieldValue: { delete: () => h.del },
  },
}));

type Data = Record<string, unknown>;

function fakeDb(seed: Record<string, Data>) {
  const docs = new Map(Object.entries(seed));
  const versions = new Map<string, number>();
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    ref: { path },
    exists: docs.has(path),
    data: () => docs.get(path),
    get: (k: string) => docs.get(path)?.[k],
    updateTime: versions.get(path) ?? 0,
  });
  const docRef = (path: string): Data => ({
    path,
    id: path.split('/').pop(),
    get: () => Promise.resolve(snap(path)),
    set: (data: Data) => {
      docs.set(path, data);
      return Promise.resolve();
    },
    delete: () => {
      docs.delete(path);
      return Promise.resolve();
    },
    update: (data: Data, pre?: { lastUpdateTime?: number }) => {
      if (
        pre?.lastUpdateTime !== undefined &&
        pre.lastUpdateTime !== (versions.get(path) ?? 0)
      )
        return Promise.reject(Object.assign(new Error('x'), { code: 9 }));
      const next: Data = { ...docs.get(path), ...data };
      for (const [k, v] of Object.entries(next))
        if (v === h.del) delete next[k];
      docs.set(path, next);
      versions.set(path, (versions.get(path) ?? 0) + 1);
      return Promise.resolve();
    },
  });
  let seq = 0;
  const collection = (path: string): Data => {
    const query: Data = {
      orderBy: () => query,
      select: () => query,
      limit: () => query,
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
    return {
      ...query,
      doc: (id?: string) => docRef(`${path}/${id ?? `auto${(seq += 1)}`}`),
    };
  };
  const db = {
    collection,
    doc: docRef,
    runTransaction: async <T>(fn: (tx: Data) => Promise<T>) =>
      fn({
        get: (ref: Data) => Promise.resolve(snap(ref.path as string)),
        set: (ref: Data, data: Data) => docs.set(ref.path as string, data),
      }),
    batch: () => {
      const staged: (() => void)[] = [];
      const checks: (() => boolean)[] = [];
      return {
        set: (ref: Data, data: Data) =>
          staged.push(() => docs.set(ref.path as string, data)),
        create: (ref: Data, data: Data) => {
          checks.push(() => !docs.has(ref.path as string));
          staged.push(() => docs.set(ref.path as string, data));
        },
        update: (ref: Data, data: Data, pre?: { lastUpdateTime?: number }) => {
          const path = ref.path as string;
          checks.push(
            () =>
              pre?.lastUpdateTime === undefined ||
              pre.lastUpdateTime === (versions.get(path) ?? 0)
          );
          staged.push(() => {
            const next: Data = { ...docs.get(path), ...data };
            for (const [k, v] of Object.entries(next))
              if (v === h.del) delete next[k];
            docs.set(path, next);
            versions.set(path, (versions.get(path) ?? 0) + 1);
          });
        },
        commit: () => {
          if (checks.some((ok) => !ok()))
            return Promise.reject(Object.assign(new Error('x'), { code: 9 }));
          staged.forEach((apply) => apply());
          return Promise.resolve();
        },
      };
    },
  };
  const bump = (path: string) =>
    versions.set(path, (versions.get(path) ?? 0) + 1);
  return { db, docs, bump };
}

const EMAIL = 'admin@school.org';
const FRAME = {
  id: 'f1',
  name: 'Results',
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  content: { kind: 'shell', shell: 'standard' },
  showChrome: true,
  showSettings: false,
  sizesDesignedAt: [{ w: 400, h: 300 }],
};
const PIECES = [
  {
    id: 'row',
    frameId: 'f1',
    parentId: null,
    order: 0,
    x: 0,
    y: 0,
    w: 400,
    h: 40,
    kind: 'box',
    layout: { direction: 'row', gap: 'gap-2' },
    style: { bg: 'bg-slate-50', padding: 'px-3 py-1.5' },
  },
  {
    id: 'label',
    frameId: 'f1',
    parentId: 'row',
    order: 0,
    x: 0,
    y: 0,
    w: 100,
    h: 20,
    kind: 'text',
    text: 'Results',
    copy: { source: 'locale', key: 'widgets.poll.results' },
  },
  {
    id: 'go',
    frameId: 'f1',
    parentId: 'row',
    order: 1,
    x: 0,
    y: 0,
    w: 80,
    h: 32,
    kind: 'component',
    component: 'Button',
    props: { variant: 'primary', label: 'Reset' },
  },
];
const stored = (): Data => ({
  schemaVersion: 1,
  title: 'Poll results',
  status: 'open',
  createdBy: { uid: 'u2', email: 'b@school.org', name: 'B' },
  updatedBy: { uid: 'u2', email: 'b@school.org', name: 'B' },
  createdAt: 5,
  updatedAt: 10,
  frames: [FRAME],
  pieces: PIECES,
  instructions: [
    {
      id: 'n1',
      kind: 'note',
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      text: 'Keep it short',
    },
  ],
  chosenFrameId: 'f1',
  picturePath: sketchPicturePath('s1'),
  pictureUpdatedAt: 11,
});

const matching = (re: RegExp): unknown => expect.stringMatching(re);
let env: ReturnType<typeof fakeDb>;
const ctxFor = (db: unknown): ToolContext =>
  ({ db, uid: 'u1', email: EMAIL, grantId: 'g' }) as unknown as ToolContext;

function seed(isAdmin = true) {
  env = fakeDb({
    ...(isAdmin ? { [`admins/${EMAIL}`]: {} } : {}),
    'playground_sketches/s1': stored(),
  });
}

async function connectClient() {
  const server = new McpServer({ name: 't', version: '1' });
  registerSketchTools(server, ctxFor(env.db));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

async function connect() {
  const client = await connectClient();
  return async (name: string, args: Data): Promise<Data> => {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { type: string; text?: string; mimeType?: string }[];
    };
    const text = res.content.find((c) => c.type === 'text')?.text ?? '';
    if (res.isError) return { error: text };
    return {
      ...(JSON.parse(text) as Data),
      images: res.content.filter((c) => c.type === 'image'),
    };
  };
}

const sketchDoc = () => env.docs.get('playground_sketches/s1') as Data;

beforeEach(() => {
  h.files.clear();
  seed();
});

describe('sketch tools', () => {
  it('refuses everyone who is not an admin', async () => {
    seed(false);
    const call = await connect();
    for (const [name, args] of [
      ['list_sketches', {}],
      ['get_sketch', { sketch_id: 's1' }],
      ['create_sketch', { title: 'x', frames: [FRAME] }],
      [
        'mark_sketch_built',
        { sketch_id: 's1', pr_url: 'https://github.com/a/b/pull/1' },
      ],
    ] as const) {
      expect((await call(name, args)).error).toMatch(/Only SpartBoard admins/);
    }
    expect(sketchDoc().status).toBe('open');
  });

  it('lists sketches and filters by status', async () => {
    const call = await connect();
    const all = (await call('list_sketches', {})).sketches as Data[];
    expect(all).toEqual([
      expect.objectContaining({
        sketch_id: 's1',
        title: 'Poll results',
        status: 'open',
        open_url: matching(/\/playground\/s1$/),
      }),
    ]);
    expect((await call('list_sketches', { status: 'built' })).sketches).toEqual(
      []
    );
  });

  it('reads a sketch with its outline and picture', async () => {
    h.files.set(sketchPicturePath('s1'), {
      bytes: Buffer.from('png'),
      contentType: 'image/png',
    });
    const call = await connect();
    const got = await call('get_sketch', { sketch_id: 's1' });
    expect(got.has_picture).toBe(true);
    expect(got.images).toEqual([
      expect.objectContaining({ type: 'image', mimeType: 'image/png' }),
    ]);
    const frame = (got.frames as Data[])[0];
    expect(frame.outline).toEqual([
      expect.stringMatching(
        /^- box \[row\] 400x40 row gap-2 bg-slate-50 px-3 py-1\.5$/
      ),
      expect.stringMatching(
        /^ {2}- text "Results" \(locale widgets\.poll\.results\)/
      ),
      expect.stringMatching(
        /^ {2}- Button \{"variant":"primary","label":"Reset"\}/
      ),
    ]);
    expect(got.updated_at).toBe(new Date(10).toISOString());
  });

  it('leaves out a picture older than the last change', async () => {
    h.files.set(sketchPicturePath('s1'), {
      bytes: Buffer.from('png'),
      contentType: 'image/png',
    });
    env.docs.set('playground_sketches/s1', {
      ...stored(),
      pictureUpdatedAt: 9,
    });
    const call = await connect();
    const got = await call('get_sketch', { sketch_id: 's1' });
    expect(got.has_picture).toBe(false);
    expect(got.picture_is_stale).toBe(true);
    expect((got.widget_views as Data).quiz).toContain('assigned');
  });

  it('shows no picture when this site never saved one, even if a file is left over', async () => {
    h.files.set(sketchPicturePath('s1'), {
      bytes: Buffer.from('png'),
      contentType: 'image/png',
    });
    const { picturePath: _p, pictureUpdatedAt: _u, ...synced } = stored();
    void _p;
    void _u;
    env.docs.set('playground_sketches/s1', synced);
    const call = await connect();
    const got = await call('get_sketch', { sketch_id: 's1' });
    expect(got.has_picture).toBe(false);
    expect(got.images).toEqual([]);
  });

  it('lists changes from the live widget in place of the Unpack baseline, and keeps the baseline on update', async () => {
    const base = [
      {
        id: 'w1',
        frameId: 'f1',
        parentId: null,
        order: 0,
        x: 0,
        y: 0,
        w: 120,
        h: 20,
        kind: 'text',
        text: 'Hot lunch',
        copy: { source: 'new' },
      },
    ];
    const doc = stored();
    const frames = doc.frames as Data[];
    env.docs.set('playground_sketches/s1', {
      ...doc,
      frames: [
        {
          ...frames[0],
          content: {
            kind: 'widget',
            widgetType: 'lunchCount',
            fixture: 'typical',
            unpack: { state: 'open', fingerprint: 'x', base },
          },
        },
        ...frames.slice(1),
      ],
      pieces: [{ ...base[0], text: 'Hot Lunch', x: 8 }],
    });
    const call = await connect();
    const got = await call('get_sketch', { sketch_id: 's1' });
    const frame = (got.frames as Data[])[0];
    expect(JSON.stringify(frame.content)).not.toContain('base');
    expect(frame.changes_from_live_widget).toContain(
      '1. Changed Text "Hot lunch" [w1], now at x 8, y 0, 120×20:\n   - text "Hot lunch" → "Hot Lunch"\n   - moved 8 right: x 0 → 8, y 0 → 0'
    );
    await call('update_sketch', {
      sketch_id: 's1',
      updated_at: got.updated_at,
      frames: got.frames,
    });
    const saved = env.docs.get('playground_sketches/s1') as Data;
    expect(((saved.frames as Data[])[0].content as Data).unpack).toMatchObject({
      base,
    });
  });

  it('reads a sketch without a picture', async () => {
    const call = await connect();
    const got = await call('get_sketch', { sketch_id: 's1' });
    expect(got.has_picture).toBe(false);
    expect(got.images).toEqual([]);
  });

  it('drafts a new Open sketch made by the signed-in admin', async () => {
    const call = await connect();
    const made = await call('create_sketch', {
      title: 'Three layouts',
      frames: [FRAME, { ...FRAME, id: 'f2', x: 500 }],
      pieces: PIECES,
    });
    const doc = env.docs.get(
      `playground_sketches/${String(made.sketch_id)}`
    ) as Data;
    expect(doc).toEqual(
      expect.objectContaining({
        title: 'Three layouts',
        status: 'open',
        chosenFrameId: 'f1',
        createdBy: { uid: 'u1', email: EMAIL, name: 'Pat Admin' },
      })
    );
    expect(doc).not.toHaveProperty('id');
    expect((doc.frames as Data[]).length).toBe(2);
  });

  it('refuses malformed or off-token input and saves nothing', async () => {
    const call = await connect();
    const before = env.docs.size;
    const res = await call('create_sketch', {
      title: 'Bad',
      frames: [
        FRAME,
        {
          ...FRAME,
          id: 'w',
          content: { kind: 'widget', widgetType: 'nope', fixture: 'typical' },
        },
      ],
      pieces: [
        { ...PIECES[0], style: { bg: 'bg-[#ff0000]' } },
        { ...PIECES[1], parentId: 'missing' },
        { id: 'p3', frameId: 'nope', kind: 'box' },
        { ...PIECES[2], id: 'row' },
      ],
    });
    expect(res.error).toMatch(/not saved/);
    expect(res.error).toMatch(/unknown widgetType "nope"/);
    expect(res.error).toMatch(
      /style\.bg "bg-\[#ff0000\]" is not made of token classes/
    );
    expect(res.error).toMatch(/parentId that is not a Piece/);
    expect(res.error).toMatch(/pieces\[2\] was not understood/);
    expect(res.error).toMatch(/"row" is used more than once/);
    expect(env.docs.size).toBe(before);
  });

  it('sizes a widget Frame sent without a window to the widget', async () => {
    const call = await connect();
    const made = await call('create_sketch', {
      title: 'Quiz screens',
      frames: [
        {
          id: 'q',
          name: 'Assigned',
          x: 0,
          y: 0,
          content: {
            kind: 'widget',
            widgetType: 'quiz',
            fixture: 'typical',
            view: 'assigned',
          },
        },
      ],
    });
    const doc = env.docs.get(
      `playground_sketches/${String(made.sketch_id)}`
    ) as Data;
    const frame = (doc.frames as Data[])[0];
    expect(frame).toEqual(
      expect.objectContaining({ w: 1180, h: 700, showChrome: true })
    );
    expect(frame.content).toEqual(
      expect.objectContaining({
        view: 'assigned',
        windowW: 1180,
        windowH: 700,
      })
    );
  });

  it('keeps the size of a widget Frame sent with only w and h', async () => {
    const call = await connect();
    const made = await call('create_sketch', {
      title: 'Old frame',
      frames: [
        {
          ...FRAME,
          w: 700,
          h: 500,
          content: { kind: 'widget', widgetType: 'quiz', fixture: 'typical' },
        },
      ],
    });
    const doc = env.docs.get(
      `playground_sketches/${String(made.sketch_id)}`
    ) as Data;
    expect((doc.frames as Data[])[0]).toEqual(
      expect.objectContaining({ w: 700, h: 500 })
    );
  });

  it('names the views a widget has when a Frame asks for another', async () => {
    const call = await connect();
    const res = await call('create_sketch', {
      title: 'Bad view',
      frames: [
        {
          ...FRAME,
          content: {
            kind: 'widget',
            widgetType: 'quiz',
            fixture: 'typical',
            view: 'assigned-view',
          },
        },
      ],
    });
    expect(res.error).toMatch(/view must be one of library, banks, assigned/);
  });

  it('keeps measured values on Pieces unpacked from a real widget', async () => {
    const call = await connect();
    const res = await call('create_sketch', {
      title: 'Unpacked',
      frames: [FRAME],
      pieces: [
        {
          ...PIECES[0],
          origin: { widgetType: 'poll' },
          style: { border: 'border-b-[4px] border-b-[rgb(234,88,12)]' },
        },
      ],
    });
    expect(res.error).toBeUndefined();
  });

  it('refuses a URL in a measured value', async () => {
    const call = await connect();
    const res = await call('create_sketch', {
      title: 'Unpacked',
      frames: [FRAME],
      pieces: [
        {
          ...PIECES[0],
          origin: { widgetType: 'poll' },
          style: {
            bg: 'bg-[linear-gradient(red,url(https://example.com/x.png))]',
          },
        },
      ],
    });
    expect(res.error).toMatch(/is not made of token classes/);
  });

  it('checks the looks inside text runs too', async () => {
    const call = await connect();
    const res = await call('create_sketch', {
      title: 'Runs',
      frames: [FRAME],
      pieces: [
        {
          ...PIECES[1],
          parentId: null,
          text: 'Hi there',
          runs: [
            { text: 'Hi ' },
            { text: 'there', style: { bg: 'bg-[url(https://x.test/a.png)]' } },
          ],
        },
      ],
    });
    expect(res.error).toMatch(/run style\.bg/);
  });

  it('refuses a parent loop', () => {
    expect(() =>
      buildSketch(
        's',
        {},
        {
          frames: [FRAME],
          pieces: [
            { ...PIECES[0], id: 'a', parentId: 'b' },
            { ...PIECES[0], id: 'b', parentId: 'a' },
          ],
          instructions: [],
        },
        undefined
      )
    ).toThrow(/inside itself/);
  });

  it('refuses shape fields it would otherwise change', () => {
    const shape = (extra: Record<string, unknown>) => () =>
      buildSketch(
        's',
        {},
        {
          frames: [FRAME],
          pieces: [
            {
              id: 'sh',
              frameId: FRAME.id,
              parentId: null,
              order: 0,
              x: 0,
              y: 0,
              w: 80,
              h: 24,
              kind: 'shape',
              ...extra,
            },
          ],
          instructions: [],
        },
        undefined
      );
    expect(
      shape({ shape: 'arrow', direction: 'down', thickness: 3 })
    ).not.toThrow();
    expect(shape({ shape: 'star' })).toThrow(/shape/);
    expect(shape({ shape: 'arrow', direction: 'sideways' })).toThrow(
      /direction must be/
    );
    expect(shape({ shape: 'ellipse', direction: 'up' })).toThrow(
      /line or arrow/
    );
    expect(shape({ shape: 'line', thickness: 99 })).toThrow(/thickness/);
    expect(shape({ shape: 'line', thickness: '3' })).toThrow(/thickness/);
  });

  it('updates only the lists sent, keeps a revision and leaves the picture alone', async () => {
    const call = await connect();
    const res = await call('update_sketch', {
      sketch_id: 's1',
      updated_at: new Date(10).toISOString(),
      title: 'Poll results v2',
      pieces: [PIECES[0]],
    });
    expect(res.previous_version_revision_id).toEqual(expect.any(String));
    const doc = sketchDoc();
    expect(doc.title).toBe('Poll results v2');
    expect((doc.pieces as Data[]).map((p) => p.id)).toEqual(['row']);
    expect((doc.instructions as Data[]).length).toBe(1);
    expect(doc.picturePath).toBe(sketchPicturePath('s1'));
    expect(doc.updatedBy).toEqual({
      uid: 'u1',
      email: EMAIL,
      name: 'Pat Admin',
    });
    const rev = env.docs.get(
      `users/u1/claude_revisions/${String(res.previous_version_revision_id)}`
    ) as Data;
    expect(rev).toEqual(
      expect.objectContaining({
        itemType: 'sketch',
        itemId: 's1',
        title: 'Poll results',
      })
    );
    expect(((rev.data as Data).pieces as Data[]).length).toBe(3);
  });

  it('shows a copied picture as kept and keeps it when sent back that way', async () => {
    const call = await connect();
    const data = 'data:image/png;base64,QUJD';
    await call('update_sketch', {
      sketch_id: 's1',
      updated_at: new Date(10).toISOString(),
      pieces: [{ ...PIECES[0], picture: data }],
    });
    const got = await call('get_sketch', { sketch_id: 's1' });
    const pieces = got.pieces as Data[];
    expect(pieces[0].picture).toBe('kept');
    await call('update_sketch', {
      sketch_id: 's1',
      updated_at: got.updated_at,
      pieces,
    });
    expect((sketchDoc().pieces as Data[])[0].picture).toBe(data);
  });

  it('refuses an update based on an old read', async () => {
    const call = await connect();
    const res = await call('update_sketch', {
      sketch_id: 's1',
      updated_at: new Date(9).toISOString(),
      title: 'Clobber',
    });
    expect(res.error).toMatch(/Call get_sketch again/);
    expect(sketchDoc().title).toBe('Poll results');
  });

  it('refuses a save when the doc changed between read and write', async () => {
    const call = await connect();
    const real = env.db.batch;
    env.db.batch = () => {
      env.bump('playground_sketches/s1');
      return real();
    };
    const res = await call('update_sketch', {
      sketch_id: 's1',
      updated_at: new Date(10).toISOString(),
      title: 'Race',
    });
    expect(res.error).toMatch(/Call get_sketch again/);
  });

  it('marks a sketch Built and restore puts it back to Open', async () => {
    const call = await connect();
    const res = await call('mark_sketch_built', {
      sketch_id: 's1',
      pr_url: 'https://github.com/OPS-PIvers/SpartBoard/pull/7300',
    });
    expect(sketchDoc()).toEqual(
      expect.objectContaining({
        status: 'built',
        builtPrUrl: 'https://github.com/OPS-PIvers/SpartBoard/pull/7300',
      })
    );
    const revPath = `users/u1/claude_revisions/${String(res.previous_version_revision_id)}`;
    const rev = env.docs.get(revPath) as Data;
    await restoreSketchRevision(ctxFor(env.db), {
      get: (k: string) => rev[k],
    } as never);
    expect(sketchDoc().status).toBe('open');
    expect(sketchDoc()).not.toHaveProperty('builtPrUrl');
  });

  it('keeps a current picture current when only the status changes', async () => {
    h.files.set(sketchPicturePath('s1'), {
      bytes: Buffer.from('png'),
      contentType: 'image/png',
    });
    const call = await connect();
    await call('mark_sketch_built', {
      sketch_id: 's1',
      pr_url: 'https://github.com/OPS-PIvers/SpartBoard/pull/7300',
    });
    const got = await call('get_sketch', { sketch_id: 's1' });
    expect(got.picture_is_stale).toBe(false);
  });

  it('refuses a pr_url that is not a GitHub pull request', async () => {
    const call = await connect();
    const res = await call('mark_sketch_built', {
      sketch_id: 's1',
      pr_url: 'https://example.com/x',
    });
    expect(res.error).toBeTruthy();
    expect(sketchDoc().status).toBe('open');
  });
});

describe('sketch canvas', () => {
  const at10 = new Date(10).toISOString();
  const saveArgs = (over: Data = {}): Data => ({
    sketch_id: 's1',
    updated_at: at10,
    title: 'Poll results',
    frames: [{ ...FRAME, x: 240, y: 120 }],
    pieces: PIECES,
    instructions: [],
    chosen_frame_id: 'f1',
    ...over,
  });
  const usage = () =>
    [...env.docs.entries()].find(([k]) =>
      k.startsWith('users/u1/claude_usage/')
    )?.[1];

  it('refuses everyone who is not an admin', async () => {
    seed(false);
    const call = await connect();
    expect(
      (await call('open_sketch_canvas', { sketch_id: 's1' })).error
    ).toMatch(/Only SpartBoard admins/);
    expect((await call('save_sketch_canvas', saveArgs())).error).toMatch(
      /Only SpartBoard admins/
    );
    expect(sketchDoc().frames).toEqual([FRAME]);
  });

  it('shows the canvas on open, create and update, and only the canvas sees its save tool', async () => {
    const client = await connectClient();
    const { tools } = await client.listTools();
    const meta = (name: string) => tools.find((t) => t.name === name)?._meta;
    for (const name of ['open_sketch_canvas', 'create_sketch', 'update_sketch'])
      expect(meta(name)?.ui).toEqual({
        resourceUri: 'ui://spartboard/sketch-canvas-v1',
      });
    expect(meta('save_sketch_canvas')?.ui).toEqual({
      resourceUri: 'ui://spartboard/sketch-canvas-v1',
      visibility: ['app'],
    });
    expect(meta('get_sketch')).toBeUndefined();

    const opened = (await client.callTool({
      name: 'open_sketch_canvas',
      arguments: { sketch_id: 's1' },
    })) as { structuredContent?: Data; _meta?: Data };
    expect(opened.structuredContent).toEqual({
      view: 'sketch-canvas',
      sketch_id: 's1',
      updated_at: at10,
      open_url: expect.stringContaining('/playground/s1') as unknown,
    });
    // The whole Sketch goes to the canvas only, never into Claude's reply.
    expect(opened._meta?.['spartboard/sketch']).toMatchObject({
      id: 's1',
      title: 'Poll results',
      frames: [FRAME],
    });

    const updated = (await client.callTool({
      name: 'update_sketch',
      arguments: { sketch_id: 's1', updated_at: at10, title: 'Renamed' },
    })) as { structuredContent?: Data; _meta?: Data };
    const view = updated.structuredContent as Data;
    expect(updated._meta?.['spartboard/sketch']).toMatchObject({
      title: 'Renamed',
    });
    expect(view.updated_at).toBe(
      new Date(sketchDoc().updatedAt as number).toISOString()
    );
  });

  it("saves the admin's edits without a revision and counts them apart from Claude's changes", async () => {
    const call = await connect();
    const res = await call('save_sketch_canvas', saveArgs());
    expect(res.saved).toBe(true);
    const doc = sketchDoc();
    expect((doc.frames as Data[])[0]).toMatchObject({ x: 240, y: 120 });
    expect(doc.instructions).toEqual([]);
    expect(res.updated_at).toBe(
      new Date(doc.updatedAt as number).toISOString()
    );
    expect(doc.updatedBy).toEqual({
      uid: 'u1',
      email: EMAIL,
      name: 'Pat Admin',
    });
    expect(doc.status).toBe('open');
    expect(doc.picturePath).toBe(sketchPicturePath('s1'));
    expect(
      [...env.docs.keys()].some(
        (k) => k.includes('claude_revisions') || k.includes('claude_activity')
      )
    ).toBe(false);
    expect(usage()).toMatchObject({ canvasSaves: 1 });
    expect(usage()?.writes).toBeUndefined();

    // The next save names the updated_at the last one returned.
    const again = await call(
      'save_sketch_canvas',
      saveArgs({ updated_at: res.updated_at, title: 'Second' })
    );
    expect(again.saved).toBe(true);
    expect(sketchDoc().title).toBe('Second');
  });

  it('keeps a picture the canvas sends back as kept', async () => {
    const data = 'data:image/png;base64,QUJD';
    env.docs.set('playground_sketches/s1', {
      ...stored(),
      pieces: [{ ...PIECES[0], picture: data }],
    });
    const call = await connect();
    const res = await call(
      'save_sketch_canvas',
      saveArgs({ pieces: [{ ...PIECES[0], picture: 'kept' }] })
    );
    expect(res.saved).toBe(true);
    expect((sketchDoc().pieces as Data[])[0].picture).toBe(data);
  });

  it('reports a conflict instead of saving over a newer version', async () => {
    const call = await connect();
    const stale = await call(
      'save_sketch_canvas',
      saveArgs({ updated_at: new Date(9).toISOString() })
    );
    expect(stale).toMatchObject({ saved: false, reason: 'conflict' });
    expect(usage()).toBeUndefined();
    const real = env.db.collection;
    env.db.collection = (path: string) => {
      const coll = real(path);
      return {
        ...coll,
        doc: (id: string) => {
          const ref = (coll.doc as (id: string) => Data)(id);
          const read = ref.get as () => Promise<unknown>;
          return {
            ...ref,
            get: async () => {
              const snap = await read();
              env.bump('playground_sketches/s1');
              return snap;
            },
          };
        },
      };
    };
    const raced = await call('save_sketch_canvas', saveArgs());
    env.db.collection = real;
    expect(raced).toMatchObject({ saved: false, reason: 'conflict' });
    expect(sketchDoc().frames).toEqual([FRAME]);
  });

  it('reports a deleted sketch as missing', async () => {
    env.docs.delete('playground_sketches/s1');
    const call = await connect();
    expect(await call('save_sketch_canvas', saveArgs())).toMatchObject({
      saved: false,
      reason: 'missing',
    });
  });

  it('saves what the Playground editor makes, which Claude input checks would refuse', async () => {
    const call = await connect();
    const frames = Array.from({ length: 30 }, (_, i) => ({
      ...FRAME,
      id: `f${i + 1}`,
    }));
    const res = await call(
      'save_sketch_canvas',
      saveArgs({
        frames,
        pieces: [
          { ...PIECES[0], style: { bg: 'bg-[#123456]' } },
          { ...PIECES[1], text: 'x'.repeat(3000) },
        ],
      })
    );
    expect(res.saved).toBe(true);
    expect((sketchDoc().frames as Data[]).length).toBe(30);
  });

  it('refuses a sketch too large to store, without spending a save', async () => {
    const call = await connect();
    const big = Array.from({ length: 12 }, (_, i) => ({
      ...PIECES[1],
      id: `t${i}`,
      parentId: null,
      text: 'x'.repeat(80_000),
    }));
    const res = await call('save_sketch_canvas', saveArgs({ pieces: big }));
    expect(res).toMatchObject({ saved: false, reason: 'too_large' });
    expect(sketchDoc().pieces).toEqual(PIECES);
    expect(usage()).toBeUndefined();
  });
});

describe('buildSketch size', () => {
  it('counts bytes, not characters', () => {
    const wide = '\u{1F600}'.repeat(900);
    const pieces = Array.from({ length: 250 }, (_, i) => ({
      ...PIECES[1],
      id: `t${i}`,
      parentId: null,
      text: wide,
    }));
    expect(() =>
      buildSketch(
        's',
        {},
        { frames: [FRAME], pieces, instructions: [] },
        undefined
      )
    ).toThrow(/too large/);
  });
});

describe('frameOutline', () => {
  it('stops on a parent loop instead of recursing forever', () => {
    const s = parseSketch('s', stored());
    expect(frameOutline(s.pieces, 'f1')).toHaveLength(3);
  });
});

describe('buildSketch links', () => {
  const frames = [
    { ...FRAME, id: 'a' },
    { ...FRAME, id: 'b' },
  ];
  const box = (link: unknown) => ({
    id: 'p',
    frameId: 'a',
    kind: 'box',
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    link,
  });
  const build = (link: unknown) =>
    buildSketch(
      's',
      {},
      { frames, pieces: [box(link)], instructions: [] },
      'a'
    );

  it('keeps a link to another Frame and accepts null as no link', () => {
    expect(build({ frameId: 'b', open: 'menu' }).pieces[0].link).toEqual({
      frameId: 'b',
      open: 'menu',
    });
    expect(build(null).pieces[0]).not.toHaveProperty('link');
  });

  it('refuses a link to its own Frame, a missing Frame or an unknown open', () => {
    expect(() => build({ frameId: 'a' })).toThrow(/another Frame/);
    expect(() => build({ frameId: 'gone' })).toThrow(/another Frame/);
    expect(() => build({ frameId: 'b', open: 'popover' })).toThrow(
      /link\.open/
    );
  });
});

describe('saved components', () => {
  const at10 = new Date(10).toISOString();
  const componentDocs = () =>
    [...env.docs.entries()].filter(([k]) =>
      k.startsWith('playground_components/')
    );

  it('refuses everyone who is not an admin', async () => {
    seed(false);
    const call = await connect();
    for (const [name, args] of [
      ['list_sketch_components', {}],
      [
        'save_sketch_component',
        { sketch_id: 's1', piece_ids: ['row'], name: 'x' },
      ],
      ['save_sketch_component_canvas', { name: 'x', w: 10, h: 10, pieces: [] }],
      ['delete_sketch_component', { component_id: 'c1' }],
      [
        'add_component_to_sketch',
        {
          sketch_id: 's1',
          updated_at: at10,
          component_id: 'c1',
          frame_id: 'f1',
        },
      ],
    ] as const)
      expect((await call(name, args)).error).toMatch(/Only SpartBoard admins/);
    expect(componentDocs()).toEqual([]);
  });

  it('saves a box with its inner layers from a sketch and lists it', async () => {
    const call = await connect();
    const saved = await call('save_sketch_component', {
      sketch_id: 's1',
      piece_ids: ['row'],
      name: 'Results header',
    });
    expect(saved).toMatchObject({
      name: 'Results header',
      w: 400,
      h: 40,
      piece_count: 3,
    });
    const [[path, doc]] = componentDocs();
    expect(path).toBe(`playground_components/${String(saved.component_id)}`);
    expect(doc.createdBy).toEqual({
      uid: 'u1',
      email: EMAIL,
      name: 'Pat Admin',
    });
    const pieces = doc.pieces as Data[];
    expect(pieces.map((p) => [p.id, p.parentId, p.frameId])).toEqual([
      ['row', null, 'component'],
      ['label', 'row', 'component'],
      ['go', 'row', 'component'],
    ]);
    const list = (await call('list_sketch_components', {}))
      .components as Data[];
    expect(list).toEqual([
      expect.objectContaining({
        component_id: saved.component_id,
        name: 'Results header',
        outline: [
          expect.stringContaining('box [row] 400x40 row gap-2'),
          expect.stringContaining('text "Results"'),
          expect.stringContaining('Button'),
        ],
      }),
    ]);
  });

  it('gives the canvas the stored components and only the canvas sees its own tools', async () => {
    env.docs.set('playground_components/c1', {
      name: 'Header',
      w: 400,
      h: 40,
      pieces: [{ ...PIECES[0], frameId: 'component' }],
      updatedAt: 1,
    });
    const client = await connectClient();
    const { tools } = await client.listTools();
    const meta = (name: string) => tools.find((t) => t.name === name)?._meta;
    for (const name of [
      'save_sketch_component_canvas',
      'delete_sketch_component',
    ])
      expect(meta(name)?.ui).toEqual({
        resourceUri: 'ui://spartboard/sketch-canvas-v1',
        visibility: ['app'],
      });
    expect(meta('list_sketch_components')).toBeUndefined();
    const listed = (await client.callTool({
      name: 'list_sketch_components',
      arguments: {},
    })) as { _meta?: Data };
    expect(listed._meta?.['spartboard/components']).toEqual([
      expect.objectContaining({ id: 'c1', name: 'Header', w: 400 }),
    ]);
  });

  it('lays out layers from a row in order and refuses layers from different parents', () => {
    const sketch = parseSketch('s1', stored());
    const made = componentFromSketch(sketch, ['go', 'label'], 'Pair');
    expect(made).toMatchObject({ name: 'Pair', w: 188, h: 32 });
    const pieces = (made as unknown as { pieces: Data[] }).pieces;
    expect(pieces.map((p) => [p.id, p.x, p.y, p.order])).toEqual([
      ['label', 0, 0, 0],
      ['go', 108, 0, 1],
    ]);
    expect(componentFromSketch(sketch, ['row', 'go'], 'x')).toMatch(
      /side by side/
    );
    expect(componentFromSketch(sketch, ['nope'], 'x')).toMatch(/not a Piece/);
  });

  it('grows a row to fit a component placed in it', () => {
    const sketch = parseSketch('s1', stored());
    const made = componentFromSketch(sketch, ['row'], 'Wide');
    if (typeof made === 'string') throw new Error(made);
    const row = sketch.pieces.find((p) => p.id === 'row');
    const placed = placeComponentInSketch(sketch, made, 'f1', 'row', {
      x: 0,
      y: 0,
    });
    const grown = placed.sketch.pieces.find((p) => p.id === 'row');
    // label 80 + go 100 + the 400 wide copy, with two 8px gaps.
    expect(row?.w).toBe(400);
    expect(grown?.w).toBe(596);
  });

  it('adds new copies of a component to a sketch and keeps a revision', async () => {
    const call = await connect();
    const saved = await call('save_sketch_component', {
      sketch_id: 's1',
      piece_ids: ['row'],
      name: 'Header',
    });
    const before = (sketchDoc().pieces as Data[]).length;
    const res = await call('add_component_to_sketch', {
      sketch_id: 's1',
      updated_at: at10,
      component_id: saved.component_id,
      frame_id: 'f1',
      x: 20,
      y: 200,
    });
    expect(res.piece_ids).toHaveLength(1);
    const pieces = sketchDoc().pieces as Data[];
    expect(pieces).toHaveLength(before + 3);
    const root = pieces.find((p) => p.id === (res.piece_ids as string[])[0]);
    expect(root).toMatchObject({
      frameId: 'f1',
      parentId: null,
      x: 20,
      y: 200,
      order: 1,
    });
    const kids = pieces.filter((p) => p.parentId === root?.id);
    expect(kids.map((p) => p.kind)).toEqual(['text', 'component']);
    expect(new Set(pieces.map((p) => p.id)).size).toBe(pieces.length);
    expect(res.previous_version_revision_id).toBeTruthy();
  });

  it('refuses an add from an old read, a missing component or a Piece from another Frame', async () => {
    const call = await connect();
    const base = {
      sketch_id: 's1',
      updated_at: at10,
      component_id: 'c9',
      frame_id: 'f1',
    };
    expect((await call('add_component_to_sketch', base)).error).toMatch(
      /No component has that id/
    );
    expect(
      (
        await call('add_component_to_sketch', {
          ...base,
          updated_at: new Date(9).toISOString(),
        })
      ).error
    ).toMatch(/Someone saved this sketch/);
    expect(
      (await call('add_component_to_sketch', { ...base, frame_id: 'f9' })).error
    ).toMatch(/frame_id is not a Frame/);
    for (const parent_id of ['gone', 'label'])
      expect(
        (await call('add_component_to_sketch', { ...base, parent_id })).error
      ).toMatch(/parent_id is not a box Piece/);
  });

  it('saves and deletes from the canvas, counting them as canvas saves', async () => {
    const call = await connect();
    const res = await call('save_sketch_component_canvas', {
      name: 'Pair',
      w: 188,
      h: 32,
      pieces: [{ ...PIECES[2], frameId: 'anything', parentId: null }],
    });
    expect(res.saved).toBe(true);
    const [[, doc]] = componentDocs();
    expect((doc.pieces as Data[])[0]).toMatchObject({
      id: 'go',
      frameId: 'component',
    });
    const usage = [...env.docs.entries()].find(([k]) =>
      k.startsWith('users/u1/claude_usage/')
    )?.[1];
    expect(usage?.canvasSaves).toBe(1);
    expect(
      (
        await call('delete_sketch_component', {
          component_id: res.component_id,
        })
      ).deleted
    ).toBe(true);
    expect(componentDocs()).toEqual([]);
  });

  it('sends pictures to the canvas only up to a budget', () => {
    const big = 'data:image/png;base64,' + 'A'.repeat(1_400_000);
    const comp = (id: string) => ({
      id,
      name: id,
      w: 10,
      h: 10,
      createdBy: { uid: '', email: '', name: '' },
      createdAt: 0,
      updatedAt: 0,
      pieces: [
        {
          id: 'p',
          frameId: 'component',
          parentId: null,
          order: 0,
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          kind: 'box' as const,
          picture: big,
        },
      ],
    });
    const out = canvasComponents([comp('a'), comp('b'), comp('c')]);
    expect(out.map((c) => 'picture' in c.pieces[0])).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('refuses a canvas save with no Pieces it understands', async () => {
    const call = await connect();
    expect(
      (
        await call('save_sketch_component_canvas', {
          name: 'Empty',
          w: 10,
          h: 10,
          pieces: [{ kind: 'nonsense' }],
        })
      ).error
    ).toMatch(/at least one Piece/);
    expect(componentDocs()).toEqual([]);
  });
});
