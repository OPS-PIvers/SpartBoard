import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { GuidedLearningResponse, GuidedLearningSet } from '@/types';

const getDocMock = vi.fn();
let mockResponses: GuidedLearningResponse[] = [];
const subscribeToResponses = vi.fn(() => () => undefined);
const viewCountMock = vi.fn((..._args: unknown[]) => ({
  count: 7,
  loading: false,
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: () => getDocMock() as unknown,
}));
vi.mock('@/hooks/useGuidedLearningSession', () => ({
  useGuidedLearningSessionTeacher: () => ({
    responses: mockResponses,
    responsesLoading: false,
    subscribeToResponses,
  }),
  isAnswerCorrect: () => false,
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({ byStudentUid: new Map() }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useSessionViewCount', () => ({
  useSessionViewCount: (...args: unknown[]) => viewCountMock(...args),
}));
let gradebookOn = false;
const progressByUid = new Map([
  ['u1', { furthestStepIdx: 6, completed: false, updatedAt: null }],
]);
vi.mock('@/hooks/useGuidedLearningStudentProgress', () => ({
  useGuidedLearningStudentProgress: (_id: string, enabled: boolean) =>
    enabled ? progressByUid : null,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    orgId: null,
    canAccessFeature: (id: string) => id === 'gradebook' && gradebookOn,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('./results/GuidedLearningEngagement', () => ({
  GuidedLearningEngagement: () => <div>ENGAGEMENT</div>,
}));

import { GuidedLearningResults } from './GuidedLearningResults';

const set = {
  id: 'set1',
  title: 'Log in',
  mode: 'guided',
  imageUrls: ['https://example.com/a.png'],
  steps: [],
} as unknown as GuidedLearningSet;

const session = (data: Record<string, unknown>) =>
  getDocMock.mockResolvedValue({ data: () => data });

const openBucket = async (label: string) =>
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(label) })
  );

beforeEach(() => {
  getDocMock.mockReset();
  subscribeToResponses.mockClear();
  viewCountMock.mockClear();
  mockResponses = [];
});

describe('GuidedLearningResults engagement gating', () => {
  it('leaves Engagement out of sessions without Player v2', async () => {
    session({ classIds: [] });
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('Question results');
    expect(screen.queryByText('ENGAGEMENT')).not.toBeInTheDocument();
  });

  it('adds Engagement to Player v2 submissions sessions', async () => {
    session({ playerV2: true });
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    expect(await screen.findByText('Export to Sheets')).toBeInTheDocument();
    await openBucket('Question results');
    expect(screen.getByText('ENGAGEMENT')).toBeInTheDocument();
  });

  it('keeps the old notice for view-only sessions without Player v2', async () => {
    session({});
    render(
      <GuidedLearningResults
        set={set}
        sessionId="s1"
        onClose={vi.fn()}
        viewOnly
        viewOnlyFallback={<p>NOTICE</p>}
      />
    );
    expect(await screen.findByText('NOTICE')).toBeInTheDocument();
    expect(subscribeToResponses).not.toHaveBeenCalled();
    expect(viewCountMock).toHaveBeenLastCalledWith(
      'guided_learning_sessions',
      's1',
      false
    );
  });

  it('shows views and Engagement for Player v2 view-only sessions', async () => {
    session({ playerV2: true });
    render(
      <GuidedLearningResults
        set={set}
        sessionId="s1"
        onClose={vi.fn()}
        viewOnly
        viewOnlyFallback={<p>NOTICE</p>}
      />
    );
    expect(await screen.findByText('ENGAGEMENT')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.queryByText('NOTICE')).not.toBeInTheDocument();
    expect(screen.queryByText('CSV')).not.toBeInTheDocument();
    expect(screen.queryByText(/No responses yet/)).not.toBeInTheDocument();
  });
});

describe('GuidedLearningResults — who started the run', () => {
  it('names the substitute who launched it', async () => {
    session({
      createdAt: Date.UTC(2026, 8, 23, 14, 0, 0),
      launchedBy: {
        uid: 'sub-1',
        email: 'sub@orono.k12.mn.us',
        shareId: 'share-1',
      },
    });
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );

    expect(await screen.findByTestId('launched-by-sub')).toHaveTextContent(
      /Launched by sub@orono\.k12\.mn\.us/
    );
  });

  it('says nothing on a run the teacher started', async () => {
    session({ classIds: [] });
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );

    expect(
      await screen.findByRole('button', { name: /Done/ })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('launched-by-sub')).not.toBeInTheDocument();
  });
});

