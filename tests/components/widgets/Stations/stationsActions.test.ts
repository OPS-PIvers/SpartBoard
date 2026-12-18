import { describe, it, expect } from 'vitest';
import { Station } from '@/types';
import {
  rotateAssignments,
  shuffleStudentsIntoStations,
  resetAllAssignments,
  resetStation,
} from '@/components/widgets/Stations/hooks/stationsActions';

const makeStation = (
  id: string,
  order: number,
  maxStudents?: number
): Station => ({
  id,
  title: id.toUpperCase(),
  color: '#10b981',
  order,
  maxStudents,
});

describe('rotateAssignments', () => {
  it('cycles students clockwise through three stations', () => {
    const stations = [
      makeStation('a', 0),
      makeStation('b', 1),
      makeStation('c', 2),
    ];
    const before = {
      Alice: 'a',
      Bob: 'a',
      Carol: 'b',
      Dave: 'c',
    };
    const { assignments, stuckStudents } = rotateAssignments(stations, before);
    expect(stuckStudents).toEqual([]);
    expect(assignments).toEqual({
      Alice: 'b',
      Bob: 'b',
      Carol: 'c',
      Dave: 'a',
    });
  });

  it('returns unchanged assignments when stations array is empty', () => {
    const before = { Alice: 'a' };
    const { assignments, stuckStudents } = rotateAssignments([], before);
    expect(assignments).toBe(before);
    expect(stuckStudents).toEqual([]);
  });

  it('preserves unassigned (null) entries', () => {
    const stations = [makeStation('a', 0), makeStation('b', 1)];
    const before = { Alice: null, Bob: 'a' };
    const { assignments } = rotateAssignments(stations, before);
    expect(assignments.Alice).toBeNull();
    expect(assignments.Bob).toBe('b');
  });

  it('overflows displaced students to the next under-cap station', () => {
    const stations = [
      makeStation('a', 0),
      makeStation('b', 1, 1),
      makeStation('c', 2),
    ];
    const before = { Alice: 'a', Bob: 'a' };
    const { assignments, stuckStudents } = rotateAssignments(stations, before);
    expect(stuckStudents).toEqual([]);
    expect(assignments).toEqual({ Alice: 'b', Bob: 'c' });
  });

  it('reports stuck students when every station is full and keeps them put', () => {
    const stations = [makeStation('a', 0, 1), makeStation('b', 1, 1)];
    const before: Record<string, string | null> = {
      Alice: 'a',
      Bob: 'a',
      Carol: 'b',
    };
    const { assignments, stuckStudents } = rotateAssignments(stations, before);
    expect(stuckStudents).toHaveLength(1);
    expect(Object.keys(assignments).sort()).toEqual(['Alice', 'Bob', 'Carol']);
    const stuck = stuckStudents[0];
    expect(assignments[stuck]).toBe(before[stuck]);
  });
});

describe('shuffleStudentsIntoStations', () => {
  it('distributes students evenly across stations with no caps', () => {
    const stations = [
      makeStation('a', 0),
      makeStation('b', 1),
      makeStation('c', 2),
    ];
    const roster = ['s1', 's2', 's3', 's4', 's5', 's6'];
    const { assignments, overflowStudents } = shuffleStudentsIntoStations(
      stations,
      roster
    );
    expect(overflowStudents).toEqual([]);
    const aCount = Object.values(assignments).filter((v) => v === 'a').length;
    const bCount = Object.values(assignments).filter((v) => v === 'b').length;
    const cCount = Object.values(assignments).filter((v) => v === 'c').length;
    expect(aCount).toBe(2);
    expect(bCount).toBe(2);
    expect(cCount).toBe(2);
    expect(Object.keys(assignments).sort()).toEqual([...roster].sort());
  });

  it('respects capacity caps and reports overflow', () => {
    const stations = [makeStation('a', 0, 2), makeStation('b', 1, 2)];
    const roster = ['s1', 's2', 's3', 's4', 's5'];
    const { assignments, overflowStudents } = shuffleStudentsIntoStations(
      stations,
      roster,
      () => 0
    );
    expect(overflowStudents).toHaveLength(1);
    const placed = Object.values(assignments).filter((v) => v != null);
    expect(placed).toHaveLength(4);
    const aCount = Object.values(assignments).filter((v) => v === 'a').length;
    const bCount = Object.values(assignments).filter((v) => v === 'b').length;
    expect(aCount).toBe(2);
    expect(bCount).toBe(2);
  });

  it('returns all-unassigned when there are no stations', () => {
    const roster = ['s1', 's2'];
    const { assignments, overflowStudents } = shuffleStudentsIntoStations(
      [],
      roster
    );
    expect(assignments).toEqual({ s1: null, s2: null });
    expect(overflowStudents).toEqual(['s1', 's2']);
  });

  it('returns empty result for empty stations and empty roster', () => {
    const result = shuffleStudentsIntoStations([], []);
    expect(result.assignments).toEqual({});
    expect(result.overflowStudents).toEqual([]);
  });

  it('skips a station with maxStudents = 0 instead of looping forever', () => {
    const stations = [
      makeStation('a', 0, 0),
      makeStation('b', 1),
      makeStation('c', 2),
    ];
    const roster = ['s1', 's2', 's3', 's4'];
    const { assignments, overflowStudents } = shuffleStudentsIntoStations(
      stations,
      roster
    );
    const aCount = Object.values(assignments).filter((v) => v === 'a').length;
    expect(aCount).toBe(0);
    expect(overflowStudents).toEqual([]);
    expect(Object.keys(assignments).sort()).toEqual(roster);
  });
});

