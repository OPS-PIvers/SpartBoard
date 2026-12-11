/* eslint-disable @typescript-eslint/require-await -- fakes mirror async Admin SDK methods */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SIGN_IN_ALLOWLIST_SETTINGS_DOC,
  UNLICENSED_CLAIM,
  applyUnlicensedClaim,
  enforceSignInLicense,
  hasUnlicensedClaim,
  isAllowlistEnforced,
  isLicensedOrgStatus,
  isSignInLicensed,
  readAllowlistEnforced,
  resetAllowlistCacheForTest,
} from './signInLicense';

describe('isSignInLicensed', () => {
  const base = { orgStatus: 'archived', isLiveAdmin: false };

  it('refuses nothing while the switch is off', () => {
    expect(isSignInLicensed({ ...base, enforced: false, orgId: null })).toBe(
      true
    );
    expect(
      isSignInLicensed({ ...base, enforced: false, orgId: 'district2' })
    ).toBe(true);
  });

  it('always lets Orono in, whatever its org status', () => {
    for (const orgStatus of ['active', 'archived', undefined, 'x']) {
      expect(
        isSignInLicensed({
          enforced: true,
          orgId: 'orono',
          orgStatus,
          isLiveAdmin: false,
        })
      ).toBe(true);
    }
  });

  it('lets a site admin in from any domain', () => {
    expect(
      isSignInLicensed({
        enforced: true,
        orgId: null,
        orgStatus: undefined,
        isLiveAdmin: true,
      })
    ).toBe(true);
  });

  it('lets in an active or trial district', () => {
    for (const orgStatus of ['active', 'trial']) {
      expect(
        isSignInLicensed({
          enforced: true,
          orgId: 'district2',
          orgStatus,
          isLiveAdmin: false,
        })
      ).toBe(true);
    }
  });

  it('refuses an archived, unknown or missing status and an unregistered domain', () => {
    for (const orgStatus of ['archived', undefined, null, 'ACTIVE', 1]) {
      expect(
        isSignInLicensed({
          enforced: true,
          orgId: 'district2',
          orgStatus,
          isLiveAdmin: false,
        })
      ).toBe(false);
    }
    expect(isSignInLicensed({ ...base, enforced: true, orgId: null })).toBe(
      false
    );
  });
});

describe('switch parsing', () => {
  it('enforces only on enabled === true', () => {
    expect(isAllowlistEnforced({ enabled: true })).toBe(true);
    for (const v of [null, undefined, {}, { enabled: 'true' }, { enabled: 1 }])
      expect(isAllowlistEnforced(v)).toBe(false);
  });

  it('licensed statuses are active and trial only', () => {
    expect(isLicensedOrgStatus('active')).toBe(true);
    expect(isLicensedOrgStatus('trial')).toBe(true);
    expect(isLicensedOrgStatus('archived')).toBe(false);
  });
});

describe('readAllowlistEnforced', () => {
  beforeEach(() => resetAllowlistCacheForTest());

  const dbWith = (get: () => Promise<unknown>) => {
    const docFn = vi.fn(() => ({ get }));
    return { db: { doc: docFn } as never, docFn };
  };

  it('reads the switch doc and caches it for a minute', async () => {
    const { db, docFn } = dbWith(async () => ({
      exists: true,
      data: () => ({ enabled: true }),
    }));
    expect(await readAllowlistEnforced(db, 1000)).toBe(true);
    expect(await readAllowlistEnforced(db, 30_000)).toBe(true);
    expect(docFn).toHaveBeenCalledTimes(1);
    expect(docFn).toHaveBeenCalledWith(SIGN_IN_ALLOWLIST_SETTINGS_DOC);
    await readAllowlistEnforced(db, 62_000);
    expect(docFn).toHaveBeenCalledTimes(2);
  });

  it('a missing doc does not enforce', async () => {
    const { db } = dbWith(async () => ({ exists: false, data: () => null }));
    expect(await readAllowlistEnforced(db, 0)).toBe(false);
  });

  it('a read failure does not enforce', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = dbWith(async () => {
      throw new Error('unavailable');
    });
    expect(await readAllowlistEnforced(db, 0)).toBe(false);
    err.mockRestore();
  });
});

