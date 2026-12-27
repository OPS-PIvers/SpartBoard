import { describe, it, expect } from 'vitest';
import { splitNames, findDuplicatePins } from './rosterUtils';

describe('rosterUtils', () => {
  describe('splitNames', () => {
    it('splits full names into first and last names', () => {
      const input = 'John Doe\nJane Smith';
      const result = splitNames(input);
      expect(result.firsts).toEqual(['John', 'Jane']);
      expect(result.lasts).toEqual(['Doe', 'Smith']);
    });

    it('handles names without spaces', () => {
      const input = 'Cher\nMadonna';
      const result = splitNames(input);
      expect(result.firsts).toEqual(['Cher', 'Madonna']);
      expect(result.lasts).toEqual(['', '']);
    });

    it('handles multiple spaces (middle names)', () => {
      const input = 'John Jacob Jingleheimer Schmidt';
      const result = splitNames(input);
      expect(result.firsts).toEqual(['John Jacob Jingleheimer']);
      expect(result.lasts).toEqual(['Schmidt']);
    });

    it('handles empty lines', () => {
      const input = 'John Doe\n\nJane Smith';
      const result = splitNames(input);
      expect(result.firsts).toEqual(['John', '', 'Jane']);
      expect(result.lasts).toEqual(['Doe', '', 'Smith']);
    });
  });

  describe('findDuplicatePins', () => {
    it('returns duplicate PINs', () => {
      const students = [
        { id: '1', firstName: 'A', lastName: '', pin: '01' },
        { id: '2', firstName: 'B', lastName: '', pin: '02' },
        { id: '3', firstName: 'C', lastName: '', pin: '01' },
      ];
      const dupes = findDuplicatePins(students);
      expect(dupes).toEqual(new Set(['01']));
    });

    it('flags PINs that differ only by leading zeros', () => {
      const students = [
        { id: '1', firstName: 'A', lastName: '', pin: '1' },
        { id: '2', firstName: 'B', lastName: '', pin: '01' },
      ];
      expect(findDuplicatePins(students)).toEqual(new Set(['1', '01']));
    });

    it("flags a PIN that is another student's former PIN", () => {
      const students = [
        {
          id: '1',
          firstName: 'A',
          lastName: '',
          pin: '482913',
          formerPins: ['03'],
        },
        { id: '2', firstName: 'B', lastName: '', pin: '03' },
        { id: '3', firstName: 'C', lastName: '', pin: '04' },
      ];
      expect(findDuplicatePins(students)).toEqual(new Set(['03']));
    });

    it('returns empty set when no duplicates', () => {
      const students = [
        { id: '1', firstName: 'A', lastName: '', pin: '01' },
        { id: '2', firstName: 'B', lastName: '', pin: '02' },
      ];
      const dupes = findDuplicatePins(students);
      expect(dupes.size).toBe(0);
    });

    it('ignores empty PINs', () => {
      const students = [
        { id: '1', firstName: 'A', lastName: '', pin: '' },
        { id: '2', firstName: 'B', lastName: '', pin: '' },
      ];
      const dupes = findDuplicatePins(students);
      expect(dupes.size).toBe(0);
    });

    it('handles multiple groups of duplicates', () => {
      const students = [
        { id: '1', firstName: 'A', lastName: '', pin: 'x' },
        { id: '2', firstName: 'B', lastName: '', pin: 'y' },
        { id: '3', firstName: 'C', lastName: '', pin: 'x' },
        { id: '4', firstName: 'D', lastName: '', pin: 'y' },
      ];
      const dupes = findDuplicatePins(students);
      expect(dupes).toEqual(new Set(['x', 'y']));
    });
  });
});
