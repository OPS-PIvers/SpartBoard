import { describe, expect, it } from 'vitest';
import type { GradeIndexRow } from '@/functions/src/shared/gradebookCore';
import { resultsClassFor } from './resultsView';

const roster = { id: 'r1', name: 'Hour 1', classlinkClassId: 'roster-class' };
const inClass = (classId: string | null) => ({ classId }) as GradeIndexRow;

describe('resultsClassFor', () => {
  it('uses the class id the session itself has for the shown roster', () => {
    const rows = [inClass('c1'), null, inClass('c2'), inClass('c1')];
    expect(resultsClassFor(roster, rows)).toEqual({
      key: 'c1',
      name: 'Hour 1',
    });
    expect(resultsClassFor(roster, rows, inClass('c1'))?.key).toBe('c1');
  });

  it('falls back to the roster when no row names a class', () => {
    expect(resultsClassFor(roster, [inClass(null)])?.key).toBe('roster-class');
  });

  it('shows every class when the student to grade is in another one', () => {
    expect(resultsClassFor(roster, [inClass('c1')], inClass('c2'))).toBeNull();
  });
});