describe('applyUnlicensedClaim', () => {
  const fakeAuth = (customClaims?: Record<string, unknown>) => ({
    getUser: vi.fn(async () => ({
      uid: 'u1',
      email: 't@district2.example.org',
      customClaims,
    })),
    setCustomUserClaims: vi.fn(async () => {}),
  });
  const memberDb = (status?: string) =>
    ({
      doc: () => ({
        get: async () => ({
          exists: !!status,
          get: () => status,
        }),
      }),
    }) as never;

  it('set keeps every other claim', async () => {
    const auth = fakeAuth({ orgId: 'district2', studentRole: false });
    expect(
      await applyUnlicensedClaim(auth as never, memberDb(), 'u1', 'set')
    ).toBe(true);
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      orgId: 'district2',
      studentRole: false,
      [UNLICENSED_CLAIM]: true,
    });
  });

  it('set on an already refused account writes nothing', async () => {
    const auth = fakeAuth({ [UNLICENSED_CLAIM]: true });
    expect(
      await applyUnlicensedClaim(auth as never, memberDb(), 'u1', 'set')
    ).toBe(false);
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('clear removes only the unlicensed claim', async () => {
    const auth = fakeAuth({ [UNLICENSED_CLAIM]: true, orgId: 'd2' });
    expect(
      await applyUnlicensedClaim(auth as never, memberDb(), 'u1', 'clear')
    ).toBe(true);
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      orgId: 'd2',
    });
  });

  it('clear on an account without the claim writes nothing', async () => {
    const auth = fakeAuth(undefined);
    expect(
      await applyUnlicensedClaim(auth as never, memberDb(), 'u1', 'clear')
    ).toBe(false);
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('a deactivated account is left alone', async () => {
    for (const change of ['set', 'clear'] as const) {
      const auth = fakeAuth({ deactivated: true, [UNLICENSED_CLAIM]: true });
      expect(
        await applyUnlicensedClaim(auth as never, memberDb(), 'u1', change)
      ).toBe(false);
      expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
    }
  });

  it('puts back a deactivation that landed mid-write', async () => {
    const auth = fakeAuth({ [UNLICENSED_CLAIM]: true });
    await applyUnlicensedClaim(
      auth as never,
      memberDb('inactive'),
      'u1',
      'clear'
    );
    expect(auth.setCustomUserClaims).toHaveBeenLastCalledWith('u1', {
      [UNLICENSED_CLAIM]: true,
      deactivated: true,
    });
  });

  it('hasUnlicensedClaim reads only a true claim', () => {
    expect(hasUnlicensedClaim({ unlicensed: true })).toBe(true);
    expect(hasUnlicensedClaim({ unlicensed: 'true' })).toBe(false);
    expect(hasUnlicensedClaim(null)).toBe(false);
  });
});

