import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  taught: new Map<string, Set<string> | null | Error>(),
}));

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({
  auth: () => ({
    getUsers: (ids: { uid: string }[]) =>
      Promise.resolve({
        users: ids.map(({ uid }) => ({
          uid,
          email: `${uid}@school.org`,
          emailVerified: true,
        })),
      }),
  }),
}));
vi.mock('./studentIdentity', () => ({
  loadConfirmableTeacherClassIds: (email: string) => {
    const v = h.taught.get(email.split('@')[0]);
    return v instanceof Error ? Promise.reject(v) : Promise.resolve(v ?? null);
  },
}));

import { verifyRosterOwners } from './adminActiveStudents';

const creds = {
  classlinkClientId: 'id',
  classlinkClientSecret: 'secret',
  tenantUrl: 'https://tenant',
};
const owners = new Map([['sec-1', new Set(['t1', 't2'])]]);

beforeEach(() => h.taught.clear());

describe('verifyRosterOwners (AB-365)', () => {
  it('marks the list partial when ClassLink is down for an owner', async () => {
    h.taught.set('t1', new Set(['sec-1']));
    h.taught.set('t2', new Error('unavailable'));
    const out = await verifyRosterOwners(owners, Date.now() + 60_000, creds);
    expect(out.partial).toBe(true);
    expect(out.owners.get('sec-1')).toEqual(new Set(['t1']));
  });

  it('leaves an owner whose class list is too long unconfirmed, not partial', async () => {
    h.taught.set('t1', new Set(['sec-1']));
    h.taught.set('t2', null);
    const out = await verifyRosterOwners(owners, Date.now() + 60_000, creds);
    expect(out.partial).toBe(false);
    expect(out.owners.get('sec-1')).toEqual(new Set(['t1']));
  });
});
