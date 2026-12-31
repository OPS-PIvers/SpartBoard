import { describe, expect, it } from 'vitest';
import {
  districtReportSheet,
  moduleReportSheet,
  parseDistrictReport,
  schoolYearLabel,
  schoolYearOf,
  schoolYears,
  parseModuleReport,
  parsePathReport,
  pathLineKey,
} from '@/config/professionalLearningReports';

describe('module report', () => {
  it('reads a malformed answer as zeros', () => {
    expect(parseModuleReport({ assigned: { people: -3 }, parts: 'x' })).toEqual(
      {
        assigned: { people: 0, finished: 0, inProgress: 0, notStarted: 0 },
        others: { finished: 0, inProgress: 0 },
        minGroup: 5,
        stuck: 0,
        parts: [],
      }
    );
  });

  it('puts feedback averages on their own tab', () => {
    const report = parseModuleReport({
      minGroup: 5,
      parts: [
        {
          partId: 'fb',
          title: '',
          kind: 'feedback',
          finished: 6,
          statements: [
            { text: 'Useful', average: 4.26 },
            { text: 'Good pace', average: null },
          ],
        },
      ],
    });
    const tabs = moduleReportSheet('Circles', report);
    expect(tabs.map((t) => t.title)).toEqual(['Summary', 'Feedback']);
    expect(tabs[1].rows).toEqual([
      ['Part', 'Statement', 'Average (1 to 5)', 'Finished'],
      ['Feedback form', 'Useful', 4.3, 6],
      ['Feedback form', 'Good pace', 'Shown once 5 people answer', 6],
    ]);
    const few = parseModuleReport({
      minGroup: 5,
      parts: [{ partId: 'fb', title: '', kind: 'feedback', hidden: true }],
    });
    expect(moduleReportSheet('Circles', few)[1].rows[1]).toEqual([
      'Feedback form',
      '',
      'Shown once 5 people answer',
      '',
    ]);
  });

  it('builds a summary tab and a question tab with no names in them', () => {
    const report = parseModuleReport({
      assigned: { people: 4, finished: 2, inProgress: 1, notStarted: 1 },
      others: { finished: 1, inProgress: 0 },
      minGroup: 5,
      parts: [
        {
          partId: 'p1',
          title: '',
          kind: 'quiz',
          average: 80.4,
          finished: 6,
          questions: [{ number: 1, text: 'Q', percentCorrect: 50 }],
        },
        { partId: 'p2', title: 'Video', kind: 'video-activity', hidden: true },
      ],
    });
    const [summary, questions] = moduleReportSheet('Circles', report);
    expect(summary.rows).toContainEqual(['Not started', 1]);
    expect(summary.rows.some((r) => r[0] === 'Out of attempts')).toBe(false);
    expect(
      moduleReportSheet('Circles', { ...report, stuck: 3 })[0].rows
    ).toContainEqual(['Out of attempts', 3]);
    expect(summary.rows).toContainEqual(['Part 1 average', 80]);
    expect(summary.rows).toContainEqual([
      'Video average',
      'Shown once 5 people finish',
    ]);
    expect(questions.rows).toEqual([
      ['Part', 'Question', 'Text', 'Percent correct'],
      ['Part 1', 1, 'Q', 50],
    ]);
  });

  it('reads a path report and treats anything malformed as zero', () => {
    expect(
      parsePathReport({
        assigned: { people: 2 },
        nodes: { a: { reached: 3, finished: 'x' } },
        lines: { '|to': 3, 'a|0': -1 },
      })
    ).toEqual({
      assigned: { people: 2, finished: 0, inProgress: 0, notStarted: 0 },
      others: { finished: 0, inProgress: 0 },
      nodes: { a: { reached: 3, finished: 0 } },
      lines: { '|to': 3, 'a|0': 0 },
    });
    expect(pathLineKey(null, 'to')).toBe('|to');
    expect(pathLineKey('a', 0)).toBe('a|0');
  });

  it('reads school years from July 1', () => {
    expect(schoolYearOf(Date.UTC(2026, 6, 1, 6))).toBe(2026);
    expect(schoolYearOf(Date.UTC(2027, 5, 30))).toBe(2026);
    expect(schoolYearLabel(2026)).toBe('2026-27');
    expect(schoolYearLabel(2099)).toBe('2099-00');
    expect(schoolYears(Date.UTC(2028, 8, 1))).toEqual([2028, 2027, 2026]);
  });

  it('reads a district report, rounding hours and dropping bad counts', () => {
    const r = parseDistrictReport({
      schoolYear: 2026,
      hours: { total: 3.333, completions: 2, people: 'x' },
      byBuilding: [{ id: 'oms', name: 'Middle', hours: -1, people: 2 }],
      required: [{ id: 'p', title: '', kind: 'path', assigned: 3 }],
    });
    expect(r.hours).toEqual({ total: 3.33, completions: 2, people: 0 });
    expect(r.byBuilding[0]).toMatchObject({ hours: 0, people: 2 });
    expect(r.required[0]).toMatchObject({ kind: 'path', finished: 0 });
    expect(r.scope).toBe('district');
    expect(r.topics).toBeNull();
    expect(districtReportSheet(r)[3].rows[1]).toEqual([
      'Untitled path',
      'Path',
      3,
      0,
    ]);
  });

  it('reads topic counts and adds a Mandatory topics tab', () => {
    const r = parseDistrictReport({
      schoolYear: 2026,
      topics: {
        profiles: 9,
        minGroup: 5,
        hidden: false,
        needed: [
          { id: 'reading', count: 4 },
          { id: 'suicide', count: 'x' },
        ],
      },
    });
    expect(r.topics?.needed).toEqual([
      { id: 'reading', count: 4 },
      { id: 'suicide', count: 0 },
    ]);
    const tab = districtReportSheet(r).at(-1);
    expect(tab?.title).toBe('Mandatory topics');
    expect(tab?.rows).toEqual([
      ['Topic', 'Staff who still need it'],
      ['Reading preparation', 4],
      ['Suicide prevention', 0],
      ['Staff with license details', 9],
    ]);
    const hidden = parseDistrictReport({
      topics: { profiles: 2, minGroup: 5, hidden: true, needed: [] },
    });
    expect(districtReportSheet(hidden).at(-1)?.title).not.toBe(
      'Mandatory topics'
    );
  });

  it("leaves hours out of a building admin's sheet", () => {
    const r = parseDistrictReport({ schoolYear: 2026, scope: 'building' });
    expect(r.scope).toBe('building');
    expect(districtReportSheet(r).map((t) => t.title)).toEqual([
      'Summary',
      'Required training',
      'Required by building',
      'Required by position',
    ]);
    expect(districtReportSheet(r)[0].rows).toEqual([
      ['School year', '2026-27'],
    ]);
  });
});
