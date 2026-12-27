import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getDoc } from 'firebase/firestore';
import { MiniAppWidget } from './Widget';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useSavedWidgets } from '@/context/useSavedWidgets';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useFolders } from '@/hooks/useFolders';
import { useMiniAppSync } from './hooks/useMiniAppSync';
import { WidgetData, MiniAppItem } from '@/types';

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => ({})),
  doc: vi.fn((_ref: unknown, ...path: string[]) => ({ path: path.join('/') })),
  getDoc: vi.fn(),
}));
vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => false,
}));
vi.mock('@/context/useDashboard', () => ({ useDashboard: vi.fn() }));
vi.mock('@/hooks/useClaudeReview', () => ({
  useClaudeReview: () => ({
    needsReview: () => false,
    badge: () => null,
    confirmUse: () => Promise.resolve(true),
    markReviewed: () => undefined,
    whenReviewed: (_item: unknown, go: () => void) => go(),
  }),
}));
vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/context/useSavedWidgets', () => ({ useSavedWidgets: vi.fn() }));
vi.mock('@/hooks/useMiniAppSession', () => ({
  useMiniAppSessionTeacher: vi.fn(),
}));
vi.mock('@/hooks/useMiniAppAssignments', () => ({
  useMiniAppAssignments: vi.fn(),
}));
vi.mock('@/hooks/useFolders', () => ({ useFolders: vi.fn() }));
vi.mock('@/hooks/useTeacherBellPeriods', () => ({
  useAssignPeriodAccess: () => undefined,
}));
vi.mock('./hooks/useMiniAppSync', () => ({ useMiniAppSync: vi.fn() }));

const slim: MiniAppItem = {
  id: 'slim-1',
  title: 'Slim App',
  html: '',
  createdAt: 1712000000000,
  order: 0,
};

const widget = (): WidgetData =>
  ({
    id: 'widget-1',
    type: 'miniApp',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    config: { activeApp: slim },
  }) as unknown as WidgetData;

let updateWidget: ReturnType<typeof vi.fn>;
let addToast: ReturnType<typeof vi.fn>;

function mockHooks({
  library = [],
  loaded = true,
}: {
  library?: MiniAppItem[];
  loaded?: boolean;
} = {}) {
  vi.clearAllMocks();
  updateWidget = vi.fn();
  addToast = vi.fn();
  vi.mocked(useDashboard).mockReturnValue({
    updateWidget,
    addToast,
    rosters: [],
    addWidget: vi.fn(),
    selectedWidgetId: null,
    isActiveBoardReadOnly: false,
  } as unknown as ReturnType<typeof useDashboard>);
  vi.mocked(useAuth).mockReturnValue({
    user: { uid: 'teacher-1' },
    getAssignmentMode: () => 'submissions',
    canAccessFeature: () => false,
  } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(useSavedWidgets).mockReturnValue({
    saveSavedWidget: vi.fn(),
  } as unknown as ReturnType<typeof useSavedWidgets>);
  vi.mocked(useMiniAppSessionTeacher).mockReturnValue({
    createSession: vi.fn(),
    sessions: [],
    sessionsLoading: false,
    subscribeToAppSessions: vi.fn(),
    unsubscribeFromAppSessions: vi.fn(),
    renameSession: vi.fn(),
    endSession: vi.fn(),
  });
  vi.mocked(useMiniAppAssignments).mockReturnValue({
    assignments: [],
    loading: false,
    error: null,
    createAssignment: vi.fn(),
    renameAssignment: vi.fn(),
    endAssignment: vi.fn(),
    reactivateAssignment: vi.fn(),
    deleteAssignment: vi.fn(),
  } as unknown as ReturnType<typeof useMiniAppAssignments>);
  vi.mocked(useFolders).mockReturnValue({
    folders: [],
    moveItem: vi.fn(),
  } as unknown as ReturnType<typeof useFolders>);
  vi.mocked(useMiniAppSync).mockReturnValue({
    library,
    globalLibrary: [],
    loaded,
  });
}

describe('MiniAppWidget slim activeApp', () => {
  beforeEach(() => mockHooks());

  it('hides assign and save-as-widget while the library read is pending', () => {
    vi.mocked(getDoc).mockReturnValue(new Promise(() => undefined));
    render(<MiniAppWidget widget={widget()} />);
    expect(screen.getByText('Library')).toBeTruthy();
    expect(screen.queryByText('Assign')).toBeNull();
  });

  it('shows the existing retry state and no actions when the read fails', async () => {
    vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
    render(<MiniAppWidget widget={widget()} />);
    expect(await screen.findByText('Try again')).toBeTruthy();
    expect(screen.queryByText('Assign')).toBeNull();
  });

  it('shows Assign once the library html arrives', async () => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ html: '<p>lib</p>' }),
    } as never);
    render(<MiniAppWidget widget={widget()} />);
    await waitFor(() => expect(screen.getByText('Assign')).toBeTruthy());
  });

  it.each([
    ['teacher-1', 'This app was deleted from your library.'],
    ['teacher-2', "This app can't be shown here."],
  ])(
    'says so and offers no Assign when the library app of %s is gone',
    async (libraryOwnerUid, message) => {
      vi.mocked(getDoc).mockResolvedValue({ exists: () => false } as never);
      const shared = widget();
      render(
        <MiniAppWidget
          widget={{
            ...shared,
            config: { activeApp: { ...slim, libraryOwnerUid } },
          }}
        />
      );
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.queryByText('Assign')).toBeNull();
    }
  );
});
