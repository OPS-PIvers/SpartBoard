import { describe, expect, it, vi } from 'vitest';
import type { Rubric, RubricLevel } from '@/types';
import {
  buildRubricPrintDocument,
  printRubric,
  rubricPrintOrientation,
} from './rubricPrint';

const lv = (
  label: string,
  points: number,
  description?: string
): RubricLevel => ({
  id: `${label}-${points}`,
  label,
  points,
  description,
});
const rubric = (
  levels: RubricLevel[][],
  patch: Partial<Rubric> = {}
): Rubric => ({
  id: 'r',
  title: 'Essay',
  createdAt: 0,
  updatedAt: 0,
  criteria: levels.map((l, i) => ({
    id: `c${i}`,
    name: `Category ${i + 1}`,
    levels: l,
  })),
  ...patch,
});
const three = () => [lv('Low', 1), lv('Mid', 2), lv('High', 3)];

describe('rubricPrintOrientation', () => {
  it('prints three levels upright and four or more sideways', () => {
    expect(rubricPrintOrientation(rubric([three()]))).toBe('portrait');
    expect(rubricPrintOrientation(rubric([[...three(), lv('Top', 4)]]))).toBe(
      'landscape'
    );
  });

  it('prints a scoring guide upright', () => {
    const r = rubric([[lv('0', 0), lv('1', 1), lv('2', 2), lv('3', 3)]]);
    r.criteria[0].guide = { examples: [] };
    expect(rubricPrintOrientation(r)).toBe('portrait');
  });
});

describe('buildRubricPrintDocument', () => {
  it('puts shared level names and points in the header, in the teacher order', () => {
    const doc = buildRubricPrintDocument(
      rubric([three(), three()]),
      'high-first'
    );
    const head = doc.body.slice(
      doc.body.indexOf('<thead>'),
      doc.body.indexOf('</thead>')
    );
    expect(head.indexOf('High')).toBeLessThan(head.indexOf('Low'));
    expect(head).toContain('3 pts');
    expect(doc.body).toContain('/ 6 pts');
    expect(doc.styles).toContain('size: letter portrait');
  });

  it('labels each cell when level names differ by row', () => {
    const doc = buildRubricPrintDocument(
      rubric([three(), [lv('Weak', 0), lv('Strong', 4)]]),
      'low-first'
    );
    expect(doc.body).toContain('>Levels</th>');
    expect(doc.body).toContain('<span class="cell-label">Strong</span>');
    expect(doc.body).toContain('<td class="empty"></td>');
  });

  it('escapes teacher text in the page and the footer', () => {
    const doc = buildRubricPrintDocument(
      rubric([three()], {
        title: 'A "<b>" & </style>',
        description: '<i>x</i>',
      }),
      'high-first'
    );
    expect(doc.body).not.toContain('<b>');
    expect(doc.body).not.toContain('<i>');
    expect(doc.styles).not.toContain('</style>');
    expect(doc.styles).toContain('\\"');
  });

  it('prints a scoring guide with its guidelines and example responses', () => {
    const r = rubric([[lv('Not earned', 0), lv('Earned', 1)]]);
    r.criteria[0] = {
      ...r.criteria[0],
      description: 'One point for a claim.',
      guide: { examples: ['First', ' ', 'Second'] },
    };
    const doc = buildRubricPrintDocument(r, 'high-first');
    expect(doc.body).toContain('Scoring guidelines');
    expect(doc.body).toContain('One point for a claim.');
    expect(doc.body.match(/class="example"/g)).toHaveLength(2);
  });

  it('falls back to a title when the rubric has none', () => {
    expect(
      buildRubricPrintDocument(rubric([three()], { title: ' ' }), 'high-first')
        .title
    ).toBe('Rubric');
  });
});

describe('printRubric', () => {
  it('writes the rubric into a new window and prints it', () => {
    const write = vi.fn();
    const print = vi.fn();
    const win = {
      document: { open: vi.fn(), write, close: vi.fn() },
      focus: vi.fn(),
      print,
      close: vi.fn(),
    } as unknown as Window;
    printRubric(rubric([three()]), 'high-first', () => win);
    expect(write.mock.calls[0][0]).toContain('Category 1');
    expect(print).toHaveBeenCalled();
  });

  it('throws when pop-ups are blocked', () => {
    expect(() =>
      printRubric(rubric([three()]), 'high-first', () => null)
    ).toThrow(/pop-ups/);
  });
});

describe('untrusted rubric data', () => {
  it('prints string points as text, never markup', () => {
    const evil = '<img src=x onerror=alert(1)>' as unknown as number;
    const shared = rubric([[lv('Low', evil), lv('High', 3)]]);
    const split = rubric([
      [lv('Low', evil), lv('High', 3)],
      [lv('Low', 1), lv('High', 3)],
    ]);
    for (const r of [shared, split]) {
      const { body } = buildRubricPrintDocument(r, 'low-first');
      expect(body).not.toContain('<img');
      expect(body).toContain('&lt;img src=x onerror=alert(1)&gt;');
    }
  });
});
