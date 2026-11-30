import { describe, expect, it } from 'vitest';
import type { PaperBoxStyle, PaperPageMap } from '@/types';
import {
  ownPageLines,
  planPaperPages,
  writtenItemsOf,
  type PaperSheetEntry,
} from './paperPageMap';
import {
  MARKER_CELL_COUNT,
  markerCellRectMm,
  type RectMm,
} from './paperSheetLayout';
import { decodePaperMarker } from './paperSheetMarker';
import type { PaperSheetPlan } from './paperSheetPlan';
import {
  buildFilledSheetHtml,
  buildPaperSheetsHtml,
  filledScoreBubbles,
  type PaperPrintJob,
} from './paperSheetPrint';
import { scoreBubbles } from './paperScoreRow';

const sheet = (over: Partial<PaperSheetPlan> = {}): PaperSheetPlan => ({
  seat: 3,
  student: { rosterId: 'r1', studentId: 's1' },
  displayName: 'Alvarez, Sam',
  className: 'Period 1',
  isKeySheet: false,
  ...over,
});

const mc = (n: number): PaperSheetEntry => ({
  kind: 'mc',
  questionId: `q${n}`,
  label: String(n),
});
const wr = (
  n: number,
  size: 'S' | 'M' | 'L' | 'full' = 'M',
  style?: PaperBoxStyle
): PaperSheetEntry => ({
  kind: 'written',
  questionId: `q${n}`,
  label: String(n),
  size,
  ...(style ? { style } : {}),
});

const mapsFor = (
  entries: PaperSheetEntry[],
  grid: PaperPageMap['grid'] = 2,
  stems = true
): PaperPageMap[] => {
  const plan = planPaperPages({ entries, grid, stems });
  if (!plan.ok) throw new Error('plan refused');
  return plan.pageMaps;
};

const mixed = [mc(1), mc(2), mc(3), wr(4), mc(5), mc(6), wr(7, 'S'), mc(8)];

const job = (
  pageMaps: PaperPageMap[],
  over: Partial<PaperPrintJob> = {}
): PaperPrintJob => ({
  batchId: 'batch-1',
  quizTitle: 'Unit 3 Test',
  questionCount: pageMaps.flatMap((m) => m.items).filter((i) => i.kind === 'mc')
    .length,
  choiceCount: 4,
  sheets: [sheet()],
  pageMaps,
  writtenTexts: { q4: 'Explain photosynthesis.', q7: 'Name a gas.' },
  ...over,
});

const pages = (html: string): string[] =>
  html.split('<div class="sheet">').slice(1);

const readMarker = (pageHtml: string): boolean[] => {
  const inked = new Set(
    [
      ...pageHtml.matchAll(
        /<div class="cell" style="left:([\d.]+)mm;top:([\d.]+)mm/g
      ),
    ].map((m) => `${m[1]},${m[2]}`)
  );
  return Array.from({ length: MARKER_CELL_COUNT }, (_, i) => {
    const r = markerCellRectMm(i);
    return inked.has(`${r.x.toFixed(3)},${r.y.toFixed(3)}`);
  });
};

/** Every absolutely positioned div a page draws, with its class and rect. */
const drawn = (pageHtml: string) =>
  [
    ...pageHtml.matchAll(
      /<div class="([^"]+)" style="left:([\d.]+)mm;top:([\d.]+)mm;width:([\d.]+)mm(?:;height:([\d.]+)mm)?/g
    ),
  ].map((m) => ({
    cls: m[1],
    rect: {
      x: Number(m[2]),
      y: Number(m[3]),
      w: Number(m[4]),
      h: m[5] === undefined ? 0 : Number(m[5]),
    },
  }));

const intersects = (a: RectMm, b: RectMm): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const numbers = (pageHtml: string): string[] =>
  [...pageHtml.matchAll(/<div class="num[^"]*"[^>]*>([^<]*)<\/div>/g)].map(
    (m) => m[1]
  );

