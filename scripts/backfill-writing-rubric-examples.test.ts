import { describe, expect, it } from 'vitest';
import { planSession } from './backfill-writing-rubric-examples.mjs';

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
