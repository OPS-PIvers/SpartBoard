import { describe, expect, it } from 'vitest';
import { rubricFileType, rubricFromConversion } from './rubricRead';
import { AI_CONVERSION_REVIEW_NOTE } from './aiConversion';

const base = {
  target: 'rubric' as const,
  title: 'Essay rubric',
  warnings: [],
  truncated: false,
};

describe('rubricFileType', () => {
  it('reads PDFs, Word files and pictures, by type or by name', () => {
    expect(rubricFileType({ name: 'a.pdf', type: 'application/pdf' })).toBe(
      'application/pdf'
    );
    expect(rubricFileType({ name: 'IMG_1.HEIC', type: '' })).toBe('image/heic');
    expect(rubricFileType({ name: 'r.docx', type: '' })).toContain('word');
    expect(rubricFileType({ name: 'r.csv', type: 'text/csv' })).toBeNull();
  });
});

describe('rubricFromConversion', () => {
  it('runs a levels grid through the Schoology reader, low to high', () => {
    const out = rubricFromConversion(
      {
        ...base,
        layout: 'levels',
        rows: [],
        criteria: [
          {
            name: 'Thesis',
            levels: [
              { label: 'Exceeds', points: 4, description: 'Sharp' },
              { label: 'Beginning', points: 1 },
            ],
          },
        ],
      },
      'file'
    );
    expect(out.rubric.title).toBe('Essay rubric');
    expect(out.rubric.criteria[0].levels.map((l) => l.points)).toEqual([1, 4]);
    expect(out.warnings[0]).toBe(AI_CONVERSION_REVIEW_NOTE);
  });

  it('makes scoring-guide rows into guide rows and names a row over 5 points', () => {
    const out = rubricFromConversion(
      {
        ...base,
        layout: 'guide',
        criteria: [],
        rows: [
          {
            letter: 'A',
            prompt: 'Explain',
            points: 2,
            credit: ['x'],
            notes: [],
          },
          { letter: 'B', prompt: 'Argue', points: 7, credit: [], notes: [] },
        ],
      },
      'file'
    );
    const [a, b] = out.rubric.criteria;
    expect(a.guide).toBeDefined();
    expect(a.name).toBe('A. Explain');
    expect(a.levels.map((l) => l.points)).toEqual([0, 1, 2]);
    expect(b.levels).toHaveLength(6);
    expect(
      out.warnings.some((w) => w.startsWith('Row B prints 7 points'))
    ).toBe(true);
  });
});
