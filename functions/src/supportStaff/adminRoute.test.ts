import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from '../testing/stubFirestore';
import {
  expandCaseload,
  gradeRange,
  removeCaseload,
  resolveAdminScope,
  respondToRequests,
  safeNameQuery,
  scopeCovers,
  staffClassLinkStudents,
  studentInGrades,
  withMockClasses,
  type AdminRouteDeps,
  type CaseloadStudent,
} from './adminRoute';
import { runCaseloadSync } from './adminRouteCallables';
import {
  schoolYearOf,
  supportStaffCaseloadId,
  supportStaffGrantId,
  type SupportStaffCaseloadEntry,
} from './shared.gen';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const STAFF = 'case.manager@orono.k12.mn.us';
const SID = 'stu-1';
const CASELOAD = supportStaffCaseloadId(STAFF, SID);
const entry: SupportStaffCaseloadEntry = {
  staffEmail: STAFF,
  studentSourcedId: SID,
  buildingId: null,
  addedByEmail: 'admin@orono.k12.mn.us',
  addedAt: NOW,
  schoolYear: YEAR,
};

const student = (grades: string[]): CaseloadStudent => ({
  sourcedId: SID,
  givenName: 'Ana',
  familyName: 'Lee',
  grades,
});

function fakeDeps(over: Partial<AdminRouteDeps> = {}): AdminRouteDeps {
  return {
    fetchStudent: () => Promise.resolve(student(['07'])),
    studentClassIds: () => Promise.resolve(['math-7', 'sci-7']),
    teacherClassIds: (email) =>
      Promise.resolve(
        email === 'math@orono.k12.mn.us'
          ? new Set(['math-7'])
          : email === 'sci@orono.k12.mn.us'
            ? new Set(['sci-7'])
            : null
      ),
    teacherClasses: (email) =>
      Promise.resolve(
        email === 'math@orono.k12.mn.us'
          ? [{ sourcedId: 'math-7', title: 'Math 7' }]
          : email === 'case.mgr@orono.k12.mn.us'
            ? [
                { sourcedId: 'math-7', title: 'Math 7' },
                { sourcedId: 'cl-02', title: 'Caseload' },
                { sourcedId: 'sci-7', title: 'Science 7 S2' },
              ]
            : null
      ),
    searchStudents: () => Promise.resolve([]),
    classStudents: () => Promise.resolve([]),
    emailForUid: (uid) =>
      Promise.resolve(
        (
          {
            tMath: 'math@orono.k12.mn.us',
            tSci: 'sci@orono.k12.mn.us',
            tFake: 'fake@orono.k12.mn.us',
          } as Record<string, string>
        )[uid] ?? null
      ),
    ...over,
  };
}

const rosters = {
  [`support_staff_caseload/${CASELOAD}`]: { ...entry },
  'users/tMath/rosters/r1': { classlinkClassId: 'math-7' },
  'users/tSci/rosters/r2': { classlinkClassId: 'sci-7' },
  // A teacher who copied someone else's class id: ClassLink doesn't confirm them.
  'users/tFake/rosters/r3': { classlinkClassId: 'math-7' },
};

const grantPath = (teacher: string, roster: string) =>
  `support_staff_grants/${supportStaffGrantId(STAFF, teacher, roster, SID)}`;

const asDb = (db: unknown) => db as Firestore;

describe('grade scope', () => {
  it('reads building grade labels', () => {
    expect(gradeRange('K-2')).toEqual([0, 2]);
    expect(gradeRange('9-12')).toEqual([9, 12]);
    expect(gradeRange('6–8')).toEqual([6, 8]);
    expect(gradeRange('PK')).toEqual([-1, -1]);
    expect(gradeRange('')).toBeNull();
    expect(gradeRange('12-9')).toBeNull();
  });

  it('matches ClassLink grades to building ranges', () => {
    expect(studentInGrades(['07'], [[6, 8]])).toBe(true);
    expect(studentInGrades(['KG'], [[0, 2]])).toBe(true);
    expect(studentInGrades(['09'], [[6, 8]])).toBe(false);
    expect(studentInGrades([], [[0, 12]])).toBe(false);
  });

  it('gives a building admin only their buildings and a district admin everyone', async () => {
    const { db } = makeStubFirestore({
      'organizations/orono/members/ba@x.org': {
        roleId: 'building_admin',
        status: 'active',
        buildingIds: ['middle'],
      },
      'organizations/orono/buildings/middle': { grades: '6-8' },
      'organizations/orono/members/da@x.org': {
        roleId: 'domain_admin',
        status: 'active',
      },
      'organizations/orono/members/t@x.org': { roleId: 'teacher' },
    });
    const ba = await resolveAdminScope(asDb(db), 'ba@x.org');
    expect(scopeCovers(ba, student(['07']))).toBe(true);
    expect(scopeCovers(ba, student(['10']))).toBe(false);
    const da = await resolveAdminScope(asDb(db), 'da@x.org');
    expect(scopeCovers(da, student(['10']))).toBe(true);
    await expect(resolveAdminScope(asDb(db), 't@x.org')).rejects.toThrow(
      'Admins only.'
    );
  });

  it('keeps search text out of the OneRoster filter syntax', () => {
    expect(safeNameQuery("O'Brien")).toBe("O''Brien");
    expect(safeNameQuery('Lee')).toBe('Lee');
    expect(safeNameQuery("x' OR role='teacher")).toBeNull();
    expect(safeNameQuery('a')).toBeNull();
  });
});

