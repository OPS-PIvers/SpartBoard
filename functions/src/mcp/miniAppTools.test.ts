import { describe, expect, it } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type * as admin from '../firebaseAdmin';
import type { ToolContext } from './activity';
import {
  applyHtmlEdits,
  registerMiniAppTools,
  restoreMiniAppRevision,
} from './miniAppTools';
import { summarizeMiniAppSubmissions } from './resultsTools';
import {
  checkMiniAppSource,
  gradeMiniAppResult,
  parseMiniAppResult,
  readAnswerKey,
  readManifest,
} from '../miniAppGrading';
import { MINI_APP_BASIC_SPEC, MINI_APP_RESULTS_SPEC } from '../miniAppSpec';
import { MINI_APP_PREVIEW_SCRIPT } from '../miniAppPreview';

type Data = Record<string, unknown>;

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
        return Promise.resolve({
          docs: rows,
          size: rows.length,
          empty: rows.length === 0,
        });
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
        set: (ref: Data, data: Data) =>
          docs.set(ref.path as string, {
            ...(docs.get(ref.path as string) ?? {}),
            ...data,
          }),
      }),
    batch: () => {
      const staged: (() => void)[] = [];
      return {
        set: (ref: Data, data: Data) =>
          staged.push(() => docs.set(ref.path as string, data)),
        delete: (ref: Data) =>
          staged.push(() => docs.delete(ref.path as string)),
        commit: () => {
          staged.forEach((apply) => apply());
          return Promise.resolve();
        },
      };
    },
  };
  return { db, docs };
}

function ctxFor(db: unknown): ToolContext {
  return {
    db,
    uid: 'u1',
    email: 'u1@example.org',
    grantId: 'g',
  } as unknown as ToolContext;
}

async function connect(db: unknown) {
  const server = new McpServer({ name: 't', version: '1' });
  registerMiniAppTools(server, ctxFor(db));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'c', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (name: string, args: Data) => {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    const text = res.content[0].text;
    return res.isError ? { error: text } : (JSON.parse(text) as Data);
  };
}

const EXAMPLE_HTML = /```html\n([\s\S]*?)```/.exec(MINI_APP_RESULTS_SPEC)?.[1];
const MANIFEST = {
  questions: [
    { id: 'q1', type: 'numeric', prompt: 'What is 3/4 of 20?' },
    { id: 'q2', type: 'tf', prompt: '2/4 equals 1/2' },
  ],
};
const KEY = { questions: { q1: { correct: 15 }, q2: { correct: true } } };

describe('Mini App spec', () => {
  it('has a worked example that passes the check and grades as written', () => {
    expect(EXAMPLE_HTML).toBeTruthy();
    const html = EXAMPLE_HTML ?? '';
    expect(checkMiniAppSource(html, MANIFEST, KEY)).toEqual([]);
    const grade = gradeMiniAppResult(
      parseMiniAppResult({
        items: [
          { id: 'q1', answer: 15 },
          { id: 'q2', answer: true },
        ],
      }),
      readManifest(MANIFEST),
      readAnswerKey(KEY)
    );
    expect(grade).toMatchObject({ score: 2, maxScore: 2, gradedBy: 'server' });
  });

  it('names every question type', () => {
    for (const type of [
      'mc',
      'multi',
      'tf',
      'numeric',
      'short',
      'order',
      'other',
    ])
      expect(MINI_APP_RESULTS_SPEC).toContain(`\`${type}\``);
  });
});

describe('get_mini_app_spec', () => {
  it('gives the results spec only when results are on for the teacher', async () => {
    const call = await connect(fakeDb().db);
    expect(await call('get_mini_app_spec', {})).toEqual({
      results_scoring: true,
      spec: MINI_APP_RESULTS_SPEC,
      preview_script: MINI_APP_PREVIEW_SCRIPT,
    });
    const off = await connect(
      fakeDb({
        'global_permissions/assignment-modes': {
          config: { miniApp: 'view-only' },
        },
      }).db
    );
    expect(await off('get_mini_app_spec', {})).toEqual({
      results_scoring: false,
      spec: MINI_APP_BASIC_SPEC,
      preview_script: MINI_APP_PREVIEW_SCRIPT,
    });
  });

  it('treats Mini App submissions set to view only as off', async () => {
    const { db } = fakeDb({
      'global_permissions/assignment-modes': {
        config: { miniApp: 'view-only' },
      },
    });
    const call = await connect(db);
    expect(await call('get_mini_app_spec', {})).toMatchObject({
      results_scoring: false,
    });
  });
});

