import { beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted((): { currentUser: unknown } => ({
  currentUser: null,
}));
vi.mock('@/config/firebase', () => ({ auth: authMock }));

import {
  ownDistrictStamp,
  sessionDistrictStamp,
} from '@/utils/sessionDistrict';

const userWith = (claims: Record<string, unknown>) => ({
  getIdTokenResult: () => Promise.resolve({ claims }),
});

describe('sessionDistrictStamp', () => {
  beforeEach(() => {
    authMock.currentUser = null;
  });

  it("leaves Orono's sessions unstamped", async () => {
    authMock.currentUser = userWith({ orgId: 'orono' });
    expect(await sessionDistrictStamp()).toEqual({});
    authMock.currentUser = userWith({});
    expect(await sessionDistrictStamp()).toEqual({});
    authMock.currentUser = null;
    expect(await sessionDistrictStamp()).toEqual({});
  });

  it("stamps another district's id", async () => {
    authMock.currentUser = userWith({ orgId: 'lakeview' });
    expect(await sessionDistrictStamp()).toEqual({ orgId: 'lakeview' });
  });

  it('stamps nothing when the token cannot be read', async () => {
    authMock.currentUser = {
      getIdTokenResult: () => Promise.reject(new Error('offline')),
    };
    expect(await sessionDistrictStamp()).toEqual({});
  });
});

describe('ownDistrictStamp', () => {
  it('names Orono when the token names no other district', async () => {
    authMock.currentUser = userWith({});
    expect(await ownDistrictStamp()).toEqual({ orgId: 'orono' });
    authMock.currentUser = userWith({ orgId: 'lakeview' });
    expect(await ownDistrictStamp()).toEqual({ orgId: 'lakeview' });
  });

  it('leaves the stamp off when the token cannot be read', async () => {
    authMock.currentUser = {
      getIdTokenResult: () => Promise.reject(new Error('offline')),
    };
    expect(await ownDistrictStamp()).toEqual({});
  });
});
