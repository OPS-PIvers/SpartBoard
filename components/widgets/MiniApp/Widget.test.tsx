import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MiniAppWidget } from './Widget';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useSavedWidgets } from '@/context/useSavedWidgets';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useFolders } from '@/hooks/useFolders';
import { useMiniAppSync } from './hooks/useMiniAppSync';
import { WidgetData, MiniAppItem } from '@/types';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => true,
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

const activeApp: MiniAppItem = {
  id: 'app-1',
  title: 'Fractions Practice',
  html: '<html><body>Untrusted app content</body></html>',
  createdAt: 1712000000000,
};

const widget: WidgetData = {
  id: 'widget-1',
  type: 'miniApp',
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  z: 1,
  config: { activeApp },
} as unknown as WidgetData;

function mockHooks() {
  vi.clearAllMocks();
  vi.mocked(useDashboard).mockReturnValue({
    updateWidget: vi.fn(),
    addToast: vi.fn(),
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
    library: [],
    globalLibrary: [],
    loaded: true,
  });
}

const appFrame = () => {
  const frame = screen
    .getAllByTitle('Fractions Practice')
    .find((el) => el.tagName === 'IFRAME');
  if (!frame) throw new Error('No app iframe rendered');
  return frame;
};
const assignButton = () => screen.queryByRole('button', { name: /^assign$/i });
const openMore = () => fireEvent.click(screen.getByLabelText('More actions'));

describe('MiniAppWidget — runtime iframe sandbox', () => {
  beforeEach(mockHooks);

  it('never grants allow-same-origin to untrusted srcDoc app content', () => {
    render(<MiniAppWidget widget={widget} />);

    const frame = appFrame();
    const sandbox = frame.getAttribute('sandbox') ?? '';
    const tokens = sandbox.split(/\s+/).filter(Boolean);

    // allow-scripts + allow-same-origin on a srcDoc iframe would leak the parent origin to untrusted app JS.
    expect(tokens).not.toContain('allow-same-origin');
    // Sanity: the app still runs — scripts/forms/popups/modals stay granted.
    expect(tokens).toEqual(
      expect.arrayContaining([
        'allow-scripts',
        'allow-forms',
        'allow-popups',
        'allow-modals',
      ])
    );
  });
});

// `/subs` renders a teacher's board, so a substitute must see the app the
// teacher left open and none of the authoring or launching around it.
describe('MiniAppWidget — inside a sub share', () => {
  beforeEach(mockHooks);

  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          loadKey: noSubShareKey,
          load: () => Promise.resolve(null),
        })}
      >
        <div data-widget-id="widget-1">{children}</div>
      </SubShareContentContext.Provider>
    );
  }

  function selected() {
    vi.mocked(useDashboard).mockReturnValue({
      updateWidget: vi.fn(),
      addToast: vi.fn(),
      rosters: [],
      addWidget: vi.fn(),
      selectedWidgetId: 'widget-1',
      isActiveBoardReadOnly: true,
    } as unknown as ReturnType<typeof useDashboard>);
  }

  it('still runs the app the teacher left open', () => {
    selected();
    render(
      <InShare>
        <MiniAppWidget widget={widget} />
      </InShare>
    );

    expect(appFrame()).toBeInTheDocument();
  });

  it('offers no way back to a library', () => {
    selected();
    render(
      <InShare>
        <MiniAppWidget widget={widget} />
      </InShare>
    );

    expect(screen.queryByTitle('Back to library')).not.toBeInTheDocument();
  });

  it('offers no way to assign the app or read its assignments', () => {
    selected();
    render(
      <InShare>
        <MiniAppWidget widget={widget} />
      </InShare>
    );

    expect(assignButton()).not.toBeInTheDocument();
    expect(screen.queryByLabelText('More actions')).not.toBeInTheDocument();
  });

  it('shows an empty state, not the substitute’s own library', () => {
    selected();
    render(
      <InShare>
        <MiniAppWidget widget={{ ...widget, config: {} }} />
      </InShare>
    );

    expect(screen.getByText('No mini app')).toBeInTheDocument();
    expect(screen.queryByText('Fractions Practice')).not.toBeInTheDocument();
  });

  it('opens no listener against the substitute’s own account', () => {
    selected();
    render(
      <InShare>
        <MiniAppWidget widget={widget} />
      </InShare>
    );

    expect(vi.mocked(useMiniAppSync)).toHaveBeenCalledWith(
      expect.any(Function),
      false
    );
    expect(vi.mocked(useMiniAppAssignments)).toHaveBeenCalledWith(undefined);
  });
});

describe('MiniAppWidget — on the teacher’s own board', () => {
  beforeEach(mockHooks);

  it('still offers the library and the assign flow', () => {
    vi.mocked(useDashboard).mockReturnValue({
      updateWidget: vi.fn(),
      addToast: vi.fn(),
      rosters: [],
      addWidget: vi.fn(),
      selectedWidgetId: 'widget-1',
      isActiveBoardReadOnly: false,
    } as unknown as ReturnType<typeof useDashboard>);
    render(
      <div data-widget-id="widget-1">
        <MiniAppWidget widget={widget} />
      </div>
    );

    expect(screen.getByTitle('Back to library')).toBeInTheDocument();
    expect(assignButton()).toBeInTheDocument();
  });
});

