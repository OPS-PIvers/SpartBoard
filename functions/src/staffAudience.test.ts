import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import {
  districtStaffEmailFromToken,
  verifiedStaffIdentity,
} from './staffAudience';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const token = {
  email: 'Pat.Teacher@orono.k12.mn.us',
  email_verified: true,
  name: 'Pat Teacher',
};

describe('districtStaffEmailFromToken', () => {
  it('reads a verified district account', () => {
    expect(districtStaffEmailFromToken(token)).toBe(
      'pat.teacher@orono.k12.mn.us'
    );
  });

  it.each([
    ['no token', null],
    ['an unverified email', { ...token, email_verified: false }],
    ['a student token', { ...token, studentRole: true }],
    ['a PIN token', { ...token, pinLogin: true }],
    ['another domain', { ...token, email: 'pat@gmail.com' }],
    [
      'a look-alike domain',
      { ...token, email: 'pat@orono.k12.mn.us.evil.com' },
    ],
  ])('refuses %s', (_label, raw) => {
    expect(districtStaffEmailFromToken(raw)).toBeNull();
  });
});

describe('verifiedStaffIdentity', () => {
  const seed = (name?: string): Record<string, StubData> => ({
    'organizations/orono/members/pat.teacher@orono.k12.mn.us': {
      roleId: 'teacher',
      status: 'active',
      ...(name ? { name } : {}),
    },
    'organizations/orono/domains/d': {
      domain: '@orono.k12.mn.us',
      status: 'verified',
    },
  });
  const forged = { ...token, uid: 'u1', name: 'Principal Smith' };

  const auth = (googleName?: string) => ({
    getUser: () =>
      Promise.resolve({
        email: 'pat.teacher@orono.k12.mn.us',
        emailVerified: true,
        displayName: 'Principal Smith',
        providerData: googleName
          ? [{ providerId: 'google.com', displayName: googleName }]
          : [],
      }),
  });
  const nameOf = async (db: unknown, googleName?: string) => {
    const identity = await verifiedStaffIdentity(
      db as Firestore,
      forged,
      auth(googleName) as never
    );
    return identity && (await identity.staffName());
  };

  it('names staff from the org record, never the token name', async () => {
    const { db } = makeStubFirestore(seed('Pat Teacher'));
    expect(await nameOf(db, 'Google Pat')).toBe('Pat Teacher');
  });

  it('falls back to the Google profile, then the address', async () => {
    expect(await nameOf(makeStubFirestore(seed()).db, 'Google Pat')).toBe(
      'Google Pat'
    );
    expect(await nameOf(makeStubFirestore(seed()).db)).toBe('pat.teacher');
  });

  it('refuses an account with no staff record', async () => {
    const { db } = makeStubFirestore({});
    expect(
      await verifiedStaffIdentity(
        db as unknown as Firestore,
        forged,
        auth() as never
      )
    ).toBeNull();
  });
});
