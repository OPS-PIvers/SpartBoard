import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import type {
  Plc,
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcMember,
} from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (_k: string, o?: Record<string, unknown>) => {
      let template = (o?.defaultValue as string) ?? _k;
      if (o) {
        for (const [key, value] of Object.entries(o)) {
          template = template.replace(
            new RegExp(`{{${key}}}`, 'g'),
            String(value)
          );
        }
      }
      return template;
    },
  }),
}));

let mockAggregatesSlice: {
  data: PlcAssessmentAggregate[];
  loading: boolean;
  error: Error | null;
  enabled: boolean;
};
let mockAssessmentsSlice: {
  data: PlcCommonAssessment[];
  loading: boolean;
  error: Error | null;
  enabled: boolean;
};
let mockMembers: PlcMember[] = [];
vi.mock('@/context/usePlcContext', () => ({
  usePlcAggregatesData: () => mockAggregatesSlice,
  usePlcAssessmentsData: () => mockAssessmentsSlice,
  usePlcMembers: () => mockMembers,
}));

const spaNavigate = vi.fn<(path: string) => void>();
vi.mock('@/utils/plcPath', async (importActual) => {
  const actual = await importActual<typeof import('@/utils/plcPath')>();
  return {
    ...actual,
    spaNavigate: (p: string) => {
      spaNavigate(p);
    },
  };
});

vi.mock('@/components/plc/comments/PlcCommentsThread', () => ({
  PlcCommentsThread: ({ targetId }: { targetId: string }) => (
    <div data-testid="comments-thread" data-target-id={targetId} />
  ),
}));

vi.mock('@/hooks/usePlcVideoActivities', () => ({
  usePlcVideoActivities: () => ({ videoActivities: [] }),
}));

vi.mock('@/hooks/useLearningTargets', () => ({
  usePlcLearningTargets: () => ({
    list: { targets: [], masteryCutoffs: { proficient: 90, approaching: 70 } },
    loading: false,
    save: vi.fn(),
  }),
}));

const addToast = vi.fn();
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-alice' },
    canAccessFeature: () => true,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
vi.mock('@/components/plc/norming/PlcNormingSection', () => ({
  PlcNormingSection: (p: {
    assessmentId: string;
    currentUid?: string;
    labels?: { high?: string };
  }) => (
    <div
      data-testid="norming-section"
      data-assessment-id={p.assessmentId}
      data-uid={p.currentUid}
      data-high={p.labels?.high}
    />
  ),
}));

import { PlcAssessmentDetail } from '@/components/plc/assessments/PlcAssessmentDetail';

const members: PlcMember[] = [
  {
    uid: 'uid-alice',
    email: 'alice@school.edu',
    displayName: 'Alice',
    role: 'lead',
    joinedAt: 1000,
    status: 'active',
  },
  {
    uid: 'uid-bob',
    email: 'bob@school.edu',
    displayName: 'Bob',
    role: 'member',
    joinedAt: 1000,
    status: 'active',
  },
  {
    uid: 'uid-carol',
    email: 'carol@school.edu',
    displayName: 'Carol',
    role: 'member',
    joinedAt: 1000,
    status: 'active',
  },
];

