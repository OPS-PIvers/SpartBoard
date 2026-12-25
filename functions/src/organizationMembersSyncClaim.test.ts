import { describe, it, expect, vi, beforeEach } from 'vitest';

const mirrorDelete = vi.hoisted(() => vi.fn());
const h = vi.hoisted(() => ({
  handler: undefined as undefined | ((e: unknown) => Promise<void>),
  options: undefined as undefined | Record<string, unknown>,
  current: undefined as undefined | Record<string, unknown>,
  linked: [] as Array<Record<string, unknown>>,
  getFails: false,
  failPath: undefined as undefined | string,
  adminDoc: undefined as undefined | Record<string, unknown>,
  auth: {
    getUser: vi.fn(),
    getUserByEmail: vi.fn(),
    setCustomUserClaims: vi.fn(),
    revokeRefreshTokens: vi.fn(),
  },
}));

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (opts: unknown, fn: (e: unknown) => Promise<void>) => {
    h.options = opts as Record<string, unknown>;
    h.handler = fn;
    return fn;
  },
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('./firebaseAdmin', () => ({
  apps: { length: 1 },
  initializeApp: vi.fn(),
  auth: () => h.auth,
  firestore: () => ({
    collection: (path: string) => ({
      where: () => ({
        get: () => {
          const docs = path.endsWith('/removedMembers')
            ? []
            : h.linked.map((d) => ({ get: (k: string) => d[k] }));
          return Promise.resolve({ empty: docs.length === 0, docs });
        },
      }),
    }),
    doc: (path: string) => ({
      get: () =>
        h.getFails || (h.failPath && path.startsWith(h.failPath))
          ? Promise.reject(new Error('unavailable'))
          : path.startsWith('admins/') && h.adminDoc
            ? Promise.resolve({ exists: true, data: () => h.adminDoc })
            : Promise.resolve({
                exists: h.current !== undefined,
                data: () => h.current,
                get: (k: string) => h.current?.[k],
              }),
      set: vi.fn(),
      update: vi.fn(),
      delete: mirrorDelete,
    }),
  }),
}));

import './organizationMembersSync';

const snap = (d?: Record<string, unknown>) => ({
  exists: d !== undefined,
  data: () => d,
});
const event = (
  before?: Record<string, unknown>,
  after?: Record<string, unknown>
) => ({
  params: { orgId: 'orono', emailLower: 'a@orono.k12.mn.us' },
  data: { before: snap(before), after: snap(after) },
});
const user = { uid: 'u1', customClaims: {} as Record<string, unknown> };

