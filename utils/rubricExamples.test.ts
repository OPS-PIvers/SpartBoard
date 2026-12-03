import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  rubricExamplesByCriterion,
  stripRubricExamples,
  withRubricExamples,
} from './rubricExamples';

const MARKER = '// ---- shared body ----';
const bodyOf = (path: string): string => {
  const src = readFileSync(resolve(__dirname, path), 'utf8');
  return src.slice(src.indexOf(MARKER));
};

const guide = {
  id: 'r',
  criteria: [
    { id: 'a', guide: { examples: ['Model answer'] } },
    { id: 'b', guide: { examples: [] } },
    { id: 'c' },
  ],
};

describe('rubricExamples', () => {
  it('matches its server mirror byte for byte', () => {
    expect(bodyOf('../functions/src/rubricExamples.ts')).toBe(
      bodyOf('./rubricExamples.ts')
    );
  });

  it('round-trips: stripped plus the examples map is the original', () => {
    const stripped = stripRubricExamples(guide);
    expect(JSON.stringify(stripped)).not.toContain('Model answer');
    expect(
      withRubricExamples(stripped, rubricExamplesByCriterion(guide))
    ).toEqual({
      id: 'r',
      criteria: [
        { id: 'a', guide: { examples: ['Model answer'] } },
        { id: 'b', guide: {} },
        { id: 'c' },
      ],
    });
  });

  it('leaves a rubric alone with no examples to add, and never adds a guide to a plain row', () => {
    expect(withRubricExamples(guide, undefined)).toBe(guide);
    expect(withRubricExamples(guide, {})).toBe(guide);
    expect(withRubricExamples(guide, { c: ['x'] }).criteria[2]).toEqual({
      id: 'c',
    });
  });
});
