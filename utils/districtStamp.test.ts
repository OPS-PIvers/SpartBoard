import { beforeEach, describe, expect, it, vi } from 'vitest';

const claims: { value: Record<string, unknown> | null } = { value: null };
vi.mock('@/config/firebase', () => ({
  auth: {
    get currentUser() {
      return claims.value === null
        ? null
        : { getIdTokenResult: () => Promise.resolve({ claims: claims.value }) };
    },
  },
}));

import { districtStamp } from './districtStamp';

describe('districtStamp', () => {
  beforeEach(() => {
    claims.value = null;
  });

  it('ZERO CHANGE: Orono and claimless tokens stamp nothing', async () => {
    claims.value = { orgId: 'orono' };
    await expect(districtStamp()).resolves.toEqual({});
    claims.value = {};
    await expect(districtStamp()).resolves.toEqual({});
    claims.value = null;
    await expect(districtStamp()).resolves.toEqual({});
  });

  it("stamps another district's orgId claim", async () => {
    claims.value = { orgId: 'district-b' };
    await expect(districtStamp()).resolves.toEqual({ orgId: 'district-b' });
  });
});
