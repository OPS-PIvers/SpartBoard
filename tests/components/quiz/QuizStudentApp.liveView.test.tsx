import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { QuizData, QuizResponse } from '@/types';
import { ActiveQuiz } from '@/components/quiz/QuizStudentApp';
import { buildStudentViewSession } from '@/utils/quizStudentViewSession';

const mc = (id: string, text: string) => ({
  id,
  type: 'MC',
  text,
  timeLimit: 0,
  correctAnswer: 'Right',
  incorrectAnswers: ['Wrong'],
});

const SESSION = buildStudentViewSession(
  {
    id: 'quiz-1',
    title: 'Cells',
    questions: [
      mc('q1', 'First question?'),
      mc('q2', 'Second question?'),
      {
        id: 'q3',
        type: 'FIB',
        text: 'Third question?',
        timeLimit: 0,
        correctAnswer: 'nucleus',
        incorrectAnswers: [],
      },
    ],
    createdAt: 0,
    updatedAt: 0,
  } as unknown as QuizData,
  {
    sessionMode: 'student',
    sessionOptions: { tabWarningsEnabled: false },
    attemptLimit: 1,
  },
  false
);

const response = (extra: Partial<QuizResponse> = {}): QuizResponse => ({
  studentUid: 'student-1',
  joinedAt: 1,
  status: 'in-progress',
  answers: [],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
  ...extra,
});

const noop = () => Promise.resolve();

const renderQuiz = (
  myResponse: QuizResponse,
  extra: Partial<React.ComponentProps<typeof ActiveQuiz>> = {}
) => (
  <ActiveQuiz
    session={SESSION}
    currentQuestion={undefined}
    alreadyAnswered={false}
    myResponse={myResponse}
    onAnswer={noop}
    onCommitRecording={noop}
    onRetryRecordingUpload={noop}
    canRetryRecordingUpload={() => false}
    onMarkUnresponded={noop}
    noticeAckedAt={0}
    onAcknowledgeNotice={() => undefined}
    noticeRequired={false}
    onComplete={noop}
    reportTabSwitch={() => Promise.resolve(0)}
    onSetHandRaised={noop}
    handRaised={false}
    warningCount={0}
    onRecordStimulusPlay={noop}
    onReportStimulusError={noop}
    {...extra}
  />
);

describe('ActiveQuiz as the teacher’s Live view mirror', () => {
  it('follows the watched question and shows the saved draft as it changes', async () => {
    const { rerender } = render(
      renderQuiz(response(), { watchQuestionId: 'q2' })
    );
    await screen.findByText('Second question?');

    rerender(
      renderQuiz(
        response({
          answers: [
            {
              questionId: 'q3',
              answer: 'nucl',
              answeredAt: 5,
              status: 'draft',
            },
          ],
        }),
        { watchQuestionId: 'q3' }
      )
    );
    await screen.findByText('Third question?');
    await waitFor(() => expect(screen.getByDisplayValue('nucl')).toBeTruthy());

    rerender(
      renderQuiz(
        response({
          answers: [
            {
              questionId: 'q3',
              answer: 'nucleus',
              answeredAt: 6,
              status: 'draft',
            },
          ],
        }),
        { watchQuestionId: 'q3' }
      )
    );
    await waitFor(() =>
      expect(screen.getByDisplayValue('nucleus')).toBeTruthy()
    );
  });
});

