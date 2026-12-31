import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  disabled?: boolean;
  customClaims?: Record<string, unknown>;
  providerData: { providerId: string; displayName: string }[];
}

const world = vi.hoisted(() => ({
  users: [] as FakeUser[],
  denied: new Set<string>(),
}));

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: () => ({
    getUsers: (ids: { email: string }[]) =>
      Promise.resolve({
        users: world.users.filter((u) => ids.some((i) => i.email === u.email)),
      }),
    getUser: (uid: string) => {
      const user = world.users.find((u) => u.uid === uid);
      return user ? Promise.resolve(user) : Promise.reject(new Error('none'));
    },
  }),
}));
vi.mock('./featureGrant', () => ({
  isGlobalFeatureGranted: (_db: unknown, _feature: string, email: string) =>
    Promise.resolve(!world.denied.has(email)),
}));

import type * as admin from './firebaseAdmin';
import { openModule } from './plProgress';
import { DAY_MS } from './plReminderLogic';
import {
  runLearningSweep,
  settleHeldModules,
  type ReminderAudience,
} from './plReminders';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const MIN = 60_000;
const PAT = 'pat@x.org';
const MEMBER = `organizations/orono/members/${PAT}`;
const PROGRESS = `pl_progress/${PAT}/items/m1`;
const LINK = { id: 'read', kind: 'link', requirement: { kind: 'view' } };
const ADDED = { id: 'more', kind: 'link', requirement: { kind: 'view' } };
const FLAG = 'global_permissions/professional-learning';

const everyone: ReminderAudience = {
  anyoneMayGet: () => Promise.resolve(true),
  mayGet: () => Promise.resolve(true),
  uidsFor: () => Promise.resolve(new Map()),
};

function seeded(
  openedMinutesAgo: number,
  extra: Record<string, StubData> = {}
) {
  const now = Date.now();
  const openedAt = now - openedMinutesAgo * MIN;
  const stub = makeStubFirestore(
    {
      [FLAG]: { enabled: true, accessLevel: 'public' },
      [MEMBER]: { roleId: 'teacher', status: 'active' },
      'pl_modules/m1': {
        title: 'Privacy',
        status: 'published',
        hours: 2,
        minMinutes: 30,
        version: 1,
        parts: [LINK],
        ownerEmail: 'ann@x.org',
      },
      'pl_assignments/a1': {
        moduleId: 'm1',
        emails: [PAT],
        createdAt: now - 20 * DAY_MS,
        dueAt: now + 2 * DAY_MS,
      },
      [PROGRESS]: {
        moduleId: 'm1',
        moduleVersion: 1,
        assignmentId: 'a1',
        state: 'in-progress',
        parts: { read: { at: openedAt + MIN } },
        openedAt,
        completesAt: openedAt + 30 * MIN,
        startedAt: openedAt + MIN,
        updatedAt: openedAt + MIN,
        completedAt: null,
      },
      ...extra,
    },
    { serialTransactions: true }
  );
  const under = (prefix: string) =>
    [...stub.store].filter(([path]) => path.startsWith(prefix));
  return {
    ...stub,
    fs: stub.db as unknown as admin.firestore.Firestore,
    dueAt: openedAt + 30 * MIN,
    records: () => under('pl_records/').map(([, data]) => data),
    certificates: () => under('pl_certificates/').map(([, data]) => data),
    mail: () => under('mail/').map(([path]) => path),
  };
}

const sweep = (s: ReturnType<typeof seeded>) =>
  runLearningSweep(s.fs, Date.now(), true, everyone);

beforeEach(() => {
  world.denied.clear();
  world.users = [
    {
      uid: 'u-pat',
      email: PAT,
      emailVerified: true,
      providerData: [{ providerId: 'google.com', displayName: 'Pat Staff' }],
    },
  ];
});

