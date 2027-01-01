import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryFirestore } from '../focus/testFirestore';
import {
  handleAddSupportStaff,
  handleListSupportStaff,
  handleListSupportStaffLog,
  handleRemoveSupportStaff,
  handleRosterDeleted,
  handleSuggestSupportStaffStudents,
  type SupportStaffCaller,
  type SupportStaffDeps,
} from './teacherRoute';
import {
  SUPPORT_STAFF_GRANTS_COLLECTION,
  SUPPORT_STAFF_LOG_COLLECTION,
  schoolYearOf,
  supportStaffGrantId,
} from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const ORG = 'orono';
const DOMAIN = '@orono.k12.mn.us';
const CLASS = 'class-1';
const T = 'teacher@orono.k12.mn.us';
const STAFF = 'para@orono.k12.mn.us';
const OTHER = 'other@orono.k12.mn.us';

const who = (
  uid: string,
  email: string,
  over: Partial<SupportStaffCaller> = {}
): SupportStaffCaller => ({
  uid,
  email,
  emailVerified: true,
  anonymous: false,
  studentRole: false,
  ...over,
});
const teacher = who('t1', T);
const para = who('p1', STAFF);
const otherTeacher = who('t2', OTHER);

let mockOpen = false;
const deps: SupportStaffDeps = {
  now: () => NOW,
  taughtClassEnrollment: (email, classId) =>
    Promise.resolve(
      email === T && classId === CLASS ? new Set(['s1', 's2', 's3']) : null
    ),
  mockClassesOpen: () => mockOpen,
  staffClassStudents: (email, skip) =>
    Promise.resolve(
      email === STAFF && skip === CLASS ? new Set(['s2', 's3', 'x9']) : null
    ),
  fetchStudent: (id) =>
    Promise.resolve({
      sourcedId: id,
      givenName: id,
      familyName: '',
      grades: [id === 's1' ? '10' : '3'],
    }),
};

const BOSS = 'boss@orono.k12.mn.us';
const PRINCIPAL = 'principal@orono.k12.mn.us';
async function seedAdmins() {
  await db.doc(`admins/${BOSS}`).set({});
  await db
    .doc(`organizations/${ORG}/members/${BOSS}`)
    .set({ roleId: 'domain_admin', status: 'active' });
  await db
    .doc(`admins/${PRINCIPAL}`)
    .set({ roleId: 'building_admin', orgId: ORG });
  await db.doc(`organizations/${ORG}/members/${PRINCIPAL}`).set({
    roleId: 'building_admin',
    status: 'active',
    buildingIds: ['hs'],
  });
  await db.doc(`organizations/${ORG}/buildings/hs`).set({ grades: '9-12' });
}

let db: ReturnType<typeof createMemoryFirestore>;

const grants = () =>
  [...db.dump()].filter(([k]) =>
    k.startsWith(`${SUPPORT_STAFF_GRANTS_COLLECTION}/`)
  );
const logs = () =>
  [...db.dump()]
    .filter(([k]) => k.startsWith(`${SUPPORT_STAFF_LOG_COLLECTION}/`))
    .map(([, v]) => v);

beforeEach(async () => {
  mockOpen = false;
  db = createMemoryFirestore();
  await db
    .doc(`global_permissions/support-staff`)
    .set({ enabled: true, accessLevel: 'public' });
  await db
    .doc(`organizations/${ORG}/domains/d1`)
    .set({ domain: DOMAIN, status: 'verified' });
  for (const e of [T, STAFF, OTHER])
    await db
      .doc(`organizations/${ORG}/members/${e}`)
      .set({ email: e, roleId: 'teacher', status: 'active' });
  await db
    .doc(`organizations/${ORG}/members/kid@orono.k12.mn.us`)
    .set({ roleId: 'student', status: 'active' });
  await db.doc('users/t1/rosters/r1').set({
    name: 'P3',
    origin: 'classlink',
    classlinkClassId: CLASS,
  });
  await db.doc('users/t1/rosters/local').set({ name: 'Hand made' });
  await db
    .doc('users/t1/rosters/mock')
    .set({ name: 'Mock', testClassId: 'demo' });
  await db
    .doc(`organizations/${ORG}/testClasses/demo`)
    .set({ memberEmails: ['Kid1@orono.k12.mn.us'] });
});

const add = (over: Record<string, unknown> = {}, caller = teacher) =>
  handleAddSupportStaff(
    db,
    caller,
    { rosterId: 'r1', staffEmail: STAFF, studentIds: ['s1', 's2'], ...over },
    deps
  );

