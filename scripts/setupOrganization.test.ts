import { afterEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
const db = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
}));
vi.mock('firebase-admin/app', () => ({
  initializeApp: vi.fn(),
  cert: vi.fn(),
  applicationDefault: vi.fn(),
}));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (path: string) => ({
      path,
      get: async () => ({ exists: db.docs.has(path) }),
    }),
    collection: () => ({ get: async () => ({ docs: [] }) }),
    batch: () => {
      const writes: [string, Data][] = [];
      return {
        set: (ref: { path: string }, data: Data) => {
          writes.push([ref.path, data]);
        },
        commit: async () => {
          for (const [path, data] of writes)
            db.docs.set(path, { ...db.docs.get(path), ...data });
        },
      };
    },
  }),
}));

async function setup() {
  vi.resetModules();
  const exit = vi.fn();
  vi.spyOn(process, 'exit').mockImplementation(((code: number) => {
    exit(code);
  }) as never);
  process.argv = ['node', 'x', '--seed', 'scripts/org-seed.example.json'];
  await import('./setup-organization.js');
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
}

const argv = process.argv;
afterEach(() => {
  process.argv = argv;
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ORG = 'organizations/orono';

describe('setup-organization re-run', () => {
  it('keeps counts, dates and edits made after the first run', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '{}');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    await setup();

    expect(db.docs.get(ORG)).toMatchObject({
      users: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const edited: [string, Data][] = [
      [ORG, { users: 40, buildings: 9 }],
      [`${ORG}/buildings/orono-high-school`, { users: 12 }],
      [`${ORG}/domains/primary`, { users: 30 }],
      [`${ORG}/roles/teacher`, { perms: { viewBoards: 'none' } }],
    ];
    for (const [path, patch] of edited)
      db.docs.set(path, { ...db.docs.get(path), ...patch });
    const before = new Map(db.docs);

    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    await setup();

    expect(Object.fromEntries(db.docs)).toEqual(Object.fromEntries(before));
  });
});
