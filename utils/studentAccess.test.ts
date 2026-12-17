import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { studentAccess, type StudentAccessInput } from './studentAccess';

interface Case extends Omit<StudentAccessInput, 'now'> {
  name: string;
  expected: ReturnType<typeof studentAccess>;
}

const NOW = 1000;
const MARKER = '// ---- shared body ----';
const bodyOf = (path: string): string => {
  const src = readFileSync(resolve(__dirname, path), 'utf8');
  return src.slice(src.indexOf(MARKER));
};
const cases = JSON.parse(
  readFileSync(
    resolve(__dirname, '../functions/src/studentAccess.cases.json'),
    'utf8'
  )
) as Case[];

describe('studentAccess mirror', () => {
  it('matches functions/src/studentAccess.ts below the marker', () => {
    expect(bodyOf('../functions/src/studentAccess.ts')).toBe(
      bodyOf('./studentAccess.ts')
    );
  });
});

describe('studentAccess (client)', () => {
  it.each(cases)('$name', (c) => {
    const { expected, ...input } = c;
    expect(studentAccess({ ...input, now: NOW })).toEqual(expected);
  });
});