describe('buildPaperSheetsHtml with page maps', () => {
  it('flags every page to be read by the map', () => {
    const maps = mapsFor([...mixed, wr(9, 'full')]);
    const html = buildPaperSheetsHtml(job(maps));
    const printed = pages(html);
    expect(printed).toHaveLength(maps.length);
    printed.forEach((p, i) => {
      expect(decodePaperMarker(readMarker(p))).toMatchObject({
        seat: 3,
        page: i + 1,
        isKeySheet: false,
        readByMap: true,
      });
      expect(p).toContain(`Page ${i + 1} of ${maps.length}`);
    });
  });

  it('numbers every question by its place in the quiz, skipping written ones in the bubble rows', () => {
    const html = buildPaperSheetsHtml(job(mapsFor(mixed)));
    expect(numbers(html)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(html).toContain('Explain photosynthesis.');
  });

  it('prints an outline and ruled lines inside a box, one per line', () => {
    const maps = mapsFor(mixed);
    const page = pages(buildPaperSheetsHtml(job(maps)))[0];
    const shapes = drawn(page);
    for (const item of writtenItemsOf(maps[0])) {
      const inside = shapes.filter((d) => intersects(d.rect, item.boxMm));
      expect(inside.filter((d) => d.cls === 'wr-rule')).toHaveLength(
        item.lines
      );
      expect(inside.filter((d) => d.cls === 'wr-outline')).toEqual([
        { cls: 'wr-outline', rect: item.boxMm },
      ]);
      expect(inside).toHaveLength(item.lines + 1);
    }
  });

  it('prints each box style inside its outline', () => {
    const inside = (style: PaperBoxStyle) => {
      const maps = mapsFor([mc(1), wr(4, 'S', style)]);
      const item = writtenItemsOf(maps[0])[0];
      expect(item.style).toBe(style);
      const shapes = drawn(pages(buildPaperSheetsHtml(job(maps)))[0]).filter(
        (d) => intersects(d.rect, item.boxMm)
      );
      return { item, rules: shapes.filter((d) => d.cls === 'wr-rule') };
    };
    expect(inside('blank').rules).toHaveLength(0);
    const graph = inside('graph');
    // 146 x 24 mm: 29 vertical and 4 horizontal lines 5 mm apart.
    const vertical = (r: RectMm) => r.h > r.w;
    expect(graph.rules.filter((d) => vertical(d.rect))).toHaveLength(29);
    expect(graph.rules.filter((d) => !vertical(d.rect))).toHaveLength(4);
    const coord = inside('coordinate');
    const heavy = coord.rules.filter((d) => Math.min(d.rect.w, d.rect.h) > 0.4);
    expect(heavy).toHaveLength(2);
    const [yAxis] = heavy.filter((d) => vertical(d.rect));
    expect(yAxis.rect.x + yAxis.rect.w / 2).toBeCloseTo(
      coord.item.boxMm.x + 75,
      2
    );
  });

  it('prints a custom image lightly inside its outline, and nothing without one', () => {
    const maps = mapsFor([mc(1), wr(4, 'M', 'image')]);
    const box = writtenItemsOf(maps[0])[0].boxMm;
    const page = pages(
      buildPaperSheetsHtml(job(maps, { writtenImages: { q4: 'blob:map' } }))
    )[0];
    const img = page.match(
      /<img class="wr-img" style="([^"]+)" src="blob:map"/
    );
    expect(img?.[1]).toBe(
      `left:${(box.x + 2).toFixed(3)}mm;top:${(box.y + 2).toFixed(3)}mm;width:${(box.w - 4).toFixed(3)}mm;height:${(box.h - 4).toFixed(3)}mm`
    );
    expect(page).not.toContain('class="wr-rule"');
    const bare = pages(buildPaperSheetsHtml(job(maps)))[0];
    expect(bare).not.toContain('wr-img');
    expect(bare).toContain('wr-outline');
  });

  it('leaves lines off the map item so older maps are unchanged', () => {
    const maps = mapsFor([mc(1), wr(4, 'M', 'lines')]);
    expect('style' in writtenItemsOf(maps[0])[0]).toBe(false);
  });

  it('prints the number only on a stub header', () => {
    const html = buildPaperSheetsHtml(
      job(mapsFor(mixed, 2, false), { writtenTexts: undefined })
    );
    expect(html).not.toContain('wr-stem');
    expect(numbers(html)).toContain('4');
  });

  it('shades each box on the answer key instead of ruling it', () => {
    const maps = mapsFor(mixed);
    const page = pages(
      buildPaperSheetsHtml(
        job(maps, {
          sheets: [sheet({ isKeySheet: true, displayName: 'ANSWER KEY' })],
        })
      )
    )[0];
    expect(decodePaperMarker(readMarker(page))).toMatchObject({
      isKeySheet: true,
      readByMap: true,
    });
    expect(page).not.toContain('wr-rule');
    expect(page.match(/class="wr-key"/g)).toHaveLength(2);
    expect(page).toContain('Graded by teacher');
  });

  it('leaves the stimulus off a page a full-width box owns', () => {
    const maps = mapsFor([mc(1), wr(2, 'L'), mc(3)], 1);
    const html = buildPaperSheetsHtml(
      job(maps, {
        columnsPerPage: 1,
        sheetStimuli: [
          { id: 's1', label: 'Map', source: 'image', driveFileId: 'f' },
        ],
        stimulusImageSrc: { s1: 'blob:map' },
      })
    );
    const printed = pages(html);
    expect(printed).toHaveLength(3);
    expect(printed[0]).toContain('blob:map');
    expect(printed[1]).not.toContain('blob:map');
    expect(printed[2]).toContain('blob:map');
  });

  it('prints a long prompt and its figure above its lines on one page', () => {
    const text = 'Read the passage and explain your answer. '.repeat(8);
    const plan = planPaperPages({
      entries: [mc(1), wr(2, 'full')],
      grid: 2,
      stems: true,
      promptRows: { q2: 9 },
    });
    if (!plan.ok) throw new Error('plan refused');
    const html = buildPaperSheetsHtml(
      job(plan.pageMaps, {
        writtenTexts: {},
        prompts: {
          q2: {
            text,
            stimuli: [
              { id: 's1', label: 'Map', source: 'image', driveFileId: 'f' },
            ],
          },
        },
        stimulusImageSrc: { s1: 'blob:map' },
      })
    );
    const printed = pages(html);
    expect(printed).toHaveLength(2);
    expect(printed[1]).toContain('class="pr-text"');
    expect(printed[1]).toContain('Read the passage');
    expect(printed[1]).toContain('blob:map');
    expect(printed[1].match(/class="wr-rule"/g)).toHaveLength(ownPageLines(9));
  });

  it('reprints a prompt-above-box stem in full when no prompt is passed', () => {
    const text = 'Read the passage and explain your answer. '.repeat(8);
    const plan = planPaperPages({
      entries: [wr(1, 'full')],
      grid: 2,
      stems: true,
      promptRows: { q1: 9 },
    });
    if (!plan.ok) throw new Error('plan refused');
    const html = buildPaperSheetsHtml(
      job(plan.pageMaps, { writtenTexts: { q1: text } })
    );
    expect(html).toMatch(/-webkit-line-clamp:(\d+)/);
    const clamp = Number(/-webkit-line-clamp:(\d+)/.exec(html)?.[1]);
    expect(clamp).toBeGreaterThan(3);
  });

  it('draws a sheet with no written boxes exactly where the arithmetic layout does', () => {
    const entries = Array.from({ length: 60 }, (_, i) => mc(i + 1));
    for (const grid of [1, 2] as const) {
      const byMap = buildPaperSheetsHtml(
        job(mapsFor(entries, grid), { columnsPerPage: grid })
      );
      const byArithmetic = buildPaperSheetsHtml(
        job(mapsFor(entries, grid), {
          columnsPerPage: grid,
          pageMaps: undefined,
        })
      );
      const shapes = (html: string) =>
        drawn(html)
          .filter((d) => d.cls !== 'cell')
          .map((d) => `${d.cls}@${d.rect.x},${d.rect.y}`);
      expect(shapes(byMap)).toEqual(shapes(byArithmetic));
    }
  });

  it.each([
    ['two-column', 2],
    ['one-column', 1],
    ['question-text', 'questions'],
  ] as const)('renders a mixed %s sheet', (_, grid) => {
    const html = buildPaperSheetsHtml(
      job(mapsFor(mixed, grid), {
        columnsPerPage: grid,
        ...(grid === 'questions'
          ? {
              questionTexts: [1, 2, 3, 5, 6, 8].map((n) => ({
                text: `Question ${n}`,
                choices: ['Red', 'Blue', 'Green', 'Pink'],
              })),
            }
          : {}),
      })
    );
    expect(html).toMatchSnapshot();
  });
});

