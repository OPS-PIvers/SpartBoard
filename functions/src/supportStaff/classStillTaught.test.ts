import { describe, it, expect, beforeEach } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from '../testing/stubFirestore';
import {
  __resetClassStillTaughtCache,
  cachedTeacherClassIds,
  classStillTaught,
} from './classStillTaught';

const grant = { teacherUid: 't1', rosterId: 'r1', classlinkClassId: 'c1' };
const deps = (ids: string[] | null, email: string | null = 'T@x.org') => ({
  teacherEmail: () => Promise.resolve(email),
  teacherClassIds: () => Promise.resolve(ids ? new Set(ids) : null),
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
  ])('fails when %s', async (_label, seed, d) => {
    const { db } = makeStubFirestore(seed);
    await expect(
      classStillTaught(db as unknown as Firestore, grant, d)
    ).resolves.toBe(false);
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
