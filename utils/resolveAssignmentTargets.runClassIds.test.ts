import { describe, expect, it } from 'vitest';
import type { ClassRoster } from '@/types';
import { runClassIds } from './resolveAssignmentTargets';

const rosters = [
  { id: 'r1', name: 'P1', classlinkClassId: 'cl-1', students: [] },
  { id: 'r2', name: 'P2', testClassId: 'test-2', students: [] },
  { id: 'r3', name: 'P3', classlinkClassId: 'cl-3', students: [] },
] as unknown as ClassRoster[];

describe('runClassIds', () => {
  it('reads the classes from the rosters when the assignment saved none', () => {
    expect(runClassIds({ rosterIds: ['r1'] }, rosters)).toEqual(['cl-1']);
    expect(
      runClassIds(
        { periodAccess: { r1: {}, 'cl-2': { rosterId: 'r2' } } },
        rosters
      )
    ).toEqual(['cl-1', 'test-2']);
  });

  it('keeps saved ids that no roster names', () => {
    expect(
      runClassIds({ classIds: ['schoology:9'], rosterIds: ['r3'] }, rosters)
    ).toEqual(['schoology:9', 'cl-3']);
  });
});
