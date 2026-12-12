// Server-side pieces of district isolation: who counts as staff, who gets an /admins doc, and whose district a call books to.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as admin from './firebaseAdmin';

const ORG_BY_DOMAIN: Record<string, string> = {
  '@orono.k12.mn.us': 'orono',
  '@lakeview.k12.mn.us': 'lakeview',
};

vi.mock('./classlinkShared', () => ({
  normalizeEmailDomain: (email: string): string | null => {
    const at = email.lastIndexOf('@');
    if (at < 0 || at === email.length - 1) return null;
    return '@' + email.slice(at + 1).toLowerCase();
  },
  resolveOrgIdForDomain: (_db: unknown, domain: string) =>
    Promise.resolve(ORG_BY_DOMAIN[domain] ?? null),
  isSafeEmailForOneRosterFilter: () => true,
}));

import { isDistrictStaffEmail } from './districtStaff';
import { computeAdminAction } from './organizationMembersSync';
import { districtCallerOf } from './districtScope';

const NOW = '2026-12-12T00:00:00.000Z';

/** Member docs by path. */
function fakeDb(
  members: Record<string, admin.firestore.DocumentData>
): admin.firestore.Firestore {
  return {
    doc: (path: string) => ({
      get: () => Promise.resolve({ data: () => members[path] }),
    }),
  } as unknown as admin.firestore.Firestore;
}

const teacher = { roleId: 'teacher', status: 'active' };

describe('staff checks read only the caller’s own district', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a member doc in Orono does not make another district’s address staff', async () => {
    const db = fakeDb({
      'organizations/orono/members/pat@lakeview.k12.mn.us': teacher,
    });
    expect(await isDistrictStaffEmail(db, 'pat@lakeview.k12.mn.us')).toBe(
      false
    );
  });

  it('a member doc in another district does not make an Orono address staff', async () => {
    const db = fakeDb({
      'organizations/lakeview/members/pat@orono.k12.mn.us': teacher,
    });
    expect(await isDistrictStaffEmail(db, 'pat@orono.k12.mn.us')).toBe(false);
  });

  it('ZERO CHANGE: Orono staff are staff', async () => {
    const db = fakeDb({
      'organizations/orono/members/pat@orono.k12.mn.us': teacher,
    });
    expect(await isDistrictStaffEmail(db, 'pat@orono.k12.mn.us')).toBe(true);
  });

  it('an unknown domain is never staff', async () => {
    const db = fakeDb({
      'organizations/orono/members/pat@elsewhere.org': teacher,
    });
    expect(await isDistrictStaffEmail(db, 'pat@elsewhere.org')).toBe(false);
  });
});

describe('only Orono roles become site-wide /admins docs', () => {
  for (const roleId of ['super_admin', 'domain_admin', 'building_admin']) {
    it(`another district’s ${roleId} gets no /admins doc`, () => {
      const action = computeAdminAction(
        null,
        { roleId, status: 'active' },
        null,
        'lakeview',
        'boss@lakeview.k12.mn.us',
        NOW
      );
      expect(action.type).toBe('noop');
    });
  }

  it('an /admins doc a non-Orono mirror left behind is removed', () => {
    const action = computeAdminAction(
      { roleId: 'domain_admin', status: 'active' },
      { roleId: 'domain_admin', status: 'active' },
      { source: 'organizationMembersSync', orgId: 'lakeview' },
      'lakeview',
      'boss@lakeview.k12.mn.us',
      NOW
    );
    expect(action.type).toBe('delete');
  });
});

describe('a call’s district comes from the signed token, never the request', () => {
  it('takes orgId only from the token claim, never from the email domain', () => {
    expect(
      districtCallerOf({
        token: {
          email: 'pat@lakeview.k12.mn.us',
          email_verified: true,
          orgId: 'lakeview',
        },
      }).orgId
    ).toBe('lakeview');
    expect(
      districtCallerOf({
        token: { email: 'pat@lakeview.k12.mn.us', email_verified: true },
      }).orgId
    ).toBeNull();
  });

  it('an unverified Orono address is not treated as an Orono caller', () => {
    const caller = districtCallerOf({
      token: { email: 'pat@orono.k12.mn.us', email_verified: false },
    });
    expect(caller.email).toBeNull();
    expect(caller.unverified).toBe(true);
  });
});
