import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { QuizData, QuizResponse } from '@/types';
import { ActiveQuiz } from '@/components/quiz/QuizStudentApp';
import { buildStudentViewSession } from '@/utils/quizStudentViewSession';

vi.mock('@/components/quiz/WrittenResponseEditor', () => ({
  WrittenResponseEditor: (props: {
    value: string;
    onChange: (html: string) => void;
  }) => (
    <textarea
      aria-label="Essay"
      defaultValue={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

const buildSession = (questions: unknown[]) =>
  buildStudentViewSession(
    {
      id: 'quiz-1',
      title: 'Ensayo',
      questions,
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

const ESSAY = buildSession([
  {
    id: 'q1',
    type: 'free-response',
    text: 'Write your essay.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
  },
  {
    id: 'q2',
    type: 'free-response',
    text: 'Second essay.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
  },
]);

const CHOICE = buildSession([
  {
    id: 'q1',
    type: 'MC',
    text: 'First question?',
    timeLimit: 0,
    correctAnswer: 'Right',
    incorrectAnswers: ['Wrong'],
  },
  {
    id: 'q2',
    type: 'MC',
    text: 'Second question?',
    timeLimit: 0,
    correctAnswer: 'Right',
    incorrectAnswers: ['Wrong'],
  },
]);

const MIXED = buildSession([
  {
    id: 'q1',
    type: 'MC',
    text: 'First question?',
    timeLimit: 0,
    correctAnswer: 'Right',
    incorrectAnswers: ['Wrong'],
  },
  {
    id: 'q2',
    type: 'free-response',
    text: 'Write your essay.',
    timeLimit: 0,
    correctAnswer: '',
    incorrectAnswers: [],
  },
]);

const revisited = (
  answer: string,
  extra: Partial<QuizResponse> = {}
): QuizResponse => ({
  studentUid: 'student-1',
  joinedAt: 1,
  status: 'in-progress',
  answers: [{ questionId: 'q1', answer, answeredAt: 5, status: 'submitted' }],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
  ...extra,
});

const noop = () => Promise.resolve();

const renderQuiz = (
  session: ReturnType<typeof buildSession>,
  myResponse: QuizResponse,
  onAnswer: (...args: unknown[]) => Promise<void>
) => (
  <ActiveQuiz
    session={session}
    currentQuestion={undefined}
    alreadyAnswered={false}
    myResponse={myResponse}
    onAnswer={onAnswer}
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
  />
);

describe('ActiveQuiz keeps edits to a submitted answer', () => {
  it('autosaves a changed essay without Next when nobody is watching', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(ESSAY, revisited('<p>Ayer</p>'), onAnswer));
    const box = await screen.findByLabelText('Essay');
    fireEvent.change(box, { target: { value: '<p>Ayer y hoy</p>' } });

    await waitFor(() =>
      expect(onAnswer).toHaveBeenCalledWith(
        'q1',
        '<p>Ayer y hoy</p>',
        undefined,
        {
          isDraft: true,
          liveRevisit: true,
        }
      )
    );
  });

  it('saves a changed essay when the class closes before the debounce', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(ESSAY, revisited(''), onAnswer));
    const box = await screen.findByLabelText('Essay');
    fireEvent.change(box, { target: { value: '<p>Hoy</p>' } });
    document.dispatchEvent(new Event('spartboard:quiz:flush-written'));

    expect(onAnswer).toHaveBeenCalledWith('q1', '<p>Hoy</p>', undefined, {
      isDraft: true,
      liveRevisit: true,
    });
  });

  it('autosaves a changed choice on an attempt the teacher reopened', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(
      renderQuiz(
        CHOICE,
        revisited('Wrong', { unlocked: true, unlockKind: 'reopen' }),
        onAnswer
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

  it('saves the essay edit when the student taps Back to a choice before the debounce', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(
      renderQuiz(
        MIXED,
        revisited('Right', {
          answers: [
            {
              questionId: 'q1',
              answer: 'Right',
              answeredAt: 5,
              status: 'submitted',
            },
            {
              questionId: 'q2',
              answer: '<p>Ayer</p>',
              answeredAt: 6,
              status: 'submitted',
            },
          ],
        }),
        onAnswer
      )
    );
    await screen.findByText('First question?');
    fireEvent.click(screen.getByRole('button', { name: /^Next/i }));
    const box = await screen.findByLabelText('Essay');
    onAnswer.mockClear();
    fireEvent.change(box, { target: { value: '<p>Ayer y hoy</p>' } });
    fireEvent.click(screen.getByRole('button', { name: /previous/i }));

    await screen.findByText('First question?');
    expect(onAnswer).toHaveBeenCalledWith(
      'q2',
      '<p>Ayer y hoy</p>',
      undefined,
      {
        isDraft: true,
        liveRevisit: true,
      }
    );
  });

  it('still waits for Next on a changed choice nobody watches', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(CHOICE, revisited('Wrong'), onAnswer));
    await screen.findByText('First question?');
    fireEvent.click(screen.getByRole('button', { name: /^Right/ }));
    await new Promise((r) => setTimeout(r, 700));
    document.dispatchEvent(new Event('spartboard:quiz:flush-written'));
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
