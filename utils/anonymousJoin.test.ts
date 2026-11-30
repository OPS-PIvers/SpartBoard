import { describe, it, expect } from 'vitest';
import { canShowJoinCode, isAnonymousJoinBlocked } from './anonymousJoin';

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
});