describe('addSupportStaffV1', () => {
  it('writes one approved teacher-route grant per student with schoolYear, and a record entry each', async () => {
    await expect(add()).resolves.toEqual({ added: 2, skipped: [] });
    const id = supportStaffGrantId(STAFF, 't1', 'r1', 's1');
    expect(db.dump().get(`${SUPPORT_STAFF_GRANTS_COLLECTION}/${id}`)).toEqual({
      staffEmail: STAFF,
      teacherUid: 't1',
      rosterId: 'r1',
      classlinkClassId: CLASS,
      studentSourcedId: 's1',
      route: 'teacher',
      approval: 'approved',
      caseloadId: null,
      addedByEmail: T,
      addedAt: NOW,
      schoolYear: schoolYearOf(NOW),
    });
    expect(grants()).toHaveLength(2);
    expect(logs()).toHaveLength(2);
    expect(logs()[0]).toMatchObject({
      action: 'grant-added',
      actorEmail: T,
      staffEmail: STAFF,
      teacherUid: 't1',
      schoolYear: schoolYearOf(NOW),
    });
  });

  it('is idempotent for students already attached', async () => {
    await add();
    await expect(add({ studentIds: ['s1', 's2', 's3'] })).resolves.toEqual({
      added: 1,
      skipped: [],
    });
    expect(logs()).toHaveLength(3);
  });

  it('skips a student ClassLink does not list in the class and names it back', async () => {
    await expect(add({ studentIds: ['s1', 'intruder'] })).resolves.toEqual({
      added: 1,
      skipped: ['intruder'],
    });
    expect(grants()).toHaveLength(1);
  });

  it('refuses odd ids', async () => {
    await expect(add({ rosterId: '..' })).rejects.toThrow(/Missing class/);
    await expect(add({ studentIds: ['a__b'] })).rejects.toThrow(
      /Missing student/
    );
  });

  it('refuses a hand-made roster (S11) and a roster the caller does not own', async () => {
    await expect(add({ rosterId: 'local' })).rejects.toThrow(/ClassLink/);
    await expect(add({}, otherTeacher)).rejects.toThrow(/gone/);
  });

  it('refuses when ClassLink does not list the caller as the teacher', async () => {
    await db.doc('users/t1/rosters/r9').set({
      origin: 'classlink',
      classlinkClassId: 'someone-elses-class',
    });
    await expect(add({ rosterId: 'r9' })).rejects.toThrow(/teacher/);
  });

  it('refuses non-staff, outside and self emails', async () => {
    await expect(add({ staffEmail: 'kid@orono.k12.mn.us' })).rejects.toThrow(
      /not a staff member/
    );
    await expect(add({ staffEmail: 'nobody@orono.k12.mn.us' })).rejects.toThrow(
      /not a staff member/
    );
    await expect(add({ staffEmail: 'x@gmail.com' })).rejects.toThrow(
      /not a staff member/
    );
    await expect(add({ staffEmail: T })).rejects.toThrow(/already/);
  });

  it('refuses students, anonymous callers and callers without the flag', async () => {
    await expect(add({}, who('t1', T, { studentRole: true }))).rejects.toThrow(
      /staff account/
    );
    await expect(add({}, who('t1', T, { anonymous: true }))).rejects.toThrow(
      /staff account/
    );
    await db.doc('global_permissions/support-staff').set({ enabled: false });
    await expect(add()).rejects.toThrow(/not on/);
  });

  it('uses mock test classes only where they are open', async () => {
    const mock = {
      rosterId: 'mock',
      studentIds: ['test:kid1@orono.k12.mn.us'],
    };
    await expect(add(mock)).rejects.toThrow(/ClassLink/);
    mockOpen = true;
    await expect(add(mock)).resolves.toEqual({ added: 1, skipped: [] });
    await expect(
      add({ rosterId: 'mock', studentIds: ['test:kid2@orono.k12.mn.us'] })
    ).resolves.toEqual({ added: 0, skipped: ['test:kid2@orono.k12.mn.us'] });
    await db.doc(`organizations/${ORG}/members/${T}`).delete();
    await expect(add(mock)).rejects.toThrow(/ClassLink/);
  });
});

describe('suggestSupportStaffStudentsV1', () => {
  const suggest = (over: Record<string, unknown> = {}, caller = teacher) =>
    handleSuggestSupportStaffStudents(
      db,
      caller,
      { rosterId: 'r1', staffEmail: STAFF, ...over },
      deps
    );

  it('returns only this Class’s students who are in the staff member’s own classes', async () => {
    await expect(suggest()).resolves.toEqual({ studentIds: ['s2', 's3'] });
    await expect(suggest({ staffEmail: OTHER })).resolves.toEqual({
      studentIds: [],
    });
  });

  it('suggests nothing on a mock class and refuses what add refuses', async () => {
    mockOpen = true;
    await expect(suggest({ rosterId: 'mock' })).resolves.toEqual({
      studentIds: [],
    });
    await expect(suggest({ rosterId: 'local' })).rejects.toThrow(
      'Only ClassLink classes.'
    );
    await expect(suggest({}, otherTeacher)).rejects.toThrow();
    await expect(
      suggest({ staffEmail: 'kid@orono.k12.mn.us' })
    ).rejects.toThrow('not a staff member');
  });
});

