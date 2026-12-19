import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlobalFeaturePermission } from '@/types';

const rosterDocs: Record<string, Record<string, unknown> | Error> = {};
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  getDoc: (path: string) => {
    const d = rosterDocs[path];
    if (d instanceof Error) return Promise.reject(d);
    return Promise.resolve({ data: () => d });
  },
}));

import { resolveAllowAnonymousJoin } from './anonymousJoinStamp';

const perm = (buildings: string[]) =>
  ({
    featureId: 'anonymous-join',
    enabled: true,
    buildings,
  }) as unknown as GlobalFeaturePermission;

const authWith = (buildings: string[], selected: string[]) => () => ({
  canAccessFeature: () => true,
  globalPermissions: [perm(buildings)],
  selectedBuildings: selected,
});

describe('resolveAllowAnonymousJoin', () => {
  beforeEach(() => {
    for (const k of Object.keys(rosterDocs)) delete rosterDocs[k];
    rosterDocs['users/t/rosters/hs'] = { bellPeriod: { buildingId: 'high' } };
    rosterDocs['users/t/rosters/ms'] = {
      bellPeriod: { buildingId: 'middle' },
    };
    rosterDocs['users/t/rosters/none'] = {};
  });

  it('stamps from each class’s building, not the selected buildings', async () => {
    await expect(
      resolveAllowAnonymousJoin(authWith(['middle'], ['middle']), 't', ['hs'])
    ).resolves.toBe(false);
    await expect(
      resolveAllowAnonymousJoin(authWith(['middle'], ['high']), 't', ['ms'])
    ).resolves.toBe(true);
  });

  it('falls back to the selected buildings for a class with no building or an unreadable roster', async () => {
    rosterDocs['users/t/rosters/bad'] = new Error('denied');
    await expect(
      resolveAllowAnonymousJoin(authWith(['high'], ['high']), 't', [
        'none',
        'bad',
      ])
    ).resolves.toBe(true);
    await expect(
      resolveAllowAnonymousJoin(authWith(['high'], ['middle']), 't', ['none'])
    ).resolves.toBe(false);
  });

  it('stays closed when the teacher lacks the feature', async () => {
    await expect(
      resolveAllowAnonymousJoin(
        () => ({ ...authWith([], [])(), canAccessFeature: () => false }),
        't',
        ['ms']
      )
    ).resolves.toBe(false);
  });

  it('keeps a provider-less caller open', async () => {
    await expect(
      resolveAllowAnonymousJoin(() => undefined, 't', ['hs'])
    ).resolves.toBe(true);
  });
});
