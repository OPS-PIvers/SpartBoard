import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  within,
  cleanup,
} from '@testing-library/react';
import type { QuizConfig, QuizData, QuizResponse, QuizSession } from '@/types';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: [] },
    updateWidget: vi.fn(),
    addWidget: vi.fn(),
    addToast: vi.fn(),
    rosters: [],
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: () => false,
    canAccessQuizMediaResponse: () => false,
    refreshGoogleToken: () => Promise.resolve(null),
    googleAccessToken: null,
    ensureGoogleScope: vi.fn(),
    user: { uid: 'user-1' },
    orgId: null,
    isExternalUser: false,
  }),
}));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    plcs: [],
    clearPlcSharedSheetUrl: vi.fn(),
    setPlcSharedSheetUrl: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    byAssignmentPseudonym: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));

import { withNotChosen } from '@/utils/quizSections';
import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Capitals',
  createdAt: 1,
  updatedAt: 1,
  questions: [
    {
      id: 'q2',
      type: 'MC',
      text: 'Capital of Italy?',
      correctAnswer: 'Rome',
      incorrectAnswers: ['Paris'],
      timeLimit: 30,
      points: 1,
    },
    {
      id: 'q1',
      type: 'MC',
      text: 'Capital of France?',
      correctAnswer: 'Paris',
      incorrectAnswers: ['Rome', 'Oslo'],
      timeLimit: 30,
      points: 1,
    },
  ],
} as unknown as QuizData;

const response = (pin: string, q1: string, q2: string): QuizResponse =>
  ({
    studentUid: `uid-${pin}`,
    _responseKey: `uid-${pin}`,
    pin,
    status: 'completed',
    submittedAt: 200,
    tabSwitchWarnings: 0,
    answers: [
      { questionId: 'q1', answer: q1, answeredAt: 100 },
      { questionId: 'q2', answer: q2, answeredAt: 101 },
    ],
  }) as unknown as QuizResponse;

const responses = [
  response('1111', 'Paris', 'Rome'),
  response('2222', 'Rome', 'Rome'),
  response('3333', 'Rome', 'Rome'),
];

const openQuestions = (plcView = false) => {
  render(
    <QuizResults
      quiz={quiz}
      responses={responses}
      config={{ view: 'results' } as unknown as QuizConfig}
      onBack={vi.fn()}
      plcView={plcView}
    />
  );
  fireEvent.click(screen.getByText('Question results'));
};

const questionToggle = (text: string) =>
  screen.getByRole('button', { name: new RegExp(text) });

