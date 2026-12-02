import { describe, it, expect, beforeEach } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from '../testing/stubFirestore';
import {
  __resetClassStillTaughtCache,
  cachedClassStudentIds,
  cachedTeacherClassIds,
  classChecker,
  classStillTaught,
} from './classStillTaught';

const grant = {
  teacherUid: 't1',
  rosterId: 'r1',
  classlinkClassId: 'c1',
  studentSourcedId: 's1',
};
const deps = (
  ids: string[] | null,
  email: string | null = 'T@x.org',
  students: string[] = ['s1']
) => ({
  teacherEmail: () => Promise.resolve(email),
  teacherClassIds: () => Promise.resolve(ids ? new Set(ids) : null),
  classStudentIds: () => Promise.resolve(new Set(students)),
});

describe('classStillTaught', () => {
  beforeEach(() => __resetClassStillTaughtCache());

  it('passes while the roster exists and ClassLink lists the teacher', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { classlinkClassId: 'c1' },
    });
    await expect(
      classStillTaught(db as unknown as Firestore, grant, deps(['c1']))
    ).resolves.toBe(true);
  });

  it.each([
    ['the roster is gone', {}, deps(['c1'])],
    [
      'the roster now points at another class',
      { 'users/t1/rosters/r1': { classlinkClassId: 'c2' } },
      deps(['c1', 'c2']),
    ],
    [
      'ClassLink dropped the teacher',
      { 'users/t1/rosters/r1': { classlinkClassId: 'c1' } },
      deps(['c2']),
    ],
    [
      'ClassLink does not list them as staff',
      { 'users/t1/rosters/r1': { classlinkClassId: 'c1' } },
      deps(null),
    ],
    [
      'the teacher account is gone',
      { 'users/t1/rosters/r1': { classlinkClassId: 'c1' } },
      deps(['c1'], null),
    ],
    [
      'ClassLink no longer enrolls the student',
      { 'users/t1/rosters/r1': { classlinkClassId: 'c1' } },
      deps(['c1'], 'T@x.org', ['s2']),
    ],
  ])('fails when %s', async (_label, seed, d) => {
    const { db } = makeStubFirestore(seed);
    await expect(
      classStillTaught(db as unknown as Firestore, grant, d)
    ).resolves.toBe(false);
  });

  it('throws when ClassLink cannot list the class students', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { classlinkClassId: 'c1' },
    });
    await expect(
      classStillTaught(db as unknown as Firestore, grant, {
        ...deps(['c1']),
        classStudentIds: () => Promise.reject(new Error('down')),
      })
    ).rejects.toThrow('down');
  });

  it('caches class enrollment but not a failed lookup', async () => {
    let calls = 0;
    const load = cachedClassStudentIds(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('down'))
        : Promise.resolve(new Set(['s1']));
    });
    await expect(load('c1')).rejects.toThrow('down');
    await expect(load('c1')).resolves.toEqual(new Set(['s1']));
    await load('c1');
    expect(calls).toBe(2);
  });

  it('trusts the roster for a mock class', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { testClassId: 'c1' },
    });
    await expect(
      classStillTaught(db as unknown as Firestore, grant, {
        ...deps(null),
        mockClasses: true,
      })
    ).resolves.toBe(true);
  });

  it('trusts a real mock class off the dev project', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { testClassId: 'c1' },
      'organizations/orono/testClasses/c1': { memberEmails: [] },
    });
    await expect(
      classStillTaught(db as unknown as Firestore, grant, {
        ...deps(null),
        mockClasses: false,
      })
    ).resolves.toBe(true);
  });

  it('ignores a teacher-written testClassId that names no mock class', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { testClassId: 'c1' },
    });
    await expect(
      classStillTaught(db as unknown as Firestore, grant, {
        ...deps(null),
        mockClasses: false,
      })
    ).resolves.toBe(false);
  });

  it('checks a Class once for all its students', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { classlinkClassId: 'c1' },
    });
    const calls = { email: 0, classes: 0, students: 0 };
    const check = classChecker(db as unknown as Firestore, {
      teacherEmail: () => {
        calls.email += 1;
        return Promise.resolve('T@x.org');
      },
      teacherClassIds: () => {
        calls.classes += 1;
        return Promise.resolve(new Set(['c1']));
      },
      classStudentIds: () => {
        calls.students += 1;
        return Promise.resolve(new Set(['s1', 's2', 's3']));
      },
    });
    const sids = ['s1', 's2', 's3', 's4', 's5'];
    const res = await Promise.all(
      sids.map((sid) => check({ ...grant, studentSourcedId: sid }))
    );
    expect(res).toEqual([true, true, true, false, false]);
    expect(calls).toEqual({ email: 1, classes: 1, students: 1 });
  });

  it('rejects every student of a Class ClassLink cannot answer for', async () => {
    const { db } = makeStubFirestore({
      'users/t1/rosters/r1': { classlinkClassId: 'c1' },
    });
    const check = classChecker(db as unknown as Firestore, {
      ...deps(['c1']),
      classStudentIds: () => Promise.reject(new Error('down')),
    });
    await expect(check(grant)).rejects.toThrow('down');
  });

  it('shares an in-flight teacher lookup and drops a failed one', async () => {
    let calls = 0;
    const load = cachedTeacherClassIds(() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('down'))
        : Promise.resolve(new Set(['c1']));
    });
    const [a, b] = [load('b@x.org'), load('b@x.org')];
    await expect(a).rejects.toThrow('down');
    await expect(b).rejects.toThrow('down');
    expect(calls).toBe(1);
    await expect(load('b@x.org')).resolves.toEqual(new Set(['c1']));
    expect(calls).toBe(2);
  });

  it('caches the ClassLink lookup for a while', async () => {
    let calls = 0;
    let now = 0;
    const load = cachedTeacherClassIds(
      () => {
        calls += 1;
        return Promise.resolve(new Set(['c1']));
      },
      () => now
    );
    await load('a@x.org');
    await load('a@x.org');
    expect(calls).toBe(1);
    now = 11 * 60_000;
    await load('a@x.org');
    expect(calls).toBe(2);
  });
});
