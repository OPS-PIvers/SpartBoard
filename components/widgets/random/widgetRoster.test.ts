import { describe, it, expect } from 'vitest';
import { inferRandomRosterId } from './widgetRoster';

const roster = (id: string, studentIds: string[]) => ({
  id,
  students: studentIds.map((sid) => ({
    id: sid,
    firstName: sid,
    lastName: '',
    pin: '00',
  })),
});

describe('inferRandomRosterId', () => {
  const rosters = [roster('a', ['a1', 'a2', 'a3']), roster('b', ['b1', 'b2'])];

  it('finds the class the groups came from', () => {
    expect(
      inferRandomRosterId(
        {
          lastResult: [
            { names: ['x', 'y'], studentIds: ['a1', 'a2'] },
            { names: ['z'], studentIds: ['a3'] },
          ],
        },
        rosters
      )
    ).toBe('a');
  });

  it('reads jigsaw home groups too', () => {
    expect(
      inferRandomRosterId(
        { jigsawHomeGroups: [{ names: ['x'], studentIds: ['b1'] }] },
        rosters
      )
    ).toBe('b');
  });

  it('tolerates a student who has since left the class', () => {
    expect(
      inferRandomRosterId(
        {
          lastResult: [
            { names: ['x', 'y', 'z'], studentIds: ['a1', 'a2', 'gone'] },
          ],
        },
        rosters
      )
    ).toBe('a');
  });

  it('returns null for typed names or an unknown class', () => {
    expect(inferRandomRosterId({ lastResult: 'Sam' }, rosters)).toBeNull();
    expect(
      inferRandomRosterId(
        { lastResult: [{ names: ['x'], studentIds: ['zz'] }] },
        rosters
      )
    ).toBeNull();
  });
});
