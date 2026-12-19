import { describe, expect, it } from 'vitest';
import type { Rubric } from '@/types';
import { planPaperPages } from './paperPageMap';
import {
  buildFilledSheetHtml,
  buildPaperSheetsHtml,
  buildPaperSheetsPreviewPages,
} from './paperSheetPrint';
import { MARKER_CELL_COUNT } from './paperSheetLayout';
import { encodePaperMarker, paperBatchTag } from './paperSheetMarker';

const labels = ['Below', 'Approaching', 'Meets', 'Exceeds'];
const RUBRIC: Rubric = {
  id: 'r',
  title: 'Dream home',
  createdAt: 0,
  updatedAt: 0,
  criteria: ['a', 'b'].map((id) => ({
    id,
    name: `Category <${id}>`,
    description: 'What it looks for.',
    levels: [0, 2, 3, 4].map((p, i) => ({
      id: `${id}${i}`,
      label: labels[i],
      points: p,
      description: `Level ${labels[i]} text.`,
    })),
  })),
};

const plan = planPaperPages({
  entries: [{ kind: 'written', questionId: 'q1', label: '1', size: 'M' }],
  grid: 2,
  stems: true,
  rubrics: [
    { questionId: 'q1', label: '1', rubric: RUBRIC, order: 'high-first' },
  ],
});
if (!plan.ok) throw new Error('plan failed');
const sheet = {
  seat: 3,
  student: null,
  displayName: 'Alvarez, Jordan',
  className: 'Period 3',
  isKeySheet: false,
};
const job = {
  batchId: 'b1',
  quizTitle: 'Dream home presentation',
  questionCount: 1,
  choiceCount: 4,
  sheets: [sheet],
  pageMaps: plan.pageMaps,
  rubrics: { q1: RUBRIC },
};
const rubricPage = (html: string): string =>
  html.slice(html.indexOf('<div class="sheet landscape">'));

describe('rubric page print', () => {
  it('ends the sheet with a landscape rubric page carrying its own page code', () => {
    const html = buildPaperSheetsHtml(job);
    expect(plan.pageMaps).toHaveLength(2);
    const page = rubricPage(html);
    expect(page).toContain('Alvarez, Jordan');
    expect(page).toContain('Question 1 · Page 2 of 2');
    expect(page).toContain('Category &lt;a&gt;');
    expect(page).toContain('Exceeds');
    expect(page).toContain('4 pts');
    expect(page.match(/class="rb-bub"/g)).toHaveLength(8);
    const bits = encodePaperMarker({
      batchTag: paperBatchTag('b1'),
      seat: 3,
      page: 2,
      isKeySheet: false,
      readByMap: true,
    });
    expect(page.match(/class="cell"/g)).toHaveLength(
      bits.filter(Boolean).length
    );
    expect(bits).toHaveLength(MARKER_CELL_COUNT);
    expect(page.match(/class="reg"/g)).toHaveLength(4);
  });

  it('prints stored bubble points as text, never markup', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const pageMaps = plan.pageMaps.map((m) => ({
      ...m,
      items: m.items.map((item) =>
        item.kind === 'rubric'
          ? {
              ...item,
              criteria: item.criteria.map((c) => ({
                ...c,
                levels: c.levels.map((l) => ({
                  ...l,
                  points: evil as unknown as number,
                })),
              })),
            }
          : item
      ),
    }));
    const html = buildPaperSheetsHtml({ ...job, pageMaps });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it.each([
    ['a string', '9pt;x" onmouseover="alert(1)"><img src=x onerror=alert(1)>'],
    ['an object', { a: '"><img src=x>' }],
    ['a huge number', 1e9],
  ])('keeps a stored text size that is %s out of the markup', (_l, textPt) => {
    const pageMaps = plan.pageMaps.map((m) => ({
      ...m,
      items: m.items.map((item) =>
        item.kind === 'rubric'
          ? { ...item, textPt: textPt as unknown as number }
          : item
      ),
    }));
    for (const html of [
      buildPaperSheetsHtml({ ...job, pageMaps }),
      buildFilledSheetHtml(sheet, { ...job, pageMaps }, 2, {
        filled: [],
        key: [],
        marks: [],
      }),
    ]) {
      const page = rubricPage(html);
      expect(page).not.toContain('<img');
      expect(page).not.toContain('onmouseover');
      expect(page).not.toContain('NaN');
      for (const size of page.match(/font-size:[^;"]*/g) ?? [])
        expect(size).toMatch(/^font-size:\d+(\.\d+)?pt$/);
    }
  });

  it('marks the page landscape for the preview', () => {
    const pages = buildPaperSheetsPreviewPages(job);
    expect(pages.map((p) => !!p.landscape)).toEqual([false, true]);
    expect(pages[1].doc).toContain('@page rubric-landscape');
  });

  it('draws the grid and bubbles even without the rubric words', () => {
    const page = rubricPage(buildPaperSheetsHtml({ ...job, rubrics: {} }));
    expect(page.match(/class="rb-bub"/g)).toHaveLength(8);
    expect(page).not.toContain('Category');
  });

  it('fills the graded levels on a reprint and leaves off the scan marks', () => {
    const html = buildFilledSheetHtml(sheet, job, 2, {
      filled: [],
      key: [],
      marks: [],
      rubricLevels: { q1: { a: 'a3', b: 'b1' } },
    });
    const page = rubricPage(html);
    expect(page.match(/rb-bub filled/g)).toHaveLength(2);
    expect(page).not.toContain('class="reg"');
    expect(page).not.toContain('class="cell"');
  });
});

describe('untrusted rubric data', () => {
  it('prints string points as text, never markup', () => {
    const evil = '<img src=x onerror=alert(1)>' as unknown as number;
    const bad: Rubric = {
      ...RUBRIC,
      criteria: RUBRIC.criteria.map((c) => ({
        ...c,
        levels: c.levels.map((l, i) => (i === 3 ? { ...l, points: evil } : l)),
      })),
    };
    const badPlan = planPaperPages({
      entries: [{ kind: 'written', questionId: 'q1', label: '1', size: 'M' }],
      grid: 2,
      stems: true,
      rubrics: [
        { questionId: 'q1', label: '1', rubric: bad, order: 'high-first' },
      ],
    });
    if (!badPlan.ok) throw new Error('plan failed');
    const page = rubricPage(
      buildPaperSheetsHtml({
        ...job,
        pageMaps: badPlan.pageMaps,
        rubrics: { q1: bad },
      })
    );
    expect(page).not.toContain('<img');
  });
});
