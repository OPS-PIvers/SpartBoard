import { describe, expect, it } from 'vitest';
import { assignedPeople, moduleCounts } from './plReportLogic';

const member = (email: string, positionId: string, buildingIds: string[]) => ({
  email,
  positionId,
  buildingIds,
});

describe('module report counts', () => {
  it('reaches named people and anyone whose position and building match', () => {
    const people = assignedPeople(
      [
        {
          moduleId: 'm',
          positionIds: ['teacher'],
          buildingIds: ['oms'],
          emails: [],
        },
        {
          moduleId: 'm',
          positionIds: [],
          buildingIds: [],
          emails: ['new@x.org'],
        },
      ],
      [
        member('a@x.org', 'teacher', ['oms']),
        member('b@x.org', 'teacher', ['ohs']),
        member('c@x.org', 'para', ['oms']),
      ]
    );
    expect([...people].sort()).toEqual(['a@x.org', 'new@x.org']);
  });

  it('splits assigned people by state and counts everyone else apart', () => {
    const counts = moduleCounts(
      new Set(['a', 'b', 'c', 'd']),
      new Map([
        ['a', 'completed'],
        ['b', 'in-progress'],
        ['e', 'completed'],
        ['f', 'in-progress'],
        ['g', 'in-progress'],
      ] as const)
    );
    expect(counts).toEqual({
      assigned: { people: 4, finished: 1, inProgress: 1, notStarted: 2 },
      others: { finished: 1, inProgress: 2 },
    });
  });
});