const withPreview = (html: string) =>
  html.replace('<head>', `<head>${MINI_APP_PREVIEW_SCRIPT}`);

describe('mini-apps built in the chat', () => {
  it('saves the app without the chat preview script', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const tried = withPreview(EXAMPLE_HTML ?? '');
    expect(tried).toContain('data-spart-preview');
    const res = await call('create_mini_app', {
      title: 'Fractions',
      html: tried,
      collects_results: true,
      manifest: MANIFEST,
      answer_key: KEY,
    });
    const app = docs.get(`users/u1/miniapps/${res.app_id as string}`);
    expect(app?.html).toBe((EXAMPLE_HTML ?? '').trim());
  });

  it('does not count the preview script as the app sending results', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'No submit',
      html: withPreview('<html><head></head><body><p>hi</p></body></html>'),
      collects_results: true,
      manifest: MANIFEST,
      answer_key: KEY,
    });
    expect(res.error).toMatch(/never sends results/);
    expect(docs.size).toBe(0);
  });

  it('strips the preview script on edits too', async () => {
    const { db, docs } = fakeDb({
      'users/u1/miniapps/a1': {
        title: 'Timer',
        html: '<p>old</p>',
        createdAt: 1,
        order: 0,
      },
    });
    const call = await connect(db);
    await call('update_mini_app', {
      app_id: 'a1',
      html: withPreview('<html><head></head><body>new</body></html>'),
    });
    expect(docs.get('users/u1/miniapps/a1')?.html).toBe(
      '<html><head></head><body>new</body></html>'
    );
  });
});