describe('expandCaseload', () => {
  it('adds a grant per confirmed teacher roster and skips unconfirmed ones', async () => {
    const stub = makeStubFirestore({ ...rosters });
    const r = await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      entry.addedByEmail,
      NOW
    );
    expect(r).toEqual({ added: 2, removed: 0 });
    expect(stub.get(grantPath('tMath', 'r1'))).toMatchObject({
      route: 'admin',
      approval: 'approved',
      teacherNoticePending: true,
      caseloadId: CASELOAD,
      classlinkClassId: 'math-7',
      schoolYear: YEAR,
    });
    expect(stub.has(grantPath('tFake', 'r3'))).toBe(false);
    const logs = [...stub.store.keys()].filter((k) =>
      k.startsWith('support_staff_log/')
    );
    expect(logs).toHaveLength(2);
  });

  it('leaves each teacher pending under Approval and nothing to notice under Silent', async () => {
    const a = makeStubFirestore({ ...rosters });
    await expandCaseload(
      asDb(a.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'approval',
      'x',
      NOW
    );
    expect(a.get(grantPath('tSci', 'r2'))).toMatchObject({
      approval: 'pending',
      teacherNoticePending: false,
    });
    const s = makeStubFirestore({ ...rosters });
    await expandCaseload(
      asDb(s.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'silent',
      'x',
      NOW
    );
    expect(s.get(grantPath('tSci', 'r2'))).toMatchObject({
      approval: 'approved',
      teacherNoticePending: false,
    });
  });

  it('never overwrites a teacher-added or declined grant', async () => {
    const stub = makeStubFirestore({
      ...rosters,
      [grantPath('tMath', 'r1')]: {
        route: 'teacher',
        approval: 'approved',
        caseloadId: null,
        schoolYear: YEAR,
      },
      [grantPath('tSci', 'r2')]: {
        route: 'admin',
        approval: 'declined',
        caseloadId: CASELOAD,
        schoolYear: YEAR,
      },
    });
    const r = await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    expect(r).toEqual({ added: 0, removed: 0 });
    expect(stub.get(grantPath('tMath', 'r1'))).toMatchObject({
      route: 'teacher',
    });
    expect(stub.get(grantPath('tSci', 'r2'))).toMatchObject({
      approval: 'declined',
    });
  });

  it('drops the grant for a Class the student left', async () => {
    const stub = makeStubFirestore({ ...rosters });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    const r = await expandCaseload(
      asDb(stub.db),
      fakeDeps({ studentClassIds: () => Promise.resolve(['math-7']) }),
      CASELOAD,
      entry,
      'notice',
      'classlink-sync',
      NOW
    );
    expect(r).toEqual({ added: 0, removed: 1 });
    expect(stub.has(grantPath('tSci', 'r2'))).toBe(false);
    expect(stub.has(grantPath('tMath', 'r1'))).toBe(true);
  });

  it('writes nothing when ClassLink fails, so an outage never prunes', async () => {
    const stub = makeStubFirestore({ ...rosters });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    const before = stub.writes.length;
    await expect(
      expandCaseload(
        asDb(stub.db),
        fakeDeps({ teacherClassIds: () => Promise.reject(new Error('down')) }),
        CASELOAD,
        entry,
        'notice',
        'x',
        NOW
      )
    ).rejects.toThrow('down');
    expect(stub.writes.length).toBe(before);
  });

  it('never attaches staff to a Class they teach themselves', async () => {
    const stub = makeStubFirestore({
      ...rosters,
      [`support_staff_caseload/${supportStaffCaseloadId('math@orono.k12.mn.us', SID)}`]:
        { ...entry, staffEmail: 'math@orono.k12.mn.us' },
    });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      supportStaffCaseloadId('math@orono.k12.mn.us', SID),
      { ...entry, staffEmail: 'math@orono.k12.mn.us' },
      'notice',
      'x',
      NOW
    );
    expect(
      stub.has(
        `support_staff_grants/${supportStaffGrantId('math@orono.k12.mn.us', 'tMath', 'r1', SID)}`
      )
    ).toBe(false);
  });
});

