import { describe, it, expect } from 'vitest';
import { parseRubricCsv, rubricToCsv } from '@/utils/rubricCsv';
import type { Rubric } from '@/types';

const rubric: Rubric = {
  id: 'r1',
  title: 'R',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: '=HYPERLINK("http://evil.test","Thesis")',
      description: '@SUM(A1)',
      levels: [
        { id: 'l1', label: '+Strong', points: 4, description: '-note' },
        { id: 'l2', label: 'Weak', points: 1 },
      ],
    },
  ],
};

describe('rubricToCsv formula guard', () => {
  it('prefixes spreadsheet-formula text so it is not run on open', () => {
    const lines = rubricToCsv(rubric).split('\r\n');
    const body = lines[1];
    expect(body.startsWith(`"'=HYPERLINK(`)).toBe(true);
    expect(body).toContain(",'@SUM(A1),");
    expect(body).toContain(",'+Strong,4,'-note,");
  });

  it('round-trips the original text through import', () => {
    const parsed = parseRubricCsv(rubricToCsv(rubric));
    const c = parsed.rubric?.criteria[0];
    expect(c?.name).toBe(rubric.criteria[0].name);
    expect(c?.description).toBe('@SUM(A1)');
    expect(c?.levels[0].label).toBe('+Strong');
    expect(c?.levels[0].description).toBe('-note');
  });

  it('round-trips text that already starts with an apostrophe', () => {
    const r: Rubric = {
      ...rubric,
      criteria: [
        {
          id: 'c1',
          name: 'Errors',
          description: "'-1 per error",
          levels: [
            { id: 'l1', label: "''=x", points: 4 },
            { id: 'l2', label: "'plain", points: 1 },
          ],
        },
      ],
    };
    const c = parseRubricCsv(rubricToCsv(r)).rubric?.criteria[0];
    expect(c?.description).toBe("'-1 per error");
    expect(c?.levels[0].label).toBe("''=x");
    expect(c?.levels[1].label).toBe("'plain");
  });
});
