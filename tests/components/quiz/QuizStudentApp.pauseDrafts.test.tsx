import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { QuizData, QuizResponse } from '@/types';
import { ActiveQuiz } from '@/components/quiz/QuizStudentApp';
import { buildStudentViewSession } from '@/utils/quizStudentViewSession';
import {
  __forgetTabDraftsForTests,
  __resetQuizDraftStoreForTests,
  clearAllQuizDrafts,
  clearQuizDrafts,
  dropOtherStudentsQuizDrafts,
  keepQuizDrafts,
  quizDraftKey,
  restoreQuizDrafts,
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

const keptOnDevice = () =>
  Object.keys(localStorage).some((k) => k.startsWith('spartboard:quiz-draft:'));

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
    await waitFor(() =>
      expect(
        Object.keys(localStorage).some((k) =>
          k.startsWith('spartboard:quiz-draft:')
        )
      ).toBe(false)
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

  it('never puts kept typing over text saved later on another device', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Old device.</p>' },
    });
    first.unmount();
    const newer = joined(null, {
      answers: [
        {
          questionId: 'q1',
          answer: '<p>Written on another device.</p>',
          answeredAt: Date.now() + 60_000,
          status: 'draft',
        },
      ],
    });

    // Same tab after a pause, then again after a reload.
    const again = render(renderQuiz(ESSAY, newer, noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Written on another device.</p>'
    );
    again.unmount();
    __forgetTabDraftsForTests();
    render(renderQuiz(ESSAY, newer, noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Written on another device.</p>'
    );
  });

  it('lets a saved answer with no save time win over kept typing', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Old typing.</p>' },
    });
    first.unmount();
    __forgetTabDraftsForTests();
    const undated = joined(null, {
      answers: [
        { questionId: 'q1', answer: '<p>Saved text.</p>', status: 'draft' },
      ] as unknown as QuizResponse['answers'],
    });

    render(renderQuiz(ESSAY, undated, noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Saved text.</p>'
    );
  });

  it('forgets every kept answer on the device', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Unsent.</p>' },
    });
    first.unmount();
    clearAllQuizDrafts();
    expect(
      Object.keys(localStorage).some((k) =>
        k.startsWith('spartboard:quiz-draft:')
      )
    ).toBe(false);

    render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue('<p>Fun.</p>');
  });

  it('lets a saved answer with a null save time win over kept typing', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Old typing.</p>' },
    });
    first.unmount();
    __forgetTabDraftsForTests();
    const nullDated = joined(null, {
      answers: [
        {
          questionId: 'q1',
          answer: '<p>Saved text.</p>',
          answeredAt: null,
          status: 'draft',
        },
      ] as unknown as QuizResponse['answers'],
    });

    render(renderQuiz(ESSAY, nullDated, noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Saved text.</p>'
    );
  });

  it('keeps nothing more on the page after the device is cleared', async () => {
    const refused = () => Promise.reject(new Error('offline'));
    const view = render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), refused));
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Unsent.</p>' },
    });
    expect(keptOnDevice()).toBe(true);
    clearAllQuizDrafts();
    view.rerender(renderQuiz(ESSAY, joined('<p>Fun. Saved.</p>'), refused));
    fireEvent.change(screen.getByLabelText('Essay'), {
      target: { value: '<p>Fun. Typed after.</p>' },
    });
    expect(keptOnDevice()).toBe(false);
  });

  it("keeps a PIN student's answers through an anonymous sign-in until they sign back in", () => {
    const key = quizDraftKey(ESSAY.id, 'pin-1-1234', 1, 0, 'pin-uid');
    keepQuizDrafts(
      key,
      { q1: '<p>Unsent.</p>' },
      { q1: Date.now() },
      () => undefined
    );
    __forgetTabDraftsForTests();

    dropOtherStudentsQuizDrafts({ uid: 'anon-1', isAnonymous: true });
    dropOtherStudentsQuizDrafts({ uid: 'pin-uid', isAnonymous: false });

    expect(restoreQuizDrafts(key, () => undefined).q1?.value).toBe(
      '<p>Unsent.</p>'
    );
  });

  it("drops another student's answers when a student signs in", () => {
    const key = quizDraftKey(ESSAY.id, 'pin-1-1234', 1, 0, 'pin-uid');
    keepQuizDrafts(
      key,
      { q1: '<p>Unsent.</p>' },
      { q1: Date.now() },
      () => undefined
    );
    __forgetTabDraftsForTests();

    dropOtherStudentsQuizDrafts({ uid: 'next-student', isAnonymous: false });

    expect(keptOnDevice()).toBe(false);
    expect(restoreQuizDrafts(key, () => undefined)).toEqual({});
  });

  it('leaves other keys on the device alone when clearing', () => {
    localStorage.setItem('sb_student_last_activity', '123');
    clearAllQuizDrafts();
    expect(localStorage.getItem('sb_student_last_activity')).toBe('123');
    localStorage.removeItem('sb_student_last_activity');
  });

  it('starts clean after the teacher resets the student', async () => {
    const first = render(
      renderQuiz(ESSAY, joined(null), () => Promise.reject(new Error('x')))
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Before the reset</p>' },
    });
    first.unmount();

    render(renderQuiz(ESSAY, joined(null, { joinedAt: 99 }), noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue('');
  });

  it('forgets the kept typing once the attempt is submitted', async () => {
    const first = render(
      renderQuiz(ESSAY, joined('<p>Fun.</p>'), () =>
        Promise.reject(new Error('offline'))
      )
    );
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. More.</p>' },
    });
    const kept = () =>
      Object.keys(localStorage).some((k) =>
        k.startsWith('spartboard:quiz-draft:')
      );
    expect(kept()).toBe(true);
    first.unmount();
    clearQuizDrafts(ESSAY.id, 'student-1');
    expect(kept()).toBe(false);

    render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue('<p>Fun.</p>');
  });

  it('keeps typing whose save looked done but was refused after the screen closed', async () => {
    let refuse: (err: Error) => void = () => undefined;
    const pending = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          refuse = reject;
        })
    );
    const first = render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), pending));
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Pending.</p>' },
    });
    await waitFor(() => expect(pending).toHaveBeenCalled());
    // The pending write already shows in the snapshot.
    first.rerender(renderQuiz(ESSAY, joined('<p>Fun. Pending.</p>'), pending));
    first.unmount();
    refuse(new Error('permission-denied'));

    const onAnswer = vi.fn(() => Promise.resolve());
    render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), onAnswer));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Fun. Pending.</p>'
    );
  });

  it('lets newer text from another device win over a saved screen copy', async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    const first = render(renderQuiz(ESSAY, joined('<p>Fun.</p>'), onAnswer));
    fireEvent.change(await screen.findByLabelText('Essay'), {
      target: { value: '<p>Fun. Here.</p>' },
    });
    await waitFor(() => expect(onAnswer).toHaveBeenCalled());
    const newer = joined(null, {
      answers: [
        {
          questionId: 'q1',
          answer: '<p>Other device.</p>',
          answeredAt: Date.now() + 60_000,
          status: 'draft',
        },
      ],
    });
    first.rerender(renderQuiz(ESSAY, newer, onAnswer));
    first.unmount();

    render(renderQuiz(ESSAY, newer, noop));
    expect(await screen.findByLabelText('Essay')).toHaveValue(
      '<p>Other device.</p>'
    );
  });
});
