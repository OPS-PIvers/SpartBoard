/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await -- in-memory Firestore doubles. */
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeFirestore } from './writingTestFakes';
import { clearDistrictScopeCache } from './districtScope';
import {
  clearDistrictSettingsCache,
  districtSettingAllows,
  offListsFromDoc,
} from './districtSettings';
import { isGlobalFeatureGranted, isWidgetGranted } from './featureGrant';

const store = new Map<string, any>();
let reads: string[] = [];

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

const district = (id: string, plan = 'full') => {
  store.set(`organizations/${id}`, { plan, aiEnabled: true });
  store.set(`organizations/${id}/domains/d1`, {
    domain: `@${id}.example.org`,
    status: 'verified',
  });
};
const offLists = (id: string, widgetsOff: string[], featuresOff: string[]) =>
  store.set(`organizations/${id}/district_settings/access`, {
    widgetsOff,
    featuresOff,
  });

beforeEach(() => {
  store.clear();
  reads = [];
  clearDistrictScopeCache();
  clearDistrictSettingsCache();
});

describe('districtSettingAllows', () => {
  it('ZERO CHANGE: Orono never reads district settings', async () => {
    offLists('orono', ['clock'], ['magic-layout']);
    await expect(
      districtSettingAllows(
        db,
        { email: 't@orono.k12.mn.us' },
        'widget',
        'clock'
      )
    ).resolves.toBe(true);
    await expect(
      districtSettingAllows(db, { orgId: 'orono' }, 'feature', 'magic-layout')
    ).resolves.toBe(true);
    expect(reads).toEqual([]);
  });

  it("follows the caller's own district only", async () => {
    district('district-b');
    district('district-c');
    offLists('district-b', ['clock'], ['magic-layout']);
    const b = { email: 't@district-b.example.org' };
    const c = { email: 't@district-c.example.org' };
    await expect(districtSettingAllows(db, b, 'widget', 'clock')).resolves.toBe(
      false
    );
    await expect(
      districtSettingAllows(db, b, 'feature', 'magic-layout')
    ).resolves.toBe(false);
    await expect(districtSettingAllows(db, b, 'widget', 'dice')).resolves.toBe(
      true
    );
    await expect(districtSettingAllows(db, c, 'widget', 'clock')).resolves.toBe(
      true
    );
  });

  it('never lets a district turn off its own District admins page', () => {
    expect(
      offListsFromDoc({
        featuresOff: ['district-admins', 'x'],
      }).featuresOff.has('district-admins')
    ).toBe(false);
  });

  it('leaves users with no district alone', async () => {
    await expect(
      districtSettingAllows(db, { email: 'a@gmail.com' }, 'widget', 'clock')
    ).resolves.toBe(true);
  });
});

describe('server gates follow district settings', () => {
  it("a district's off widget and feature are refused for its teachers", async () => {
    district('district-b');
    offLists('district-b', ['clock'], ['magic-layout']);
    store.set('feature_permissions/clock', {
      enabled: true,
      accessLevel: 'public',
    });
    store.set('global_permissions/magic-layout', {
      enabled: true,
      accessLevel: 'public',
    });
    const email = 't@district-b.example.org';
    await expect(isWidgetGranted(db, 'clock', email, 't1')).resolves.toBe(
      false
    );
    await expect(
      isGlobalFeatureGranted(db, 'magic-layout', email, 't1')
    ).resolves.toBe(false);
    await expect(
      isWidgetGranted(db, 'clock', 't@orono.k12.mn.us', 't2')
    ).resolves.toBe(true);
  });
});
