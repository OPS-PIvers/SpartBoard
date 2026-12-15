import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as admin from '../firebaseAdmin';

const h = vi.hoisted(() => ({
  store: new Map<string, Record<string, unknown>>(),
  updates: [] as { path: string; data: Record<string, unknown> }[],
  users: new Map<string, { email: string; orgId?: string }>(),
  reads: 0,
}));

vi.mock('../authz', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../authz')>()),
  isLiveAdmin: () => Promise.resolve(true),
}));
vi.mock('../firebaseAdmin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../firebaseAdmin')>()),
  storage: () => ({ bucket: () => ({ name: 'bucket' }) }),
  auth: () => ({
    getUser: (uid: string) => {
      const user = h.users.get(uid);
      return user
        ? Promise.resolve({
            email: user.email,
            emailVerified: true,
            customClaims: user.orgId ? { orgId: user.orgId } : {},
          })
        : Promise.reject(new Error('auth unavailable'));
    },
  }),
}));
vi.mock('./activity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./activity')>()),
  reserveWrite: () => Promise.resolve(),
  logActivity: () => undefined,
  snapshotRevision: () => 'rev1',
}));
vi.mock('./targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./targets')>()),
  prepareTargets: () => Promise.resolve(() => undefined),
}));

import { clearDistrictScopeCache } from '../districtScope';
import { saveNewSet, type CreateInput } from './glCreate';
import {
  BUILDING,
  applyEdit,
  buildingDistrict,
  loadSet,
  registerGuidedLearningTools,
  saveSet,
} from './glTools';

const snapOf = (path: string) => {
  const data = h.store.get(path);
  return {
    id: path.split('/').pop(),
    exists: !!data,
    data: () => data,
    get: (k: string) => data?.[k],
  };
};

const query = (
  path: string,
  filters: [string, unknown][] = []
): Record<string, unknown> => ({
  where: (f: string, _op: string, v: unknown) =>
    query(path, [...filters, [f, v]]),
  select: () => query(path, filters),
  limit: () => query(path, filters),
  get: () =>
    Promise.resolve({
      docs: [...h.store.keys()]
        .filter(
          (k) =>
            k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/')
        )
        .map(snapOf)
        .filter((d) => filters.every(([f, v]) => d.get(f) === v)),
    }),
});

const db = {
  doc: (path: string) => ({
    path,
    get: () => {
      h.reads++;
      return Promise.resolve(snapOf(path));
    },
  }),
  collection: (path: string) => query(path),
  collectionGroup: () => {
    h.reads++;
    return { where: () => ({ where: () => ({ get: () => ({ docs: [] }) }) }) };
  },
  batch: () => {
    const ops: (() => void)[] = [];
    return {
      create: (ref: { path: string }, data: Record<string, unknown>) =>
        ops.push(() => h.store.set(ref.path, data)),
      update: (ref: { path: string }, data: Record<string, unknown>) =>
        ops.push(() => {
          h.updates.push({ path: ref.path, data });
          h.store.set(ref.path, { ...h.store.get(ref.path), ...data });
        }),
      commit: () => {
        ops.forEach((op) => op());
        return Promise.resolve();
      },
    };
  },
} as unknown as admin.firestore.Firestore;

const ctxFor = (email: string, uid: string) => ({
  db,
  uid,
  email,
  grantId: 'g1',
});
const district2 = ctxFor('admin@district2.org', 'd2u');
const orono = ctxFor('admin@orono.k12.mn.us', 'ou');