function makePlc(overrides: Partial<Plc> = {}): Plc {
  return {
    id: 'plc-1',
    name: 'English 9',
    leadUid: 'uid-alice',
    members: {},
    memberUids: members.map((m) => m.uid),
    memberEmails: {},
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeAggregate(
  overrides: Partial<PlcAssessmentAggregate> = {}
): PlcAssessmentAggregate {
  return {
    assessmentId: 'a1',
    schemaVersion: 3,
    title: 'Unit 4 CFA',
    kind: 'quiz',
    teacherCount: 2,
    studentCount: 40,
    teamAveragePercent: 72,
    scoredStudentCount: 40,
    sessionCount: 2,
    linkedSessionCount: 2,
    publishedSessionCount: 2,
    perQuestion: [
      {
        questionId: 'q1',
        text: 'Easy question',
        correctPercent: 92,
        points: 1,
        incorrectPercent: 8,
        answered: 40,
        graded: 40,
        correct: 37,
        servedCount: 40,
        choiceDistribution: [
          { label: 'St. Paul', count: 37, isCorrect: true },
          { label: 'Duluth', count: 3, isCorrect: false },
        ],
      },
      {
        questionId: 'q2',
        text: 'Hard question',
        correctPercent: 41,
        points: 1,
        incorrectPercent: 59,
        answered: 40,
        graded: 40,
        correct: 16,
        servedCount: 40,
        choiceDistribution: [],
      },
      {
        questionId: 'q3',
        text: 'Essay question',
        correctPercent: 0,
        points: 5,
        incorrectPercent: null,
        answered: 38,
        graded: 0,
        correct: 0,
        servedCount: 40,
        choiceDistribution: [],
      },
    ],
    perTarget: [
      {
        targetId: 'target-evidence',
        kind: 'plc',
        code: 'LT-1',
        label: 'Use evidence',
        questionIds: ['q2'],
        attempted: 3,
        correctPercent: 67,
        lowSample: true,
      },
    ],
    perStandard: [
      {
        targetId: 'std-history',
        kind: 'standard',
        code: '6.2.1.1',
        label: 'Evaluate historical sources',
        questionIds: ['q1', 'q2'],
        attempted: 80,
        correctPercent: 66,
        lowSample: false,
      },
    ],
    contributorUids: ['uid-alice', 'uid-bob'],
    ranAt: 5_000_000,
    ...overrides,
  };
}

const assessment: PlcCommonAssessment = {
  id: 'a1',
  title: 'Unit 4 CFA',
  kind: 'quiz',
  syncGroupId: 'g1',
  status: 'active',
  createdBy: 'uid-alice',
  createdAt: 1000,
  updatedAt: 2000,
};

function setDefaults() {
  mockMembers = members;
  mockAggregatesSlice = {
    data: [makeAggregate()],
    loading: false,
    error: null,
    enabled: true,
  };
  mockAssessmentsSlice = {
    data: [assessment],
    loading: false,
    error: null,
    enabled: true,
  };
  spaNavigate.mockReset();
}

describe('PlcAssessmentDetail', () => {
  beforeEach(setDefaults);

  it('widens the teacher total for a linked non-member', () => {
    mockAggregatesSlice = {
      ...mockAggregatesSlice,
      data: [
        makeAggregate({
          teacherCount: 3,
          contributorUids: ['uid-alice', 'uid-bob', 'uid-outsider'],
        }),
      ],
    };
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);

    expect(screen.getByText('3 of 4')).toBeInTheDocument();
  });

  it('renders the header stats and the questions in quiz order', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);

    expect(screen.getByText('Unit 4 CFA')).toBeInTheDocument();
    expect(screen.getByTestId('team-average')).toHaveTextContent('72%');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();

    const rows = screen.getAllByTestId('question-row');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Easy question'),
      expect.stringContaining('Hard question'),
      expect.stringContaining('Essay question'),
    ]);
    expect(within(rows[0]).getByText('92% correct')).toBeInTheDocument();
    expect(within(rows[1]).getByText('41% correct')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Not scored')).toBeInTheDocument();
    expect(screen.queryByText(/incorrect/)).toBeNull();
  });

  it('draws the bar as % correct: long green when high, short red when low', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    const [easy, hard] = screen.getAllByTestId('question-row');
    const easyBar = easy.querySelector('[style]') as HTMLElement;
    const hardBar = hard.querySelector('[style]') as HTMLElement;
    expect(easyBar.style.width).toBe('92%');
    expect(easyBar.className).toContain('bg-emerald-500');
    expect(hardBar.style.width).toBe('41%');
    expect(hardBar.className).toContain('bg-brand-red-primary');
  });

  it('re-sorts to most missed first and back, keeping quiz numbers', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    const quizOrder = screen.getByRole('button', { name: 'Assessment order' });
    const mostMissed = screen.getByRole('button', { name: 'Most missed' });
    expect(quizOrder).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(mostMissed);
    expect(mostMissed).toHaveAttribute('aria-pressed', 'true');
    const rows = screen.getAllByTestId('question-row');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('2.Hard question'),
      expect.stringContaining('1.Easy question'),
      expect.stringContaining('3.Essay question'),
    ]);

    fireEvent.click(quizOrder);
    expect(screen.getAllByTestId('question-row')[0].textContent).toContain(
      'Easy question'
    );
  });

  it('charts the pooled score bands next to the team average', () => {
    mockAggregatesSlice.data = [
      makeAggregate({
        scoreDistribution: [
          { min: 90, max: 100, count: 10 },
          { min: 80, max: 89, count: 10 },
          { min: 60, max: 79, count: 12 },
          { min: 0, max: 59, count: 8 },
        ],
      }),
    ];
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    const bands = within(
      screen.getByTestId('score-distribution')
    ).getAllByTestId('score-band');
    expect(bands.map((b) => b.textContent)).toEqual([
      '90–100%10 students · 25%',
      '80–89%10 students · 25%',
      '60–79%12 students · 30%',
      '0–59%8 students · 20%',
    ]);
  });

  it('explains a missing chart until the aggregate is recomputed', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.queryByTestId('score-distribution')).toBeNull();
    expect(screen.getByTestId('results-summary')).toHaveTextContent(
      'Chart updates in a few minutes.'
    );
  });

  it.each([
    [2, 'Results for each question show after 5 students submit.'],
    [0, 'No results yet.'],
  ])('says why %i students show no questions', (students, text) => {
    const base = makeAggregate();
    mockAggregatesSlice = {
      ...mockAggregatesSlice,
      data: [
        makeAggregate({
          perQuestion:
            students > 0
              ? base.perQuestion.map((q) => ({ ...q, servedCount: students }))
              : [],
        }),
      ],
    };
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.queryByTestId('question-row')).toBeNull();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows a rubric question as the average percent of points', () => {
    const base = makeAggregate();
    mockAggregatesSlice = {
      ...mockAggregatesSlice,
      data: [
        makeAggregate({
          perQuestion: [
            {
              ...base.perQuestion[2],
              scoring: 'points',
              correctPercent: 75,
              incorrectPercent: 25,
              graded: 38,
              pointsEarned: 142.5,
              pointsPossible: 190,
            },
          ],
        }),
      ],
    };
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);

    const row = screen.getByTestId('question-row');
    expect(within(row).getByText('75% of points')).toBeInTheDocument();
    expect(within(row).queryByText(/incorrect/)).not.toBeInTheDocument();
    expect(row).toHaveTextContent('38 graded');
  });

  it('toggles the choice distribution for MC questions', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    const easy = screen.getAllByTestId('question-row')[0];
    expect(screen.queryByTestId('choice-distribution')).toBeNull();
    fireEvent.click(within(easy).getByRole('button'));
    const panel = screen.getByTestId('choice-distribution');
    expect(within(panel).getByText('St. Paul')).toBeInTheDocument();
    expect(within(panel).getByText('37 · 93%')).toBeInTheDocument();
    expect(within(panel).getByText('Duluth')).toBeInTheDocument();
  });

  it('shows standards above targets and expands tagged questions', () => {
    const { container } = render(
      <PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />
    );
    const mastery = screen.getByTestId('target-mastery');
    expect(mastery).toHaveTextContent('Standards');
    expect(mastery).toHaveTextContent('Targets');
    expect((mastery.textContent ?? '').indexOf('6.2.1.1')).toBeLessThan(
      (mastery.textContent ?? '').indexOf('LT-1')
    );
    expect(mastery).toHaveTextContent('Low sample');
    fireEvent.click(
      within(mastery).getByRole('button', { name: 'Expand LT-1' })
    );
    expect(within(mastery).getByText('Hard question')).toBeInTheDocument();
    expect(container.textContent).not.toContain('studentDisplayName');
  });

  it('shows "Not scored yet" when no session has published scores', () => {
    mockAggregatesSlice.data = [
      makeAggregate({ publishedSessionCount: 0, scoredStudentCount: 0 }),
    ];
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.getByTestId('team-average')).toHaveTextContent(
      'Not scored yet'
    );
    expect(screen.queryByText('72%')).toBeNull();
  });

  it('never shows a per-teacher breakdown', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.queryByTestId('per-teacher-table')).toBeNull();
    expect(screen.queryByText('Alice')).toBeNull();
    expect(screen.queryByText('By teacher')).toBeNull();
  });

  it('surfaces the alignment warning as a note', () => {
    mockAggregatesSlice.data = [
      makeAggregate({ alignmentWarning: 'Matched by position.' }),
    ];
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.getByRole('note')).toHaveTextContent('Matched by position.');
  });

  it('keys the comments thread to the assessment id', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.getByTestId('comments-thread')).toHaveAttribute(
      'data-target-id',
      'assessment:a1'
    );
  });

  it('renders a not-found state for an unknown id and links back', () => {
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="nope" />);
    expect(screen.getByText('Assessment not found')).toBeInTheDocument();
    fireEvent.click(screen.getByText('All assessments'));
    expect(spaNavigate).toHaveBeenCalledWith('/plc/plc-1/assessments');
  });

  it('never renders student names', () => {
    const { container } = render(
      <PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />
    );
    expect(container.textContent).not.toContain('studentDisplayName');
  });

  it('mounts the norming section with the PLC labels', () => {
    render(
      <PlcAssessmentDetail
        plc={{ ...makePlc(), normingLevelLabels: { high: 'Exemplar' } }}
        assessmentId="a1"
      />
    );
    const section = screen.getByTestId('norming-section');
    expect(section).toHaveAttribute('data-assessment-id', 'a1');
    expect(section).toHaveAttribute('data-uid', 'uid-alice');
    expect(section).toHaveAttribute('data-high', 'Exemplar');
  });

  it('skips the norming section for a video activity', () => {
    mockAssessmentsSlice.data = [{ ...assessment, kind: 'video-activity' }];
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.queryByTestId('norming-section')).toBeNull();
  });

  it('names cards and skips norming for a Flashcards check', () => {
    mockAssessmentsSlice.data = [{ ...assessment, kind: 'flashcard-check' }];
    render(<PlcAssessmentDetail plc={makePlc()} assessmentId="a1" />);
    expect(screen.getByText('Cards')).toBeInTheDocument();
    expect(screen.getByText('Card order')).toBeInTheDocument();
    expect(screen.queryByText('Questions')).toBeNull();
    expect(screen.queryByTestId('norming-section')).toBeNull();
  });
});
