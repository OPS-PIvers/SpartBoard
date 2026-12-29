import '@testing-library/jest-dom';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    ensureGoogleScope: vi.fn(),
    user: { uid: 'teacher-1' },
    orgId: null,
    canAccessFeature: () => false,
    isExternalUser: false,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters: [] }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    targetRefKeyByStudentUid: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useLtiSessionNames', () => ({
  useLtiSessionNames: () => new Map(),
}));
const q = (id: string): VideoActivityQuestion => ({
  id,
  timestamp: 10,
  text: `Question ${id}`,
  type: 'MC',
  correctAnswer: 'A',
  incorrectAnswers: ['B'],
  timeLimit: 0,
  points: 1,
});
const QUESTIONS = [q('q1'), q('q2')];
vi.mock('@/hooks/useVideoActivityKeyQuestions', () => ({
  useVideoActivityKeyQuestions: () => ({
    questions: QUESTIONS,
    loading: false,
  }),
}));

import { Results } from './Results';

const session: VideoActivitySession = {
  id: 's1',
  activityId: 'va-1',
  activityTitle: 'Photosynthesis',
  assignmentName: 'Photosynthesis',
  teacherUid: 'teacher-1',
  youtubeUrl: 'https://youtu.be/abc',
  questions: [],
  status: 'ended',
  allowedPins: [],
  createdAt: 1,
};

const response = (
  uid: string,
  answers: string[],
  completedAt: number | null = 3
): VideoActivityResponse => ({
  studentUid: uid,
  name: uid,
  joinedAt: 1,
  answers: answers.map((answer, i) => ({
    questionId: `q${i + 1}`,
    answer,
    answeredAt: 2,
  })),
  completedAt,
  score: null,
});

const RESPONSES = [
  response('Ada', ['A', 'A']),
  response('Bo', ['A', 'B']),
  response('Cy', ['A'], null),
];

const renderResults = (
  responses: VideoActivityResponse[] = RESPONSES,
  onBack = vi.fn()
) =>
  render(<Results session={session} responses={responses} onBack={onBack} />);

describe('Video activity Results — Quiz results layout', () => {
  it('shows the class average and score spread of finished students', () => {
    renderResults();
    expect(screen.getByText('Class average')).toBeVisible();
    expect(screen.getByText('75%')).toBeVisible();
    expect(screen.getByText('2 of 3 students finished')).toBeVisible();
    expect(screen.getAllByText('1 · 50%')).toHaveLength(2);
    expect(screen.getAllByText('0 · 0%')).toHaveLength(2);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('drills into questions and students, and Back steps out one level', () => {
    const onBack = vi.fn();
    renderResults(RESPONSES, onBack);
    fireEvent.click(screen.getByRole('button', { name: /Question results/ }));
    expect(screen.getByText('1. Question q1')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: /Students.*3 students/ })
    );
    expect(screen.getByText('Ada')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('names the right and wrong marks on each student row', () => {
    renderResults();
    fireEvent.click(
      screen.getByRole('button', { name: /Students.*3 students/ })
    );
    expect(screen.getAllByRole('img', { name: 'Correct' })).toHaveLength(4);
    expect(screen.getAllByRole('img', { name: 'Incorrect' })).toHaveLength(1);
  });

  it('offers Export to Sheets in the footer, off with no students', () => {
    renderResults();
    expect(
      screen.getByRole('button', { name: 'Export to Sheets' })
    ).toBeEnabled();
    renderResults([]);
    expect(
      screen.getAllByRole('button', { name: 'Export to Sheets' })[1]
    ).toBeDisabled();
    expect(screen.getAllByText('—')[0]).toBeVisible();
  });

  it('opens on the class picked on the row, and can show every class', () => {
    const onClassChange = vi.fn();
    render(
      <Results
        session={session}
        responses={RESPONSES.map((r, i) => ({
          ...r,
          classPeriod: i === 0 ? 'Period 1' : 'Period 2',
        }))}
        onBack={vi.fn()}
        initialClass="Period 2"
        onClassChange={onClassChange}
      />
    );
    expect(screen.getByText('1 of 2 students finished')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Class'), { target: { value: '' } });
    expect(screen.getByText('2 of 3 students finished')).toBeVisible();
    expect(onClassChange).toHaveBeenCalledWith('');
  });
});
