import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
      get: async () => ({
        exists: db.docs.has(path),
        data: () => db.docs.get(path),
      }),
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

async function setup(seed = 'scripts/org-seed.example.json') {
  vi.resetModules();
  const exit = vi.fn();
  vi.spyOn(process, 'exit').mockImplementation(((code: number) => {
    exit(code);
  }) as never);
  process.argv = ['node', 'x', '--seed', seed];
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
      [ORG, { users: 40 }],
      [`${ORG}/buildings/orono-high-school`, { users: 12 }],
      [`${ORG}/domains/primary`, { users: 30 }],
    ];
    for (const [path, patch] of edited)
      db.docs.set(path, { ...db.docs.get(path), ...patch });
    const before = new Map(db.docs);

    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    await setup();

    expect(Object.fromEntries(db.docs)).toEqual(Object.fromEntries(before));
  });

  it('keeps the perms of a system role saved in the app', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '{}');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    db.docs.clear();
    await setup();
    const teacher = `${ORG}/roles/teacher`;
    db.docs.set(teacher, {
      ...db.docs.get(teacher),
      name: 'Old name',
      perms: { viewBoards: 'none' },
      permsEdited: true,
    });

    await setup();

    expect(db.docs.get(teacher)).toMatchObject({
      name: 'Teacher',
      perms: { viewBoards: 'none' },
      permsEdited: true,
    });
  });

  it('still writes changed seed values and system roles', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '{}');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    db.docs.clear();
    await setup();
    const building = `${ORG}/buildings/orono-high-school`;
    for (const [path, patch] of [
      [ORG, { buildings: 9, primaryAdminEmail: 'app@x.org', state: 'WI' }],
      [building, { adminEmails: ['old@x.org'], address: 'Kept' }],
      [`${ORG}/roles/teacher`, { perms: {} }],
    ] as [string, Data][])
      db.docs.set(path, { ...db.docs.get(path), ...patch });

    const seed = JSON.parse(
      readFileSync('scripts/org-seed.example.json', 'utf8')
    ) as { org: Data; buildings: Data[] };
    Object.assign(seed.org, {
      name: 'Renamed',
      plan: 'basic',
      state: null,
      primaryAdminEmail: null,
    });
    for (const b of seed.buildings) {
      delete b.adminEmails;
      b.address = null;
    }
    const dir = mkdtempSync(join(tmpdir(), 'org-seed-'));
    const path = join(dir, 'seed.json');
    writeFileSync(path, JSON.stringify(seed));
    await setup(path);
    rmSync(dir, { recursive: true, force: true });

    expect(db.docs.get(ORG)).toMatchObject({
      name: 'Renamed',
      plan: 'basic',
      state: 'WI',
      primaryAdminEmail: 'app@x.org',
      buildings: seed.buildings.length,
    });
    expect(db.docs.get(building)).toMatchObject({
      adminEmails: [],
      address: 'Kept',
    });
    expect(db.docs.get(`${ORG}/roles/teacher`)).toMatchObject({
      perms: { viewBoards: 'full' },
    });
  });
});