describe('organizationMembersSync deactivation claim wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user.customClaims = {};
    h.linked = [];
    h.getFails = false;
    h.failPath = undefined;
    h.adminDoc = undefined;
    mirrorDelete.mockReset();
    h.auth.getUser.mockResolvedValue(user);
    h.auth.getUserByEmail.mockResolvedValue(user);
    h.auth.setCustomUserClaims.mockResolvedValue(undefined);
    h.auth.revokeRefreshTokens.mockResolvedValue(undefined);
  });

  it('retries failed events', () => {
    expect(h.options).toMatchObject({ retry: true });
  });

  it('sets the claim on deactivation', async () => {
    h.current = { status: 'inactive', roleId: 'teacher', uid: 'u1' };
    await h.handler!(
      event(
        { status: 'active', roleId: 'teacher', uid: 'u1' },
        { status: 'inactive', roleId: 'teacher', uid: 'u1' }
      )
    );
    expect(h.auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {
      deactivated: true,
    });
  });

  it('rethrows an Auth failure so the event is retried', async () => {
    h.current = { status: 'inactive', roleId: 'teacher', uid: 'u1' };
    h.auth.setCustomUserClaims.mockRejectedValue(new Error('auth 503'));
    await expect(
      h.handler!(
        event(
          { status: 'active', roleId: 'teacher', uid: 'u1' },
          { status: 'inactive', roleId: 'teacher', uid: 'u1' }
        )
      )
    ).rejects.toThrow('auth 503');
  });

  it('keeps the claim when a deactivated member doc is deleted', async () => {
    h.current = undefined;
    user.customClaims = { deactivated: true };
    await h.handler!(event({ status: 'inactive', roleId: 'teacher' }));
    expect(h.auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('does not clear a uid still linked to another revoked member doc on create', async () => {
    h.current = { status: 'active', roleId: 'teacher', uid: 'u1' };
    h.linked = [{ status: 'inactive' }];
    user.customClaims = { deactivated: true };
    await h.handler!(
      event(undefined, { status: 'active', roleId: 'teacher', uid: 'u1' })
    );
    expect(h.auth.setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('rethrows a failed live member read so the mirror is retried', async () => {
    h.getFails = true;
    await expect(
      h.handler!(event({ status: 'active', roleId: 'domain_admin' }))
    ).rejects.toThrow('unavailable');
  });

  it('retries when the admin record cannot be read', async () => {
    h.failPath = 'admins/';
    h.current = { status: 'active', roleId: 'teacher' };
    await expect(
      h.handler!(event({ status: 'active', roleId: 'domain_admin' }))
    ).rejects.toThrow('unavailable');
  });

  it('retries when the admin record cannot be removed', async () => {
    h.current = { status: 'active', roleId: 'teacher' };
    h.adminDoc = { source: 'organizationMembersSync', orgId: 'orono' };
    mirrorDelete.mockRejectedValue(new Error('write 503'));
    await expect(
      h.handler!(event({ status: 'active', roleId: 'domain_admin' }))
    ).rejects.toThrow('write 503');
  });

  it('retries when the operator member cannot be read', async () => {
    h.failPath = 'organizations/orono/';
    h.current = { status: 'active', roleId: 'teacher' };
    h.adminDoc = { source: 'organizationMembersSync', orgId: 'other' };
    await expect(
      h.handler!({
        ...event({ status: 'active', roleId: 'domain_admin' }),
        params: { orgId: 'other', emailLower: 'a@other.org' },
      })
    ).rejects.toThrow('unavailable');
  });

  it('clears a stale claim when the doc is recreated live', async () => {
    h.current = { status: 'invited', roleId: 'teacher' };
    user.customClaims = { deactivated: true };
    await h.handler!(
      event(undefined, { status: 'invited', roleId: 'teacher' })
    );
    expect(h.auth.setCustomUserClaims).toHaveBeenCalledWith('u1', {});
  });

  it('swallows an unmappable address instead of retrying', async () => {
    h.current = { status: 'inactive', roleId: 'teacher' };
    h.auth.getUserByEmail.mockRejectedValue(
      Object.assign(new Error('bad'), { code: 'auth/invalid-email' })
    );
    await expect(
      h.handler!(event(undefined, { status: 'inactive', roleId: 'teacher' }))
    ).resolves.toBeUndefined();
  });

  it('does not re-run a stale admin mirror when the live doc is an active admin again', async () => {
    h.current = { status: 'active', roleId: 'domain_admin' };
    await h.handler!(
      event(
        { status: 'active', roleId: 'domain_admin' },
        { status: 'inactive', roleId: 'domain_admin' }
      )
    );
    expect(mirrorDelete).not.toHaveBeenCalled();
  });

  it('applies the doc state now, not the stale event, when reactivation was undone', async () => {
    h.current = { status: 'inactive', roleId: 'teacher', uid: 'u1' };
    user.customClaims = { deactivated: true };
    await h.handler!(
      event(
        { status: 'inactive', roleId: 'teacher', uid: 'u1' },
        { status: 'active', roleId: 'teacher', uid: 'u1' }
      )
    );
    expect(h.auth.setCustomUserClaims).not.toHaveBeenCalled();
  });
});
