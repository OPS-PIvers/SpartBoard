import { describe, it, expect, vi, beforeEach } from 'vitest';
import { syncOrgIdClaim, tokenOrgId } from './orgIdClaim';

const memberDocs: Record<string, { status?: string; uid?: string }> = {};

function fakeDb() {
  const members = (path: string) => ({
    doc: (id: string) => ({
      get: () => {
        const d = memberDocs[`${path}/${id}`];
        return Promise.resolve({
          exists: !!d,
          get: (f: string) => (d as Record<string, unknown> | undefined)?.[f],
        });
      },
    }),
    where: (_f: string, _op: string, uid: string) => ({
      get: () =>
        Promise.resolve({
          empty: false,
          docs: Object.entries(memberDocs)
            .filter(([k, v]) => k.startsWith(path) && v.uid === uid)
            .map(([, v]) => ({
              get: (f: string) => (v as Record<string, unknown>)[f],
            })),
        }),
    }),
  });
  return {
    collection: vi.fn(members),
    doc: vi.fn((p: string) => ({
      get: () =>
        Promise.resolve({
          exists: !!memberDocs[p],
          get: (f: string) =>
            (memberDocs[p] as Record<string, unknown> | undefined)?.[f],
        }),
    })),
  } as never;
}

function fakeAuth(
  claims: Record<string, unknown> | undefined,
  email = 'a@second.example'
) {
  const state = { claims };
  const auth = {
    state,
    getUser: vi.fn((uid: string) =>
      Promise.resolve({ uid, email, customClaims: state.claims })
    ),
    getUserByEmail: vi.fn(() =>
      Promise.resolve({ uid: 'uid-1', email, customClaims: state.claims })
    ),
    setCustomUserClaims: vi.fn((_uid: string, c: Record<string, unknown>) => {
      state.claims = c;
      return Promise.resolve();
    }),
    revokeRefreshTokens: vi.fn(() => Promise.resolve()),
  };
  return auth as typeof auth & Parameters<typeof syncOrgIdClaim>[0];
}

beforeEach(() => {
  for (const k of Object.keys(memberDocs)) delete memberDocs[k];
});

describe('tokenOrgId', () => {
  it('reads only a non-empty string claim', () => {
    expect(tokenOrgId({ orgId: 'orono' })).toBe('orono');
    expect(tokenOrgId({ orgId: '' })).toBeNull();
    expect(tokenOrgId({ orgId: 7 })).toBeNull();
    expect(tokenOrgId({})).toBeNull();
  });
});

describe('syncOrgIdClaim', () => {
  it('does nothing when the token already carries the district', async () => {
    const auth = fakeAuth({ orgId: 'orono' });
    const wrote = await syncOrgIdClaim(
      auth,
      fakeDb(),
      'uid-1',
      { orgId: 'orono' },
      'orono'
    );
    expect(wrote).toBe(false);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('stamps orono and keeps every other claim', async () => {
    const auth = fakeAuth({ other: 1 });
    const wrote = await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono');
    expect(wrote).toBe(true);
    expect(auth.setCustomUserClaims).toHaveBeenCalledWith('uid-1', {
      other: 1,
      orgId: 'orono',
    });
  });

  it('stamps a second district', async () => {
    const auth = fakeAuth(undefined);
    await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'district2');
    expect(auth.state.claims).toEqual({ orgId: 'district2' });
  });

  it('moves a stale district to the resolved one', async () => {
    const auth = fakeAuth({ orgId: 'old', keep: 1 });
    await syncOrgIdClaim(
      auth,
      fakeDb(),
      'uid-1',
      { orgId: 'old' },
      'district2'
    );
    expect(auth.state.claims).toEqual({ orgId: 'district2', keep: 1 });
  });

  it('leaves a deactivated account alone so a reactivation is never undone', async () => {
    const auth = fakeAuth({ deactivated: true });
    expect(await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono')).toBe(
      false
    );
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('removes the claim when the domain no longer resolves', async () => {
    const auth = fakeAuth({ orgId: 'district2', other: 1 });
    await syncOrgIdClaim(auth, fakeDb(), 'uid-1', { orgId: 'district2' }, null);
    expect(auth.state.claims).toEqual({ other: 1 });
  });

  it('skips the write when the stored claim is already right (stale token)', async () => {
    const auth = fakeAuth({ orgId: 'orono' });
    expect(await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono')).toBe(
      false
    );
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('never touches a student token', async () => {
    const auth = fakeAuth(undefined);
    expect(
      await syncOrgIdClaim(
        auth,
        fakeDb(),
        'uid-1',
        { studentRole: true, orgId: 'orono' },
        null
      )
    ).toBe(false);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('puts back a deactivation that raced the write', async () => {
    memberDocs['organizations/orono/members/a@orono.k12.mn.us'] = {
      status: 'inactive',
    };
    const auth = fakeAuth(undefined, 'a@orono.k12.mn.us');
    await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono');
    expect(auth.state.claims).toEqual({ orgId: 'orono', deactivated: true });
    // The deactivation trigger ends sessions; this path only restores the claim.
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('does not deactivate a removed member (no live revoked doc)', async () => {
    memberDocs['organizations/orono/removedMembers/a@orono.k12.mn.us'] = {};
    const auth = fakeAuth(undefined, 'a@orono.k12.mn.us');
    await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono');
    expect(auth.state.claims).toEqual({ orgId: 'orono' });
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('never deactivates a live address over an old uid-linked revoked doc', async () => {
    memberDocs['organizations/orono/members/old@orono.k12.mn.us'] = {
      status: 'inactive',
      uid: 'uid-1',
    };
    const auth = fakeAuth(undefined, 'new@orono.k12.mn.us');
    await syncOrgIdClaim(auth, fakeDb(), 'uid-1', {}, 'orono');
    expect(auth.state.claims).toEqual({ orgId: 'orono' });
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });
});
