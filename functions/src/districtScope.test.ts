/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await -- in-memory Firestore doubles. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from './writingTestFakes';
import {
  clearDistrictScopeCache,
  currentDistrictCaller,
  districtCallerOf,
  resolveCallerOrgId,
  resolveCallerPackage,
  runAsDistrictCaller,
  withDistrictCaller,
} from './districtScope';
import { isGlobalFeatureGranted, isWidgetGranted } from './featureGrant';

const store = new Map<string, any>();
let reads: string[] = [];

/** The writing fake plus the domains collection-group query the org lookup uses. */
function districtDb() {
  const base = fakeFirestore(store);
  const query = (filters: [string, unknown][]): any => ({
    where: (field: string, _op: string, value: unknown) =>
      query([...filters, [field, value]]),
    get: async () => ({
      docs: [...store.keys()]
        .filter((k) => /^organizations\/[^/]+\/domains\/[^/]+$/.test(k))
        .filter((k) => filters.every(([f, v]) => store.get(k)?.[f] === v))
        .map((k) => ({
          ref: { path: k, parent: { parent: { id: k.split('/')[1] } } },
        })),
    }),
  });
  return {
    ...base,
    doc: (path: string) => {
      reads.push(path);
      return base.doc(path);
    },
    collectionGroup: () => query([]),
  } as any;
}

const db = districtDb();

function addDistrict(id: string, plan: string, aiEnabled = false) {
  store.set(`organizations/${id}`, { plan, aiEnabled });
  store.set(`organizations/${id}/domains/d1`, {
    domain: `@${id}.example.org`,
    status: 'verified',
  });
}

beforeEach(() => {
  store.clear();
  reads = [];
  clearDistrictScopeCache();
});

describe('resolveCallerPackage', () => {
  it('ZERO CHANGE: Orono staff are never limited and cost no reads', async () => {
    addDistrict('orono', 'basic');
    await expect(
      resolveCallerPackage(db, { email: 'T@orono.k12.mn.us' })
    ).resolves.toBeNull();
    await expect(
      resolveCallerPackage(db, { email: null, orgId: 'orono' })
    ).resolves.toBeNull();
    expect(reads).toEqual([]);
  });

  it("reads a second district's plan and AI add-on", async () => {
    addDistrict('district-b', 'expanded', true);
    await expect(
      resolveCallerPackage(db, { email: 'a@district-b.example.org' })
    ).resolves.toEqual({ plan: 'expanded', aiAddOn: true });
  });

  it('trusts the orgId claim over the email domain', async () => {
    addDistrict('district-b', 'full');
    await expect(
      resolveCallerOrgId(db, { email: null, orgId: 'district-b' })
    ).resolves.toBe('district-b');
  });

  it('falls back to the smallest package when the district doc is missing', async () => {
    store.set('organizations/district-c/domains/d1', {
      domain: '@district-c.example.org',
      status: 'verified',
    });
    await expect(
      resolveCallerPackage(db, { email: 'a@district-c.example.org' })
    ).resolves.toEqual({ plan: 'basic', aiAddOn: false });
  });

  it('leaves a user with no district alone', async () => {
    await expect(
      resolveCallerPackage(db, { email: 'a@gmail.com' })
    ).resolves.toBeNull();
  });

  it('ignores a pending domain', async () => {
    store.set('organizations/district-d', { plan: 'basic' });
    store.set('organizations/district-d/domains/d1', {
      domain: '@district-d.example.org',
      status: 'pending',
    });
    await expect(
      resolveCallerOrgId(db, { email: 'a@district-d.example.org' })
    ).resolves.toBeNull();
  });
});

describe('failing closed', () => {
  it('SECURITY: an unverified Orono email gets the smallest package', async () => {
    const caller = districtCallerOf({ token: { email: 'x@orono.k12.mn.us' } });
    await expect(resolveCallerPackage(db, caller)).resolves.toEqual({
      plan: 'basic',
      aiAddOn: false,
    });
  });

  it('a district lookup error limits the caller and is not cached', async () => {
    const broken = {
      ...db,
      collectionGroup: () => {
        throw new Error('down');
      },
    };
    await expect(
      resolveCallerPackage(broken, { email: 'a@district-b.example.org' })
    ).resolves.toEqual({ plan: 'basic', aiAddOn: false });
    addDistrict('district-b', 'full', true);
    await expect(
      resolveCallerPackage(db, { email: 'a@district-b.example.org' })
    ).resolves.toEqual({ plan: 'full', aiAddOn: true });
  });
});

