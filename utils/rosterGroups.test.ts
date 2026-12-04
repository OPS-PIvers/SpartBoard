/**
 * Pool resolution for saved class groups
 * (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D22).
 *
 * `null` is load-bearing: every caller reads it as "no pool, use the whole
 * class". Returning an empty Set instead would hide the entire roster, which
 * is the failure mode assumption 4 rules out for a deleted group.
 */
import { describe, it, expect } from 'vitest';
import type { ClassRoster } from '@/types';
import { mergeGroupEdits, rosterGroupMemberIds } from './rosterGroups';

const roster = {
  id: 'r1',
  name: 'Period 3',
  students: [
    { id: 's1', firstName: 'Ana', lastName: 'B' },
    { id: 's2', firstName: 'Cy', lastName: 'D' },
  ],
  groups: [{ id: 'g1', name: 'Reading', studentIds: ['s1'] }],
} as unknown as ClassRoster;

describe('rosterGroupMemberIds', () => {
  it('returns the group members when everything lines up', () => {
    expect([...(rosterGroupMemberIds(roster, 'g1', true) ?? [])]).toEqual([
      's1',
    ]);
  });

  it('falls back to the whole class when the gate is off', () => {
    expect(rosterGroupMemberIds(roster, 'g1', false)).toBeNull();
  });

  it('falls back to the whole class when no group is chosen', () => {
    expect(rosterGroupMemberIds(roster, null, true)).toBeNull();
    expect(rosterGroupMemberIds(roster, undefined, true)).toBeNull();
  });

  it('falls back to the whole class when the group was deleted', () => {
    // Assumption 4: a group deleted out from under a widget must not empty it.
    expect(rosterGroupMemberIds(roster, 'gone', true)).toBeNull();
  });

  it('falls back to the whole class with no roster', () => {
    expect(rosterGroupMemberIds(undefined, 'g1', true)).toBeNull();
  });
});

describe('mergeGroupEdits', () => {
  const g = (id: string, name: string, studentIds: string[] = []) => ({
    id,
    name,
    studentIds,
  });

  it('keeps a group changed elsewhere and applies only the edited one', () => {
    const base = [g('a', 'A'), g('b', 'B')];
    const latest = [g('a', 'A', ['s1']), g('b', 'B')];
    const edited = [g('a', 'A'), g('b', 'B2')];
    expect(mergeGroupEdits(latest, base, edited)).toEqual([
      g('a', 'A', ['s1']),
      g('b', 'B2'),
    ]);
  });

  it('adds a new group, drops a removed one and keeps one added elsewhere', () => {
    const base = [g('a', 'A'), g('b', 'B')];
    const latest = [g('a', 'A'), g('b', 'B'), g('x', 'X')];
    const edited = [g('b', 'B'), g('c', 'C')];
    expect(mergeGroupEdits(latest, base, edited)).toEqual([
      g('b', 'B'),
      g('x', 'X'),
      g('c', 'C'),
    ]);
  });

  it('returns the latest groups when nothing was edited', () => {
    const base = [g('a', 'A')];
    const latest = [g('a', 'A', ['s1'])];
    expect(mergeGroupEdits(latest, base, base)).toEqual(latest);
  });
});
