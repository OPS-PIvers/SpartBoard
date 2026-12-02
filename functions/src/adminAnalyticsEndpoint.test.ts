// Unit tests for the `adminAnalytics` onRequest handler — specifically the
// caller-identity gate. The heavy compute path is exercised via
// `readAnalyticsSnapshot`, which we stub out entirely here.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('firebase-functions/v2/https', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase-functions/v2/https')>()),
  onRequest: (_opts: unknown, handler: unknown) => handler,
}));

vi.mock('./functionsInit', () => ({}));

vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: ['http://localhost'] }));

interface DecodedToken {
  uid?: string;
  email?: string;
  email_verified?: boolean;
  viewAs?: Record<string, unknown>;
}
interface DocSnap {
  exists: boolean;
  data?: () => unknown;
  get?: (field: string) => unknown;
}

const verifyIdTokenMock = vi.fn<(idToken: string) => Promise<DecodedToken>>();
const adminDocGetMock = vi.fn<(id: string) => Promise<DocSnap>>();
const memberDocGetMock = vi.fn<(path: string) => Promise<DocSnap>>();

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(() => ({
    verifyIdToken: (idToken: string) => verifyIdTokenMock(idToken),
  })),
  firestore: vi.fn(() => ({
    collection: (name: string) => {
      if (name !== 'admins') throw new Error(`Unexpected collection: ${name}`);
      return { doc: (id: string) => ({ get: () => adminDocGetMock(id) }) };
    },
    doc: (path: string) => ({ get: () => memberDocGetMock(path) }),
  })),
}));

const readAnalyticsSnapshotMock = vi.fn<(orgId: string) => Promise<unknown>>();
vi.mock('./adminAnalyticsSnapshot', () => ({
  readAnalyticsSnapshot: (orgId: string) => readAnalyticsSnapshotMock(orgId),
}));

import { adminAnalytics } from './adminAnalyticsEndpoint';

type Req = { headers: { authorization?: string }; body?: unknown };
type Handler = (req: Req, res: FakeRes) => Promise<void>;
const handler = adminAnalytics as unknown as Handler;

interface FakeRes {
  setHeader: (key: string, value: string) => void;
  status: (code: number) => { json: (body: unknown) => void };
  json: (body: unknown) => void;
}

function makeRes(): {
  out: { statusCode: number; body: unknown };
  res: FakeRes;
} {
  const out = { statusCode: 200, body: undefined as unknown };
  const res: FakeRes = {
    setHeader: () => {},
    status: (code: number) => {
      out.statusCode = code;
      return { json: (body: unknown) => (out.body = body) };
    },
    json: (body: unknown) => (out.body = body),
  };
  return { out, res };
}

beforeEach(() => {
  verifyIdTokenMock.mockReset();
  adminDocGetMock.mockReset();
  memberDocGetMock.mockReset();
  readAnalyticsSnapshotMock.mockReset();
  adminDocGetMock.mockResolvedValue({ exists: false });
  memberDocGetMock.mockResolvedValue({ exists: false });
  readAnalyticsSnapshotMock.mockResolvedValue(null);
});

// SECURITY: an email/password Firebase Auth account can self-report ANY
// email at sign-up — `verifyIdToken` proves the token itself is genuine, but
// the embedded `email` claim is only proven to belong to the caller once
// `email_verified` is true. Authorizing off the bare claim lets an attacker
// impersonate a real admin's address without ever owning that inbox. Same
// rail as migratePlcs.ts / organizationUserActivity.ts / isAdmin().
describe('adminAnalytics — caller identity verification', () => {
  it('SECURITY: rejects a self-reported admin email that is not verified', async () => {
    verifyIdTokenMock.mockResolvedValue({
      email: 'admin@school.org',
      email_verified: false,
    });
    adminDocGetMock.mockResolvedValue({ exists: true }); // real admin address

    const { res, out: state } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );

    expect(state.statusCode).toBe(401);
    // Must never reach the authz reads or the privileged data.
    expect(adminDocGetMock).not.toHaveBeenCalled();
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });

  it('rejects a token with no email_verified claim at all', async () => {
    verifyIdTokenMock.mockResolvedValue({ email: 'admin@school.org' });
    adminDocGetMock.mockResolvedValue({ exists: true });

    const { res, out: state } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );

    expect(state.statusCode).toBe(401);
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });

  it('allows a verified admin through to the snapshot read', async () => {
    verifyIdTokenMock.mockResolvedValue({
      email: 'admin@school.org',
      email_verified: true,
    });
    adminDocGetMock.mockResolvedValue({ exists: true, get: () => undefined });
    readAnalyticsSnapshotMock.mockResolvedValue(null);

    const { res, out: state } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );

    expect(readAnalyticsSnapshotMock).toHaveBeenCalledWith('org-1');
    // No snapshot yet → 503, not 401 — the identity gate passed.
    expect(state.statusCode).toBe(503);
  });

  // SECURITY: organizationMembersSync mirrors building_admin (not just
  // super_admin/domain_admin) into the same /admins/{email} collection that
  // this endpoint treats as "may view any org". A building_admin of an
  // unrelated org must not read another org's private analytics snapshot.
  it('SECURITY: rejects a building_admin of an unrelated org mirrored into /admins', async () => {
    verifyIdTokenMock.mockResolvedValue({
      email: 'building@other-org.org',
      email_verified: true,
    });
    adminDocGetMock.mockResolvedValue({
      exists: true,
      data: () => ({ roleId: 'building_admin' }),
      get: (f: string) =>
        (({ roleId: 'building_admin' }) as Record<string, unknown>)[f],
    });
    memberDocGetMock.mockResolvedValue({ exists: false });

    const { res, out: state } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );

    expect(state.statusCode).toBe(403);
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });

  it('SECURITY: rejects a domain_admin mirrored from another org', async () => {
    verifyIdTokenMock.mockResolvedValue({
      email: 'domain@other-org.org',
      email_verified: true,
    });
    adminDocGetMock.mockResolvedValue({
      exists: true,
      data: () => ({ roleId: 'domain_admin', orgId: 'other-org' }),
      get: (f: string) =>
        (
          ({ roleId: 'domain_admin', orgId: 'other-org' }) as Record<
            string,
            unknown
          >
        )[f],
    });
    memberDocGetMock.mockResolvedValue({ exists: false });

    const { res, out: state } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );

    expect(state.statusCode).toBe(403);
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });
});

describe('adminAnalytics — View as tokens', () => {
  const viewAsToken = (exp: number) => ({
    uid: 'target-uid',
    email: 'admin@school.org',
    email_verified: true,
    viewAs: { by: 'former@school.org', sid: 'sess-1', ro: true, exp },
  });
  const call = async () => {
    const { res, out } = makeRes();
    await handler(
      {
        headers: { authorization: 'Bearer faketoken' },
        body: { orgId: 'org-1' },
      },
      res
    );
    return out;
  };

  it('refuses a View as token past its expiry', async () => {
    verifyIdTokenMock.mockResolvedValue(viewAsToken(Date.now() - 1000));
    adminDocGetMock.mockResolvedValue({ exists: true });
    const out = await call();
    expect(out.statusCode).toBe(403);
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });

  it('refuses an unexpired View as token whose session has ended', async () => {
    verifyIdTokenMock.mockResolvedValue(viewAsToken(Date.now() + 60_000));
    adminDocGetMock.mockResolvedValue({ exists: true });
    const out = await call();
    expect(out.statusCode).toBe(403);
    expect(readAnalyticsSnapshotMock).not.toHaveBeenCalled();
  });
});