describe('district callers', () => {
  it('reads email and orgId only from the verified token', () => {
    expect(
      districtCallerOf({
        token: { email: 'A@B.org', email_verified: true, orgId: 'district-b' },
      })
    ).toEqual({ email: 'a@b.org', orgId: 'district-b' });
    expect(districtCallerOf({ token: { email: 'x@orono.k12.mn.us' } })).toEqual(
      { email: null, orgId: null, unverified: true }
    );
    expect(districtCallerOf(null)).toEqual({});
  });

  it('carries the caller through async work inside a wrapped handler', async () => {
    const handler = withDistrictCaller(async () => {
      await new Promise((r) => setTimeout(r, 1));
      return currentDistrictCaller();
    });
    await expect(
      handler({
        auth: { token: { email: 'x@orono.k12.mn.us', email_verified: true } },
      } as any)
    ).resolves.toEqual({ email: 'x@orono.k12.mn.us', orgId: null });
    expect(currentDistrictCaller()).toBeUndefined();
    expect(runAsDistrictCaller({ uid: 'u' }, currentDistrictCaller)).toEqual({
      uid: 'u',
    });
  });
});

describe('server gates follow the package', () => {
  const publicWidget = (type: string) =>
    store.set(`feature_permissions/${type}`, {
      enabled: true,
      accessLevel: 'public',
    });

  it('ZERO CHANGE: an Orono teacher keeps every public widget', async () => {
    publicWidget('quiz');
    publicWidget('lunchCount');
    await expect(
      isWidgetGranted(db, 'quiz', 't@orono.k12.mn.us', 't1')
    ).resolves.toBe(true);
    await expect(
      isWidgetGranted(db, 'lunchCount', 't@orono.k12.mn.us', 't1')
    ).resolves.toBe(true);
  });

  it('a Classroom tools district gets board widgets but not Quiz', async () => {
    addDistrict('district-b', 'basic');
    publicWidget('quiz');
    publicWidget('clock');
    const email = 't@district-b.example.org';
    await expect(isWidgetGranted(db, 'clock', email, 't1')).resolves.toBe(true);
    await expect(isWidgetGranted(db, 'quiz', email, 't1')).resolves.toBe(false);
  });

  it('no admin role or flag opens what the package leaves out', async () => {
    addDistrict('district-b', 'expanded');
    store.set('admins/t@district-b.example.org', {});
    store.set('global_permissions/gradebook', {
      enabled: true,
      accessLevel: 'public',
    });
    const email = 't@district-b.example.org';
    await expect(
      isGlobalFeatureGranted(db, 'gradebook', email, 't1')
    ).resolves.toBe(false);
    await expect(isWidgetGranted(db, 'writing', email, 't1')).resolves.toBe(
      false
    );
  });

  it('AI features need the add-on', async () => {
    addDistrict('district-b', 'full');
    store.set('global_permissions/flashcards-ai', {
      enabled: true,
      accessLevel: 'public',
    });
    const email = 't@district-b.example.org';
    await expect(
      isGlobalFeatureGranted(db, 'flashcards-ai', email, 't1')
    ).resolves.toBe(false);
    store.set('organizations/district-b', { plan: 'full', aiEnabled: true });
    clearDistrictScopeCache();
    await expect(
      isGlobalFeatureGranted(db, 'flashcards-ai', email, 't1')
    ).resolves.toBe(true);
  });
});

vi.mock('./firebaseAdmin', () => ({
  auth: () => ({
    getUser: async (uid: string) =>
      uid === 'b-teacher'
        ? {
            email: 'b@district-b.example.org',
            emailVerified: true,
            customClaims: {},
          }
        : { email: 'x@orono.k12.mn.us', emailVerified: true },
  }),
}));

describe('background callers by uid', () => {
  it("looks up the account's email when only the uid is known", async () => {
    addDistrict('district-b', 'basic');
    await expect(resolveCallerOrgId(db, { uid: 'b-teacher' })).resolves.toBe(
      'district-b'
    );
    await expect(resolveCallerOrgId(db, { uid: 'o-teacher' })).resolves.toBe(
      'orono'
    );
  });
});
