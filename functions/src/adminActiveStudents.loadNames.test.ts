import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({}));
vi.mock('axios', () => ({ default: { get: h.get } }));
vi.mock('./secrets', () => {
  const v = (value: string) => ({ value: () => value });
  return {
    CLASSLINK_CLIENT_ID: v('id'),
    CLASSLINK_CLIENT_SECRET: v('secret'),
    CLASSLINK_TENANT_URL: v('https://tenant'),
    STUDENT_PSEUDONYM_HMAC_SECRET: v('hmac'),
  };
});
vi.mock('./studentIdentity', () => ({
  loadConfirmableTeacherClassIds: () => Promise.resolve(null),
}));

import { loadNames } from './adminActiveStudents';
import { computeStudentUid, DEFAULT_CLASSLINK_ORG_ID } from './classlinkShared';

const emptyDb = {
  collectionGroup: () => ({
    where: () => ({
      select: () => ({ get: () => Promise.resolve({ docs: [] }) }),
    }),
  }),
} as unknown as Parameters<typeof loadNames>[0];

describe('loadNames page cap', () => {
  it('marks the list partial when every page up to the cap comes back full', async () => {
    h.get.mockImplementation(() =>
      Promise.resolve({
        data: {
          users: Array.from({ length: 200 }, (_, i) => ({
            sourcedId: `x${Math.random()}-${i}`,
            givenName: 'A',
            familyName: 'B',
          })),
        },
      })
    );
    const out = await loadNames(
      emptyDb,
      [{ uid: 'missing', sectionIds: ['sec-1'], lastSignInMs: 1 }],
      ['sec-1'],
      Date.now() + 60_000,
      Date.now() + 60_000
    );
    expect(h.get).toHaveBeenCalledTimes(10);
    expect(out.partial).toBe(true);
  });

  it('stops paging once every student in the class is named', async () => {
    h.get.mockReset();
    h.get.mockImplementation(() =>
      Promise.resolve({
        data: {
          users: Array.from({ length: 200 }, (_, i) => ({
            sourcedId: i === 5 ? 'found' : `y${Math.random()}-${i}`,
            givenName: 'A',
            familyName: 'B',
          })),
        },
      })
    );
    const uid = computeStudentUid('found', 'hmac', DEFAULT_CLASSLINK_ORG_ID);
    const out = await loadNames(
      emptyDb,
      [{ uid, sectionIds: ['sec-1'], lastSignInMs: 1 }],
      ['sec-1'],
      Date.now() + 60_000,
      Date.now() + 60_000
    );
    expect(h.get).toHaveBeenCalledTimes(1);
    expect(out.partial).toBe(false);
    expect(out.namesByUid.get(uid)).toBe('A B');
  });
});