describe('large mini-apps', () => {
  const big = (n: number) => `<p>${'x'.repeat(n - 7)}</p>`;
  const seed = (html: string) => ({
    'users/u1/miniapps/a1': { title: 'Big', html, createdAt: 1, order: 0 },
  });

  it('saves an app over the old 120k limit and refuses one over 300k', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const ok = await call('create_mini_app', {
      title: 'Big',
      html: big(250_000),
    });
    expect(ok.error).toBeUndefined();
    const tooBig = await call('create_mini_app', {
      title: 'Huge',
      html: big(300_001),
    });
    expect(tooBig.error).toMatch(/limit through Claude is 300k/);
    expect(tooBig.error).toMatch(/base64 images/);
    expect(
      [...docs.keys()].filter((k) => k.startsWith('users/u1/miniapps/'))
    ).toHaveLength(1);
  });

  it('refuses multibyte html past the byte cap', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Chinese',
      html: '中'.repeat(290_000),
    });
    expect(res.error).toMatch(/Not saved/);
  });

  it('reads a long app in parts that join back to the whole', async () => {
    const html = `<p>${'a'.repeat(99_998)}😀${'b'.repeat(150_000)}</p>`;
    const { db } = fakeDb(seed(html));
    const call = await connect(db);
    const first = await call('get_mini_app', { app_id: 'a1' });
    expect(first).toMatchObject({ html_part: 1, html_parts: 3 });
    expect(first.note).toMatch(/part 2/);
    const rest = await Promise.all(
      [2, 3].map((part) => call('get_mini_app', { app_id: 'a1', part }))
    );
    expect(rest[1].note).toMatch(/last part/);
    expect([first, ...rest].map((r) => String(r.html)).join('')).toBe(html);
    const over = await call('get_mini_app', { app_id: 'a1', part: 4 });
    expect(over.error).toMatch(/3 parts/);
  });

  it('returns a short app whole with no part fields', async () => {
    const { db } = fakeDb(seed('<p>hi</p>'));
    const call = await connect(db);
    const res = await call('get_mini_app', { app_id: 'a1' });
    expect(res.html).toBe('<p>hi</p>');
    expect(res).not.toHaveProperty('html_parts');
  });

  it('applies html_edits in order and keeps a revision', async () => {
    const { db, docs } = fakeDb(seed('<h1>Title</h1><p>one</p><p>two</p>'));
    const call = await connect(db);
    const res = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: [
        { find: '<h1>Title</h1>', replace: '<h1>New $& title</h1>' },
        { find: '<p>two</p>', replace: '' },
      ],
    });
    expect(res.error).toBeUndefined();
    expect(docs.get('users/u1/miniapps/a1')?.html).toBe(
      '<h1>New $& title</h1><p>one</p>'
    );
    expect(res.previous_version_revision_id).toBeTruthy();
  });

  it('refuses html_edits that miss or match twice, and saves nothing', async () => {
    const html = '<p>one</p><p>one</p>';
    const { db, docs } = fakeDb(seed(html));
    const call = await connect(db);
    const twice = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: [{ find: '<p>one</p>', replace: 'x' }],
    });
    expect(twice.error).toMatch(/Edit 1: .*more than once/);
    const missing = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: [
        { find: '<p>one</p><p>one</p>', replace: '<p>ok</p>' },
        { find: 'nope', replace: 'x' },
      ],
    });
    expect(missing.error).toMatch(/Edit 2: .*not in the app/);
    const both = await call('update_mini_app', {
      app_id: 'a1',
      html: '<p>x</p>',
      html_edits: [{ find: 'one', replace: 'two' }],
    });
    expect(both.error).toMatch(/not both/);
    expect(docs.get('users/u1/miniapps/a1')?.html).toBe(html);
  });

  it('edits an app pasted in SpartBoard past the cap as long as it does not grow', async () => {
    const html = big(400_000);
    const { db, docs } = fakeDb(seed(html));
    const call = await connect(db);
    const shrink = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: [{ find: '<p>x', replace: '<p>' }],
    });
    expect(shrink.error).toBeUndefined();
    expect(String(docs.get('users/u1/miniapps/a1')?.html)).toHaveLength(
      399_999
    );
    const grow = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: [{ find: '<p>', replace: '<p>more' }],
    });
    expect(grow.error).toMatch(/already over the limit/);
  });

  it('refuses oversized html and edits before scanning them, and saves nothing', async () => {
    const { db, docs } = fakeDb(seed('<p>one</p>'));
    const call = await connect(db);
    const opening = '<script data-spart-preview>';
    const start = performance.now();
    const created = await call('create_mini_app', {
      title: 'Huge',
      html: opening.repeat(Math.ceil(310_000 / opening.length)),
    });
    expect(created.error).toMatch(/limit through Claude is 300k/);
    const overArg = await call('create_mini_app', {
      title: 'Huge',
      html: opening.repeat(Math.ceil(1_000_000 / opening.length)),
    });
    expect(overArg.error).toBeTruthy();
    const growing = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: Array.from({ length: 3 }, (_, i) => ({
        find: i === 0 ? 'one' : `grow${i}`,
        replace: `${'x'.repeat(150_000)}grow${i + 1}`,
      })),
    });
    expect(growing.error).toMatch(/Not saved/);
    const pile = await call('update_mini_app', {
      app_id: 'a1',
      html_edits: Array.from({ length: 50 }, () => ({
        find: 'one',
        replace: 'y'.repeat(200_000),
      })),
    });
    expect(pile.error).toBeTruthy();
    expect(performance.now() - start).toBeLessThan(5000);
    expect(docs.get('users/u1/miniapps/a1')?.html).toBe('<p>one</p>');
    expect(
      [...docs.keys()].filter((k) => k.startsWith('users/u1/miniapps/'))
    ).toHaveLength(1);
  });

  it('names the edits as too big when they are', () => {
    expect(() =>
      applyHtmlEdits('<p>one</p>', [
        { find: 'one', replace: 'y'.repeat(1_000_000) },
      ])
    ).toThrow(/The edits hold 1000k characters in all/);
  });

  it('refuses an answer key past its size limits', async () => {
    const { db, docs } = fakeDb({
      'global_permissions/assignment-modes': { config: { miniApp: 'submit' } },
    });
    const call = await connect(db);
    const base = {
      title: 'Quiz',
      html: EXAMPLE_HTML,
      collects_results: true,
      manifest: MANIFEST,
    };
    const tooManyQuestions = await call('create_mini_app', {
      ...base,
      answer_key: {
        questions: Object.fromEntries(
          Array.from({ length: 201 }, (_, i) => [`q${i}`, { correct: 1 }])
        ),
      },
    });
    expect(tooManyQuestions.error).toBeTruthy();
    const tooManyValues = await call('create_mini_app', {
      ...base,
      answer_key: {
        questions: {
          q1: { accepted: Array.from({ length: 101 }, (_, i) => `a${i}`) },
        },
      },
    });
    expect(tooManyValues.error).toBeTruthy();
    const tooLong = await call('create_mini_app', {
      ...base,
      answer_key: { questions: { q1: { correct: 'a'.repeat(501) } } },
    });
    expect(tooLong.error).toBeTruthy();
    expect(
      [...docs.keys()].filter((k) => k.startsWith('users/u1/miniapps/'))
    ).toHaveLength(0);
  });
});