describe('removeSupportStaffV1', () => {
  beforeEach(async () => {
    await add({ studentIds: ['s1', 's2', 's3'] });
    const id = supportStaffGrantId(OTHER, 't1', 'r1', 's1');
    await db.doc(`${SUPPORT_STAFF_GRANTS_COLLECTION}/${id}`).set({
      staffEmail: OTHER,
      teacherUid: 't1',
      rosterId: 'r1',
      classlinkClassId: CLASS,
      studentSourcedId: 's1',
      route: 'admin',
      approval: 'approved',
      caseloadId: 'c1',
      addedByEmail: 'admin@orono.k12.mn.us',
      addedAt: NOW,
      schoolYear: schoolYearOf(NOW),
    });
  });

  it('lets the teacher remove one student or all of a staff member’s students', async () => {
    await expect(
      handleRemoveSupportStaff(
        db,
        teacher,
        { rosterId: 'r1', staffEmail: STAFF, studentIds: ['s2'] },
        deps
      )
    ).resolves.toEqual({ removed: 1, kept: 0 });
    await expect(
      handleRemoveSupportStaff(
        db,
        teacher,
        { rosterId: 'r1', staffEmail: STAFF },
        deps
      )
    ).resolves.toEqual({ removed: 2, kept: 0 });
    expect(logs().filter((l) => l.action === 'grant-removed')).toHaveLength(3);
  });

  it('does not let the teacher remove admin-added staff (S13)', async () => {
    await expect(
      handleRemoveSupportStaff(
        db,
        teacher,
        { rosterId: 'r1', staffEmail: OTHER },
        deps
      )
    ).rejects.toThrow(/admin/);
  });

  it('lets staff remove themselves; an admin grant is declined, not deleted', async () => {
    await expect(
      handleRemoveSupportStaff(
        db,
        otherTeacher,
        { teacherUid: 't1', rosterId: 'r1', staffEmail: OTHER },
        deps
      )
    ).resolves.toEqual({ removed: 1, kept: 0 });
    const id = supportStaffGrantId(OTHER, 't1', 'r1', 's1');
    expect(
      db.dump().get(`${SUPPORT_STAFF_GRANTS_COLLECTION}/${id}`)
    ).toMatchObject({ route: 'admin', approval: 'declined' });
    expect(logs().some((l) => l.action === 'grant-declined')).toBe(true);
  });

  it('turns an admin grant into the teacher’s own when the teacher adds the same student', async () => {
    for (const approval of ['approved', 'declined']) {
      const id = supportStaffGrantId(OTHER, 't1', 'r1', 's1');
      await db.doc(`${SUPPORT_STAFF_GRANTS_COLLECTION}/${id}`).update({
        route: 'admin',
        approval,
        caseloadId: 'c1',
      });
      await expect(
        add({ staffEmail: OTHER, studentIds: ['s1'] })
      ).resolves.toEqual({ added: 1, skipped: [] });
      expect(
        db.dump().get(`${SUPPORT_STAFF_GRANTS_COLLECTION}/${id}`)
      ).toMatchObject({
        route: 'teacher',
        approval: 'approved',
        caseloadId: null,
      });
    }
  });

  it('does not let another teacher or staff member remove anyone else', async () => {
    await expect(
      handleRemoveSupportStaff(
        db,
        otherTeacher,
        { teacherUid: 't1', rosterId: 'r1', staffEmail: STAFF },
        deps
      )
    ).rejects.toThrow(/Only the class teacher/);
  });

  it('lets a district admin remove admin-added staff', async () => {
    await seedAdmins();
    await expect(
      handleRemoveSupportStaff(
        db,
        who('a1', BOSS),
        { teacherUid: 't1', rosterId: 'r1', staffEmail: OTHER },
        deps
      )
    ).resolves.toEqual({ removed: 1, kept: 0 });
  });

  it('lets a building admin remove grants only for students in their building', async () => {
    await seedAdmins();
    const principal = who('a2', PRINCIPAL);
    const before = grants().length;
    const logCount = logs().length;
    await expect(
      handleRemoveSupportStaff(
        db,
        principal,
        { teacherUid: 't1', rosterId: 'r1', staffEmail: STAFF },
        deps
      )
    ).rejects.toThrow(/not in your building/);
    expect(grants()).toHaveLength(before);
    expect(logs()).toHaveLength(logCount);
    await expect(
      handleRemoveSupportStaff(
        db,
        principal,
        {
          teacherUid: 't1',
          rosterId: 'r1',
          staffEmail: STAFF,
          studentIds: ['s1'],
        },
        deps
      )
    ).resolves.toEqual({ removed: 1, kept: 0 });
    expect(grants()).toHaveLength(before - 1);
  });

  it('treats an admins doc without a live admin role as no admin', async () => {
    await db
      .doc(`admins/${OTHER}`)
      .set({ roleId: 'building_admin', orgId: ORG });
    await expect(
      handleRemoveSupportStaff(
        db,
        otherTeacher,
        { teacherUid: 't1', rosterId: 'r1', staffEmail: STAFF },
        deps
      )
    ).rejects.toThrow(/Only the class teacher/);
  });
});