const glSet = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Set ${id}`,
  imageUrls: [],
  steps: [],
  mode: 'structured',
  updatedAt: 1,
  isBuilding: true,
  ...extra,
});

const tourInput: CreateInput = {
  kind: 'live_tour',
  title: 'Open the dock',
  steps: [
    {
      id: 's1',
      interactionType: 'tooltip',
      text: 'Click **Share**.',
      tour: { anchor: 'dock.open-tools', action: 'click' },
    },
  ],
};

async function listBuilding(
  ctx: ReturnType<typeof ctxFor>,
  source = 'building'
) {
  const tools = new Map<string, (input: unknown) => Promise<unknown>>();
  registerGuidedLearningTools(
    {
      registerTool: (name: string, _def: unknown, fn: never) =>
        tools.set(name, fn),
    } as never,
    ctx
  );
  const out = (await tools.get('list_guided_learning')?.({
    source,
  })) as { isError?: boolean; content: { text: string }[] };
  if (out.isError) throw new Error(out.content[0].text);
  return (
    JSON.parse(out.content[0].text) as { sets: { set_id: string }[] }
  ).sets.map((s) => s.set_id);
}

beforeEach(() => {
  h.store.clear();
  h.updates = [];
  h.reads = 0;
  clearDistrictScopeCache();
  h.users = new Map([
    ['d2u', { email: 'admin@district2.org', orgId: 'district2' }],
  ]);
  h.store.set(`${BUILDING}/orono-plain`, glSet('orono-plain'));
  h.store.set(
    `${BUILDING}/orono-stamped`,
    glSet('orono-stamped', { orgId: 'orono' })
  );
  h.store.set(`${BUILDING}/d2`, glSet('d2', { orgId: 'district2' }));
});

describe('building Guided Learning sets by district', () => {
  it("stamps a district-2 admin's new set and leaves Orono's unstamped", async () => {
    const d2 = await saveNewSet(district2, tourInput);
    expect(h.store.get(`${BUILDING}/${d2.set.id}`)?.orgId).toBe('district2');
    const own = await saveNewSet(orono, tourInput);
    expect(h.store.get(`${BUILDING}/${own.set.id}`)).not.toHaveProperty(
      'orgId'
    );
  });

  it('lists only the caller district, with unstamped sets as Orono', async () => {
    expect((await listBuilding(district2)).sort()).toEqual(['d2']);
    expect((await listBuilding(orono)).sort()).toEqual([
      'orono-plain',
      'orono-stamped',
    ]);
  });

  it("loads the caller's own district and treats another district's set as missing", async () => {
    await expect(loadSet(district2, 'building', 'd2')).resolves.toMatchObject({
      set: { id: 'd2' },
    });
    await expect(loadSet(district2, 'building', 'orono-plain')).rejects.toThrow(
      /not found/
    );
    await expect(loadSet(orono, 'building', 'd2')).rejects.toThrow(/not found/);
    await expect(
      loadSet(orono, 'building', 'orono-plain')
    ).resolves.toMatchObject({ set: { id: 'orono-plain' } });
  });

  it("keeps the stored district on a district-2 update and can't reach Orono's set", async () => {
    const loaded = await loadSet(district2, 'building', 'd2');
    await saveSet(
      district2,
      loaded,
      applyEdit(loaded, { title: 'Renamed' }),
      'update'
    );
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0].data).not.toHaveProperty('orgId');
    expect(h.store.get(`${BUILDING}/d2`)).toMatchObject({
      title: 'Renamed',
      orgId: 'district2',
    });
    await expect(
      loadSet(district2, 'building', 'orono-stamped')
    ).rejects.toThrow(/not found/);
  });

  it('resolves an Orono address with no reads', async () => {
    await expect(buildingDistrict(orono)).resolves.toBeUndefined();
    expect(h.reads).toBe(0);
  });

  it('refuses when the Auth account lookup fails, never falling back to Orono', async () => {
    const lost = ctxFor('admin@district3.org', 'missing');
    await expect(loadSet(lost, 'building', 'orono-plain')).rejects.toThrow(
      /district couldn't be checked/
    );
    await expect(listBuilding(lost)).rejects.toThrow(
      /district couldn't be checked/
    );
    await expect(saveNewSet(lost, tourInput)).rejects.toThrow(
      /district couldn't be checked/
    );
  });

  it("lists only the caller district's Help Center sets", async () => {
    h.store.set(
      `${BUILDING}/d2-help`,
      glSet('d2-help', { orgId: 'district2', helpCenter: true })
    );
    h.store.set(
      `${BUILDING}/orono-help`,
      glSet('orono-help', { helpCenter: true })
    );
    expect(await listBuilding(district2, 'help_center')).toEqual(['d2-help']);
    expect(await listBuilding(orono, 'help_center')).toEqual(['orono-help']);
  });
});