describe('GuidedLearningResults — saved but not submitted', () => {
  it('lists a student whose answers are saved without a submit as In progress', async () => {
    session({ classIds: [] });
    const base = {
      sessionId: 's1',
      answers: [],
      startedAt: 1,
      score: null,
    };
    mockResponses = [
      { ...base, studentAnonymousId: 'u1', pin: '11', completedAt: null },
      { ...base, studentAnonymousId: 'u2', pin: '22', completedAt: 5 },
    ];
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('In progress');
    expect(screen.getByText('PIN: 11')).toBeInTheDocument();
    expect(screen.queryByText('PIN: 22')).not.toBeInTheDocument();
    await openBucket('Done');
    expect(screen.getByText('PIN: 22')).toBeInTheDocument();
  });
});

describe('GuidedLearningResults — session switch', () => {
  it('hides responses until the new session loads', async () => {
    session({ classIds: [] });
    mockResponses = [
      {
        sessionId: 's1',
        answers: [],
        startedAt: 1,
        score: null,
        studentAnonymousId: 'u1',
        pin: '11',
        completedAt: null,
      },
    ];
    const { rerender } = render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('In progress');
    expect(screen.getByText('PIN: 11')).toBeInTheDocument();
    getDocMock.mockReturnValue(new Promise(() => undefined));
    rerender(
      <GuidedLearningResults set={set} sessionId="s2" onClose={vi.fn()} />
    );
    expect(screen.queryByText('PIN: 11')).not.toBeInTheDocument();
  });
});

describe('GuidedLearningResults — per-student results', () => {
  const base = { sessionId: 's1', answers: [], startedAt: 1, score: null };

  it('shows the override and a results menu only with the gradebook flag', async () => {
    session({ classIds: [] });
    mockResponses = [
      {
        ...base,
        studentAnonymousId: 'u2',
        pin: '22',
        completedAt: 5,
        resultsOverride: { mode: 'hidden', publishedAt: 1 },
      },
    ];
    gradebookOn = false;
    const { unmount } = render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('Done');
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Results options for PIN: 22' })
    ).not.toBeInTheDocument();
    unmount();

    gradebookOn = true;
    render(
      <GuidedLearningResults set={set} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('Done');
    expect(await screen.findByText('Hidden')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Results options for PIN: 22' })
    ).toBeInTheDocument();
    gradebookOn = false;
  });
});

describe('GuidedLearningResults student progress', () => {
  const base = {
    sessionId: 's1',
    answers: [],
    startedAt: 1,
    score: null,
  } as unknown as GuidedLearningResponse;
  const stepsSet = {
    ...set,
    steps: Array.from({ length: 12 }, (_, i) => ({ id: `st${i}` })),
  } as unknown as GuidedLearningSet;

  beforeEach(() => {
    mockResponses = [
      { ...base, studentAnonymousId: 'u1', pin: '11', completedAt: null },
    ];
  });

  it("shows each student's slide on Player v2 sessions", async () => {
    session({ playerV2: true });
    render(
      <GuidedLearningResults set={stepsSet} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('In progress');
    expect(await screen.findByText('Slide 7 of 12')).toBeInTheDocument();
  });

  it('shows recorded progress on sessions started before Player v2', async () => {
    session({});
    render(
      <GuidedLearningResults set={stepsSet} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('In progress');
    expect(await screen.findByText('Slide 7 of 12')).toBeInTheDocument();
    expect(screen.queryByText('Not tracked')).not.toBeInTheDocument();
  });

  it('says "Not tracked" for a student with no progress on an older session', async () => {
    session({});
    mockResponses = [
      ...mockResponses,
      { ...base, studentAnonymousId: 'u2', pin: '22', completedAt: 1 },
    ];
    render(
      <GuidedLearningResults set={stepsSet} sessionId="s1" onClose={vi.fn()} />
    );
    await openBucket('In progress');
    expect(await screen.findByText('Slide 7 of 12')).toBeInTheDocument();
    await openBucket('Done');
    expect(await screen.findByText('Not tracked')).toBeInTheDocument();
  });
});