describe('ActiveQuiz mirror of an Ordering list', () => {
  const items = ['A', 'B', 'C', 'D', 'E'];
  const session = {
    ...SESSION,
    publicQuestions: [
      {
        id: 'o1',
        type: 'Ordering' as const,
        text: 'Put these in order',
        timeLimit: 0,
        orderingItems: items,
      },
    ],
    totalQuestions: 1,
    orderingList: true,
  };
  const shown = () =>
    screen
      .getAllByRole('listitem')
      .map((li) => items.find((w) => li.textContent?.includes(w)))
      .join('|');

  it('shows the same untouched order as the student and writes nothing', async () => {
    const onAnswer = vi.fn(noop);
    const student = render(renderQuiz(response(), { session, onAnswer }));
    await screen.findByText('Put these in order');
    const theirs = shown();
    student.unmount();
    render(
      renderQuiz(response(), { session, onAnswer, watchQuestionId: 'o1' })
    );
    await screen.findByText('Put these in order');
    expect(shown()).toBe(theirs);
    await new Promise((r) => setTimeout(r, 700));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('shows the saved order and follows it as it changes', async () => {
    const onAnswer = vi.fn(noop);
    const saved = (answer: string, answeredAt: number) =>
      renderQuiz(
        response({
          answers: [{ questionId: 'o1', answer, answeredAt, status: 'draft' }],
        }),
        { session, onAnswer, watchQuestionId: 'o1' }
      );
    const { rerender } = render(saved('E|D|C|B|A', 5));
    await waitFor(() => expect(shown()).toBe('E|D|C|B|A'));
    rerender(saved('D|E|C|B|A', 6));
    await waitFor(() => expect(shown()).toBe('D|E|C|B|A'));
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe('ActiveQuiz mirror and the tab warning', () => {
  it('shows the student’s red tab warning while they have it up', async () => {
    const { rerender } = render(
      renderQuiz(response(), { watchQuestionId: 'q1', warningCount: 2 })
    );
    await screen.findByText('First question?');
    expect(screen.queryByText('You left the page')).toBeNull();

    rerender(
      renderQuiz(response(), {
        watchQuestionId: 'q1',
        watchTabWarning: true,
        warningCount: 2,
      })
    );
    expect(screen.getByText('You left the page')).toBeTruthy();
    expect(screen.getByText('Warning 2 of 3.')).toBeTruthy();
  });
});

describe('ActiveQuiz on a watched student’s device', () => {
  it('reports the question on screen only while the stamp is ahead', async () => {
    const report = vi.fn(() => Promise.resolve());
    const { rerender } = render(
      renderQuiz(response(), { onReportLivePosition: report })
    );
    await screen.findByText('First question?');
    expect(report).not.toHaveBeenCalled();

    rerender(
      renderQuiz(
        response({ liveView: { until: Date.now() + 60_000, notify: true } }),
        { onReportLivePosition: report }
      )
    );
    await waitFor(() =>
      expect(report).toHaveBeenCalledWith({
        questionId: 'q1',
        at: expect.any(Number),
        shuffle: false,
      })
    );
    expect(screen.getByText('Your teacher is viewing your quiz')).toBeTruthy();

    report.mockClear();
    rerender(
      renderQuiz(
        response({ liveView: { until: Date.now() - 1, notify: false } }),
        {
          onReportLivePosition: report,
        }
      )
    );
    await screen.findByText('First question?');
    expect(report).not.toHaveBeenCalled();
  });
});

const revisited = (extra: Partial<QuizResponse> = {}) =>
  response({
    answers: [
      {
        questionId: 'q1',
        answer: 'Wrong',
        answeredAt: 5,
        status: 'submitted',
      },
    ],
    ...extra,
  });

const waitPastDebounce = () =>
  new Promise((resolve) => setTimeout(resolve, 700));

describe('ActiveQuiz after going back to a submitted answer', () => {
  it('saves the changed choice without waiting for Next while Live view watches', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(
      renderQuiz(
        revisited({ liveView: { until: Date.now() + 60_000, notify: false } }),
        { onAnswer }
      )
    );
    await screen.findByText('First question?');
    fireEvent.click(screen.getByRole('button', { name: /^Right/ }));

    await waitFor(() =>
      expect(onAnswer).toHaveBeenCalledWith('q1', 'Right', undefined, {
        isDraft: true,
        liveRevisit: true,
      })
    );
  });

  it('writes nothing until Next when nobody is watching', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(revisited(), { onAnswer }));
    await screen.findByText('First question?');
    fireEvent.click(screen.getByRole('button', { name: /^Right/ }));

    await waitPastDebounce();
    document.dispatchEvent(new Event('spartboard:quiz:flush-written'));
    expect(onAnswer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Next/i }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));
    expect(onAnswer).toHaveBeenCalledWith(
      'q1',
      'Right',
      undefined,
      expect.not.objectContaining({ isDraft: true })
    );
  });

  it('falls back to saving on Next once the watch has run out', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(
      renderQuiz(
        revisited({ liveView: { until: Date.now() - 1, notify: false } }),
        { onAnswer }
      )
    );
    await screen.findByText('First question?');
    fireEvent.click(screen.getByRole('button', { name: /^Right/ }));

    await waitPastDebounce();
    document.dispatchEvent(new Event('spartboard:quiz:flush-written'));
    expect(onAnswer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Next/i }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));
    expect(onAnswer.mock.calls[0]).toEqual(
      expect.arrayContaining(['q1', 'Right'])
    );
  });
});
