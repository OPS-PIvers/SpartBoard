import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizData, QuizResponse } from '@/types';
import {
  ActiveQuiz,
  PublishedScoreReview,
} from '@/components/quiz/QuizStudentApp';
import { QuizPreview } from '@/components/widgets/QuizWidget/components/QuizPreview';
import { buildStudentViewSession } from '@/utils/quizStudentViewSession';

const QUIZ: QuizData = {
  id: 'quiz-1',
  title: 'Beavers',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'a',
      type: 'MC',
      text: 'What is the main idea?',
      timeLimit: 0,
      correctAnswer: 'Beavers work hard',
      incorrectAnswers: ['Leaves fall'],
      partGroup: 'g',
    },
    {
      id: 'b',
      type: 'MA',
      text: 'Which details support it?',
      timeLimit: 0,
      correctAnswer: 'Patches leaks|Works nightly',
      incorrectAnswers: ['Brown water', 'Orange teeth'],
      selectCount: 2,
      partGroup: 'g',
      needsPartA: true,
    },
  ],
};

const SESSION = buildStudentViewSession(
  QUIZ,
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

const play = () =>
  render(
    <ActiveQuiz
      session={SESSION}
      currentQuestion={undefined}
      alreadyAnswered={false}
      myResponse={response()}
      onAnswer={vi.fn(noop)}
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

const toPartB = async () => {
  await screen.findByText('What is the main idea?');
  expect(screen.getByText('Part A')).toBeVisible();
  expect(screen.queryByTestId('part-a-reference')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Leaves fall/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Next/i }));
  await screen.findByText('Which details support it?');
};

describe('parts for students', () => {
  it('shows Part A and the student answer above Part B, with a way back', async () => {
    play();
    await toPartB();
    const reference = screen.getByTestId('part-a-reference');
    expect(reference).toHaveTextContent('What is the main idea?');
    expect(reference).toHaveTextContent('Leaves fall');
    expect(reference).not.toHaveTextContent(/correct/i);
    fireEvent.click(
      within(reference).getByRole('button', { name: 'Back to Part A' })
    );
    expect(screen.queryByTestId('part-a-reference')).toBeNull();
    expect(screen.getByText('What is the main idea?')).toBeVisible();
  });

  it('stops at the number of selections and says so', async () => {
    play();
    await toPartB();
    expect(screen.getByText('Select 2')).toBeVisible();
    const option = (name: string) =>
      screen.getByRole('checkbox', { name: new RegExp(name) });
    fireEvent.click(option('Brown water'));
    fireEvent.click(option('Orange teeth'));
    fireEvent.click(option('Works nightly'));
    expect(option('Works nightly')).not.toBeChecked();
    const notice = screen.getByText(/You already selected 2/);
    expect(notice).toHaveAttribute('role', 'status');
    fireEvent.click(option('Brown water'));
    expect(screen.queryByText(/You already selected 2/)).toBeNull();
    fireEvent.click(option('Works nightly'));
    expect(option('Works nightly')).toBeChecked();
  });

  it('never sends the answer key with the new fields', () => {
    const b = SESSION.publicQuestions.find((q) => q.id === 'b');
    expect(b).toMatchObject({ selectCount: 2, partGroup: 'g' });
    expect(b).not.toHaveProperty('correctAnswer');
  });

  it('shows the same in the teacher preview', () => {
    render(<QuizPreview quiz={QUIZ} />);
    expect(screen.getByText(/Part A/)).toBeVisible();
  });
});

const results = (aRight: boolean, bRight: boolean) =>
  render(
    <PublishedScoreReview
      session={{ ...SESSION, status: 'ended' }}
      myResponse={{
        ...response({ status: 'completed', completedAttempts: 1, score: 0 }),
        _responseKey: 'student-1',
        answers: [
          {
            questionId: 'a',
            answer: 'Leaves fall',
            answeredAt: 1,
            isCorrect: aRight,
          },
          {
            questionId: 'b',
            answer: 'Patches leaks|Works nightly',
            answeredAt: 1,
            isCorrect: bRight,
          },
        ],
      }}
      visibility="score-and-responses"
      pin=""
    />
  );

describe('parts in published results', () => {
  const NOTE = 'Part A must be correct in order to earn credit for Part B.';

  it('explains a Part B that Part A closed', () => {
    results(false, false);
    expect(screen.getByText('Part B')).toBeVisible();
    expect(screen.getAllByText(NOTE)).toHaveLength(1);
  });

  it('stays quiet when Part A was right', () => {
    results(true, false);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

describe('a published quiz with nothing scored', () => {
  it('shows Not scored instead of a percent', () => {
    render(
      <PublishedScoreReview
        session={{
          ...SESSION,
          status: 'ended',
          sections: [
            {
              id: 's',
              title: 'Survey',
              questionIds: ['a', 'b'],
              notScored: true,
            },
          ],
        }}
        myResponse={{
          ...response({
            status: 'completed',
            completedAttempts: 1,
            score: null,
          }),
          _responseKey: 'student-1',
        }}
        visibility="score-only"
        pin=""
      />
    );
    expect(screen.getByText('Not scored')).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
  });
});

describe('a published score that includes points for submitting', () => {
  const show = (status: 'completed' | 'in-progress') =>
    render(
      <PublishedScoreReview
        session={{
          ...SESSION,
          status: 'ended',
          sections: [
            { id: 'r', title: 'Reading', questionIds: ['a'] },
            {
              id: 's',
              title: 'Reflection',
              questionIds: ['b'],
              notScored: true,
              awardPoints: 2,
            },
          ],
        }}
        myResponse={{
          ...response({
            status,
            completedAttempts: 1,
            score: 75,
            scorePoints: { earned: 6, possible: 8, attempt: 1 },
          }),
          _responseKey: 'student-1',
        }}
        visibility="score-only"
        pin=""
      />
    );

  it('says how many points came from submitting', () => {
    show('completed');
    expect(screen.getByText('Includes 2 points for submitting.')).toBeVisible();
  });

  it('says nothing when the points were not given', () => {
    show('in-progress');
    expect(screen.queryByText(/for submitting/)).toBeNull();
  });
});
