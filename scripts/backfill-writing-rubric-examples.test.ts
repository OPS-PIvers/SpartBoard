import { describe, expect, it } from 'vitest';
import {
  libraryKeepsExamples,
  planSession,
  resolveProject,
} from './backfill-writing-rubric-examples.mjs';

describe('planSession', () => {
  it('strips every example and keeps the non-empty ones for the record', () => {
    const plan = planSession({
      grading: {
        mode: 'rubric',
        rubricId: 'r',
        rubricSnapshot: {
          id: 'r',
          criteria: [
            { id: 'a', name: 'A', guide: { examples: [' Model ', ''] } },
            { id: 'b', guide: { examples: [] } },
            { id: 'c', name: 'Plain' },
          ],
        },
      },
    });
    expect(plan).toEqual({
      rubric: {
        id: 'r',
        criteria: [
          { id: 'a', name: 'A', guide: {} },
          { id: 'b', guide: {} },
          { id: 'c', name: 'Plain' },
        ],
      },
      examples: { a: ['Model'] },
    });
  });

  it('skips sessions with nothing to move, including ones already stripped', () => {
    expect(planSession({ grading: { mode: 'points', points: 5 } })).toBeNull();
    expect(
      planSession({
        grading: {
          mode: 'rubric',
          rubricSnapshot: { criteria: [{ id: 'a', guide: {} }, { id: 'b' }] },
        },
      })
    ).toBeNull();
  });
});

describe('libraryKeepsExamples', () => {
  const item = {
    grading: {
      rubricSnapshot: {
        criteria: [{ id: 'a', guide: { examples: [' Model ', 'Other'] } }],
      },
    },
  };

  it('is true only when every example is still in the library item', () => {
    expect(libraryKeepsExamples({ a: ['Model'] }, item)).toBe(true);
    expect(libraryKeepsExamples({ a: ['Model', 'Gone'] }, item)).toBe(false);
    expect(libraryKeepsExamples({ b: ['Model'] }, item)).toBe(false);
    expect(libraryKeepsExamples({ a: ['Model'] }, undefined)).toBe(false);
  });
});

describe('resolveProject', () => {
  it('maps dev and prod and passes other ids through', () => {
    expect(resolveProject('dev', undefined)).toBe('spartboard-dev');
    expect(resolveProject('prod', '')).toBe('spartboard');
    expect(resolveProject('my-proj', undefined)).toBe('my-proj');
    expect(resolveProject(null, 'spartboard')).toBeNull();
  });

  it('refuses a --project that disagrees with GOOGLE_CLOUD_PROJECT', () => {
    expect(resolveProject('dev', 'spartboard-dev')).toBe('spartboard-dev');
    expect(() => resolveProject('prod', 'spartboard-dev')).toThrow(/disagrees/);
  });
});
