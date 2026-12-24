import { describe, expect, it } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  assignedClassSizes,
  namesByClassKey,
  pickedClassSizes,
  pickedGroups,
  pickedStudents,
  unnamedLabel,
} from './assignedStudents';

const student = (id: string, firstName: string, lastName: string): Student => ({
  id,
  firstName,
  lastName,
  pin: '01',
  classLinkSourcedId: id,
});

const roster = (
  id: string,
  name: string,
  students: Student[]
): ClassRoster => ({
  id,
  name,
  students,
  driveFileId: null,
  studentCount: 0,
  createdAt: 0,
});

const fail = (): never => {
  throw new Error('expected picked students');
};

const ref = (sourcedId: string) => ({ kind: 'classlink' as const, sourcedId });

const p1 = roster('r1', 'Period 1', [
  student('a', 'Zoe', 'Adams'),
  student('b', 'Ben', 'zhang'),
  student('c', 'Ann', 'Brooks'),
  student('m', 'Cher', ''),
]);
const p2 = roster('r2', 'Period 2', [
  student('d', 'Dev', 'Diaz'),
  student('a', 'Zoe', 'Adams'),
]);
const old = roster('r9', 'English 10', [student('e', 'Eli', 'Evans')]);

describe('pickedStudents', () => {
  it('is null for a class run', () => {
    expect(
      pickedStudents({ targetMode: 'class', targetStudents: [ref('a')] }, [p1])
    ).toBeNull();
  });

  it('groups picks by run class, Last, First, sorted by last name', () => {
    const picked = pickedStudents(
      {
        targetMode: 'students',
        targetStudents: [ref('b'), ref('a'), ref('c'), ref('m'), ref('d')],
        rosterIds: ['r1', 'r2'],
      },
      [p1, p2]
    );
    expect(picked?.count).toBe(5);
    expect(picked?.classes).toEqual([
      {
        rosterId: 'r1',
        label: 'Period 1',
        names: ['Adams, Zoe', 'Brooks, Ann', 'Cher', 'zhang, Ben'],
      },
      { rosterId: 'r2', label: 'Period 2', names: ['Diaz, Dev'] },
    ]);
  });

  it('lists a student in two run classes once, under the first', () => {
    const picked = pickedStudents(
      {
        targetMode: 'students',
        targetStudents: [ref('a')],
        rosterIds: ['r2', 'r1'],
      },
      [p1, p2]
    );
    expect(picked?.classes.map((c) => c.label)).toEqual(['Period 2']);
  });

  it('keeps a pick from a stale class list and counts one no list names', () => {
    const picked = pickedStudents(
      {
        targetMode: 'students',
        targetStudents: [ref('a'), ref('e'), ref('gone')],
        rosterIds: ['r1'],
      },
      [old, p1]
    );
    expect(picked?.elsewhere).toEqual(['Evans, Eli']);
    expect(picked?.unnamed).toBe(1);
    expect(pickedGroups(picked ?? fail()).map((g) => g.label)).toEqual([
      'Period 1',
      'Not in these classes',
    ]);
    expect(unnamedLabel(picked?.unnamed ?? 0)).toBe(
      '1 student not on your class lists'
    );
  });

  it('sizes each class by its picks, and a single line by every pick', () => {
    const picked =
      pickedStudents(
        {
          targetMode: 'students',
          targetStudents: [ref('a'), ref('c'), ref('d')],
          rosterIds: ['r1', 'r2'],
        },
        [p1, p2]
      ) ?? fail();
    const pa = { k1: { rosterId: 'r1' }, r2: {} };
    expect(namesByClassKey(picked, pa)).toEqual({
      k1: ['Adams, Zoe', 'Brooks, Ann'],
      r2: ['Diaz, Dev'],
    });
    expect(pickedClassSizes(picked, pa)).toEqual({ '': 3, k1: 2, r2: 1 });
    expect(namesByClassKey(picked, undefined)).toEqual({
      '': ['Adams, Zoe', 'Brooks, Ann', 'Diaz, Dev'],
    });
  });

  it('names the picks of a class run narrowed to one student', () => {
    const c1 = { ...p1, classlinkClassId: 'cl-1' };
    const c2 = { ...p2, classlinkClassId: 'cl-2' };
    const run = {
      targetMode: 'class' as const,
      targetStudents: [ref('c')],
      studentTargetClassIds: ['cl-1'],
      rosterIds: ['r1'],
    };
    const picked = pickedStudents(run, [c1, c2]) ?? fail();
    expect(picked.classes).toEqual([
      { rosterId: 'r1', label: 'Period 1', names: ['Brooks, Ann'] },
    ]);
    expect(picked.count).toBe(1);
    expect(pickedClassSizes(picked, undefined, { '': 4 })).toEqual({ '': 1 });
    const pa = { r1: {} };
    expect(pickedClassSizes(picked, pa, { r1: 4, '': 4 })).toEqual({
      '': 1,
      r1: 1,
    });
  });

  it('keeps whole classes whole beside a narrowed one', () => {
    const c1 = { ...p1, classlinkClassId: 'cl-1' };
    const c2 = { ...p2, classlinkClassId: 'cl-2' };
    const picked =
      pickedStudents(
        {
          targetMode: 'class',
          targetStudents: [ref('c'), ref('d')],
          studentTargetClassIds: ['cl-1'],
          rosterIds: ['r1', 'r2'],
        },
        [c1, c2]
      ) ?? fail();
    expect(picked.classes.map((c) => c.names)).toEqual([['Brooks, Ann']]);
    expect(picked.wholeClasses).toEqual([
      { rosterId: 'r2', label: 'Period 2' },
    ]);
    expect(pickedGroups(picked)).toEqual([
      { label: 'Period 2', names: ['All students'] },
      { rosterId: 'r1', label: 'Period 1', names: ['Brooks, Ann'] },
    ]);
    expect(namesByClassKey(picked, undefined)).toEqual({});
    expect(
      pickedClassSizes(picked, { r1: {}, r2: {} }, { r1: 4, r2: 2 })
    ).toEqual({ r1: 1, r2: 2 });
  });

  it('is null for a class run that narrowed nothing', () => {
    expect(
      pickedStudents(
        {
          targetMode: 'class',
          targetStudents: [ref('a')],
          studentTargetClassIds: [],
          rosterIds: ['r1'],
        },
        [p1]
      )
    ).toBeNull();
  });
});

describe('assignedClassSizes', () => {
  const periodAccess = { r1: {}, k2: { rosterId: 'r2' } };

  it('leaves skipped students out of each class', () => {
    expect(
      assignedClassSizes(
        {
          rosterIds: ['r1', 'r2'],
          periodAccess,
          excludedTargets: [ref('b'), ref('a')],
        },
        [p1, p2]
      )
    ).toEqual({ r1: 2, k2: 1 });
  });

  it('leaves skipped students out of a single class line', () => {
    expect(
      assignedClassSizes({ rosterIds: ['r1'], excludedTargets: [ref('b')] }, [
        p1,
      ])
    ).toEqual({ '': 3 });
  });

  it('leaves a skipped student out of a picked run', () => {
    expect(
      assignedClassSizes(
        {
          targetMode: 'students',
          targetStudents: [ref('b'), ref('c'), ref('d')],
          excludedTargets: [ref('c')],
          rosterIds: ['r1', 'r2'],
          periodAccess,
        },
        [p1, p2]
      )
    ).toEqual({ '': 2, r1: 1, k2: 1 });
  });
});
