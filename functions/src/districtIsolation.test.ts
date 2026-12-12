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
import {
  clearDistrictScopeCache,
  districtCallerOf,
  resolveCallerOrgId,
} from './districtScope';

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

  it('another district’s staff are staff in their own district', async () => {
    const db = fakeDb({
      'organizations/lakeview/members/pat@lakeview.k12.mn.us': teacher,
    });
    expect(await isDistrictStaffEmail(db, 'pat@lakeview.k12.mn.us')).toBe(true);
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

  it('ZERO CHANGE: an Orono domain_admin still gets an /admins doc', () => {
    const action = computeAdminAction(
      null,
      { roleId: 'domain_admin', status: 'active' },
      null,
      'orono',
      'boss@orono.k12.mn.us',
      NOW
    );
    expect(action.type).toBe('create');
  });

  it('another district’s change leaves an Orono /admins doc alone', () => {
    const action = computeAdminAction(
      null,
      { roleId: 'domain_admin', status: 'active' },
      { source: 'organizationMembersSync', orgId: 'orono' },
      'lakeview',
      'boss@orono.k12.mn.us',
      NOW
    );
    expect(action.type).toBe('noop');
  });

  it('someone who is also an Orono admin keeps the doc, retargeted to Orono', () => {
    const action = computeAdminAction(
      { roleId: 'domain_admin', status: 'active' },
      { roleId: 'teacher', status: 'active' },
      { source: 'organizationMembersSync', orgId: 'lakeview' },
      'lakeview',
      'boss@orono.k12.mn.us',
      NOW,
      { roleId: 'building_admin', status: 'active' }
    );
    expect(action).toMatchObject({
      type: 'update',
      payload: { orgId: 'orono', roleId: 'building_admin' },
    });
  });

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
  const db = fakeDb({});
  beforeEach(() => clearDistrictScopeCache());

  it('copies orgId only from the token claim', () => {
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

  it('ZERO CHANGE: an Orono address is always Orono, whatever the claim says', async () => {
    expect(
      await resolveCallerOrgId(db, {
        email: 'pat@orono.k12.mn.us',
        orgId: 'lakeview',
      })
    ).toBe('orono');
  });

  it('the claim decides before any domain lookup', async () => {
    expect(
      await resolveCallerOrgId(db, {
        email: 'pat@lakeview.k12.mn.us',
        orgId: 'lakeview',
      })
    ).toBe('lakeview');
  });

  it('with no claim yet, the verified domain decides', async () => {
    expect(
      await resolveCallerOrgId(db, { email: 'pat@lakeview.k12.mn.us' })
    ).toBe('lakeview');
    expect(await resolveCallerOrgId(db, { email: 'pat@elsewhere.org' })).toBe(
      null
    );
  });

  it('an unverified address gets no district at all', async () => {
    const caller = districtCallerOf({
      token: { email: 'pat@orono.k12.mn.us', email_verified: false },
    });
    expect(caller.email).toBeNull();
    expect(caller.unverified).toBe(true);
    expect(await resolveCallerOrgId(db, caller)).toBeNull();
  });
});