describe('expandCaseload guards', () => {
  it('writes nothing once the entry is removed mid-expansion', async () => {
    const stub = makeStubFirestore({ ...rosters });
    const d = fakeDeps({
      studentClassIds: async () => {
        await stub.db.doc(`support_staff_caseload/${CASELOAD}`).delete();
        return ['math-7', 'sci-7'];
      },
    });
    const r = await expandCaseload(
      asDb(stub.db),
      d,
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    expect(r).toEqual({ added: 0, removed: 0 });
    expect(stub.has(grantPath('tMath', 'r1'))).toBe(false);
  });

  it('refuses to prune everything when ClassLink lists no classes for a known student', async () => {
    const stub = makeStubFirestore({ ...rosters });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    await expect(
      expandCaseload(
        asDb(stub.db),
        fakeDeps({ studentClassIds: () => Promise.resolve([]) }),
        CASELOAD,
        entry,
        'notice',
        'x',
        NOW
      )
    ).rejects.toThrow('no classes');
    expect(stub.has(grantPath('tMath', 'r1'))).toBe(true);
    const gone = await expandCaseload(
      asDb(stub.db),
      fakeDeps({
        studentClassIds: () => Promise.resolve([]),
        fetchStudent: () => Promise.resolve(null),
      }),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    expect(gone).toEqual({ added: 0, removed: 2 });
  });

  it('replaces a grant left over from last school year', async () => {
    const stub = makeStubFirestore({
      ...rosters,
      [grantPath('tMath', 'r1')]: {
        route: 'teacher',
        approval: 'approved',
        schoolYear: '2025-26',
      },
    });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    expect(stub.get(grantPath('tMath', 'r1'))).toMatchObject({
      route: 'admin',
      schoolYear: YEAR,
    });
  });
});

describe('removeCaseload', () => {
  it('removes the entry and every grant expanded from it, leaving teacher grants', async () => {
    const other = `support_staff_grants/${supportStaffGrantId(STAFF, 'tOther', 'r9', SID)}`;
    const stub = makeStubFirestore({
      ...rosters,
      [`support_staff_caseload/${CASELOAD}`]: { ...entry },
      [other]: { route: 'teacher', caseloadId: null },
    });
    await expandCaseload(
      asDb(stub.db),
      fakeDeps(),
      CASELOAD,
      entry,
      'notice',
      'x',
      NOW
    );
    const removed = await removeCaseload(
      asDb(stub.db),
      CASELOAD,
      'admin@x.org',
      NOW
    );
    expect(removed).toBe(2);
    expect(stub.has(`support_staff_caseload/${CASELOAD}`)).toBe(false);
    expect(stub.has(grantPath('tMath', 'r1'))).toBe(false);
    expect(stub.has(other)).toBe(true);
    const actions = [...stub.store.entries()]
      .filter(([k]) => k.startsWith('support_staff_log/'))
      .map(([, v]) => v.action);
    expect(actions).toContain('caseload-removed');
  });
});

describe('respondToRequests', () => {
  const seed = () =>
    makeStubFirestore({
      [grantPath('tMath', 'r1')]: {
        teacherUid: 'tMath',
        route: 'admin',
        approval: 'pending',
        teacherNoticePending: false,
        schoolYear: YEAR,
        staffEmail: STAFF,
      },
      [grantPath('tSci', 'r2')]: {
        teacherUid: 'tSci',
        route: 'admin',
        approval: 'approved',
        teacherNoticePending: true,
        schoolYear: YEAR,
        staffEmail: STAFF,
      },
    });
  const id = (p: string) => p.split('/')[1];

  it('lets only the Class teacher approve a pending grant', async () => {
    const stub = seed();
    const ids = [id(grantPath('tMath', 'r1')), id(grantPath('tSci', 'r2'))];
    expect(
      await respondToRequests(
        asDb(stub.db),
        'tSci',
        'sci@x.org',
        [ids[0]],
        'approve',
        NOW
      )
    ).toEqual({ changed: 0 });
    expect(
      await respondToRequests(
        asDb(stub.db),
        'tMath',
        'math@x.org',
        ids,
        'approve',
        NOW
      )
    ).toEqual({ changed: 1 });
    expect(stub.get(grantPath('tMath', 'r1'))).toMatchObject({
      approval: 'approved',
    });
    expect(stub.get(grantPath('tSci', 'r2'))).toMatchObject({
      teacherNoticePending: true,
    });
  });

  it('declines and dismisses', async () => {
    const stub = seed();
    await respondToRequests(
      asDb(stub.db),
      'tMath',
      'm',
      [id(grantPath('tMath', 'r1'))],
      'decline',
      NOW
    );
    expect(stub.get(grantPath('tMath', 'r1'))).toMatchObject({
      approval: 'declined',
    });
    await respondToRequests(
      asDb(stub.db),
      'tSci',
      's',
      [id(grantPath('tSci', 'r2'))],
      'dismiss',
      NOW
    );
    expect(stub.get(grantPath('tSci', 'r2'))).toMatchObject({
      approval: 'approved',
      teacherNoticePending: false,
    });
  });

  it('never lets a teacher answer a teacher-route grant', async () => {
    const stub = makeStubFirestore({
      [grantPath('tMath', 'r1')]: {
        teacherUid: 'tMath',
        route: 'teacher',
        approval: 'pending',
        schoolYear: YEAR,
      },
    });
    expect(
      await respondToRequests(
        asDb(stub.db),
        'tMath',
        'm',
        [id(grantPath('tMath', 'r1'))],
        'approve',
        NOW
      )
    ).toEqual({ changed: 0 });
  });
});

describe('runCaseloadSync', () => {
  it('re-expands every entry of this year and counts failures without stopping', async () => {
    const other = supportStaffCaseloadId(STAFF, 'stu-2');
    const stub = makeStubFirestore({
      ...rosters,
      [`support_staff_caseload/${CASELOAD}`]: { ...entry },
      [`support_staff_caseload/${other}`]: {
        ...entry,
        studentSourcedId: 'stu-2',
      },
      'support_staff_caseload/old': { ...entry, schoolYear: '2025-26' },
    });
    const summary = await runCaseloadSync(
      asDb(stub.db),
      fakeDeps({
        studentClassIds: (sid) =>
          sid === 'stu-2'
            ? Promise.reject(new Error('down'))
            : Promise.resolve(['math-7']),
      }),
      () => NOW
    );
    expect(summary).toMatchObject({ entries: 2, added: 1, errors: 1 });
  });

  it('deletes admin grants whose entry is gone', async () => {
    const orphan = `support_staff_grants/${supportStaffGrantId(STAFF, 'tX', 'rX', 'stu-9')}`;
    const stub = makeStubFirestore({
      [orphan]: {
        route: 'admin',
        caseloadId: 'gone',
        addedAt: NOW - 1000,
        schoolYear: YEAR,
      },
    });
    await runCaseloadSync(asDb(stub.db), fakeDeps(), () => NOW);
    expect(stub.has(orphan)).toBe(false);
  });
});

describe('withMockClasses', () => {
  it('finds and expands mock-class students on dev', async () => {
    const key = 'test:kid1@orono.k12.mn.us';
    const stub = makeStubFirestore({
      'organizations/orono/testClasses/mock-a': {
        memberEmails: ['Kid1@orono.k12.mn.us'],
      },
      'users/tMath/rosters/r5': { testClassId: 'mock-a' },
      [`support_staff_caseload/${supportStaffCaseloadId(STAFF, key)}`]: {
        ...entry,
        studentSourcedId: key,
      },
    });
    const d = withMockClasses(asDb(stub.db), fakeDeps());
    expect((await d.searchStudents('kid1')).map((s) => s.sourcedId)).toEqual([
      key,
    ]);
    expect(await d.fetchStudent(key)).toMatchObject({ sourcedId: key });
    const id = supportStaffCaseloadId(STAFF, key);
    await expandCaseload(
      asDb(stub.db),
      d,
      id,
      { ...entry, studentSourcedId: key },
      'notice',
      'x',
      NOW
    );
    expect(
      stub.get(
        `support_staff_grants/${supportStaffGrantId(STAFF, 'tMath', 'r5', key)}`
      )
    ).toMatchObject({ classlinkClassId: 'mock-a', studentSourcedId: key });
  });

  it("expands only into an admin's mock class when not open", async () => {
    const key = 'test:kid1@orono.k12.mn.us';
    const id = supportStaffCaseloadId(STAFF, key);
    const mockEntry = { ...entry, studentSourcedId: key };
    const stub = makeStubFirestore({
      'organizations/orono/testClasses/mock-a': {
        memberEmails: ['kid1@orono.k12.mn.us'],
      },
      'admins/math@orono.k12.mn.us': {},
      'users/tMath/rosters/r5': { testClassId: 'mock-a' },
      'users/tSci/rosters/r6': { testClassId: 'mock-a' },
      [`support_staff_caseload/${id}`]: mockEntry,
    });
    const d = withMockClasses(asDb(stub.db), fakeDeps(), false);
    expect((await d.searchStudents('kid1')).map((s) => s.sourcedId)).toEqual([
      key,
    ]);
    await expandCaseload(asDb(stub.db), d, id, mockEntry, 'notice', 'x', NOW);
    expect(
      stub.has(
        `support_staff_grants/${supportStaffGrantId(STAFF, 'tMath', 'r5', key)}`
      )
    ).toBe(true);
    expect(
      stub.has(
        `support_staff_grants/${supportStaffGrantId(STAFF, 'tSci', 'r6', key)}`
      )
    ).toBe(false);
  });
});

describe('staffClassLinkStudents', () => {
  const kid = (id: string, grade: string): CaseloadStudent => ({
    sourcedId: id,
    givenName: id,
    familyName: 'Kid',
    grades: [grade],
  });
  const d = fakeDeps({
    classStudents: (classId) =>
      Promise.resolve(
        classId === 'math-7'
          ? [kid('a', '07'), kid('b', '02')]
          : [kid('a', '07'), kid('c', '08')]
      ),
  });

  it("lists each student in the staff member's classes once", async () => {
    const found = await staffClassLinkStudents(
      d,
      { kind: 'district' },
      'math@orono.k12.mn.us'
    );
    expect(found?.map((s) => s.sourcedId)).toEqual(['a', 'b']);
  });

  it('lists only the Caseload class when the staff member has one', async () => {
    const withCaseload = fakeDeps({
      teacherClasses: d.teacherClasses,
      classStudents: (classId) =>
        Promise.resolve(
          classId === 'cl-02'
            ? [kid('x', '10'), kid('y', '11')]
            : [kid('a', '07'), kid('c', '08')]
        ),
    });
    const found = await staffClassLinkStudents(
      withCaseload,
      { kind: 'district' },
      'case.mgr@orono.k12.mn.us'
    );
    expect(found?.map((s) => s.sourcedId)).toEqual(['x', 'y']);
  });

  it('matches "Case Load" and a section suffix in the class title', async () => {
    const seen: string[] = [];
    await staffClassLinkStudents(
      fakeDeps({
        teacherClasses: () =>
          Promise.resolve([
            { sourcedId: 'eng', title: 'English 10' },
            { sourcedId: 'cl', title: 'Case Load - 02' },
          ]),
        classStudents: (classId) => {
          seen.push(classId);
          return Promise.resolve([]);
        },
      }),
      { kind: 'district' },
      'case.mgr@orono.k12.mn.us'
    );
    expect(seen).toEqual(['cl']);
  });

  it("keeps a building admin to their buildings' grades", async () => {
    const found = await staffClassLinkStudents(
      d,
      { kind: 'building', buildingIds: ['ms'], ranges: [[6, 8]] },
      'math@orono.k12.mn.us'
    );
    expect(found?.map((s) => s.sourcedId)).toEqual(['a']);
  });

  it('returns null for someone ClassLink does not list as staff', async () => {
    expect(
      await staffClassLinkStudents(
        d,
        { kind: 'district' },
        'nobody@orono.k12.mn.us'
      )
    ).toBeNull();
  });

  it('throws on an outage rather than returning an empty list', async () => {
    await expect(
      staffClassLinkStudents(
        fakeDeps({ classStudents: () => Promise.reject(new Error('down')) }),
        { kind: 'district' },
        'math@orono.k12.mn.us'
      )
    ).rejects.toThrow('down');
  });
});
