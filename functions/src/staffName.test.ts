import { describe, expect, it } from 'vitest';
import { makeStubFirestore } from './testing/stubFirestore';
import {
  boundedName,
  googleProfileName,
  staffNameForUid,
  staffNameForUser,
} from './staffName';

const db = makeStubFirestore({
  'organizations/orono/domains/d1': {
    domain: '@orono.k12.mn.us',
    status: 'verified',
  },
  'organizations/orono/members/jane@orono.k12.mn.us': {
    name: 'Jane Teacher',
    roleId: 'teacher',
  },
  'organizations/orono/members/sam@orono.k12.mn.us': { roleId: 'teacher' },
}).db as never;

const google = (displayName: string) => [
  { providerId: 'google.com', displayName },
];

describe('staffNameForUser', () => {
  it('prefers the org member record over every name the user can edit', async () => {
    expect(
      await staffNameForUser(db, {
        email: 'Jane@orono.k12.mn.us',
        emailVerified: true,
        displayName: 'The Principal',
        providerData: google('Jane G'),
      } as never)
    ).toBe('Jane Teacher');
  });

  it('falls back to the Google profile, then the verified address, never the Auth display name', async () => {
    expect(
      await staffNameForUser(db, {
        email: 'sam@orono.k12.mn.us',
        emailVerified: true,
        displayName: 'The Principal',
        providerData: google('Sam Google'),
      } as never)
    ).toBe('Sam Google');
    expect(
      await staffNameForUser(db, {
        email: 'sam@orono.k12.mn.us',
        emailVerified: true,
        displayName: 'The Principal',
        providerData: [],
      } as never)
    ).toBe('sam');
  });

  it('uses no member record or address for an unverified email', async () => {
    expect(
      await staffNameForUser(db, {
        email: 'jane@orono.k12.mn.us',
        emailVerified: false,
        displayName: 'Jane Teacher',
        providerData: [],
      } as never)
    ).toBe('');
  });

  it('reads the account through Auth and survives a missing user', async () => {
    const auth = {
      getUser: (uid: string) =>
        uid === 'u1'
          ? Promise.resolve({
              email: 'jane@orono.k12.mn.us',
              emailVerified: true,
              displayName: 'Spoof',
              providerData: [],
            })
          : Promise.reject(new Error('no user')),
    };
    expect(await staffNameForUid(db, auth as never, 'u1')).toBe('Jane Teacher');
    expect(await staffNameForUid(db, auth as never, 'gone')).toBe('');
  });
});

describe('boundedName and googleProfileName', () => {
  it('strips control characters and bounds the length', () => {
    expect(boundedName('  A\u0000\nB\u202e C  ')).toBe('A B C');
    expect([...boundedName('x'.repeat(500))]).toHaveLength(100);
    expect(boundedName(7)).toBe('');
  });

  it('reads only the google.com provider name', () => {
    expect(
      googleProfileName({
        providerData: [
          { providerId: 'password', displayName: 'Spoof' },
          { providerId: 'google.com', displayName: 'Real' },
        ],
      })
    ).toBe('Real');
    expect(googleProfileName(null)).toBe('');
  });
});