describe('QuizResults — question drill-down', () => {
  beforeEach(() => localStorage.clear());

  it('expands and collapses a question row with its distribution and columns', () => {
    openQuestions();
    const toggle = questionToggle('Capital of France');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('drilldown-column-correct')).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Answers')).toBeTruthy();
    expect(
      within(screen.getByTestId('drilldown-column-correct')).getByText(
        'Correct · 1 (33%)'
      )
    ).toBeTruthy();
    expect(screen.getByText('Incorrect · 2 (67%)')).toBeTruthy();
    expect(screen.queryByTestId('drilldown-column-partial')).toBeNull();
    expect(screen.getAllByText('PIN 2222').length).toBeGreaterThan(0);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('drilldown-column-correct')).toBeNull();
  });

  it('opens name chips under an option, several at once', () => {
    openQuestions();
    fireEvent.click(questionToggle('Capital of France'));
    const rome = screen.getByRole('button', { name: /Rome/ });
    const paris = screen.getByRole('button', { name: /Paris/ });
    fireEvent.click(rome);
    fireEvent.click(paris);
    expect(rome.getAttribute('aria-expanded')).toBe('true');
    expect(paris.getAttribute('aria-expanded')).toBe('true');
    const romeGroup = screen.getByRole('group', { name: 'Answered Rome' });
    expect(within(romeGroup).getByText('PIN 2222')).toBeTruthy();
    expect(within(romeGroup).getByText('PIN 3333')).toBeTruthy();
    expect(
      within(screen.getByRole('group', { name: 'Answered Paris' })).getByText(
        'PIN 1111'
      )
    ).toBeTruthy();
  });

  it('flags a common wrong answer and sorts by most missed', () => {
    openQuestions();
    expect(screen.getByText('Common wrong answer: Rome')).toBeTruthy();

    const order = () =>
      screen
        .getAllByRole('button', { name: /Capital of/ })
        .map((b) => b.textContent ?? '');
    expect(order()[0]).toContain('Italy');
    fireEvent.click(screen.getByRole('button', { name: 'Most missed' }));
    expect(order()[0]).toContain('France');
    expect(order()[1]).toContain('Italy');
  });

  it('remembers the question sort on the next visit', () => {
    openQuestions();
    fireEvent.click(screen.getByRole('button', { name: 'Most missed' }));
    cleanup();
    openQuestions();
    expect(
      screen
        .getByRole('button', { name: 'Most missed' })
        .getAttribute('aria-pressed')
    ).toBe('true');
  });

  it('PLC view shows counts only, with no student names', () => {
    openQuestions(true);
    fireEvent.click(questionToggle('Capital of France'));
    expect(screen.getByText('Correct · 1 (33%)')).toBeTruthy();
    expect(screen.queryByText(/PIN \d{4}/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Rome/ })).toBeNull();
    expect(screen.getByText('Common wrong answer: Rome')).toBeTruthy();
  });

  it('opens on the class whose Results was selected, else on All', () => {
    const inClasses = responses.map((r, i) => ({
      ...r,
      classPeriod: i === 0 ? 'Period 1' : 'Period 2',
    }));
    const show = (initialPeriod: string) => {
      render(
        <QuizResults
          quiz={quiz}
          responses={inClasses}
          config={{ view: 'results' } as unknown as QuizConfig}
          onBack={vi.fn()}
          initialPeriod={initialPeriod}
        />
      );
      const on = screen
        .getAllByRole('button', { pressed: true })
        .map((b) => b.textContent);
      cleanup();
      return on.join(' ');
    };
    expect(show('Period 2')).toContain('Period 2');
    expect(show('Period 9')).toContain('All');
  });
});

describe('QuizResults — a written question that is not scored', () => {
  beforeEach(() => localStorage.clear());

  const sections = [
    { id: 'a', title: 'Quiz', questionIds: ['q2'] },
    { id: 'b', title: 'Reflection', questionIds: ['hard'], notScored: true },
  ];

  const open = (answers: Record<string, string>) => {
    render(
      <QuizResults
        quiz={{
          ...quiz,
          questions: [
            quiz.questions[0],
            {
              id: 'hard',
              type: 'free-response',
              text: 'What was hard?',
              correctAnswer: '',
              incorrectAnswers: [],
              timeLimit: 0,
            },
          ],
        }}
        responses={withNotChosen(
          Object.entries(answers).map(([pin, text]) => ({
            ...response(pin, 'Paris', 'Rome'),
            answers: text
              ? [{ questionId: 'hard', answer: text, answeredAt: 100 }]
              : [],
          })),
          sections
        )}
        session={{ id: 's1', sections } as unknown as QuizSession}
        config={{ view: 'results' } as unknown as QuizConfig}
        onBack={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText('Question results'));
    fireEvent.click(questionToggle('What was hard'));
  };

  it('lists who answered and who did not', () => {
    open({ '1111': 'The maps', '2222': '' });
    const answered = screen.getByTestId('drilldown-strip-answered');
    expect(within(answered).getByText('Answered · 1')).toBeTruthy();
    expect(within(answered).getByText('PIN 1111')).toBeTruthy();
    expect(
      within(screen.getByTestId('drilldown-strip-noAnswer')).getByText(
        'PIN 2222'
      )
    ).toBeTruthy();
  });
});
