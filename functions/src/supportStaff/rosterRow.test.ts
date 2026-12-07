import { describe, expect, it } from 'vitest';
import { rosterRowOf } from './rosterRow';

describe('rosterRowOf', () => {
  const file = {
    students: [
      { id: 'r1', firstName: 'Ana', lastName: 'Lopez', pin: '01' },
      {
        id: 'r2',
        firstName: 'Ben',
        lastName: 'Ng',
        pin: '02',
        email: 'ben@x.org',
        classLinkSourcedId: 'sid-2',
      },
    ],
  };

  it("finds the student's row by their ClassLink id, without pin or email", () => {
    expect(rosterRowOf('roster-1', file, 'sid-2')).toEqual({
      rosterId: 'roster-1',
      studentId: 'r2',
      firstName: 'Ben',
      lastName: 'Ng',
    });
  });

  it('reads a bare student list', () => {
    expect(rosterRowOf('roster-1', file.students, 'sid-2')?.studentId).toBe(
      'r2'
    );
  });

  it('is null when no row is linked to the student', () => {
    expect(rosterRowOf('roster-1', file, 'sid-9')).toBeNull();
    expect(rosterRowOf('roster-1', 'not a roster', 'sid-2')).toBeNull();
  });
});
