import { describe, expect, it } from 'vitest';
import { buildNameFormatter, formatStudentName } from './displayNames';

const johnny = { first: 'Johnny', last: 'Bravo' };

describe('formatStudentName', () => {
  it.each([
    ['first-last', 'Johnny Bravo'],
    ['last-first', 'Bravo, Johnny'],
    ['first-initial', 'Johnny B.'],
    ['last-initial', 'Bravo, J.'],
    ['first', 'Johnny'],
  ] as const)('%s', (format, expected) => {
    expect(formatStudentName(johnny, format)).toBe(expected);
  });

  it('keeps a name with no last name as typed', () => {
    expect(formatStudentName({ first: 'Cher', last: '' }, 'last-first')).toBe(
      'Cher'
    );
  });
});

describe('buildNameFormatter', () => {
  it('formats roster names and passes other strings through', () => {
    const format = buildNameFormatter(
      [johnny, { first: 'Mary Ann', last: 'Van Dyke' }],
      'last-first'
    );
    expect(format('Johnny Bravo')).toBe('Bravo, Johnny');
    expect(format('Mary Ann Van Dyke')).toBe('Van Dyke, Mary Ann');
    expect(format('Someone Else')).toBe('Someone Else');
  });
});
