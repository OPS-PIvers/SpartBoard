import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import { VaGrader } from './VaGrader';

vi.mock(
  '@/components/widgets/QuizWidget/components/FreeResponseGrader',
  () => ({
    FreeResponseGrader: (p: {
      initialTarget?: { questionId: string; responseKey: string };
    }) => (
      <p>
        {p.initialTarget?.questionId} {p.initialTarget?.responseKey}
      </p>
    ),
  })
);

const question = (id: string, type: VideoActivityQuestion['type']) =>
  ({ id, type, text: id, timestamp: 1 }) as VideoActivityQuestion;
const response = (studentUid: string, answered: string[]) =>
  ({
    studentUid,
    _responseKey: `k-${studentUid}`,
    completedAt: 2,
    answers: answered.map((questionId) => ({
      questionId,
      answer: 'Because.',
      answeredAt: 1,
    })),
  }) as unknown as VideoActivityResponse;

describe('VaGrader', () => {
  it("opens at the student's first answer to mark", () => {
    render(
      <VaGrader
        session={{ id: 's1', assignmentName: 'Cells', activityTitle: 'Cells' }}
        questions={[question('q1', 'MC'), question('q2', 'SA')]}
        responses={[response('u1', ['q2']), response('u2', ['q1', 'q2'])]}
        nameFor={(r) => r.studentUid}
        teacherUid="t1"
        initialStudentUid="u2"
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('q2 k-u2')).toBeTruthy();
  });
});