describe('fill in the blank on paper', () => {
  const fib = (n: number, blanks: number): PaperSheetEntry => ({
    kind: 'written',
    questionId: `q${n}`,
    label: String(n),
    size: blanks,
    blanks,
  });

  it('prints a line per blank, lettered outside the box when there are several', () => {
    const maps = mapsFor([mc(1), fib(2, 3), fib(3, 1)]);
    const items = writtenItemsOf(maps[0]);
    expect(items.map((i) => [i.lines, i.blanks])).toEqual([
      [3, 3],
      [1, 1],
    ]);
    const page = pages(buildPaperSheetsHtml(job(maps)))[0];
    const letters = [...page.matchAll(/class="wr-blank"[^>]*>([a-z])</g)].map(
      (m) => m[1]
    );
    expect(letters).toEqual(['a', 'b', 'c']);
    const shapes = drawn(page);
    for (const item of items) {
      const inside = shapes.filter((d) => intersects(d.rect, item.boxMm));
      expect(inside.filter((d) => d.cls === 'wr-rule')).toHaveLength(
        item.lines
      );
    }
  });

  it('letters only the blanks on a question-text box rounded up to whole slots', () => {
    const maps = mapsFor([fib(1, 1), fib(2, 2)], 'questions');
    const items = writtenItemsOf(maps[0]);
    expect(items[0].lines).toBeGreaterThan(1);
    expect(items[1].lines).toBeGreaterThan(2);
    const html = buildPaperSheetsHtml(
      job(maps, {
        columnsPerPage: 'questions',
        questionTexts: [
          { text: 'One ___', choices: [] },
          { text: 'Two ___ and ___', choices: [] },
        ],
      })
    );
    const letters = [
      ...pages(html)[0].matchAll(/class="wr-blank"[^>]*>([a-z])</g),
    ].map((m) => m[1]);
    expect(letters).toEqual(['a', 'b']);
    const key = pages(
      buildPaperSheetsHtml(
        job(maps, {
          columnsPerPage: 'questions',
          questionTexts: [
            { text: 'One ___', choices: [] },
            { text: 'Two ___ and ___', choices: [] },
          ],
          sheets: [sheet({ isKeySheet: true, displayName: 'ANSWER KEY' })],
          blankAnswers: { q1: ['x'], q2: ['y', 'z'] },
        })
      )
    )[0];
    expect(
      [...key.matchAll(/class="wr-blank-key"[^>]*>([^<]*)</g)].map((m) => m[1])
    ).toEqual(['x', 'y', 'z']);
  });

  it('prints each blank’s answer on the answer key', () => {
    const maps = mapsFor([fib(1, 2)]);
    const page = pages(
      buildPaperSheetsHtml(
        job(maps, {
          sheets: [sheet({ isKeySheet: true, displayName: 'ANSWER KEY' })],
          blankAnswers: { q1: ['mitochondria', '<ATP>'] },
        })
      )
    )[0];
    expect(page).not.toContain('Graded by teacher');
    expect(
      [...page.matchAll(/class="wr-blank-key"[^>]*>([^<]*)</g)].map((m) => m[1])
    ).toEqual(['mitochondria', '&lt;ATP&gt;']);
  });
});

