// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';
import { withNotChosen } from '@/utils/quizSections';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';
import { applyPreset } from '@/utils/quizResultsPrintPresets';
import { buildResultsPrintHtml } from '@/utils/quizStudentReportPrint';
import { fixtureJob } from './fixtures/resultsPrintMarkupFixture';

const written = (id: string): QuizQuestion =>
  ({ id, type: 'free-response', text: id, points: 2 }) as QuizQuestion;
const questions = [written('w1'), written('w2')];
const response = {
  studentUid: 's1',
  status: 'completed',
  completedAttempts: 1,
  answers: questions.map((q) => ({
    questionId: q.id,
    answer: 'Because',
    answeredAt: 1,
  })),
} as unknown as QuizResponse;

const printed = (unscoredIds: string[]): string => {
  const [scored] = withNotChosen(
    [response],
    [{ id: 's', title: 'S', questionIds: unscoredIds, notScored: true }]
  );
  const job = fixtureJob();
  return buildResultsPrintHtml(
    {
      ...job,
      students: [
        {
          ...job.students[0],
          drilldown: computeStudentDrilldown(questions, scored, undefined),
        },
      ],
    },
    applyPreset('graded-copy')
  );
};

describe('printed score line', () => {
  it('says not scored only when nothing in the quiz is scored', () => {
    const none = printed(['w1', 'w2']);
    expect(none).toContain('Score: not scored');
    expect(none).not.toContain('not scored yet');
    expect(printed(['w1'])).toContain('Score: 0 / 2 (0%) so far');
  });
});