describe('MiniAppWidget — view-only Mini Apps', () => {
  beforeEach(mockHooks);

  const renderViewOnly = (assignments: unknown[]) => {
    vi.mocked(useDashboard).mockReturnValue({
      updateWidget: vi.fn(),
      addToast: vi.fn(),
      rosters: [],
      addWidget: vi.fn(),
      selectedWidgetId: 'widget-1',
      isActiveBoardReadOnly: false,
    } as unknown as ReturnType<typeof useDashboard>);
    vi.mocked(useAuth).mockReturnValue({
      user: { uid: 'teacher-1' },
      getAssignmentMode: () => 'view-only',
      canAccessFeature: () => false,
    } as unknown as ReturnType<typeof useAuth>);
    vi.mocked(useMiniAppAssignments).mockReturnValue({
      ...vi.mocked(useMiniAppAssignments)(undefined),
      assignments,
    } as unknown as ReturnType<typeof useMiniAppAssignments>);
    render(
      <div data-widget-id="widget-1">
        <MiniAppWidget widget={widget} />
      </div>
    );
  };

  it('keeps older submissions assignments reachable but offers no new Assign', () => {
    renderViewOnly([{ id: 's1', appId: activeApp.id, mode: 'submissions' }]);
    expect(assignButton()).toBeNull();
    openMore();
    expect(screen.getByTitle('View assignments')).toBeInTheDocument();
  });

  it('shows neither when the app has only view-only shares', () => {
    renderViewOnly([{ id: 's1', appId: activeApp.id, mode: 'view-only' }]);
    expect(assignButton()).toBeNull();
    openMore();
    expect(screen.queryByTitle('View assignments')).toBeNull();
  });
});

describe('MiniAppWidget — QR Share with Connections', () => {
  beforeEach(mockHooks);

  const setUp = (connections: unknown[], extraWidgets: unknown[] = []) => {
    const dash = {
      updateWidget: vi.fn(),
      addToast: vi.fn(),
      rosters: [],
      addWidget: vi.fn(),
      selectedWidgetId: 'widget-1',
      isActiveBoardReadOnly: false,
      updateDashboard: vi.fn(),
      activeDashboard: {
        id: 'board-1',
        widgets: [widget, ...extraWidgets],
        connections,
      },
    };
    vi.mocked(useDashboard).mockReturnValue(
      dash as unknown as ReturnType<typeof useDashboard>
    );
    vi.mocked(useAuth).mockReturnValue({
      user: { uid: 'teacher-1' },
      getAssignmentMode: () => 'submissions',
      canAccessFeature: () => true,
    } as unknown as ReturnType<typeof useAuth>);
    vi.mocked(useMiniAppSessionTeacher).mockReturnValue({
      ...vi.mocked(useMiniAppSessionTeacher)(),
      createSession: vi.fn().mockResolvedValue('session-9'),
    });
    render(
      <div data-widget-id="widget-1">
        <MiniAppWidget widget={widget} />
      </div>
    );
    return dash;
  };

  it('adds a QR that Follows the app', async () => {
    const dash = setUp([]);
    openMore();
    fireEvent.click(screen.getByTitle('Share with QR code'));
    await waitFor(() => expect(dash.addWidget).toHaveBeenCalled());
    const [type, overrides] = dash.addWidget.mock.lastCall as [
      string,
      { id: string; config: { url: string } },
    ];
    expect(type).toBe('qr');
    expect(overrides.config.url).toContain('/miniapp/session-9');
    expect(dash.updateDashboard).toHaveBeenCalledWith({
      connections: [
        expect.objectContaining({
          kind: 'follow',
          leaderId: 'widget-1',
          followerId: overrides.id,
        }),
      ],
    });
  });

  it('leaves connections alone when the app closes while sharing', async () => {
    let resolveSession: (id: string) => void = () => undefined;
    const dash = setUp([]);
    cleanup();
    vi.mocked(useMiniAppSessionTeacher).mockReturnValue({
      ...vi.mocked(useMiniAppSessionTeacher)(),
      createSession: vi.fn(
        () => new Promise<string>((r) => (resolveSession = r))
      ),
    });
    const { unmount } = render(
      <div data-widget-id="widget-1">
        <MiniAppWidget widget={widget} />
      </div>
    );
    openMore();
    fireEvent.click(screen.getByTitle('Share with QR code'));
    unmount();
    resolveSession('session-9');
    await waitFor(() => expect(dash.addWidget).toHaveBeenCalled());
    expect(dash.updateDashboard).not.toHaveBeenCalled();
  });

  it('gives a connected QR the new link instead of adding another', async () => {
    const qr = { id: 'qr-1', type: 'qr', config: { url: 'old' } };
    const dash = setUp(
      [{ id: 'c1', kind: 'follow', leaderId: 'widget-1', followerId: 'qr-1' }],
      [qr]
    );
    openMore();
    fireEvent.click(screen.getByTitle('Share with QR code'));
    await waitFor(() =>
      expect(dash.updateWidget).toHaveBeenCalledWith('qr-1', {
        config: {
          url: expect.stringContaining('/miniapp/session-9') as unknown,
        },
      })
    );
    expect(dash.addWidget).not.toHaveBeenCalled();
    expect(dash.updateDashboard).not.toHaveBeenCalled();
  });
});