describe('stimulus pages in a student packet', () => {
  const resource = (title: string) => ({
    title,
    html: `<div class="sb-text">${title} body</div>`,
  });
  const withPages = (over: Partial<PaperPrintJob> = {}) =>
    pages(
      buildPaperSheetsHtml(
        job(mapsFor([mc(1), wr(2, 'full'), mc(3)], 'questions'), {
          pagesBefore: { q2: [resource('Question 2')] },
          resourcePages: [resource('Resource A')],
          ...over,
        })
      )
    );

  it('prints a question page set before its question and resources after the sheet', () => {
    const printed = withPages();
    expect(printed).toHaveLength(5);
    expect(printed[1]).toContain('class="res-title"');
    expect(printed[1]).toContain('Question 2 body');
    expect(printed[2]).toContain('class="wr-rule"');
    expect(printed[4]).toContain('Resource A body');
    // A stimulus page carries its own marker, so an import can tell it apart.
    expect(readMarker(printed[1])).not.toEqual(readMarker(printed[2]));
    expect(readMarker(printed[1])).toEqual(readMarker(printed[4]));
  });

  it('leaves stimulus pages off the answer key', () => {
    const printed = withPages({ sheets: [sheet({ isKeySheet: true })] });
    expect(printed).toHaveLength(3);
    expect(printed.join('')).not.toContain('res-title');
  });
});

