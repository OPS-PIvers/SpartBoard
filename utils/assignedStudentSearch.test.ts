import { describe, expect, it } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import { studentMatcher } from './assignedStudentSearch';

const student = (id: string, firstName: string, lastName: string): Student => ({
  id,
  firstName,
  lastName,
  pin: '01',
  classLinkSourcedId: id,
});

const roster = (
  id: string,
  students: Student[],
  classlinkClassId?: string
): ClassRoster => ({
  id,
  name: id,
  students,
  driveFileId: null,
  studentCount: 0,
  createdAt: 0,
  classlinkClassId,
});

const ref = (sourcedId: string) => ({ kind: 'classlink' as const, sourcedId });

const p1 = roster(
  'r1',
  [student('a', 'Zoë', 'Adams'), student('b', 'Ben', 'Zhang')],
  'cl1'
);
const p2 = roster('r2', [student('c', 'Ann', 'Brooks')], 'cl2');
const rosters = [p1, p2];

const match = (query: string) => {
  const m = studentMatcher(rosters, query);
  if (!m) throw new Error('expected a matcher');
  return m;
};

describe('studentMatcher', () => {
  it('is null for an empty query or a name no class list has', () => {
    expect(studentMatcher(rosters, '  ')).toBeNull();
    expect(studentMatcher(rosters, 'Quinn')).toBeNull();
  });

  it('finds a whole-class run by first, last, "First Last" or "Last, First", ignoring case and accents', () => {
    const run = { rosterIds: ['r1'] };
    for (const q of ['adams', 'ZOE', 'zoe adams', 'Adams, Zoe', 'adams zo'])
      expect(match(q)(run)).toBe(true);
    expect(match('brooks')(run)).toBe(false);
  });

  it('leaves out a student skipped at assign time', () => {
    const run = { rosterIds: ['r1'], excludedTargets: [ref('a')] };
    expect(match('adams')(run)).toBe(false);
    expect(match('zhang')(run)).toBe(true);
  });

  it('reads classes from periodAccess too', () => {
    expect(match('brooks')({ periodAccess: { r2: {} } })).toBe(true);
    expect(match('brooks')({ periodAccess: { k: { rosterId: 'r2' } } })).toBe(
      true
    );
  });

  it('finds a picked-only run only for its picked students, on any class list', () => {
    const run = {
      targetMode: 'students' as const,
      targetStudents: [ref('c')],
      rosterIds: ['r1'],
    };
    expect(match('brooks')(run)).toBe(true);
    expect(match('adams')(run)).toBe(false);
  });

  it('a narrowed class matches only its picks; a whole class beside it matches everyone', () => {
    const run = {
      targetMode: 'class' as const,
      rosterIds: ['r1', 'r2'],
      studentTargetClassIds: ['cl1'],
      targetStudents: [ref('b')],
    };
    expect(match('zhang')(run)).toBe(true);
    expect(match('adams')(run)).toBe(false);
    expect(match('brooks')(run)).toBe(true);
  });
});