describe('rotateAssignments — extra cases', () => {
  it('drops students assigned to a no-longer-present station back to unassigned', () => {
    const stations = [makeStation('a', 0), makeStation('c', 1)];
    const before: Record<string, string | null> = {
      Alice: 'a',
      Bob: 'c',
      Carol: 'b', // station 'b' is no longer in the stations array
    };
    const { assignments } = rotateAssignments(stations, before);
    expect(assignments.Alice).toBe('c');
    expect(assignments.Bob).toBe('a');
    expect('Carol' in assignments).toBe(true);
    expect(assignments.Carol).toBeNull();
  });

  it('handles a station whose existing members exceed maxStudents (cap was lowered)', () => {
    const stations = [
      makeStation('a', 0, 1),
      makeStation('b', 1, 1),
      makeStation('c', 2, 1),
    ];
    const before: Record<string, string | null> = {
      Alice: 'a',
      Bob: 'a',
    };
    const { assignments, stuckStudents } = rotateAssignments(stations, before);
    expect(stuckStudents).toEqual([]);
    const placed = Object.values(assignments).filter((v) => v != null);
    expect(placed).toHaveLength(2);
  });
});

describe('resetAllAssignments', () => {
  it('returns a map with every roster entry set to null', () => {
    const result = resetAllAssignments(['Alice', 'Bob', 'Carol']);
    expect(result).toEqual({ Alice: null, Bob: null, Carol: null });
  });
});

describe('resetStation', () => {
  it('clears only members of the named station', () => {
    const before = { Alice: 'a', Bob: 'a', Carol: 'b', Dave: null };
    const result = resetStation(before, 'a');
    expect(result).toEqual({ Alice: null, Bob: null, Carol: 'b', Dave: null });
  });
});

describe('shuffleStudentsIntoStations — constraints', () => {
  const sameStation = (
    assignments: Record<string, string | null>,
    ids: string[]
  ) => new Set(ids.map((id) => assignments[id])).size === 1;

  it('keeps a locked cohort in one station across every seeding', () => {
    const stations = [
      makeStation('a', 0),
      makeStation('b', 1),
      makeStation('c', 2),
    ];
    const roster = ['s1', 's2', 's3', 's4', 's5', 's6'];
    for (let seed = 0; seed < 25; seed++) {
      const { assignments } = shuffleStudentsIntoStations(
        stations,
        roster,
        () => seed / 25,
        { keepTogether: [['s1', 's2', 's3']] }
      );
      expect(sameStation(assignments, ['s1', 's2', 's3'])).toBe(true);
    }
  });

  it('keeps restricted students apart when a station has room', () => {
    const stations = [makeStation('a', 0), makeStation('b', 1)];
    const roster = ['s1', 's2', 's3', 's4'];
    const { assignments, apartConflicts } = shuffleStudentsIntoStations(
      stations,
      roster,
      () => 0,
      {
        keepApart: new Map([
          ['s2', new Set(['s4'])],
          ['s4', new Set(['s2'])],
        ]),
      }
    );
    expect(assignments.s2).not.toBe(assignments.s4);
    expect(apartConflicts).toEqual([]);
  });

  it('reports a keep-apart pair it could not separate', () => {
    const stations = [makeStation('a', 0)];
    const { assignments, apartConflicts } = shuffleStudentsIntoStations(
      stations,
      ['s1', 's2'],
      Math.random,
      { keepApart: new Map([['s1', new Set(['s2'])]]) }
    );
    expect(assignments.s1).toBe('a');
    expect(assignments.s2).toBe('a');
    expect(apartConflicts.length).toBe(1);
  });

  it('keeps a cohort together even when it splits a restricted pair', () => {
    const stations = [makeStation('a', 0), makeStation('b', 1)];
    const { assignments, apartConflicts } = shuffleStudentsIntoStations(
      stations,
      ['s1', 's2', 's3', 's4'],
      Math.random,
      {
        keepTogether: [['s1', 's2']],
        keepApart: new Map([
          ['s1', new Set(['s2'])],
          ['s2', new Set(['s1'])],
        ]),
      }
    );
    expect(assignments.s1).toBe(assignments.s2);
    expect(apartConflicts.length).toBeGreaterThan(0);
  });

  it('splits a cohort no station can hold and says so', () => {
    const stations = [makeStation('a', 0, 2), makeStation('b', 1, 2)];
    const { assignments, splitCohorts, overflowStudents } =
      shuffleStudentsIntoStations(
        stations,
        ['s1', 's2', 's3', 's4'],
        Math.random,
        {
          keepTogether: [['s1', 's2', 's3']],
        }
      );
    expect(splitCohorts).toBe(1);
    expect(overflowStudents).toEqual([]);
    expect(Object.values(assignments).filter((v) => v === null)).toEqual([]);
  });

  it('gives a student claimed by two cohorts to the first one', () => {
    const stations = [makeStation('a', 0, 2), makeStation('b', 1, 2)];
    const { assignments } = shuffleStudentsIntoStations(
      stations,
      ['s1', 's2', 's3', 's4'],
      Math.random,
      {
        keepTogether: [
          ['s1', 's2'],
          ['s2', 's3'],
        ],
      }
    );
    expect(assignments.s1).toBe(assignments.s2);
    expect(assignments.s3).not.toBe(assignments.s2);
  });

  it('ignores cohort members who are not in the roster', () => {
    const stations = [makeStation('a', 0), makeStation('b', 1)];
    const { assignments } = shuffleStudentsIntoStations(
      stations,
      ['s1', 's2'],
      Math.random,
      { keepTogether: [['s1', 'gone', 's2']] }
    );
    expect(assignments.gone).toBeUndefined();
    expect(assignments.s1).toBe(assignments.s2);
  });
});