describe('enforceSignInLicense', () => {
  beforeEach(() => resetAllowlistCacheForTest());

  const fakeDb = (docs: Record<string, Record<string, unknown>>) => {
    const reads: string[] = [];
    const snap = (path: string) => {
      reads.push(path);
      const data = docs[path];
      return {
        exists: !!data,
        data: () => data,
        get: (f: string) => data?.[f],
      };
    };
    const db = {
      doc: (path: string) => ({ get: async () => snap(path) }),
      collection: (c: string) => ({
        doc: (id: string) => ({ get: async () => snap(`${c}/${id}`) }),
      }),
    };
    return { db: db as never, reads };
  };
  const fakeAuth = (customClaims?: Record<string, unknown>) => ({
    getUser: vi.fn(async () => ({ uid: 'u1', customClaims })),
    setCustomUserClaims: vi.fn(async () => {}),
  });
  const ON = { [SIGN_IN_ALLOWLIST_SETTINGS_DOC]: { enabled: true } };
  const tok = (email: string, extra: Record<string, unknown> = {}) => ({
    email,
    email_verified: true,
    ...extra,
  });

  it('an Orono caller costs no reads and changes nothing, even with the switch on', async () => {
    const { db, reads } = fakeDb(ON);
    const auth = fakeAuth();
    const r = await enforceSignInLicense(
      db,
      auth as never,
      'u1',
      tok('t@orono.k12.mn.us'),
      'orono'
    );
    expect(r).toEqual({ refused: false, claimCleared: false });
    expect(reads).toEqual([]);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('with the switch off nobody is refused', async () => {
    const { db } = fakeDb({});
    const auth = fakeAuth();
    const r = await enforceSignInLicense(
      db,
      auth as never,
      'u1',
      tok('someone@gmail.com'),
      null
    );
    expect(r.refused).toBe(false);
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('refuses an unregistered domain once enforced and stamps the claim', async () => {
    const { db } = fakeDb(ON);
    const auth = fakeAuth();
    const r = await enforceSignInLicense(
      db,
      auth as never,
      'u1',
      tok('someone@gmail.com'),
      null
    );
    expect(r).toEqual({ refused: true, claimCleared: false });
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      [UNLICENSED_CLAIM]: true,
    });
  });

  it('refuses an archived district and admits an active one', async () => {
    const archived = fakeDb({
      ...ON,
      'organizations/district2': { status: 'archived' },
    });
    expect(
      (
        await enforceSignInLicense(
          archived.db,
          fakeAuth() as never,
          'u1',
          tok('t@district2.example.org'),
          'district2'
        )
      ).refused
    ).toBe(true);
    const active = fakeDb({
      ...ON,
      'organizations/district2': { status: 'active' },
    });
    const auth = fakeAuth();
    expect(
      (
        await enforceSignInLicense(
          active.db,
          auth as never,
          'u1',
          tok('t@district2.example.org'),
          'district2'
        )
      ).refused
    ).toBe(false);
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('a site admin from an unregistered domain is let in', async () => {
    const { db } = fakeDb({ ...ON, 'admins/boss@gmail.com': { x: 1 } });
    const r = await enforceSignInLicense(
      db,
      fakeAuth() as never,
      'u1',
      tok('Boss@gmail.com'),
      null
    );
    expect(r.refused).toBe(false);
  });

  it('lifts the claim once the district is licensed', async () => {
    const { db } = fakeDb({
      ...ON,
      'organizations/district2': { status: 'active' },
    });
    const auth = fakeAuth({ [UNLICENSED_CLAIM]: true, orgId: 'district2' });
    const r = await enforceSignInLicense(
      db,
      auth as never,
      'u1',
      tok('t@district2.example.org', { [UNLICENSED_CLAIM]: true }),
      'district2'
    );
    expect(r).toEqual({ refused: false, claimCleared: true });
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      orgId: 'district2',
    });
  });

  it('lifts a stale claim from an Orono account', async () => {
    const { db } = fakeDb(ON);
    const auth = fakeAuth({ [UNLICENSED_CLAIM]: true });
    const r = await enforceSignInLicense(
      db,
      auth as never,
      'u1',
      tok('t@orono.k12.mn.us', { [UNLICENSED_CLAIM]: true }),
      'orono'
    );
    expect(r).toEqual({ refused: false, claimCleared: true });
  });

  it('never touches a caller without a verified email', async () => {
    const { db, reads } = fakeDb(ON);
    const auth = fakeAuth();
    for (const t of [{}, { email: 'x@gmail.com', email_verified: false }]) {
      const r = await enforceSignInLicense(db, auth as never, 'u1', t, null);
      expect(r.refused).toBe(false);
    }
    expect(reads).toEqual([]);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});

describe('enforceSignInLicense edge callers', () => {
  beforeEach(() => resetAllowlistCacheForTest());
  const db = (docs: Record<string, Record<string, unknown>>) =>
    ({
      doc: (path: string) => ({
        get: async () => ({
          exists: !!docs[path],
          data: () => docs[path],
          get: (f: string) => docs[path]?.[f],
        }),
      }),
      collection: (c: string) => ({
        doc: (id: string) => ({
          get: async () => ({
            exists: !!docs[`${c}/${id}`],
            get: (f: string) => docs[`${c}/${id}`]?.[f],
          }),
        }),
      }),
    }) as never;
  const auth = () => ({
    getUser: vi.fn(async () => ({ uid: 'u1', customClaims: {} })),
    setCustomUserClaims: vi.fn(async () => {}),
  });
  const ON = { [SIGN_IN_ALLOWLIST_SETTINGS_DOC]: { enabled: true } };

  it('an Orono member on an outside address keeps signing in', async () => {
    const a = auth();
    const r = await enforceSignInLicense(
      db({
        ...ON,
        'organizations/orono/members/sub@gmail.com': {
          status: 'active',
          roleId: 'teacher',
        },
      }),
      a as never,
      'u1',
      { email: 'sub@gmail.com', email_verified: true },
      null
    );
    expect(r.refused).toBe(false);
    expect(a.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('an inactive Orono member on an outside address is refused', async () => {
    const r = await enforceSignInLicense(
      db({
        ...ON,
        'organizations/orono/members/gone@gmail.com': {
          status: 'inactive',
          roleId: 'teacher',
        },
      }),
      auth() as never,
      'u1',
      { email: 'gone@gmail.com', email_verified: true },
      null
    );
    expect(r.refused).toBe(true);
  });

  it('student and PIN tokens are skipped', async () => {
    for (const extra of [{ studentRole: true }, { pinLogin: true }]) {
      const a = auth();
      const r = await enforceSignInLicense(
        db(ON),
        a as never,
        'u1',
        { email: 's@gmail.com', email_verified: true, ...extra },
        null
      );
      expect(r.refused).toBe(false);
      expect(a.getUser).not.toHaveBeenCalled();
    }
  });
});