describe('create_mini_app with results', () => {
  it('refuses an app that cannot send results and writes nothing', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Broken',
      html: '<p>hi</p>',
      collects_results: true,
      manifest: MANIFEST,
      answer_key: KEY,
    });
    expect(res.error).toMatch(/Not saved\. The app never sends results/);
    expect(docs.size).toBe(0);
  });

  it('refuses an answer key for a question the app does not have', async () => {
    const { db } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Extra',
      html: EXAMPLE_HTML,
      collects_results: true,
      manifest: MANIFEST,
      answer_key: { questions: { ...KEY.questions, q9: { correct: 'x' } } },
    });
    expect(res.error).toMatch(/answer key has q9, which is not a question/);
  });

  it('saves the app, its questions and the key apart', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Fractions',
      html: EXAMPLE_HTML,
      collects_results: true,
      manifest: MANIFEST,
      answer_key: KEY,
    });
    const id = res.app_id as string;
    expect(res.collects_results).toBe(true);
    const app = docs.get(`users/u1/miniapps/${id}`);
    expect(app).toMatchObject({ collectsResults: true, manifest: MANIFEST });
    expect(JSON.stringify(app)).not.toContain('correct');
    expect(docs.get(`users/u1/mini_app_keys/${id}`)).toEqual(KEY);
    expect(await call('get_mini_app', { app_id: id })).toMatchObject({
      manifest: MANIFEST,
      answer_key: KEY,
    });
  });

  it('drops results fields when results are off for the teacher', async () => {
    const { db, docs } = fakeDb({
      'global_permissions/assignment-modes': {
        config: { miniApp: 'view-only' },
      },
    });
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Inert',
      html: '<p>hi</p>',
      collects_results: true,
      manifest: MANIFEST,
      answer_key: KEY,
    });
    expect(res.note).toMatch(/Results scoring isn't on/);
    const id = String(res.app_id);
    const app = docs.get(`users/u1/miniapps/${id}`);
    expect(app).not.toHaveProperty('collectsResults');
    expect(app).not.toHaveProperty('manifest');
    expect(docs.has(`users/u1/mini_app_keys/${id}`)).toBe(false);
    const upd = await call('update_mini_app', {
      app_id: id,
      collects_results: true,
      answer_key: KEY,
    });
    expect(upd.note).toMatch(/Results scoring isn't on/);
    expect(docs.get(`users/u1/miniapps/${id}`)).not.toHaveProperty(
      'collectsResults'
    );
    expect(docs.has(`users/u1/mini_app_keys/${id}`)).toBe(false);
  });

  it('leaves a plain app without results fields', async () => {
    const { db, docs } = fakeDb();
    const call = await connect(db);
    const res = await call('create_mini_app', {
      title: 'Timer',
      html: '<p>timer</p>',
    });
    const app = docs.get(`users/u1/miniapps/${String(res.app_id)}`);
    expect(app).not.toHaveProperty('collectsResults');
    expect(app).not.toHaveProperty('manifest');
  });
});

