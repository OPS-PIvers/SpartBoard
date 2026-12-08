import { describe, it, expect } from 'vitest';
import {
  canShowJoinCode,
  classBuildingIds,
  isAnonymousJoinBlocked,
} from './anonymousJoin';

describe('isAnonymousJoinBlocked', () => {
  it('blocks only a session stamped false', () => {
    expect(isAnonymousJoinBlocked({ allowAnonymousJoin: false })).toBe(true);
    expect(isAnonymousJoinBlocked({ allowAnonymousJoin: true })).toBe(false);
    expect(isAnonymousJoinBlocked({})).toBe(false);
    expect(isAnonymousJoinBlocked(null)).toBe(false);
  });

  it('leaves view-only shares open', () => {
    expect(
      isAnonymousJoinBlocked({ allowAnonymousJoin: false, mode: 'view-only' })
    ).toBe(false);
  });
});

describe('canShowJoinCode', () => {
  const perm = (buildings?: string[]) => ({
    featureId: 'anonymous-join' as const,
    enabled: true,
    accessLevel: 'public' as const,
    betaUsers: [],
    buildings,
  });

  it('shows the code with no provider or no limit', () => {
    expect(canShowJoinCode(undefined)).toBe(true);
    expect(
      canShowJoinCode({ canAccessFeature: () => true, globalPermissions: [] })
    ).toBe(true);
  });

  it('hides the code when the feature is denied', () => {
    expect(canShowJoinCode({ canAccessFeature: () => false })).toBe(false);
  });

  it('hides the code outside the allowed buildings even when access passes', () => {
    const auth = {
      canAccessFeature: () => true,
      globalPermissions: [perm(['schumann'])],
    };
    expect(canShowJoinCode({ ...auth, selectedBuildings: ['high'] })).toBe(
      false
    );
    expect(canShowJoinCode({ ...auth, selectedBuildings: ['schumann'] })).toBe(
      true
    );
  });

  it("follows each class's own building over the selected ones", () => {
    const auth = {
      canAccessFeature: () => true,
      globalPermissions: [perm(['schumann', 'intermediate'])],
      selectedBuildings: ['high', 'schumann'],
    };
    expect(canShowJoinCode(auth)).toBe(true);
    expect(canShowJoinCode(auth, ['high'])).toBe(false);
    expect(canShowJoinCode(auth, ['high', 'schumann'])).toBe(true);
    // A class with no bell building falls back to the selected buildings.
    expect(canShowJoinCode(auth, [null])).toBe(true);
    expect(
      canShowJoinCode({ ...auth, selectedBuildings: ['high'] }, [null])
    ).toBe(false);
  });
});

describe('classBuildingIds', () => {
  it('reads each targeted roster once, null without a bell building', () => {
    const rosters = [
      { id: 'r1', bellPeriod: { periodId: '1', buildingId: 'high' } },
      { id: 'r2' },
    ];
    expect(
      classBuildingIds(
        { periodAccess: { k1: { rosterId: 'r1' } }, rosterIds: ['r1', 'r2'] },
        rosters
      )
    ).toEqual(['high', null]);
    expect(classBuildingIds({}, rosters)).toEqual([]);
  });
});