describe('listSupportStaffV1', () => {
  it('groups the Class’s grants by staff member, for the teacher only', async () => {
    await add();
    const out = await handleListSupportStaff(
      db,
      teacher,
      { rosterId: 'r1' },
      deps
    );
    expect(out.staff).toHaveLength(1);
    expect(out.staff[0].staffEmail).toBe(STAFF);
    expect(out.staff[0].students.map((s) => s.studentSourcedId).sort()).toEqual(
      ['s1', 's2']
    );
    await expect(
      handleListSupportStaff(db, para, { rosterId: 'r1' }, deps)
    ).rejects.toThrow(/gone/);
  });

  it('leaves out last school year’s grants', async () => {
    await add();
    const later = { ...deps, now: () => Date.UTC(2027, 8, 1) };
    const out = await handleListSupportStaff(
      db,
      teacher,
      { rosterId: 'r1' },
      later
    );
    expect(out.staff).toEqual([]);
  });
});

describe('listSupportStaffLogV1', () => {
  it('lets the teacher read the Class record and staff read their own, newest first', async () => {
    await add({ studentIds: ['s1'] });
    await handleRemoveSupportStaff(
      db,
      teacher,
      { rosterId: 'r1', staffEmail: STAFF },
      deps
    );
    const forTeacher = await handleListSupportStaffLog(
      db,
      teacher,
      { rosterId: 'r1' },
      deps
    );
    expect(forTeacher.entries.map((e) => e.action).sort()).toEqual([
      'grant-added',
      'grant-removed',
    ]);
    const forStaff = await handleListSupportStaffLog(
      db,
      para,
      { staffEmail: STAFF },
      deps
    );
    expect(forStaff.entries).toHaveLength(2);
  });

  it('gives the teacher and attached staff one student’s record, and nobody else', async () => {
    await add({ studentIds: ['s1', 's2'] });
    const one = { studentSourcedId: 's1' };
    for (const caller of [teacher, para]) {
      const { entries } = await handleListSupportStaffLog(
        db,
        caller,
        one,
        deps
      );
      expect(entries.map((e) => e.studentSourcedId)).toEqual(['s1']);
    }
    const other = await handleListSupportStaffLog(db, otherTeacher, one, deps);
    expect(other.entries).toEqual([]);
  });

  it('refuses another person’s record and another teacher’s Class', async () => {
    await add();
    await expect(
      handleListSupportStaffLog(db, otherTeacher, { staffEmail: STAFF }, deps)
    ).rejects.toThrow(/own record/);
    await expect(
      handleListSupportStaffLog(db, otherTeacher, { rosterId: 'r1' }, deps)
    ).rejects.toThrow(/gone/);
  });

  it('gives a district admin another person’s record and refuses a building admin', async () => {
    await add();
    await seedAdmins();
    const { entries } = await handleListSupportStaffLog(
      db,
      who('a1', BOSS),
      { staffEmail: STAFF },
      deps
    );
    expect(entries).toHaveLength(2);
    await expect(
      handleListSupportStaffLog(
        db,
        who('a2', PRINCIPAL),
        { staffEmail: STAFF },
        deps
      )
    ).rejects.toThrow(/own record/);
  });
});

describe('supportStaffRosterDeleted', () => {
  it('removes the deleted class’s grants and records each removal', async () => {
    await add();
    await expect(handleRosterDeleted(db, 't1', 'r1', T, NOW)).resolves.toBe(2);
    expect(grants()).toHaveLength(0);
    expect(
      logs().filter(
        (l) =>
          l.action === 'grant-removed' &&
          (l.detail as Record<string, unknown>).reason === 'class-deleted'
      )
    ).toHaveLength(2);
  });
});
