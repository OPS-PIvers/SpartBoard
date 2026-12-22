import { describe, expect, it } from 'vitest';
import type { QuizSessionSection } from '@/types';
import {
  sectionSubtotalScore,
  sectionSubtotals,
} from '@/utils/quizSectionSubtotals';
import { withoutNotScoredReveals } from '@/utils/quizSectionScoring';

const sections: QuizSessionSection[] = [
  { id: 's1', title: 'Fluency', questionIds: ['q1'] },
  { id: 's2', title: 'Show What You Know', questionIds: ['q2', 'q3'] },
  {
    id: 's3',
    title: 'Self-Reflection',
    questionIds: ['q4'],
    notScored: true,
    awardPoints: 2,
  },
];
const item = (
  questionId: string,
  earned: number,
  max: number,
  ungraded = false
) => ({ questionId, earned, max, ungraded });
const items = [
  item('q1', 5, 6),
  item('q2', 1, 1),
  item('q3', 0, 1),
  item('q4', 0, 0),
];
const read = (submitted: boolean, own = items, list = sections) =>
  sectionSubtotals(list, own, submitted).map((s) => [
    s.title,
    sectionSubtotalScore(s),
  ]);

describe('sectionSubtotals', () => {
  it('adds each section and the award once submitted', () => {
    expect(read(true)).toEqual([
      ['Fluency', '5/6'],
      ['Show What You Know', '1/2'],
      ['Self-Reflection', '2/2'],
    ]);
  });

  it('shows no award before the student submits', () => {
    expect(read(false).at(-1)).toEqual(['Self-Reflection', 'Not scored']);
  });

  it('waits for a grade', () => {
    expect(read(true, [item('q1', 0, 6, true), ...items.slice(1)])[0]).toEqual([
      'Fluency',
      'Ungraded',
    ]);
  });

  it('is empty with fewer than two sections', () => {
    expect(read(true, items, sections.slice(0, 1))).toEqual([]);
    expect(sectionSubtotals(undefined, items, true)).toEqual([]);
  });

  it('groups questions outside every section', () => {
    expect(read(true, [item('q0', 1, 1), ...items])[0]).toEqual([
      'Other questions',
      '1/1',
    ]);
  });
});

describe('withoutNotScoredReveals', () => {
  it('drops the revealed key of a not-scored question only', () => {
    expect(
      withoutNotScoredReveals({
        sections,
        revealedAnswers: { q2: 'a', q4: 'b' },
      }).revealedAnswers
    ).toEqual({ q2: 'a' });
  });

  it('returns the same object when nothing is hidden', () => {
    const session = { sections, revealedAnswers: { q2: 'a' } };
    expect(withoutNotScoredReveals(session)).toBe(session);
  });
});
