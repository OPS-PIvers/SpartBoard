import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  admin: true,
  docs: [] as Record<string, unknown>[],
  reads: [] as unknown[],
}));

vi.mock('../firebaseAdmin', () => ({}));
vi.mock('./glTools', () => ({ isAdmin: () => Promise.resolve(h.admin) }));

import { registerAppErrorTools } from './appErrorTools';

const db = {
  collection: (name: string) => ({
    where: (field: string, _op: string, since: string) => ({
      orderBy: () => ({
        limit: () => ({
          get: () => {
            h.reads.push([name, field, since]);
            return Promise.resolve({
              docs: h.docs
                .filter((d) => (d.day as string) >= since)
                .map((d) => ({ data: () => d })),
            });
          },
        }),
      }),
    }),
  }),
};

type Handler = (args: Record<string, unknown>) => Promise<{
  isError?: boolean;
  content: Array<{ text: string }>;
}>;
const tools = new Map<string, Handler>();
registerAppErrorTools(
  {
    registerTool: (name: string, _def: unknown, fn: Handler) =>
      tools.set(name, fn),
  } as never,
  { db, uid: 'u', email: 'a@x.org', grantId: 'g' } as never
);

const call = async (args: Record<string, unknown> = {}) => {
  const res = await tools.get('list_app_errors')!(args);
  return { error: res.isError === true, text: res.content[0].text };
};
interface Body {
  since: string;
  total_errors: number;
  errors: Array<Record<string, unknown>>;
}
const list = async (args?: Record<string, unknown>) =>
  JSON.parse((await call(args)).text) as Body;

const quizSave = {
  kind: 'error',
  audience: 'student',
  scope: 'quiz.save',
  code: 'unavailable',
  page: '/quiz',
};
const board = {
  kind: 'error',
  audience: 'teacher',
  scope: 'Uncaught.not-a-function',
  code: 'TypeError',
  page: '/',
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T18:00:00Z') });
  h.admin = true;
  h.reads = [];
  h.docs = [
    { ...quizSave, day: '2026-12-30', count: 2, people: { keyA: true } },
    {
      ...quizSave,
      day: '2026-12-31',
      count: 3,
      people: { keyA: true, keyB: true },
    },
    { ...board, day: '2026-12-31', count: 9, people: { keyC: true } },
    { ...board, day: '2026-11-20', count: 4, people: { keyD: true } },
    {
      kind: 'help-search',
      day: '2026-12-31',
      query: 'late work',
      count: 2,
      people: { keyA: true, keyC: true },
    },
  ];
});
afterEach(() => vi.useRealTimers());

describe('list_app_errors', () => {
  it('refuses anyone who is not an admin before reading', async () => {
    h.admin = false;
    const res = await call();
    expect(res.error).toBe(true);
    expect(res.text).toMatch(/Only SpartBoard admins/);
    expect(h.reads).toEqual([]);
  });

  it('groups errors over the last 30 days, most people first', async () => {
    const body = await list();
    expect(h.reads).toEqual([['app_signal_days', 'day', '2026-12-02']]);
    expect(body).toEqual({
      since: '2026-12-02',
      total_errors: 2,
      errors: [
        {
          title: 'Could not reach the server',
          scope: 'quiz.save',
          code: 'unavailable',
          page: '/quiz',
          audience: 'students',
          people: 2,
          times: 5,
          first_day: '2026-12-30',
          last_day: '2026-12-31',
          times_by_day: { '2026-12-31': 3, '2026-12-30': 2 },
        },
        expect.objectContaining({ audience: 'staff', people: 1, times: 9 }),
      ],
    });
  });

  it('never returns the per-person keys', async () => {
    expect((await call({ days: 90 })).text).not.toMatch(/key[A-D]/);
  });

  it('filters by audience, page, text and days', async () => {
    const scopes = async (args: Record<string, unknown>) =>
      (await list(args)).errors.map((e) => e.scope);
    expect(await scopes({ audience: 'staff' })).toEqual([board.scope]);
    expect(await scopes({ page: 'quiz' })).toEqual([quizSave.scope]);
    expect(await scopes({ page: '/' })).toEqual([board.scope]);
    expect(await scopes({ search: 'TYPEERROR' })).toEqual([board.scope]);
    expect((await list({ days: 1 })).since).toBe('2026-12-31');
    expect((await list({ days: 90, audience: 'staff' })).errors[0].times).toBe(
      13
    );
  });

  it('reports the full count when the list is cut', async () => {
    const body = await list({ limit: 1 });
    expect(body.errors).toHaveLength(1);
    expect(body.total_errors).toBe(2);
  });
});
