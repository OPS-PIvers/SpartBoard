import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { VideoActivitySession } from '@/types';

const assignVideoActivity = vi.fn();
const announceVideoAssignment = vi.fn();
const subscribeToSession = vi.fn();
const unsubscribeFromSession = vi.fn();
const deactivateAssignment = vi.fn();
const markVideoRunClosed = vi.fn();
const sessionState: { live: VideoActivitySession | null } = { live: null };

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    canAccessFeature: () => true,
    getAssignmentMode: () => 'submissions',
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast: vi.fn(),
    rosters: [],
    updateRoster: vi.fn(),
  }),
}));
vi.mock('@/utils/anonymousJoin', () => ({ canShowJoinCode: () => false }));
vi.mock('@/hooks/useTeacherBellPeriods', () => ({
  useAssignPeriodAccess: () => null,
}));
vi.mock('@/hooks/useVideoActivity', () => ({
  useVideoActivity: () => ({
    activities: [],
    loading: false,
    error: null,
    saveActivity: vi.fn(),
    loadActivityData: vi.fn(),
    deleteActivity: vi.fn(),
    duplicateActivity: vi.fn(),
  }),
}));
vi.mock('@/hooks/useVideoActivityPlcSync', () => ({
  useVideoActivityPlcSync: () => undefined,
}));
vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: () => ({
    assignments: [],
    loading: false,
    setAssignmentClasses: vi.fn(),
    deactivateAssignment,
  }),
}));
vi.mock('@/hooks/useVideoActivitySession', () => ({
  useVideoActivitySessionTeacher: () => ({
    createSession: vi.fn(),
    liveSession: sessionState.live,
    responses: [],
    subscribeToSession,
    unsubscribeFromSession,
  }),
}));
vi.mock('@/hooks/useVideoActivityGradedResponses', () => ({
  useVideoActivityGradedResponses: (_id: unknown, r: unknown) => r,
}));
vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({ folders: [], moveItem: vi.fn() }),
}));
vi.mock('@/hooks/usePlcs', () => ({ usePlcs: () => ({ plcs: [] }) }));
vi.mock('@/components/common/library/useLibraryDuplicate', () => ({
  useLibraryDuplicate: () => ({ duplicate: vi.fn(), isDuplicating: false }),
}));
vi.mock(
  '@/components/widgets/VideoActivityWidget/useVideoActivityDelete',
  () => ({
    useVideoActivityDelete: () => ({
      deleteOne: vi.fn(),
      deleteMany: vi.fn(),
      folderActions: () => undefined,
    }),
  })
);
vi.mock('@/components/widgets/VideoActivityWidget/videoActivityAssign', () => ({
  DEFAULT_VIDEO_PLAYER_SETTINGS: {},
  assignVideoActivity: (...args: unknown[]) =>
    assignVideoActivity(...args) as unknown,
  announceVideoAssignment: (...args: unknown[]) =>
    announceVideoAssignment(...args) as unknown,
}));
vi.mock(
  '@/components/widgets/VideoActivityWidget/videoActivityLifecycle',
  () => ({
    markVideoRunClosed: (...args: unknown[]) =>
      markVideoRunClosed(...args) as unknown,
  })
);
vi.mock(
  '@/components/widgets/VideoActivityWidget/components/VideoActivityManager',
  () => ({
    VideoActivityManager: ({
      onAssign,
    }: {
      onAssign: (...args: unknown[]) => Promise<string>;
    }) => (
      <>
        <button
          type="button"
          onClick={() =>
            void onAssign({ id: 'va-1' }, ['r1'], null, {}, 'teacher', {})
          }
        >
          Assign live
        </button>
        <button
          type="button"
          onClick={() =>
            void onAssign({ id: 'va-1' }, ['r1'], null, {}, 'student', {})
          }
        >
          Assign self-paced
        </button>
      </>
    ),
  })
);
vi.mock(
  '@/components/widgets/VideoActivityWidget/components/VideoActivityLivePlayer',
  () => ({
    VideoActivityLivePlayer: ({
      session,
      onEnd,
    }: {
      session: VideoActivitySession;
      onEnd: () => Promise<void>;
    }) => (
      <div data-testid="live-player">
        {session.id}
        <button type="button" onClick={() => void onEnd()}>
          End run
        </button>
      </div>
    ),
  })
);

const { VideoActivitiesSection } = await import('./VideoActivitiesSection');

describe('VideoActivitiesSection live runs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionState.live = null;
    assignVideoActivity.mockResolvedValue('session-1');
  });

  it('opens the live player after a live Assign', async () => {
    const { rerender } = render(<VideoActivitiesSection />);
    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Assign live' }));
      return Promise.resolve();
    });
    expect(subscribeToSession).toHaveBeenCalledWith('session-1');
    expect(announceVideoAssignment).not.toHaveBeenCalled();
    expect(screen.queryByTestId('live-player')).not.toBeInTheDocument();

    sessionState.live = {
      id: 'session-1',
      sessionMode: 'teacher',
    } as VideoActivitySession;
    rerender(<VideoActivitiesSection />);
    expect(screen.getByTestId('live-player')).toHaveTextContent('session-1');

    await act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'End run' }));
      return Promise.resolve();
    });
    expect(deactivateAssignment).toHaveBeenCalledWith('session-1');
    expect(markVideoRunClosed).toHaveBeenCalledWith('teacher-1', 'session-1');
    expect(unsubscribeFromSession).toHaveBeenCalled();
    expect(screen.queryByTestId('live-player')).not.toBeInTheDocument();
  });

  it('announces a self-paced Assign without opening the player', async () => {
    render(<VideoActivitiesSection />);
    await act(() => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Assign self-paced' })
      );
      return Promise.resolve();
    });
    expect(announceVideoAssignment).toHaveBeenCalled();
    expect(subscribeToSession).not.toHaveBeenCalled();
    expect(screen.queryByTestId('live-player')).not.toBeInTheDocument();
  });
});
