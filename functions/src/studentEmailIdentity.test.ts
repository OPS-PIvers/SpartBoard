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
  resolveOrgIdForDomain: () => Promise.resolve('orono'),
}));

import {
  StudentLookupError,
  resolveStudentByEmail,
} from './studentEmailIdentity';

const SECRETS = {
  hmacSecret: 'hmac',
  classlinkClientId: 'id',
  classlinkClientSecret: 'secret',
  tenantUrl: 'https://tenant.example',
};

/** A Firestore stub with /admins docs and mock-class member emails. */
function fakeDb(admins: string[], mockMembers: string[]) {
  return {
    doc: (path: string) => ({
      get: () =>
        Promise.resolve({
          exists: admins.some((a) => path === `admins/${a}`),
        }),
    }),
    collection: () => ({
      where: (_f: string, _op: string, email: string) => ({
        limit: () => ({
          get: () => {
            const docs = mockMembers.includes(email) ? [{ id: 'mock-1' }] : [];
            return Promise.resolve({ empty: docs.length === 0, docs });
          },
        }),
      }),
    }),
  } as unknown as admin.firestore.Firestore;
}

const resolve = (db: admin.firestore.Firestore, email: string) =>
  resolveStudentByEmail(db, { email }, SECRETS, 'test');

describe('resolveStudentByEmail mock-class path', () => {
  beforeEach(() => {
    axiosGet.mockReset();
    axiosGet.mockResolvedValue({ data: { users: [] } });
  });

  it('serves a dedicated test-student address in a mock class', async () => {
    const db = fakeDb([], ['kid.test@orono.k12.mn.us']);
    await expect(
      resolve(db, 'Kid.Test@orono.k12.mn.us')
    ).resolves.toMatchObject({
      kind: 'test',
      orgId: 'orono',
      mockClassIds: ['mock-1'],
    });
  });

  it('refuses an /admins address listed in a mock class', async () => {
    const db = fakeDb(['boss@orono.k12.mn.us'], ['boss@orono.k12.mn.us']);
    await expect(resolve(db, 'boss@orono.k12.mn.us')).rejects.toBeInstanceOf(
      StudentLookupError
    );
    expect(axiosGet).not.toHaveBeenCalled();
  });

  it('refuses a ClassLink staff address listed in a mock class', async () => {
    axiosGet.mockResolvedValue({
      data: { users: [{ sourcedId: 's1', role: 'teacher' }] },
    });
    const db = fakeDb([], ['pat.teacher@orono.k12.mn.us']);
    await expect(
      resolve(db, 'pat.teacher@orono.k12.mn.us')
    ).rejects.toMatchObject({ reason: 'not-in-roster' });
  });

  it('still serves a mock member when ClassLink cannot answer', async () => {
    axiosGet.mockRejectedValue(new Error('down'));
    const db = fakeDb([], ['kid.test@orono.k12.mn.us']);
    await expect(
      resolve(db, 'kid.test@orono.k12.mn.us')
    ).resolves.toMatchObject({ kind: 'test' });
  });
});
