import { describe, expect, it } from 'vitest';
import { rubricFromSend } from './rubricFromSend';
import type { ImportRubric } from '@/functions/src/shared/import/contract';

const level = (label: string, points: number | null, description?: string) => ({
  label,
  points,
  ...(description ? { description } : {}),
});

describe('rubricFromSend', () => {
  it('orders levels low to high and keeps names and descriptions', () => {
    const sent: ImportRubric = {
      description: 'Essay rubric',
      criteria: [
        {
          name: ' Thesis ',
          description: 'Claim and focus',
          levels: [
            level('Exceeds', 4, 'Clear and arguable'),
            level('Meets', 3),
            level('Approaching', 2),
            level('Beginning', 1),
          ],
        },
      ],
    };
    const { rubric, warnings } = rubricFromSend(sent, ' Essay ');
    expect(warnings).toEqual([]);
    expect(rubric.title).toBe('Essay');
    expect(rubric.description).toBe('Essay rubric');
    expect(rubric.criteria).toHaveLength(1);
    const [row] = rubric.criteria;
    expect(row.name).toBe('Thesis');
    expect(row.description).toBe('Claim and focus');
    expect(row.levels.map((l) => [l.label, l.points])).toEqual([
      ['Beginning', 1],
      ['Approaching', 2],
      ['Meets', 3],
      ['Exceeds', 4],
    ]);
    expect(row.levels[3].description).toBe('Clear and arguable');
  });

  it('names an unnamed level by its points and an unnamed row by its place', () => {
    const { rubric } = rubricFromSend(
      { criteria: [{ name: '', levels: [level('', 1), level('', 0)] }] },
      ''
    );
    expect(rubric.title).toBe('Imported rubric');
    expect(rubric.criteria[0].name).toBe('Category 1');
    expect(rubric.criteria[0].levels.map((l) => l.label)).toEqual([
      '0 points',
      '1 point',
    ]);
  });

  it('skips unscored and repeated levels and says so', () => {
    const { rubric, warnings } = rubricFromSend(
      {
        criteria: [
          {
            name: 'Voice',
            levels: [
              level('A', 3),
              level('B', 3),
              level('C', null),
              level('D', 1),
            ],
          },
        ],
      },
      'R'
    );
    expect(rubric.criteria[0].levels.map((l) => l.label)).toEqual(['D', 'A']);
    expect(warnings).toEqual([
      '"Voice" has levels with no points. Those levels were skipped.',
      '"Voice" has two levels with the same points. The second one was skipped.',
    ]);
  });

  it('keeps the six highest levels', () => {
    const levels = [0, 1, 2, 3, 4, 5, 6, 7].map((p) => level(`L${p}`, p));
    const { rubric, warnings } = rubricFromSend(
      { criteria: [{ name: 'Big', levels }] },
      'R'
    );
    expect(rubric.criteria[0].levels.map((l) => l.points)).toEqual([
      2, 3, 4, 5, 6, 7,
    ]);
    expect(warnings).toEqual([
      '6 level limit reached in "Big". The lowest levels were skipped.',
    ]);
  });

  it('skips a row with fewer than two scored levels', () => {
    const { rubric, warnings } = rubricFromSend(
      {
        criteria: [
          { name: 'Lonely', levels: [level('Only', 2)] },
          { name: 'Kept', levels: [level('a', 0), level('b', 1)] },
        ],
      },
      'R'
    );
    expect(rubric.criteria.map((c) => c.name)).toEqual(['Kept']);
    expect(warnings).toEqual([
      '"Lonely" needs at least 2 levels with points. This category was skipped.',
    ]);
  });

  it('warns about part points, which the library needs whole', () => {
    const { warnings } = rubricFromSend(
      {
        criteria: [{ name: 'Voice', levels: [level('a', 0), level('b', 2.5)] }],
      },
      'R'
    );
    expect(warnings).toEqual([
      '"Voice" has levels worth part of a point. Change them to whole points before saving.',
    ]);
  });
});
