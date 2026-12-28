import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
}));
vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  return { onCall: (_o: unknown, h: unknown) => h, HttpsError: FakeHttpsError };
});

import type * as admin from './firebaseAdmin';
import {
  affectedKeys,
  buildingListsOverlap,
  parseOrgAdminAction,
  planBuildingCreate,
  planBuildingUpdate,
  planDomainCreate,
  planMemberDelete,
  planMemberUpdate,
  planOrgUpdate,
  planRoleUpsert,
  planSystemRolePerms,
  runOrgAdminAction,
  type Caller,
  type CallerTier,
} from './orgAdmin';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const superT: CallerTier = {
  emailLower: 'sa@x.edu',
  superAdmin: true,
  orgRole: '',
  buildingIds: [],
};
const domainT: CallerTier = {
  emailLower: 'da@x.edu',
  superAdmin: false,
  orgRole: 'domain_admin',
  buildingIds: [],
};
const bldgT: CallerTier = {
  emailLower: 'ba@x.edu',
  superAdmin: false,
  orgRole: 'building_admin',
  buildingIds: ['high'],
};
const teacherT: CallerTier = {
  emailLower: 't@x.edu',
  superAdmin: false,
  orgRole: 'teacher',
  buildingIds: ['high'],
};

const notAllowed = { reason: 'notAllowed' };

describe('affectedKeys', () => {
  it('counts added, removed and changed keys, comparing deeply', () => {
    expect(
      affectedKeys(
        { a: 1, b: [1, 2], c: { x: 1 }, d: 1 },
        { a: 1, b: [1, 2], c: { x: 2 }, e: 1 }
      ).sort()
    ).toEqual(['c', 'd', 'e']);
  });
});

