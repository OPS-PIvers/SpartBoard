import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  PublishedGLReview,
  formatStudentAnswer,
} from '@/components/guidedLearning/GuidedLearningStudentApp';
import type { GuidedLearningSession, GuidedLearningResponse } from '@/types';

function fixture(overrides: {
  visibility: NonNullable<GuidedLearningSession['scoreVisibility']>;
  studentAnswer?: string | string[];
  isCorrect?: boolean | null;
  revealedAnswers?: Record<string, string>;
}): {
  session: GuidedLearningSession;
  myResponse: GuidedLearningResponse;
} {
  const session: GuidedLearningSession = {
    id: 'session-1',
    title: 'Photosynthesis review',
    mode: 'guided',
    imageUrls: [],
    publicSteps: [
      {
        id: 'step-mc',
        xPct: 0,
        yPct: 0,
        imageIndex: 0,
        label: 'Stage 1',
        interactionType: 'question',
        question: {
          type: 'multiple-choice',
          text: 'Which produces oxygen?',
          choices: ['Chlorophyll', 'Mitochondria'],
        },
      },
    ],
    teacherUid: 'teacher-1',
    createdAt: 0,
    scoreVisibility: overrides.visibility,
    revealedAnswers: overrides.revealedAnswers,
  };
  const myResponse: GuidedLearningResponse = {
    sessionId: 'session-1',
    studentAnonymousId: 'student-1',
    startedAt: 1,
    completedAt: 2,
    score: 50,
    answers: [
      {
        stepId: 'step-mc',
        answer: overrides.studentAnswer ?? 'Mitochondria',
        isCorrect: overrides.isCorrect ?? false,
      },
    ],
  };
  return { session, myResponse };
}

describe('PublishedGLReview', () => {
  it("'score-only' shows just the percentage and hides per-step rows", () => {
    const { session, myResponse } = fixture({ visibility: 'score-only' });
    render(
      <PublishedGLReview
        session={session}
        myResponse={myResponse}
        visibility="score-only"
      />
    );
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText(/Mitochondria/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your answer/)).not.toBeInTheDocument();
  });

  it("'score-and-responses' shows the student's answer + correct/incorrect, hides canonical answer", () => {
    const { session, myResponse } = fixture({
      visibility: 'score-and-responses',
      revealedAnswers: { 'step-mc': 'Chlorophyll' },
    });
    render(
      <PublishedGLReview
        session={session}
        myResponse={myResponse}
        visibility="score-and-responses"
      />
    );
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('Mitochondria')).toBeInTheDocument();
    expect(screen.queryByText('Chlorophyll')).not.toBeInTheDocument();
    expect(screen.queryByText(/Correct answer/)).not.toBeInTheDocument();
  });

  it("'score-responses-and-answers' surfaces the canonical correct answer", () => {
    const { session, myResponse } = fixture({
      visibility: 'score-responses-and-answers',
      revealedAnswers: { 'step-mc': 'Chlorophyll' },
    });
    render(
      <PublishedGLReview
        session={session}
        myResponse={myResponse}
        visibility="score-responses-and-answers"
      />
    );
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('Mitochondria')).toBeInTheDocument();
    expect(screen.getByText('Chlorophyll')).toBeInTheDocument();
    expect(screen.getByText(/Correct answer/)).toBeInTheDocument();
  });

  it('does not show the canonical answer for steps the student got right (no need)', () => {
    const { session, myResponse } = fixture({
      visibility: 'score-responses-and-answers',
      studentAnswer: 'Chlorophyll',
      isCorrect: true,
      revealedAnswers: { 'step-mc': 'Chlorophyll' },
    });
    render(
      <PublishedGLReview
        session={session}
        myResponse={myResponse}
        visibility="score-responses-and-answers"
      />
    );
    expect(screen.getByText('Chlorophyll')).toBeInTheDocument();
    expect(screen.queryByText(/Correct answer/)).not.toBeInTheDocument();
  });

  it('keeps the FIRST answer per stepId and does not double-count a duplicate correct answer', () => {
    const session: GuidedLearningSession = {
      id: 'session-1',
      title: 'Photosynthesis review',
      mode: 'guided',
      imageUrls: [],
      publicSteps: [
        {
          id: 'step-mc',
          xPct: 0,
          yPct: 0,
          imageIndex: 0,
          label: 'Stage 1',
          interactionType: 'question',
          question: {
            type: 'multiple-choice',
            text: 'Which produces oxygen?',
            choices: ['Chlorophyll', 'Mitochondria'],
          },
        },
      ],
      teacherUid: 'teacher-1',
      createdAt: 0,
      scoreVisibility: 'score-and-responses',
    };
    const myResponse: GuidedLearningResponse = {
      sessionId: 'session-1',
      studentAnonymousId: 'student-1',
      startedAt: 1,
      completedAt: 2,
      score: 100,
      answers: [
        { stepId: 'step-mc', answer: 'FirstAnswer', isCorrect: true },
        { stepId: 'step-mc', answer: 'SecondAnswer', isCorrect: true },
      ],
    };
    render(
      <PublishedGLReview
        session={session}
        myResponse={myResponse}
        visibility="score-and-responses"
      />
    );
    expect(screen.getByText('1 of 1 correct')).toBeInTheDocument();
    expect(screen.getByText('FirstAnswer')).toBeInTheDocument();
    expect(screen.queryByText('SecondAnswer')).not.toBeInTheDocument();
  });
});

describe('PublishedGLReview answers', () => {
  it('numbers a question by its step and puts each item on its own line', () => {
    const { session, myResponse } = fixture({
      visibility: 'score-and-responses',
      studentAnswer: ['Granum', 'Thylakoid'],
    });
    const intro = { id: 'intro', xPct: 0, yPct: 0, imageIndex: 0 };
    render(
      <PublishedGLReview
        session={{
          ...session,
          publicSteps: [
            intro as GuidedLearningSession['publicSteps'][number],
            ...session.publicSteps,
          ],
        }}
        myResponse={myResponse}
        visibility="score-and-responses"
      />
    );
    expect(screen.getByText('Step 2 · Stage 1')).toBeInTheDocument();
    expect(screen.getByText(/Granum/)).toHaveClass('whitespace-pre-line');
  });
});

describe('formatStudentAnswer', () => {
  it('renders string answers verbatim', () => {
    expect(formatStudentAnswer('My answer')).toBe('My answer');
  });

  it('returns empty string for undefined / empty', () => {
    expect(formatStudentAnswer(undefined)).toBe('');
    expect(formatStudentAnswer([])).toBe('');
  });

  it('splits matching pairs on the FIRST colon (not every colon)', () => {
    expect(formatStudentAnswer(['Ratio: 3:4'])).toBe('Ratio →  3:4');
    expect(formatStudentAnswer(['left:right'])).toBe('left → right');
  });

  it('joins multi-entry answers (sorting, matching) with newlines', () => {
    expect(formatStudentAnswer(['a:1', 'b:2'])).toBe('a → 1\nb → 2');
    expect(formatStudentAnswer(['first', 'second', 'third'])).toBe(
      'first\nsecond\nthird'
    );
  });
});