describe('held modules in the daily run', () => {
  it('completes a due module with its record and certificate and sends no reminder', async () => {
    const s = seeded(24 * 60);
    expect(await sweep(s)).toEqual({
      completed: 1,
      reopened: 0,
      dueSoon: 0,
      digests: 0,
    });
    expect(s.get(PROGRESS)).toMatchObject({
      state: 'completed',
      completedAt: s.dueAt,
    });
    expect(s.get(PROGRESS)?.completesAt).toBeUndefined();
    expect(s.records()).toEqual([
      expect.objectContaining({
        participant: 'Pat Staff',
        email: PAT,
        uid: 'u-pat',
        hours: 2,
        completedAt: s.dueAt,
      }),
    ]);
    expect(s.certificates()).toHaveLength(1);
    expect(s.mail()).toEqual([]);
  });

  it('completes once when the learner opens the module at the same moment', async () => {
    const s = seeded(60);
    const who = { email: PAT, uid: 'u-pat', name: 'Pat Staff' };
    await Promise.all([
      openModule(s.fs, who, 'm1'),
      settleHeldModules(s.fs),
      openModule(s.fs, who, 'm1'),
    ]);
    await settleHeldModules(s.fs);
    expect(s.get(PROGRESS)?.state).toBe('completed');
    expect(s.records()).toHaveLength(1);
    expect(s.certificates()).toHaveLength(1);
  });

  it('finishes a path that was waiting on the module', async () => {
    const s = seeded(60, {
      'pl_modules/p1': {
        type: 'path',
        title: 'New staff',
        status: 'published',
        catalog: true,
        ownerEmail: 'ann@x.org',
        moduleIds: ['m1'],
        nodes: [{ id: 'n1', moduleId: 'm1', next: { kind: 'go', to: '' } }],
      },
    });
    await settleHeldModules(s.fs);
    expect(s.get(`pl_progress/${PAT}/items/p1`)?.state).toBe('completed');
    expect(s.records()).toHaveLength(2);
  });

  it('leaves a module held while the minimum time is still running', async () => {
    const s = seeded(10);
    expect(await sweep(s)).toEqual({
      completed: 0,
      reopened: 0,
      dueSoon: 0,
      digests: 0,
    });
    expect(s.get(PROGRESS)?.completesAt).toBe(s.dueAt);
    expect(s.records()).toEqual([]);
  });

  it.each([10, 60])(
    'drops the hold and reminds the learner when a Part was added (%i minutes in)',
    async (minutes) => {
      const s = seeded(minutes);
      s.store.set('pl_modules/m1', {
        ...s.get('pl_modules/m1'),
        parts: [LINK, ADDED],
      });
      expect(await sweep(s)).toEqual({
        completed: 0,
        reopened: 1,
        dueSoon: 1,
        digests: 1,
      });
      expect(s.get(PROGRESS)?.completesAt).toBeUndefined();
      expect(s.get(PROGRESS)?.state).toBe('in-progress');
      expect(s.records()).toEqual([]);
    }
  );

  it.each<[string, (s: ReturnType<typeof seeded>) => void]>([
    [
      'who left',
      (s) => s.store.set(MEMBER, { roleId: 'teacher', status: 'inactive' }),
    ],
    ['with no member record', (s) => s.store.delete(MEMBER)],
    ['who was unassigned', (s) => s.store.delete('pl_assignments/a1')],
    [
      'whose sign-in is disabled',
      () => (world.users = world.users.map((u) => ({ ...u, disabled: true }))),
    ],
    [
      'whose account is deactivated',
      () =>
        (world.users = world.users.map((u) => ({
          ...u,
          customClaims: { deactivated: true },
        }))),
    ],
    ['with no account', () => (world.users = [])],
    ['without Professional Learning', () => world.denied.add(PAT)],
    [
      'when Professional Learning is off',
      (s) => s.store.set(FLAG, { enabled: false }),
    ],
    [
      'when the module is a draft again',
      (s) =>
        s.store.set('pl_modules/m1', {
          ...s.get('pl_modules/m1'),
          status: 'draft',
        }),
    ],
  ])('completes nothing for someone %s', async (_name, change) => {
    const s = seeded(60);
    change(s);
    const before = s.get(PROGRESS);
    expect(await settleHeldModules(s.fs)).toEqual({
      completed: 0,
      reopened: 0,
    });
    expect(s.get(PROGRESS)).toEqual(before);
    expect(s.records()).toEqual([]);
  });

  const addLearners = (s: ReturnType<typeof seeded>, emails: string[]) => {
    for (const email of emails) {
      s.store.set(`organizations/orono/members/${email}`, {
        roleId: 'teacher',
        status: 'active',
      });
      s.store.set(`pl_progress/${email}/items/m1`, { ...s.get(PROGRESS) });
      world.users.push({ ...world.users[0], uid: `u-${email}`, email });
    }
    s.store.set('pl_assignments/a1', {
      ...s.get('pl_assignments/a1'),
      emails: [PAT, ...emails],
    });
  };

  it('completes the next learner when one completion throws, and reminds neither', async () => {
    const s = seeded(60);
    addLearners(s, ['lee@x.org']);
    s.hooks.beforeWrite = (_op, path) => {
      if (path === PROGRESS) throw new Error('write failed');
    };
    expect(await sweep(s)).toEqual({
      completed: 1,
      reopened: 0,
      dueSoon: 0,
      digests: 0,
    });
    expect(s.get(PROGRESS)).toMatchObject({
      state: 'in-progress',
      completesAt: s.dueAt,
    });
    expect(s.get('pl_progress/lee@x.org/items/m1')?.state).toBe('completed');
    expect(s.records()).toEqual([
      expect.objectContaining({ email: 'lee@x.org' }),
    ]);
    expect(s.mail()).toEqual([]);
  });

  it('stops starting batches after five minutes and leaves the rest held', async () => {
    const s = seeded(60);
    addLearners(
      s,
      Array.from({ length: 24 }, (_, i) => `t${i}@x.org`)
    );
    const start = Date.now();
    let clock = start;
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    s.hooks.beforeWrite = (_op, path) => {
      if (path.startsWith('pl_records/')) clock = start + 5 * MIN;
    };
    try {
      expect(await settleHeldModules(s.fs)).toEqual({
        completed: 20,
        reopened: 0,
      });
      expect(s.records()).toHaveLength(20);
    } finally {
      spy.mockRestore();
    }
  });

  it('follows a minimum time the author changed during the hold', async () => {
    const s = seeded(40);
    const setMinimum = (minMinutes: number) =>
      s.store.set('pl_modules/m1', { ...s.get('pl_modules/m1'), minMinutes });
    setMinimum(60);
    expect(await sweep(s)).toMatchObject({
      completed: 0,
      reopened: 0,
      dueSoon: 0,
    });
    expect(s.get(PROGRESS)?.completesAt).toBe(s.dueAt + 30 * MIN);
    setMinimum(20);
    expect(await sweep(s)).toMatchObject({ completed: 1, dueSoon: 0 });
    expect(s.get(PROGRESS)?.completedAt).toBe(s.dueAt - 10 * MIN);
    expect(s.records()).toHaveLength(1);
  });

  it('still sends reminders when the held lookup fails', async () => {
    const s = seeded(60);
    s.store.set(PROGRESS, { ...s.get(PROGRESS), parts: {}, completesAt: null });
    let failed = false;
    s.hooks.beforeQuery = (label) => {
      if (failed || label !== 'group:items') return;
      failed = true;
      throw new Error('index is building');
    };
    expect(await sweep(s)).toMatchObject({ completed: 0, dueSoon: 1 });
    expect(failed).toBe(true);
  });

  it('has the collection group index the lookup needs', () => {
    const { fieldOverrides } = JSON.parse(
      readFileSync(resolve(__dirname, '../../firestore.indexes.json'), 'utf8')
    ) as {
      fieldOverrides: {
        collectionGroup: string;
        fieldPath: string;
        indexes: { queryScope: string }[];
      }[];
    };
    const override = fieldOverrides.find(
      (f) => f.collectionGroup === 'items' && f.fieldPath === 'completesAt'
    );
    expect(override?.indexes.map((i) => i.queryScope)).toContain(
      'COLLECTION_GROUP'
    );
  });
});
