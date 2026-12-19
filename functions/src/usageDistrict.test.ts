import { beforeEach, describe, expect, it, vi } from 'vitest';

const getUser = vi.fn();
vi.mock('./firebaseAdmin', () => ({ auth: () => ({ getUser }) }));

import { uidUsageDistrict, usageDistrict } from './usageDistrict';

describe('usageDistrict', () => {
  it('stamps only a district outside Orono', () => {
    expect(usageDistrict({ orgId: 'lakeview' })).toEqual({ orgId: 'lakeview' });
    expect(usageDistrict({ orgId: 'orono' })).toEqual({});
    expect(usageDistrict({})).toEqual({});
    expect(usageDistrict({ orgId: '' })).toEqual({});
    expect(usageDistrict({ orgId: 7 })).toEqual({});
  });
});

describe('uidUsageDistrict', () => {
  beforeEach(() => {
    getUser.mockReset();
  });
  it("reads the account's claim", async () => {
    getUser.mockResolvedValue({ customClaims: { orgId: 'lakeview' } });
    expect(await uidUsageDistrict('u-lake', 1)).toEqual({ orgId: 'lakeview' });
  });
  it('leaves Orono and claimless accounts unstamped', async () => {
    getUser.mockResolvedValue({ customClaims: { orgId: 'orono' } });
    expect(await uidUsageDistrict('u-orono', 1)).toEqual({});
    getUser.mockResolvedValue({});
    expect(await uidUsageDistrict('u-none', 1)).toEqual({});
  });
  it('stamps nothing when the lookup fails', async () => {
    getUser.mockImplementation(() => Promise.reject(new Error('down')));
    expect(await uidUsageDistrict('u-err', 1)).toEqual({});
  });
});
