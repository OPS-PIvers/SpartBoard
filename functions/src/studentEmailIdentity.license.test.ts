import { describe, it, expect, vi, beforeEach } from 'vitest';
import type * as admin from './firebaseAdmin';

const axiosGet = vi.fn();
vi.mock('axios', () => ({
  default: {
    get: (...args: unknown[]): unknown => axiosGet(...args),
    isAxiosError: () => false,
  },
}));
vi.mock('./classlinkShared', async (orig) => ({
  ...(await orig<typeof import('./classlinkShared')>()),
  resolveOrgIdForDomain: () => Promise.resolve('lakeview'),
}));

import {
  StudentLookupError,
  resolveStudentByEmail,
} from './studentEmailIdentity';
import { resetAllowlistCacheForTest } from './signInLicense';

const SECRETS = {
  hmacSecret: 'hmac',
  classlinkClientId: 'id',
  classlinkClientSecret: 'secret',
  tenantUrl: 'https://tenant.example',
};

/** Firestore stub: the switch doc, the org doc's status and an empty mock-class query. */
function fakeDb(switchOn: boolean, orgStatus: string | undefined) {
  const docs: Record<string, Record<string, unknown> | undefined> = {
    'admin_settings/sign_in_allowlist': switchOn
      ? { enabled: true }
      : undefined,
    'organizations/lakeview': orgStatus ? { status: orgStatus } : {},
  };
  return {
    doc: (path: string) => ({
      get: () =>
        Promise.resolve({
          exists: docs[path] !== undefined,
          data: () => docs[path],
          get: (k: string) => docs[path]?.[k],
        }),
    }),
    collection: () => ({
      where: () => ({
        limit: () => ({
          get: () => Promise.resolve({ empty: true, docs: [] }),
        }),
      }),
    }),
  } as unknown as admin.firestore.Firestore;
}

const resolve = (db: admin.firestore.Firestore) =>
  resolveStudentByEmail(db, { email: 'kid@lakeview.example' }, SECRETS, 't');

describe('resolveStudentByEmail license gate', () => {
  beforeEach(() => {
    resetAllowlistCacheForTest();
    axiosGet.mockReset();
    axiosGet.mockResolvedValue({ data: { users: [] } });
  });

  it('refuses an unlicensed district while the switch is on, before ClassLink', async () => {
    await expect(resolve(fakeDb(true, 'pending'))).rejects.toMatchObject({
      reason: 'unlicensed',
    });
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('lets a licensed district through to the roster lookup', async () => {
    const err = await resolve(fakeDb(true, 'active')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudentLookupError);
    expect((err as StudentLookupError).reason).toBe('not-in-roster');
  });

  it('changes nothing while the switch is off', async () => {
    const err = await resolve(fakeDb(false, 'pending')).catch(
      (e: unknown) => e
    );
    expect((err as StudentLookupError).reason).toBe('not-in-roster');
  });
});