describe('update_mini_app with results', () => {
  const seed = () => ({
    'users/u1/miniapps/a1': {
      id: 'a1',
      title: 'Fractions',
      html: EXAMPLE_HTML,
      createdAt: 1,
      order: 0,
      collectsResults: true,
      manifest: MANIFEST,
    },
    'users/u1/mini_app_keys/a1': KEY,
  });

  it('checks html changes against the saved key', async () => {
    const { db } = fakeDb(seed());
    const call = await connect(db);
    const res = await call('update_mini_app', {
      app_id: 'a1',
      html: `${EXAMPLE_HTML ?? ''}<script>const correctAnswer = 'true';</script>`,
    });
    expect(res.error).toBeUndefined();
    const leak = await call('update_mini_app', {
      app_id: 'a1',
      answer_key: {
        questions: { q1: { correct: 15 }, q2: { correct: 'true' } },
      },
    });
    expect(leak.error).toMatch(/shows the answer to q2/);
  });

  it('lets a rename through without a check', async () => {
    const { db, docs } = fakeDb({
      ...seed(),
      'users/u1/miniapps/a1': {
        ...seed()['users/u1/miniapps/a1'],
        html: '<p/>',
      },
    });
    const call = await connect(db);
    expect(
      await call('update_mini_app', { app_id: 'a1', title: 'New' })
    ).toMatchObject({
      title: 'New',
    });
    expect(docs.get('users/u1/mini_app_keys/a1')).toEqual(KEY);
  });

  it('undoes the key together with the app', async () => {
    const { db, docs } = fakeDb(seed());
    const call = await connect(db);
    const newKey = {
      questions: { q1: { correct: 16 }, q2: { correct: false } },
    };
    const res = await call('update_mini_app', {
      app_id: 'a1',
      answer_key: newKey,
    });
    expect(docs.get('users/u1/mini_app_keys/a1')).toEqual(newKey);
    const revPath = `users/u1/claude_revisions/${String(res.previous_version_revision_id)}`;
    const rev = docs.get(revPath) ?? {};
    await restoreMiniAppRevision(ctxFor(db), {
      get: (k: string) => rev[k],
    } as unknown as admin.firestore.DocumentSnapshot);
    expect(docs.get('users/u1/mini_app_keys/a1')).toEqual(KEY);
    expect(docs.get('users/u1/miniapps/a1')).not.toHaveProperty('answerKey');
  });

  it('keeps the key when restoring a revision saved before keys rode along', async () => {
    const { db, docs } = fakeDb(seed());
    await restoreMiniAppRevision(ctxFor(db), {
      get: (k: string) =>
        k === 'itemId'
          ? 'a1'
          : k === 'data'
            ? { ...seed()['users/u1/miniapps/a1'] }
            : undefined,
    } as unknown as admin.firestore.DocumentSnapshot);
    expect(docs.get('users/u1/mini_app_keys/a1')).toEqual(KEY);
  });
});

describe('summarizeMiniAppSubmissions', () => {
  it('pools best attempts into class-level numbers', () => {
    const questions = readManifest(MANIFEST);
    const sub = (score: number, q1: boolean, q2: boolean, attempts = 1) => ({
      attemptCount: attempts,
      best: {
        score,
        maxScore: 2,
        items: [
          { id: 'q1', correct: q1, by: 'server' },
          { id: 'q2', correct: q2, by: 'app' },
        ],
      },
    });
    const out = summarizeMiniAppSubmissions(questions, [
      sub(2, true, true),
      sub(1, true, false, 3),
      sub(0, false, false),
      { attemptCount: 0, payload: { completed: true } },
    ]);
    expect(out).toMatchObject({
      completed_responses: 4,
      scored_responses: 3,
      average_percent: 50,
      average_attempts: 1.3,
      questions: [
        { question_id: 'q1', graded: 3, percent_correct: 67 },
        { question_id: 'q2', graded: 3, percent_correct: 33, scored_by: 'app' },
      ],
    });
    expect(out.score_bands.find((b) => b.percent === '90-100')?.students).toBe(
      1
    );
  });
});
