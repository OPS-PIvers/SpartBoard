import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  studentAccess,
  type StudentAccessInput,
} from '@/functions/src/shared/studentAccess';

interface Case extends Omit<StudentAccessInput, 'now'> {
  name: string;
  expected: ReturnType<typeof studentAccess>;
}

const NOW = 1000;
const cases = JSON.parse(
  readFileSync(
    resolve(__dirname, '../functions/src/studentAccess.cases.json'),
    'utf8'
  )
) as Case[];

describe('studentAccess', () => {
  it.each(cases)('$name', (c) => {
    const { expected, ...input } = c;
    expect(studentAccess({ ...input, now: NOW })).toEqual(expected);
  });
});