describe('planOrgUpdate', () => {
  const org = { id: 'o', name: 'Old', plan: 'basic', status: 'active' };

  it('lets a domain admin change only identity fields', () => {
    expect(
      planOrgUpdate(domainT, org, { name: 'New', plan: 'basic' }).name
    ).toBe('New');
    expect(() => planOrgUpdate(domainT, org, { status: 'archived' })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() => planOrgUpdate(domainT, org, { aiEnabled: true })).toThrow(
      expect.objectContaining(notAllowed)
    );
  });

  it('lets a super admin change anything but a malformed managed auth', () => {
    expect(
      planOrgUpdate(superT, org, { status: 'archived', aiEnabled: true }).status
    ).toBe('archived');
    expect(
      planOrgUpdate(superT, org, {
        claudeManagedAuth: { enabled: true, issuer: 'https://id.example.com' },
      })
    ).toBeTruthy();
    expect(() =>
      planOrgUpdate(superT, org, {
        claudeManagedAuth: { enabled: true, issuer: 'http://bad' },
      })
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('refuses a building admin or teacher', () => {
    expect(() => planOrgUpdate(bldgT, org, { name: 'X' })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() => planOrgUpdate(teacherT, org, { name: 'X' })).toThrow(
      expect.objectContaining(notAllowed)
    );
  });
});

describe('buildings', () => {
  const rec = {
    id: 'b',
    orgId: 'o',
    name: 'B',
    type: 'other',
    address: '',
    grades: '',
    users: 0,
    adminEmails: [],
  };

  it('creates only for org admins, with users 0 and known keys', () => {
    expect(planBuildingCreate(domainT, 'o', rec)).toEqual(rec);
    expect(() => planBuildingCreate(bldgT, 'o', rec)).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() =>
      planBuildingCreate(domainT, 'o', { ...rec, users: 3 })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() => planBuildingCreate(domainT, 'other', rec)).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() =>
      planBuildingCreate(domainT, 'o', { ...rec, extra: 1 })
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('lets a building admin edit only a building they manage, alias-aware', () => {
    const existing = { ...rec, id: 'orono-high-school' };
    expect(
      planBuildingUpdate(bldgT, 'orono-high-school', existing, { name: 'H' })
        .name
    ).toBe('H');
    expect(() =>
      planBuildingUpdate(
        bldgT,
        'middle',
        { ...rec, id: 'middle' },
        { name: 'M' }
      )
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('keeps a building admin from changing grades served', () => {
    const existing = { ...rec, id: 'orono-high-school', grades: '9-12' };
    expect(() =>
      planBuildingUpdate(bldgT, 'orono-high-school', existing, {
        grades: 'PK-12',
      })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(
      planBuildingUpdate(bldgT, 'orono-high-school', existing, {
        name: 'H',
        grades: '9-12',
      }).name
    ).toBe('H');
    expect(
      planBuildingUpdate(domainT, 'orono-high-school', existing, {
        grades: 'PK-12',
      }).grades
    ).toBe('PK-12');
  });

  it('pins id, orgId and users below super admin', () => {
    expect(() => planBuildingUpdate(domainT, 'b', rec, { users: 9 })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() => planBuildingUpdate(domainT, 'b', rec, { orgId: 'x' })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(planBuildingUpdate(superT, 'b', rec, { users: 9 }).users).toBe(9);
  });
});

describe('planDomainCreate', () => {
  const rec = {
    id: 'd',
    orgId: 'o',
    domain: '@x.edu',
    authMethod: 'google',
    status: 'pending',
    role: 'staff',
    users: 0,
    addedAt: 't',
  };
  it('accepts only an https SAML metadata URL on a SAML domain', () => {
    const saml = {
      ...rec,
      authMethod: 'saml',
      samlMetadataUrl: 'https://idp.x.edu/meta.xml',
    };
    expect(planDomainCreate(domainT, 'o', saml)).toEqual(saml);
    for (const bad of [
      { ...saml, samlMetadataUrl: 5 },
      { ...saml, samlMetadataUrl: '' },
      { ...saml, samlMetadataUrl: 'http://idp.x.edu/meta.xml' },
      { ...saml, authMethod: 'google' },
    ]) {
      expect(() => planDomainCreate(domainT, 'o', bad)).toThrow(
        expect.objectContaining(notAllowed)
      );
    }
  });
  it('requires pending, users 0 and a normalized domain', () => {
    expect(planDomainCreate(domainT, 'o', rec)).toEqual(rec);
    expect(() =>
      planDomainCreate(domainT, 'o', { ...rec, status: 'verified' })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() =>
      planDomainCreate(domainT, 'o', { ...rec, domain: 'x.edu' })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() => planDomainCreate(bldgT, 'o', rec)).toThrow(
      expect.objectContaining(notAllowed)
    );
  });
});

describe('roles', () => {
  const role = { id: 'r', name: 'R', blurb: '', color: 'c', perms: {} };
  it('creates and edits custom roles for org admins only', () => {
    expect(planRoleUpsert(domainT, role, undefined)).toEqual({
      ...role,
      system: false,
    });
    expect(
      planRoleUpsert(
        domainT,
        { ...role, name: 'R2' },
        { ...role, system: false }
      ).name
    ).toBe('R2');
    expect(() => planRoleUpsert(bldgT, role, undefined)).toThrow(
      expect.objectContaining(notAllowed)
    );
  });
  it('never overwrites a system role as a custom one', () => {
    expect(() =>
      planRoleUpsert(superT, role, { ...role, system: true })
    ).toThrow(expect.objectContaining(notAllowed));
  });
  it('lets only a super admin patch system role perms', () => {
    const sys = { ...role, system: true };
    expect(planSystemRolePerms(superT, sys, { a: true })).toMatchObject({
      perms: { a: true },
      permsEdited: true,
    });
    expect(() => planSystemRolePerms(domainT, sys, { a: true })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() =>
      planSystemRolePerms(superT, { ...role, system: false }, {})
    ).toThrow(expect.objectContaining(notAllowed));
  });
});

describe('planMemberUpdate', () => {
  const member = (extra: StubData = {}): StubData => ({
    email: 'm@x.edu',
    orgId: 'o',
    roleId: 'teacher',
    buildingIds: ['orono-high-school'],
    status: 'active',
    ...extra,
  });

  it('refuses a status outside active, invited, inactive for everyone', () => {
    expect(() =>
      planMemberUpdate(superT, 'm@x.edu', member(), { status: 'removed' })
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('lets a domain admin edit role, buildings and status', () => {
    expect(
      planMemberUpdate(domainT, 'm@x.edu', member(), {
        roleId: 'building_admin',
        status: 'inactive',
      }).roleId
    ).toBe('building_admin');
    expect(() =>
      planMemberUpdate(domainT, 'm@x.edu', member(), { email: 'z@x.edu' })
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('lets a domain admin set a staff position', () => {
    expect(
      planMemberUpdate(domainT, 'm@x.edu', member(), { positionId: 'para' })
        .positionId
    ).toBe('para');
  });

  it('stops a domain admin granting, revoking or deactivating super admin', () => {
    expect(() =>
      planMemberUpdate(domainT, 'm@x.edu', member(), { roleId: 'super_admin' })
    ).toThrow(expect.objectContaining(notAllowed));
    const sa = member({ roleId: 'super_admin' });
    expect(() =>
      planMemberUpdate(domainT, 'm@x.edu', sa, { roleId: 'teacher' })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() =>
      planMemberUpdate(domainT, 'm@x.edu', sa, { status: 'inactive' })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(planMemberUpdate(domainT, 'm@x.edu', sa, { name: 'N' }).name).toBe(
      'N'
    );
  });

  it('stops a domain admin changing their own role or status', () => {
    expect(() =>
      planMemberUpdate(
        domainT,
        'da@x.edu',
        member({ email: 'da@x.edu', roleId: 'domain_admin' }),
        { status: 'inactive' }
      )
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('lets a building admin only deactivate a member of an overlapping building', () => {
    expect(
      planMemberUpdate(bldgT, 'm@x.edu', member(), { status: 'inactive' })
        .status
    ).toBe('inactive');
    expect(() =>
      planMemberUpdate(bldgT, 'm@x.edu', member({ status: 'inactive' }), {
        status: 'active',
      })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() =>
      planMemberUpdate(bldgT, 'm@x.edu', member({ buildingIds: ['middle'] }), {
        status: 'inactive',
      })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() =>
      planMemberUpdate(bldgT, 'm@x.edu', member({ roleId: 'domain_admin' }), {
        status: 'inactive',
      })
    ).toThrow(expect.objectContaining(notAllowed));
    expect(() =>
      planMemberUpdate(bldgT, 'm@x.edu', member(), { roleId: 'x' })
    ).toThrow(expect.objectContaining(notAllowed));
  });

  it('refuses a teacher', () => {
    expect(() =>
      planMemberUpdate(teacherT, 'm@x.edu', member(), { status: 'inactive' })
    ).toThrow(expect.objectContaining(notAllowed));
  });
});

describe('planMemberDelete', () => {
  it('stops a domain admin removing a super admin', () => {
    expect(() => planMemberDelete(domainT, { roleId: 'super_admin' })).toThrow(
      expect.objectContaining(notAllowed)
    );
    expect(() =>
      planMemberDelete(domainT, { roleId: 'teacher' })
    ).not.toThrow();
    expect(() =>
      planMemberDelete(superT, { roleId: 'super_admin' })
    ).not.toThrow();
    expect(() => planMemberDelete(bldgT, { roleId: 'teacher' })).toThrow(
      expect.objectContaining(notAllowed)
    );
  });

  it('lets a domain admin remove a deactivated member', () => {
    expect(() =>
      planMemberDelete(domainT, { roleId: 'teacher', status: 'inactive' })
    ).not.toThrow();
  });
});

describe('buildingListsOverlap', () => {
  it('matches across alias forms and not across buildings', () => {
    expect(buildingListsOverlap(['high'], ['orono-high-school'])).toBe(true);
    expect(buildingListsOverlap(['high'], ['middle'])).toBe(false);
    expect(buildingListsOverlap([], ['high'])).toBe(false);
  });
});

describe('parseOrgAdminAction', () => {
  it('refuses a dotted patch key, which Firestore would read as a field path', () => {
    expect(() =>
      parseOrgAdminAction({
        action: 'updateOrg',
        orgId: 'o',
        patch: { 'claudeManagedAuth.issuer': 'x' },
      })
    ).toThrow(expect.objectContaining({ reason: 'invalidArgument' }));
  });

  it('refuses unknown actions and path-breaking ids', () => {
    expect(() => parseOrgAdminAction({ action: 'nope' })).toThrow(
      expect.objectContaining({ reason: 'invalidArgument' })
    );
    expect(() =>
      parseOrgAdminAction({ action: 'removeBuilding', orgId: 'o', id: 'a/b' })
    ).toThrow(expect.objectContaining({ reason: 'invalidArgument' }));
  });
});

describe('runOrgAdminAction', () => {
  const caller = (email: string, extra: Partial<Caller> = {}): Caller => ({
    emailLower: email,
    emailVerified: true,
    viewAs: false,
    ...extra,
  });
  const seed = (): Record<string, StubData> => ({
    'organizations/orono/members/sa@x.edu': {
      roleId: 'super_admin',
      status: 'active',
    },
    'organizations/o/members/da@x.edu': {
      email: 'da@x.edu',
      orgId: 'o',
      roleId: 'domain_admin',
      status: 'active',
      buildingIds: [],
    },
    'organizations/o/members/m1@x.edu': {
      email: 'm1@x.edu',
      orgId: 'o',
      roleId: 'teacher',
      status: 'active',
      buildingIds: [],
    },
    'organizations/o/members/m2@x.edu': {
      email: 'm2@x.edu',
      orgId: 'o',
      roleId: 'super_admin',
      status: 'active',
      buildingIds: [],
    },
    'organizations/o': { id: 'o', name: 'Org' },
  });
  const run = (db: unknown, c: Caller, a: unknown) =>
    runOrgAdminAction(
      db as admin.firestore.Firestore,
      c,
      parseOrgAdminAction(a)
    );

  it('refuses an unverified or View as caller before reading anything', async () => {
    const { db } = makeStubFirestore(seed());
    await expect(
      run(db, caller('da@x.edu', { emailVerified: false }), {
        action: 'updateOrg',
        orgId: 'o',
        patch: { name: 'X' },
      })
    ).rejects.toMatchObject(notAllowed);
    await expect(
      run(db, caller('da@x.edu', { viewAs: true }), {
        action: 'updateOrg',
        orgId: 'o',
        patch: { name: 'X' },
      })
    ).rejects.toMatchObject(notAllowed);
  });

  it('applies a domain admin bulk status change', async () => {
    const { db, store } = makeStubFirestore(seed());
    await run(db, caller('da@x.edu'), {
      action: 'updateMembers',
      orgId: 'o',
      ids: ['m1@x.edu'],
      patch: { status: 'inactive' },
    });
    expect(store.get('organizations/o/members/m1@x.edu')?.status).toBe(
      'inactive'
    );
  });

  it('ignores the retired legacy superAdmins list', async () => {
    const s = seed();
    s['admin_settings/user_roles'] = { superAdmins: ['m1@x.edu'] };
    const { db, store } = makeStubFirestore(s);
    await run(db, caller('da@x.edu'), {
      action: 'updateMembers',
      orgId: 'o',
      ids: ['m1@x.edu'],
      patch: { status: 'inactive' },
    });
    expect(store.get('organizations/o/members/m1@x.edu')?.status).toBe(
      'inactive'
    );
    await run(db, caller('da@x.edu'), {
      action: 'removeMembers',
      orgId: 'o',
      ids: ['m1@x.edu'],
    });
    expect(store.has('organizations/o/members/m1@x.edu')).toBe(false);
  });

  it('writes nothing when one target in a bulk change is refused', async () => {
    const { db, store } = makeStubFirestore(seed());
    await expect(
      run(db, caller('da@x.edu'), {
        action: 'updateMembers',
        orgId: 'o',
        ids: ['m1@x.edu', 'm2@x.edu'],
        patch: { status: 'inactive' },
      })
    ).rejects.toMatchObject(notAllowed);
    expect(store.get('organizations/o/members/m1@x.edu')?.status).toBe(
      'active'
    );
  });

  it('removes members and leaves a tombstone', async () => {
    const { db, store } = makeStubFirestore(seed());
    await run(db, caller('da@x.edu'), {
      action: 'removeMembers',
      orgId: 'o',
      ids: ['m1@x.edu'],
    });
    expect(store.has('organizations/o/members/m1@x.edu')).toBe(false);
    expect(
      store.get('organizations/o/removedMembers/m1@x.edu')?.removedAt
    ).toEqual(expect.any(String));
  });

  it('treats a deactivated domain admin as no admin', async () => {
    const s = seed();
    s['organizations/o/members/da@x.edu'] = {
      ...s['organizations/o/members/da@x.edu'],
      status: 'inactive',
    };
    const { db } = makeStubFirestore(s);
    await expect(
      run(db, caller('da@x.edu'), {
        action: 'updateOrg',
        orgId: 'o',
        patch: { name: 'X' },
      })
    ).rejects.toMatchObject(notAllowed);
  });

  describe('a revocation that lands before the commit', () => {
    const raceOn = (
      db: ReturnType<typeof makeStubFirestore>['db'],
      store: Map<string, StubData>,
      change: () => void,
      onCall = 1
    ) => {
      const real = db.runTransaction.bind(db);
      let calls = 0;
      db.runTransaction = ((fn: Parameters<typeof real>[0]) => {
        calls += 1;
        if (calls === onCall) change();
        return real(fn);
      }) as typeof db.runTransaction;
      return store;
    };
    const deactivate = (store: Map<string, StubData>, path: string) => () => {
      store.set(path, { ...store.get(path), status: 'inactive' });
    };

    it('refuses a member patch restating values once the caller is deactivated', async () => {
      const { db, store } = makeStubFirestore(seed());
      raceOn(db, store, deactivate(store, 'organizations/o/members/da@x.edu'));
      await expect(
        run(db, caller('da@x.edu'), {
          action: 'updateMembers',
          orgId: 'o',
          ids: ['da@x.edu'],
          patch: { roleId: 'domain_admin', status: 'active' },
        })
      ).rejects.toMatchObject(notAllowed);
      expect(store.get('organizations/o/members/da@x.edu')?.status).toBe(
        'inactive'
      );
    });

    it('refuses restating a target status a super admin just changed', async () => {
      const { db, store } = makeStubFirestore(seed());
      raceOn(db, store, deactivate(store, 'organizations/o/members/m2@x.edu'));
      await expect(
        run(db, caller('da@x.edu'), {
          action: 'updateMembers',
          orgId: 'o',
          ids: ['m2@x.edu'],
          patch: { status: 'active' },
        })
      ).rejects.toMatchObject(notAllowed);
      expect(store.get('organizations/o/members/m2@x.edu')?.status).toBe(
        'inactive'
      );
    });

    it('refuses org, building and removal writes from a caller revoked mid-call', async () => {
      const s = seed();
      s['organizations/o/buildings/b1'] = { id: 'b1', orgId: 'o', name: 'B' };
      for (const a of [
        { action: 'updateOrg', orgId: 'o', patch: { name: 'X' } },
        {
          action: 'updateBuilding',
          orgId: 'o',
          id: 'b1',
          patch: { name: 'X' },
        },
        { action: 'removeMembers', orgId: 'o', ids: ['m1@x.edu'] },
      ]) {
        const { db, store } = makeStubFirestore(s);
        raceOn(
          db,
          store,
          deactivate(store, 'organizations/o/members/da@x.edu')
        );
        await expect(run(db, caller('da@x.edu'), a)).rejects.toMatchObject(
          notAllowed
        );
        expect(store.get('organizations/o')?.name).toBe('Org');
        expect(store.get('organizations/o/buildings/b1')?.name).toBe('B');
        expect(store.has('organizations/o/members/m1@x.edu')).toBe(true);
      }
    });

    it('keeps a deactivated account uid on its removal tombstone only', async () => {
      for (const [status, uid] of [
        ['inactive', 'uid-m1'],
        ['active', undefined],
      ]) {
        const s = seed();
        s['organizations/o/members/m1@x.edu'] = {
          ...s['organizations/o/members/m1@x.edu'],
          uid: 'uid-m1',
          status,
        };
        const { db, store } = makeStubFirestore(s);
        await run(db, caller('da@x.edu'), {
          action: 'removeMembers',
          orgId: 'o',
          ids: ['m1@x.edu'],
        });
        expect(store.has('organizations/o/members/m1@x.edu')).toBe(false);
        expect(store.get('organizations/o/removedMembers/m1@x.edu')?.uid).toBe(
          uid
        );
      }
    });

    it('refuses single-doc and role writes from a caller revoked mid-call', async () => {
      const s = seed();
      s['organizations/o/buildings/b1'] = { id: 'b1', orgId: 'o', name: 'B' };
      s['organizations/o/domains/d1'] = { id: 'd1', orgId: 'o', domain: '@x' };
      for (const a of [
        { action: 'removeBuilding', orgId: 'o', id: 'b1' },
        { action: 'removeDomain', orgId: 'o', id: 'd1' },
        {
          action: 'addBuilding',
          orgId: 'o',
          record: { id: 'b2', orgId: 'o', name: 'N' },
        },
        {
          action: 'saveRoles',
          orgId: 'o',
          upserts: [
            { id: 'new', name: 'New', blurb: '', color: 'c', perms: {} },
          ],
          systemPerms: [],
          deletes: [],
        },
      ]) {
        const { db, store } = makeStubFirestore(s);
        raceOn(
          db,
          store,
          deactivate(store, 'organizations/o/members/da@x.edu')
        );
        await expect(run(db, caller('da@x.edu'), a)).rejects.toMatchObject(
          notAllowed
        );
        expect(store.has('organizations/o/buildings/b1')).toBe(true);
        expect(store.has('organizations/o/domains/d1')).toBe(true);
        expect(store.has('organizations/o/buildings/b2')).toBe(false);
        expect(store.has('organizations/o/roles/new')).toBe(false);
      }
    });

    it('stops at the first chunk committed after the revocation', async () => {
      const s = seed();
      const ids: string[] = [];
      for (let i = 0; i < 201; i++) {
        const id = `t${i}@x.edu`;
        ids.push(id);
        s[`organizations/o/members/${id}`] = {
          email: id,
          orgId: 'o',
          roleId: 'teacher',
          status: 'active',
          buildingIds: [],
        };
      }
      const { db, store } = makeStubFirestore(s);
      raceOn(
        db,
        store,
        deactivate(store, 'organizations/o/members/da@x.edu'),
        2
      );
      await expect(
        run(db, caller('da@x.edu'), {
          action: 'updateMembers',
          orgId: 'o',
          ids,
          patch: { status: 'inactive' },
        })
      ).rejects.toMatchObject(notAllowed);
      expect(store.get('organizations/o/members/t0@x.edu')?.status).toBe(
        'inactive'
      );
      expect(store.get('organizations/o/members/t200@x.edu')?.status).toBe(
        'active'
      );
    });
  });

  it('lets a super admin create an org but not over an existing one', async () => {
    const { db, store } = makeStubFirestore(seed());
    await run(db, caller('sa@x.edu'), {
      action: 'createOrg',
      record: { id: 'new', name: 'New', users: 0 },
    });
    expect(store.get('organizations/new')?.name).toBe('New');
    await expect(
      run(db, caller('sa@x.edu'), {
        action: 'createOrg',
        record: { id: 'o', name: 'Dup' },
      })
    ).rejects.toMatchObject({
      reason: 'alreadyExists',
    });
    await expect(
      run(db, caller('da@x.edu'), {
        action: 'createOrg',
        record: { id: 'x', name: 'X' },
      })
    ).rejects.toMatchObject(notAllowed);
  });

  it('refuses an org whose id is not a code of 5 characters or fewer', async () => {
    const { db, store } = makeStubFirestore(seed());
    for (const id of ['lakeview', 'la-ke', 'LAKE', 'a:b', '', 'local', 'probe'])
      await expect(
        run(db, caller('sa@x.edu'), {
          action: 'createOrg',
          record: { id, name: 'Lakeview' },
        })
      ).rejects.toMatchObject({ reason: 'invalidArgument' });
    await run(db, caller('sa@x.edu'), {
      action: 'createOrg',
      record: { id: 'lakev', name: 'Lakeview' },
    });
    expect(store.get('organizations/lakev')?.name).toBe('Lakeview');
  });

  it('marks a system role whose perms a super admin saved', async () => {
    const s = seed();
    s['organizations/o/members/sa@x.edu'] = {
      roleId: 'super_admin',
      status: 'active',
    };
    s['organizations/o/roles/teacher'] = {
      id: 'teacher',
      system: true,
      perms: {},
    };
    const { db, store } = makeStubFirestore(s);
    await run(db, caller('sa@x.edu'), {
      action: 'saveRoles',
      orgId: 'o',
      upserts: [],
      systemPerms: [{ id: 'teacher', perms: { viewBoards: 'none' } }],
      deletes: [],
    });
    expect(store.get('organizations/o/roles/teacher')).toEqual({
      id: 'teacher',
      system: true,
      perms: { viewBoards: 'none' },
      permsEdited: true,
    });
  });

  it('saves roles in one transaction and skips a role already gone', async () => {
    const s = seed();
    s['organizations/o/roles/old'] = {
      id: 'old',
      name: 'Old',
      system: false,
      perms: {},
    };
    s['organizations/o/roles/teacher'] = {
      id: 'teacher',
      name: 'Teacher',
      system: true,
      perms: {},
    };
    const { db, store } = makeStubFirestore(s);
    await run(db, caller('da@x.edu'), {
      action: 'saveRoles',
      orgId: 'o',
      upserts: [{ id: 'new', name: 'New', blurb: '', color: 'c', perms: {} }],
      systemPerms: [],
      deletes: ['old', 'gone'],
    });
    expect(store.get('organizations/o/roles/new')?.system).toBe(false);
    expect(store.has('organizations/o/roles/old')).toBe(false);
    await expect(
      run(db, caller('da@x.edu'), {
        action: 'saveRoles',
        orgId: 'o',
        upserts: [],
        systemPerms: [],
        deletes: ['teacher'],
      })
    ).rejects.toMatchObject(notAllowed);
  });
});

describe('setDistrictSwitch', () => {
  const c = (email: string): Caller => ({
    emailLower: email,
    emailVerified: true,
    viewAs: false,
  });
  const seed = (): Record<string, StubData> => ({
    'organizations/orono/members/sa@x.edu': {
      roleId: 'super_admin',
      status: 'active',
    },
    'organizations/orono/members/oda@x.edu': {
      roleId: 'domain_admin',
      status: 'active',
    },
    'organizations/o/members/da@x.edu': {
      roleId: 'domain_admin',
      status: 'active',
    },
    'organizations/o/members/ba@x.edu': {
      roleId: 'building_admin',
      status: 'active',
      buildingIds: ['b1'],
    },
    'organizations/o/members/t@x.edu': { roleId: 'teacher', status: 'active' },
    'organizations/o/members/gone@x.edu': {
      roleId: 'domain_admin',
      status: 'inactive',
    },
    'organizations/p/members/pda@x.edu': {
      roleId: 'domain_admin',
      status: 'active',
    },
    'organizations/o': { id: 'o', name: 'Org' },
    'organizations/orono': { id: 'orono', name: 'Orono' },
  });
  const sw = (orgId: string, extra: Record<string, unknown> = {}) => ({
    action: 'setDistrictSwitch',
    orgId,
    kind: 'widget',
    id: 'quiz',
    on: false,
    ...extra,
  });
  const open = () => Promise.resolve(true);
  const run = (
    db: unknown,
    caller: Caller,
    a: unknown,
    gate: (e: string) => Promise<boolean> = open
  ) =>
    runOrgAdminAction(
      db as admin.firestore.Firestore,
      caller,
      parseOrgAdminAction(a),
      gate
    );
  const path = 'organizations/o/district_settings/access';

  it('applies one switch at a time on top of the stored lists', async () => {
    const s = seed();
    s[path] = { widgetsOff: ['clock'], featuresOff: ['magic-layout'] };
    const { db, store } = makeStubFirestore(s);
    await run(db, c('da@x.edu'), sw('o'));
    await run(db, c('da@x.edu'), sw('o', { id: 'clock', on: true }));
    expect(store.get(path)).toMatchObject({
      widgetsOff: ['quiz'],
      featuresOff: ['magic-layout'],
      updatedBy: 'da@x.edu',
    });
  });

  it('lets a super admin save for any district, even with the preview closed', async () => {
    const { db, store } = makeStubFirestore(seed());
    await run(db, c('sa@x.edu'), sw('o'), () => Promise.resolve(false));
    expect(store.get(path)?.updatedBy).toBe('sa@x.edu');
  });

  it('SECURITY: refuses a district admin while the District admins preview is closed to them', async () => {
    const { db, store } = makeStubFirestore(seed());
    await expect(
      run(db, c('da@x.edu'), sw('o'), () => Promise.resolve(false))
    ).rejects.toMatchObject(notAllowed);
    expect(store.has(path)).toBe(false);
  });

  it('SECURITY: refuses building admins, teachers, deactivated admins and other districts', async () => {
    for (const email of [
      'ba@x.edu',
      't@x.edu',
      'gone@x.edu',
      'pda@x.edu',
      'oda@x.edu',
    ]) {
      const { db, store } = makeStubFirestore(seed());
      await expect(run(db, c(email), sw('o'))).rejects.toMatchObject(
        notAllowed
      );
      expect(store.has(path)).toBe(false);
    }
  });

  it('ZERO CHANGE: never writes district settings for Orono, even for a super admin', async () => {
    const { db, store } = makeStubFirestore(seed());
    await expect(run(db, c('sa@x.edu'), sw('orono'))).rejects.toMatchObject(
      notAllowed
    );
    expect(store.has('organizations/orono/district_settings/access')).toBe(
      false
    );
  });

  it('refuses unknown, Orono-only and locked ids, and bad shapes', async () => {
    expect(() => parseOrgAdminAction(sw('o', { kind: 'nope' }))).toThrow(
      expect.objectContaining({ reason: 'invalidArgument' })
    );
    expect(() => parseOrgAdminAction(sw('o', { on: 'no' }))).toThrow(
      expect.objectContaining({ reason: 'invalidArgument' })
    );
    for (const bad of [
      { id: 'not-a-widget' },
      { id: 'lunchCount' },
      { kind: 'feature', id: 'support-staff' },
      { kind: 'feature', id: 'district-admins' },
      { kind: 'feature', id: 'share-content-safeguards' },
      { kind: 'feature', id: 'org-admin-writes' },
      { id: 'toString' },
    ]) {
      const { db } = makeStubFirestore(seed());
      await expect(run(db, c('da@x.edu'), sw('o', bad))).rejects.toMatchObject({
        reason: 'invalidArgument',
      });
    }
  });

  it('refuses a district with no org doc', async () => {
    const s = seed();
    s['organizations/q/members/da@x.edu'] = {
      roleId: 'domain_admin',
      status: 'active',
    };
    const { db } = makeStubFirestore(s);
    await expect(run(db, c('da@x.edu'), sw('q'))).rejects.toMatchObject({
      reason: 'notFound',
    });
  });
});
