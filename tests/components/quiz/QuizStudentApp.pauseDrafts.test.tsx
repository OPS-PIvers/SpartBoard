import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { QuizData, QuizResponse } from '@/types';
import { ActiveQuiz } from '@/components/quiz/QuizStudentApp';
import { buildStudentViewSession } from '@/utils/quizStudentViewSession';
import {
  __forgetTabDraftsForTests,
  __resetQuizDraftStoreForTests,
} from '@/components/quiz/quizDraftStore';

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

const joined = (
  answer: string | null,
  extra: Partial<QuizResponse> = {}
): QuizResponse => ({
  _responseKey: 'student-1',
  studentUid: 'student-1',
  joinedAt: 1,
  status: 'in-progress',
  answers:
    answer === null
      ? []
      : [{ questionId: 'q1', answer, answeredAt: 5, status: 'draft' }],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
  ...extra,
});

describe('ActiveQuiz keeps typing across a pause', () => {
  beforeEach(() => __resetQuizDraftStoreForTests());

  it('restores and resaves an essay whose last save was refused while paused', async () => {
    const refused = vi.fn(() => Promise.reject(new Error('permission-denied')));
    const first = render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), refused));
    const box = await screen.findByLabelText('Essay');
    fireEvent.change(box, {
      target: { value: '<p>Fun. We went fishing.</p>' },
    });
    // Pause swaps the quiz screen out; its last save is refused.
    first.unmount();
    expect(refused).toHaveBeenCalledWith(
      'q1',
      '<p>Fun. We went fishing.</p>',
      undefined,
      { isDraft: true }
    );

    // Resume brings the screen back with only the older saved copy.
    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), onAnswer));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Fun. We went fishing.</p>'
    );
    await waitFor(() =>
      expect(onAnswer).toHaveBeenCalledWith(
        'q1',
        '<p>Fun. We went fishing.</p>',
        undefined,
        { isDraft: true }
      )
    );
  });

  it("starts a new attempt from the saved copy, not the last attempt's typing", async () => {
    const first = render(
      renderQuiz(ESSAY, joined(null), () => Promise.reject(new Error('x')))
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Old attempt</p>' },
    });
    first.unmount();

    render(renderQuiz(ESSAY, joined(null, { completedAttempts: 1 }), noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue('');
  });

  it('keeps nothing for a response with no key', async () => {
    const first = render(
      renderQuiz(ESSAY, joined(null, { _responseKey: undefined }), () =>
        Promise.reject(new Error('x'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Typed</p>' },
    });
    first.unmount();

    render(renderQuiz(ESSAY, joined(null, { _responseKey: undefined }), noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue('');
  });

  it('restores unsaved typing from the device after a reload', async () => {
    const refused = vi.fn(() => Promise.reject(new Error('offline')));
    const first = render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), refused));
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. A paragraph.</p>' },
    });
    first.unmount();
    __forgetTabDraftsForTests();

    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), onAnswer));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Fun. A paragraph.</p>'
    );
    await waitFor(() =>
      expect(onAnswer).toHaveBeenCalledWith(
        'q1',
        '<p>Fun. A paragraph.</p>',
        undefined,
        { isDraft: true }
      )
    );
  });

  it('never puts the device copy over newer saved text', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Old device.</p>' },
    });
    first.unmount();
    __forgetTabDraftsForTests();

    render(
      renderQuiz(ESSAY, joined('<p>Written on another device.</p>'), noop)
    );
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Written on another device.</p>'
    );
  });

  it('drops the device copy once the attempt is submitted', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. More.</p>' },
    });
    expect(
      Object.keys(localStorage).some((k) =>
        k.startsWith('spartboard:quiz-draft:')
      )
    ).toBe(true);
    first.rerender(
      renderQuiz(
        ESSAY,
        joined('<p>Fun. More.</p>', { status: 'completed' }),
        noop
      )
    );
    expect(
      Object.keys(localStorage).some((k) =>
        k.startsWith('spartboard:quiz-draft:')
      )
    ).toBe(false);
  });
});