describe('test paper in a student packet', () => {
  it('opens each student packet with the test paper, and leaves it off the key', () => {
    const html = buildPaperSheetsHtml(
      job(mapsFor([mc(1), mc(2)]), {
        testPaper: '<div class="tp">TEST</div>',
        sheets: [sheet(), sheet({ seat: 4 }), sheet({ isKeySheet: true })],
      })
    );
    const parts = html.split(/(?=<div class="(?:tp|sheet)">)/);
    expect(
      parts.map((p) => (p.startsWith('<div class="tp">') ? 'T' : 'S'))
    ).toEqual(['T', 'S', 'T', 'S', 'S']);
  });
});

describe('score bubbles under written boxes', () => {
  const scoredMixed: PaperSheetEntry[] = mixed.map((e) =>
    e.kind === 'written' ? { ...e, points: e.questionId === 'q4' ? 12 : 4 } : e
  );
  const scoreBubbleTexts = (pageHtml: string): string[] =>
    [
      ...pageHtml.matchAll(
        /<div class="bub( filled)?" style="[^"]*">([^<]*)<\/div>/g
      ),
    ].map((m) => `${m[2]}${m[1] ? '*' : ''}`);

  for (const grid of [2, 'questions'] as const) {
    it(`prints a labelled row under each box (grid ${grid})`, () => {
      const html = buildPaperSheetsHtml(job(mapsFor(scoredMixed, grid)));
      expect(html).toContain('Total (12 possible):');
      expect(html).toContain('Total (4 possible):');
      expect(html.match(/class="sc-div"/g)?.length).toBe(3);
      expect(scoreBubbleTexts(html)).toEqual(
        expect.arrayContaining(['10', '9', '.5'])
      );
      expect(html).toMatchSnapshot();
    });
  }

  it('prints the row empty on the answer key', () => {
    const html = buildPaperSheetsHtml(
      job(mapsFor(scoredMixed), {
        sheets: [
          sheet({ student: null, displayName: 'ANSWER KEY', isKeySheet: true }),
        ],
      })
    );
    expect(html).toContain('Total (12 possible):');
    expect(scoreBubbleTexts(html).some((t) => t.endsWith('*'))).toBe(false);
  });

  it('fills a graded score on a reprint', () => {
    const maps = mapsFor(scoredMixed);
    const html = buildFilledSheetHtml(sheet(), job(maps), maps.length, {
      marks: [],
      filled: [],
      key: [],
      written: {
        q4: {
          crop: 'data:image/png;base64,AA',
          points: '11.5/12',
          score: 11.5,
        },
        q7: { crop: null, points: '0/4', score: 0 },
      },
    });
    const filled = scoreBubbleTexts(html).filter((t) => t.endsWith('*'));
    expect(filled).toEqual(['10*', '1*', '.5*', '0*']);
  });
});

describe('filledScoreBubbles', () => {
  const row = { originMm: { x: 0, y: 0 }, tens: 2, ones: 10, points: 25 };
  const values = (score: number | undefined) => {
    const set = filledScoreBubbles(row, score);
    return scoreBubbles(row)
      .filter((_, i) => set.has(i))
      .map((b) => b.label);
  };
  it('splits a score into tens, ones and a half', () => {
    expect(values(25)).toEqual(['20', '5']);
    expect(values(10)).toEqual(['10', '0']);
    expect(values(0.5)).toEqual(['0', '.5']);
    expect(values(0)).toEqual(['0']);
  });
  it('fills nothing for an ungraded or unprintable score', () => {
    expect(values(undefined)).toEqual([]);
    expect(values(31)).toEqual([]);
    expect(values(1.25)).toEqual([]);
  });
});
