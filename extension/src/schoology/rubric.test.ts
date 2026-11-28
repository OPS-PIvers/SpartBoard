import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isSchoologyRubricPage,
  readSchoologyRubric,
  rubricBlocks,
} from './rubric';

const FIXTURE = readFileSync(
  resolve(__dirname, 'fixtures/rubric.html'),
  'utf8'
);

const doc = (html: string, title = 'Grade Setup | Schoology') => {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.title = title;
  return d;
};

describe('isSchoologyRubricPage', () => {
  it('is true only for a Schoology page with a rubric grid', () => {
    const page = doc(FIXTURE);
    expect(
      isSchoologyRubricPage(
        page,
        'https://orono.schoology.com/course/1/grade_setup'
      )
    ).toBe(true);
    expect(isSchoologyRubricPage(page, 'https://example.com/rubric')).toBe(
      false
    );
    expect(
      isSchoologyRubricPage(
        doc('<table><tr><td>a</td><td>1 pt</td></tr></table>'),
        'https://orono.schoology.com/course/1/materials'
      )
    ).toBe(false);
  });
});

describe('readSchoologyRubric', () => {
  it('reads every row with its ratings in the page order', () => {
    const read = readSchoologyRubric(doc(FIXTURE));
    expect(read).toEqual({
      ok: true,
      title: 'Argument Essay Rubric',
      rubric: {
        criteria: [
          {
            name: 'Thesis',
            description: 'States a clear, arguable claim.',
            levels: [
              {
                label: 'Exceeds',
                points: 4,
                description: 'Precise and insightful claim.',
              },
              { label: 'Meets', points: 3, description: 'Clear claim.' },
              {
                label: 'Approaching',
                points: 2,
                description: 'Claim is vague.',
              },
              { label: 'Beginning', points: 1 },
            ],
          },
          {
            name: 'Evidence',
            description: 'Uses relevant evidence.',
            levels: [
              {
                label: 'Strong',
                points: 2,
                description: 'Two or more sources.',
              },
              { label: 'Some', points: 1, description: 'One source.' },
              { label: 'None', points: 0 },
            ],
          },
        ],
      },
    });
  });

  it('never reads a typed score', () => {
    const read = readSchoologyRubric(doc(FIXTURE));
    expect(JSON.stringify(read)).not.toContain('grade');
  });

  it('fails on a page with two rubrics or none', () => {
    const two = doc(
      `<div class="rubric">${FIXTURE}</div><table class="rubric-table"><tr><td>A</td><td>1 pt</td></tr></table>`
    );
    expect(readSchoologyRubric(two)).toEqual({
      ok: false,
      reason: 'The page shows 2 rubrics.',
    });
    expect(readSchoologyRubric(doc('<p>Nothing</p>')).ok).toBe(false);
  });

  it('fails on a grid with no points', () => {
    const grid = doc(
      '<table class="rubric-table"><tr><td>Voice</td><td>Strong</td></tr></table>'
    );
    expect(readSchoologyRubric(grid)).toEqual({
      ok: false,
      reason: 'The rubric has no rows with points.',
    });
  });

  it('falls back to the page title without a heading', () => {
    const read = readSchoologyRubric(
      doc(
        '<table class="rubric-table"><tr><td>Voice</td><td>2 pts Strong</td><td>1 pt Weak</td></tr></table>',
        'Essay | Schoology'
      )
    );
    expect(read.ok && read.title).toBe('Essay');
    expect(read.ok && read.rubric.criteria[0].levels).toEqual([
      { label: 'Strong', points: 2 },
      { label: 'Weak', points: 1 },
    ]);
  });
});

describe('rubricBlocks', () => {
  it('sends the rubric as a heading and a table', () => {
    const read = readSchoologyRubric(doc(FIXTURE));
    if (!read.ok) throw new Error(read.reason);
    const blocks = rubricBlocks(read.title, read.rubric);
    expect(blocks[0]).toEqual({
      type: 'heading',
      level: 1,
      text: 'Argument Essay Rubric',
    });
    expect(blocks[1].type === 'table' && blocks[1].rows[1].cells).toEqual([
      'Evidence',
      'Strong · 2 points · Two or more sources.',
      'Some · 1 points · One source.',
      'None · 0 points',
    ]);
  });
});
