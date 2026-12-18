import { describe, expect, it } from 'vitest';
import {
  moduleReportSheet,
  parseModuleReport,
} from '@/config/professionalLearningReports';

describe('module report', () => {
  it('reads a malformed answer as zeros', () => {
    expect(parseModuleReport({ assigned: { people: -3 }, parts: 'x' })).toEqual(
      {
        assigned: { people: 0, finished: 0, inProgress: 0, notStarted: 0 },
        others: { finished: 0, inProgress: 0 },
        minGroup: 5,
        parts: [],
      }
    );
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
});
