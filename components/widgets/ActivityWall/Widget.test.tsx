import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getWidgetShareLink } from '@/utils/widgetShareLinks';
import { ActivityWallWidget } from './Widget';
import type { ActivityWallLibraryEntry, WidgetData } from '@/types';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import { subShareContextValue } from '@/tests/helpers/subShareContext';
import { BoardLinkedShareContext } from '@/context/boardLinkedShare';

const {
  mockAddWidget,
  mockAddToast,
  mockUpdateWidget,
  mockSetDoc,
  mockUpdateDoc,
  mockDeleteDoc,
  mockOnSnapshot,
  mockSaveActivity,
  mockDeleteActivity,
  mockGetCountFromServer,
  mockGetDoc,
  mockLibraryEntries,
  mockLinkedShareId,
  mockRecordedHost,
  mockReadOnly,
  mockSaveSharedWall,
  editorProps,
  mockUpdateDashboard,
  mockCanvas,
} = vi.hoisted(() => ({
  mockUpdateDashboard: vi.fn(),
  mockCanvas: {
    current: {
      activeDashboard: {
        widgets: [{ id: 'widget-1' }],
        connections: [] as unknown[],
      },
    },
  },
  mockAddWidget: vi.fn(),
  mockAddToast: vi.fn(),
  mockUpdateWidget: vi.fn(),
  mockSetDoc: vi.fn(),
  mockUpdateDoc: vi.fn(),
  mockDeleteDoc: vi.fn(),
  mockOnSnapshot: vi.fn(),
  mockSaveActivity: vi.fn(),
  mockDeleteActivity: vi.fn(),
  mockGetCountFromServer: vi.fn(),
  mockGetDoc: vi.fn().mockResolvedValue({ data: () => undefined }),
  mockLibraryEntries: { current: [] as ActivityWallLibraryEntry[] },
  mockLinkedShareId: { current: null as string | null },
  mockRecordedHost: { current: null as string | null },
  mockReadOnly: { current: false },
  mockSaveSharedWall: vi.fn(),
  editorProps: { current: null as Record<string, unknown> | null },
}));

const routerProps: { current: Record<string, unknown> | null } = {
  current: null,
};
const lastRouterProps = () => routerProps.current;
let snapshotDocs: Record<string, unknown>[] = [];
let sessionDocData: Record<string, Record<string, unknown>> = {};

vi.mock('@/context/dashboardCanvasStore', async () => ({
  DashboardActionsContext: (await import('react')).createContext(null),
  useDashboardActions: () => ({
    addWidget: mockAddWidget,
    addToast: mockAddToast,
    updateWidget: mockUpdateWidget,
    updateDashboard: mockUpdateDashboard,
  }),
  useDashboardCanvasSelector: (sel: (s: unknown) => unknown) =>
    sel(mockCanvas.current),
  useDashboardCanvasStateGetter: () => () => mockCanvas.current,
  useIsActiveBoardReadOnly: () => mockReadOnly.current,
  useActiveBoardLinkedShareId: () => mockLinkedShareId.current,
  useActiveBoardLinkedShareHostUid: () => mockRecordedHost.current,
  useGlobalStyle: () => ({ fontFamily: 'sans' }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast: mockAddToast,
    updateWidget: mockUpdateWidget,
  }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1', email: 't@example.com' },
    featurePermissions: [],
    selectedBuildings: [],
    canAccessFeature: () => true,
  }),
}));

vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    setFolderColor: vi.fn(),
    reorderSiblings: vi.fn(),
    moveItem: vi.fn(),
  }),
}));

vi.mock('@/hooks/useActivityWallLibrary', () => ({
  useActivityWallLibrary: () => ({
    activities: mockLibraryEntries.current,
    loading: false,
    error: null,
    saveActivity: mockSaveActivity,
    deleteActivity: mockDeleteActivity,
    clearActivityPosts: vi.fn(),
    reorderActivities: vi.fn(),
  }),
}));

vi.mock('./editor/WallEditorModal', () => ({
  WallEditorModal: (props: Record<string, unknown>) => {
    editorProps.current = props;
    return <div data-testid="wall-editor" />;
  },
}));

vi.mock('@/components/activityWall/render', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/components/activityWall/render')
  >()),
  LayoutRouter: (props: Record<string, unknown>) => {
    routerProps.current = props;
    return <div data-testid="layout-router" />;
  },
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: vi.fn().mockResolvedValue(true),
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@/utils/googleOAuthRefresh', () => ({
  requestAndExchangeAuthCode: vi.fn().mockResolvedValue({ kind: 'cancelled' }),
}));

import type { SharedWallEditRequest } from './sharedWallEdit';

vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => true,
}));

vi.mock('./sharedWallEdit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sharedWallEdit')>()),
  saveSharedActivityWall: mockSaveSharedWall,
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  storage: {},
  isAuthBypass: false,
}));

vi.mock('firebase/firestore', () => ({
  arrayRemove: vi.fn((...ids: unknown[]) => ({ __arrayRemove: ids })),
  arrayUnion: vi.fn((...ids: unknown[]) => ({ __arrayUnion: ids })),
  collection: vi.fn((...args: unknown[]) => args.join('/')),
  doc: vi.fn((...args: unknown[]) => ({ __path: args.slice(1).join('/') })),
  onSnapshot: mockOnSnapshot,
  setDoc: mockSetDoc,
  updateDoc: mockUpdateDoc,
  deleteDoc: mockDeleteDoc,
  deleteField: vi.fn(() => '__delete__'),
  getDoc: mockGetDoc,
  getDocs: vi.fn().mockResolvedValue({ docs: [] }),
  getCountFromServer: mockGetCountFromServer,
  getDocsFromCache: () => Promise.reject(new Error('Not in the cache.')),
  query: vi.fn((ref: unknown) => ref),
  where: vi.fn(),
  writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn() })),
}));

const makeEntry = (
  overrides: Partial<ActivityWallLibraryEntry> = {}
): ActivityWallLibraryEntry => ({
  id: 'wall-1',
  title: 'Warm Up',
  prompt: 'Share one idea',
  mode: 'text',
  moderationEnabled: true,
  identificationMode: 'anonymous',
  createdAt: 1,
  updatedAt: 2,
  layout: 'wall',
  allowedTypes: { photo: false, link: false, file: false, video: false },
  appearance: { kind: 'gradient', value: 'bg-slate-900' },
  allowGuests: false,
  showNames: false,
  maxPostsPerStudent: 0,
  allowStudentEdit: false,
  allowStudentDelete: false,
  acceptingResponses: true,
  ...overrides,
});

const PICKS_PATH = 'users/teacher-1/board_item_picks/share-1';
const WALL_PICKED = { [PICKS_PATH]: { items: ['activityWall_wall-1'] } };

const baseWidget: WidgetData = {
  id: 'widget-1',
  type: 'activity-wall',
  x: 0,
  y: 0,
  w: 600,
  h: 400,
  z: 1,
  flipped: false,
  config: { activeActivityId: 'wall-1' },
};

beforeEach(() => {
  vi.clearAllMocks();
  snapshotDocs = [];
  sessionDocData = {};
  mockLibraryEntries.current = [makeEntry()];
  mockLinkedShareId.current = null;
  mockRecordedHost.current = null;
  mockReadOnly.current = false;
  editorProps.current = null;
  mockSaveSharedWall.mockResolvedValue(undefined);
  mockGetDoc.mockResolvedValue({ data: () => undefined });
  mockSaveActivity.mockResolvedValue(undefined);
  mockDeleteActivity.mockResolvedValue(undefined);
  mockSetDoc.mockResolvedValue(undefined);
  mockUpdateDoc.mockResolvedValue(undefined);
  mockGetCountFromServer.mockResolvedValue({ data: () => ({ count: 3 }) });
  mockOnSnapshot.mockImplementation(
    (ref: unknown, onNext: (value: unknown) => void) => {
      if (typeof ref === 'string') {
        onNext({
          docs: snapshotDocs.map((entry) => ({
            id: entry.id as string,
            data: () => entry,
          })),
        });
      } else {
        const path = (ref as { __path: string }).__path;
        onNext({
          exists: () => path in sessionDocData,
          data: () => sessionDocData[path],
        });
      }
      return vi.fn();
    }
  );
});

const renderWidget = () => render(<ActivityWallWidget widget={baseWidget} />);

describe('ActivityWallWidget', () => {
  it('mirrors the active wall onto the session doc', async () => {
    renderWidget();
    await waitFor(() => expect(mockSetDoc).toHaveBeenCalled());
    const call = mockSetDoc.mock.calls[0] as [
      { __path: string },
      Record<string, unknown>,
    ];
    const [ref, payload] = call;
    expect(ref.__path).toBe('activity_wall_sessions/teacher-1_wall-1');
    expect(payload).toMatchObject({ layout: 'wall', acceptingResponses: true });
  });

  it('keeps the header buttons clear of the resize corner', async () => {
    renderWidget();
    const open = await screen.findByRole('button', { name: 'Open' });
    const header = open.closest<HTMLElement>('.border-b');
    expect(parseFloat(header?.style.paddingRight ?? '')).toBeGreaterThanOrEqual(
      24
    );
    expect(header?.style.paddingRight).toMatch(/px$/);
  });

  it('toggling Open/Closed writes both the library entry and the session doc', async () => {
    renderWidget();
    mockSetDoc.mockClear();

    await userEvent.click(await screen.findByRole('button', { name: 'Open' }));

    await waitFor(() =>
      expect(mockSaveActivity).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'wall-1', acceptingResponses: false })
      )
    );
    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1',
        }),
        expect.objectContaining({ acceptingResponses: false }),
        { merge: true }
      )
    );
  });

  it('surfaces pending-only posts on the board and approves from the drawer', async () => {
    snapshotDocs = [
      {
        id: 'sub-1',
        content: 'Pending idea',
        submittedAt: 10,
        status: 'pending',
      },
    ];
    renderWidget();

    expect(
      await screen.findByText('1 post waiting for review')
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('button', { name: /moderate posts/i })
    );
    await userEvent.click(
      await screen.findByRole('button', { name: /approve .*pending idea/i })
    );

    await waitFor(() =>
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1/submissions/sub-1',
        }),
        { status: 'approved' }
      )
    );
  });

  it('collapses secondary toolbar actions into a labelled menu when narrow', async () => {
    render(<ActivityWallWidget widget={{ ...baseWidget, w: 300 }} />);

    expect(
      screen.queryByRole('button', { name: /open wall library/i })
    ).toBeNull();

    await userEvent.click(
      await screen.findByRole('button', { name: /more wall actions/i })
    );
    expect(
      await screen.findByRole('menuitem', { name: /open wall library/i })
    ).toBeInTheDocument();
  });

  it.each([
    ['a white window', { backgroundColor: 'bg-white' }, 'text-slate-800'],
    ['a mostly solid window', { transparency: 0.8 }, 'text-slate-800'],
    ['a charcoal window', { backgroundColor: '#1e293b' }, 'text-slate-200'],
    ['a see-through window', { transparency: 0.2 }, 'text-slate-200'],
  ])('keeps No posts yet readable on %s', async (_name, look, color) => {
    snapshotDocs = [];
    render(<ActivityWallWidget widget={{ ...baseWidget, ...look }} />);
    expect(await screen.findByText('No posts yet')).toHaveClass(color);
  });

  it('duplicates a wall from the library with a new id and no posts', async () => {
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: null } }}
      />
    );

    await userEvent.click(
      await screen.findByRole('button', { name: /more actions/i })
    );
    await userEvent.click(
      await screen.findByRole('menuitem', { name: /duplicate/i })
    );

    await waitFor(() => {
      const copy = mockSaveActivity.mock.calls
        .map((call) => call[0] as ActivityWallLibraryEntry)
        .find((entry) => entry.title.includes('(Copy)'));
      expect(copy).toBeDefined();
      expect(copy?.id).not.toBe('wall-1');
    });
  });

  it('prompts to connect Drive when an upload needs consent', async () => {
    snapshotDocs = [
      {
        id: 'sub-2',
        content: 'photo',
        submittedAt: 10,
        status: 'approved',
        type: 'photo',
        archiveStatus: 'failed',
        archiveError: 'needs-consent',
      },
    ];
    renderWidget();

    expect(
      await screen.findByRole('button', { name: /connect google drive/i })
    ).toBeInTheDocument();
  });

  it('toggling Visible/Hidden writes studentsCanSeePosts to the entry and the session doc', async () => {
    renderWidget();
    mockSetDoc.mockClear();

    const pill = await screen.findByRole('button', { name: /hide posts/i });
    expect(pill).toHaveTextContent('Visible');
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(pill);

    await waitFor(() =>
      expect(mockSaveActivity).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'wall-1', studentsCanSeePosts: false })
      )
    );
    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1',
        }),
        expect.objectContaining({ studentsCanSeePosts: false }),
        { merge: true }
      )
    );
  });

  it('seeds engagement flags once from the latest gallery share for a pre-flag wall', async () => {
    sessionDocData['activity_wall_sessions/teacher-1_wall-1'] = {
      latestShareId: 'share-1',
    };
    mockGetDoc.mockResolvedValueOnce({
      data: () => ({
        allowLikes: true,
        allowComments: true,
        allowCommentResponses: false,
      }),
    });
    renderWidget();
    await waitFor(() =>
      expect(mockSaveActivity).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'wall-1',
          allowLikes: true,
          allowComments: true,
          allowCommentResponses: false,
        })
      )
    );
    expect(mockGetDoc).toHaveBeenCalledTimes(1);
  });

  it('never re-seeds a wall that already carries engagement flags', async () => {
    sessionDocData['activity_wall_sessions/teacher-1_wall-1'] = {
      latestShareId: 'share-1',
    };
    mockLibraryEntries.current = [
      makeEntry({
        allowLikes: false,
        allowComments: false,
        allowCommentResponses: false,
      }),
    ];
    renderWidget();
    await waitFor(() => expect(mockSetDoc).toHaveBeenCalled());
    expect(mockGetDoc).not.toHaveBeenCalled();
  });

  it('renders the Hidden pill when the wall hides posts', async () => {
    mockLibraryEntries.current = [makeEntry({ studentsCanSeePosts: false })];
    renderWidget();

    const pill = await screen.findByRole('button', { name: /show posts/i });
    expect(pill).toHaveTextContent('Hidden');
    expect(pill).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens the student view for the active wall in a new tab', async () => {
    mockLibraryEntries.current = [
      makeEntry({ id: 'wall-1' }),
      makeEntry({ id: 'wall-2', title: 'Exit Ticket' }),
    ];
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const { rerender } = render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: 'wall-1' } }}
      />
    );
    expect(screen.queryByRole('button', { name: 'Open gallery' })).toBeNull();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open student view' })
    );
    expect(openSpy).toHaveBeenLastCalledWith(
      expect.stringContaining('teacher-1_wall-1'),
      '_blank',
      'noopener'
    );

    rerender(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: 'wall-2' } }}
      />
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open student view' })
    );
    expect(openSpy).toHaveBeenLastCalledWith(
      expect.stringContaining('teacher-1_wall-2'),
      '_blank',
      'noopener'
    );

    openSpy.mockRestore();
  });

  it('opens the share modal from the Share action', async () => {
    renderWidget();
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(
      await screen.findByRole('tab', { name: 'Student link' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: 'Public gallery' })
    ).toBeInTheDocument();
  });

  it('adds a join QR that Follows the wall and publishes its link', async () => {
    renderWidget();
    await waitFor(() =>
      expect(getWidgetShareLink('widget-1')).toContain('teacher-1_wall-1')
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    const [addQr] = await screen.findAllByRole('button', {
      name: 'Add join QR to board',
    });
    await userEvent.click(addQr);
    const [type, overrides] = mockAddWidget.mock.lastCall as [
      string,
      { id: string; config: { url: string } },
    ];
    expect(type).toBe('qr');
    expect(overrides.config.url).toContain('teacher-1_wall-1');
    expect(mockUpdateDashboard).toHaveBeenCalledWith({
      connections: [
        expect.objectContaining({
          kind: 'follow',
          leaderId: 'widget-1',
          followerId: overrides.id,
        }),
      ],
    });
  });

  it('opens Share with the student link when the clipboard refuses', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderWidget();
    await waitFor(() =>
      expect(getWidgetShareLink('widget-1')).toContain('teacher-1_wall-1')
    );
    expect(screen.queryByLabelText('Student link URL')).toBeNull();
    const [copy] = await screen.findAllByRole('button', {
      name: 'Copy student link',
    });
    await userEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(mockAddToast).toHaveBeenLastCalledWith(
      'Could not copy link. Please copy manually.',
      'error'
    );
    const field = await screen.findByLabelText('Student link URL');
    expect((field as HTMLInputElement).value).toContain('teacher-1_wall-1');
  });

  it('shows the empty library when no wall is active', async () => {
    mockLibraryEntries.current = [];
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: null } }}
      />
    );

    expect(await screen.findByText(/no walls yet/i)).toBeInTheDocument();
  });
});

describe('ActivityWallWidget inside a sub share', () => {
  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          loadKey: noSubShareKey,
          load: () =>
            Promise.resolve({
              entry: makeEntry({ title: 'Exit tickets' }),
              hostUid: 'teacher-1',
            }),
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  }

  const renderShared = (widget: WidgetData = baseWidget) => {
    mockLibraryEntries.current = [];
    return render(<ActivityWallWidget widget={widget} />, {
      wrapper: InShare,
    });
  };

  it('shows the teacher’s bundled wall, not the substitute’s own library', async () => {
    renderShared();

    expect(await screen.findByText('Exit tickets')).toBeInTheDocument();
    expect(screen.queryByText('Choose a wall')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wall-library')).not.toBeInTheDocument();
  });

  it('opens no listener and writes no session mirror', async () => {
    renderShared();
    await screen.findByText('Exit tickets');

    expect(mockOnSnapshot).not.toHaveBeenCalled();
    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(mockSaveActivity).not.toHaveBeenCalled();
  });

  it('offers none of the teacher’s wall controls', async () => {
    renderShared();
    await screen.findByText('Exit tickets');

    for (const name of [
      'Open',
      'Closed',
      'More wall actions',
      'Share',
      'Open wall library',
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(
      screen.queryByRole('button', { name: /Moderate posts/ })
    ).not.toBeInTheDocument();
  });

  it('says so when the wall came along with no posts on it', async () => {
    renderShared();
    await screen.findByText('Exit tickets');

    expect(
      screen.getByText(
        'This wall had no approved posts when your teacher shared it.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByTestId('layout-router')).not.toBeInTheDocument();
  });

  const withPosts = {
    ...baseWidget,
    config: {
      ...baseWidget.config,
      subSharePosts: [
        {
          id: 'p1',
          content: 'Ada was here',
          submittedAt: 7,
          status: 'approved',
          participantLabel: 'Ada',
          type: 'text',
        },
      ],
    },
  } as WidgetData;

  it('draws the posts that came along with the share', async () => {
    routerProps.current = null;
    renderShared(withPosts);
    await screen.findByText('Exit tickets');

    expect(await screen.findByTestId('layout-router')).toBeInTheDocument();
    expect(lastRouterProps()?.submissions).toEqual([
      expect.objectContaining({ id: 'p1', participantLabel: 'Ada' }),
    ]);
  });

  it('hands the wall no way to change a post', async () => {
    routerProps.current = null;
    renderShared(withPosts);
    await screen.findByTestId('layout-router');

    for (const handler of [
      'onApprove',
      'onReject',
      'onDelete',
      'onPin',
      'onMove',
      'onEdit',
      'onAddAt',
    ]) {
      expect(lastRouterProps()?.[handler]).toBeUndefined();
    }
  });

  it('says so when no wall came along with the share', async () => {
    const { findByText } = render(
      <ActivityWallWidget widget={{ ...baseWidget, config: {} }} />,
      { wrapper: InShare }
    );

    expect(await findByText('No wall')).toBeInTheDocument();
    expect(screen.queryByText('Choose a wall')).not.toBeInTheDocument();
  });
});

describe('ActivityWallWidget on a Synced or View-Only board', () => {
  const hostSession = {
    id: 'host-1_wall-1',
    activityId: 'wall-1',
    teacherUid: 'host-1',
    title: 'Host wall',
    prompt: 'Share one idea',
    mode: 'text',
    moderationEnabled: true,
    identificationMode: 'anonymous',
    updatedAt: 5,
    layout: 'wall',
    showNames: false,
    acceptingResponses: true,
  };

  beforeEach(() => {
    mockLinkedShareId.current = 'share-1';
    mockRecordedHost.current = 'host-1';
    mockLibraryEntries.current = [];
    mockGetDoc.mockResolvedValue({
      data: () => ({ originalAuthor: 'host-1' }),
    });
  });

  it("doesn't list the board while its host is unrecorded, whatever the share doc names", async () => {
    mockRecordedHost.current = null;
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    renderWidget();
    await screen.findByText('Warm Up');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
  });

  it("shows the host's wall read-only to a View-Only member", async () => {
    mockReadOnly.current = true;
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    snapshotDocs = [
      {
        id: 'p-1',
        content: 'Approved idea',
        submittedAt: 1,
        status: 'approved',
      },
    ];
    routerProps.current = null;
    renderWidget();

    expect(await screen.findByText('Host wall')).toBeInTheDocument();
    await screen.findByTestId('layout-router');
    expect(lastRouterProps()?.submissions).toHaveLength(1);
    for (const handler of ['onApprove', 'onDelete', 'onMove', 'onAddAt']) {
      expect(lastRouterProps()?.[handler]).toBeUndefined();
    }
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('lets a collaborator moderate the host wall', async () => {
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    snapshotDocs = [
      {
        id: 'p-1',
        content: 'Approved idea',
        submittedAt: 1,
        status: 'approved',
      },
      { id: 'p-2', content: 'Waiting idea', submittedAt: 2, status: 'pending' },
    ];
    routerProps.current = null;
    renderWidget();

    expect(await screen.findByText('Host wall')).toBeInTheDocument();
    await screen.findByTestId('layout-router');
    await waitFor(() => expect(lastRouterProps()?.submissions).toHaveLength(2));
    for (const handler of ['onApprove', 'onDelete', 'onMove', 'onAddAt']) {
      expect(lastRouterProps()?.[handler]).toBeTypeOf('function');
    }
    expect(
      screen.getByRole('button', { name: 'Moderate posts, 1 pending' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    expect(lastRouterProps()?.onToggleTimelineDates).toBeUndefined();

    (lastRouterProps()?.onApprove as (id: string) => void)('p-2');
    await waitFor(() =>
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/host-1_wall-1/submissions/p-2',
        }),
        { status: 'approved' }
      )
    );
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('falls back to approved posts when the rules refuse moderation', async () => {
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    snapshotDocs = [
      {
        id: 'p-1',
        content: 'Approved idea',
        submittedAt: 1,
        status: 'approved',
      },
    ];
    const base = mockOnSnapshot.getMockImplementation() as
      | ((ref: unknown, onNext: unknown, onError: unknown) => () => void)
      | undefined;
    let refused = false;
    mockOnSnapshot.mockImplementation(
      (
        ref: unknown,
        onNext: (v: unknown) => void,
        onError: (e: unknown) => void
      ) => {
        if (
          typeof ref === 'string' &&
          ref.includes('submissions') &&
          !refused
        ) {
          refused = true;
          onError(new Error('permission-denied'));
          return vi.fn();
        }
        return base?.(ref, onNext, onError) ?? vi.fn();
      }
    );
    routerProps.current = null;
    renderWidget();

    expect(await screen.findByText('Host wall')).toBeInTheDocument();
    await waitFor(() => expect(lastRouterProps()?.submissions).toHaveLength(1));
    expect(lastRouterProps()?.onApprove).toBeUndefined();
  });

  it("names the wall's owner for the board's other members", async () => {
    mockLinkedShareId.current = 'share-named';
    mockGetDoc.mockResolvedValue({
      data: () => ({
        originalAuthor: 'host-1',
        originalAuthorName: 'Paul Ivers',
      }),
    });
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-named'],
      },
    };
    renderWidget();

    expect(await screen.findByText('Shared by Paul Ivers')).toBeInTheDocument();
  });

  it('never shows an email as the owner name', async () => {
    mockLinkedShareId.current = 'share-email';
    mockGetDoc.mockResolvedValue({
      data: () => ({
        originalAuthor: 'host-1',
        originalAuthorName: 'paul.ivers@example.com',
      }),
    });
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-email'],
      },
    };
    renderWidget();

    expect(await screen.findByText('Host wall')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(/^Shared by/)).toBeNull();
  });

  it("doesn't label the owner's own wall", async () => {
    mockLibraryEntries.current = [makeEntry()];
    mockGetDoc.mockResolvedValue({
      data: () => ({
        originalAuthor: 'teacher-1',
        originalAuthorName: 'Test Teacher',
      }),
    });
    renderWidget();
    await screen.findByText('Warm Up');
    expect(screen.queryByText(/^Shared by/)).toBeNull();
  });

  it("lets a Synced collaborator edit the host's wall through the server", async () => {
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': {
        ...hostSession,
        classIds: ['class-host'],
      },
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    renderWidget();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Edit wall' })
    );
    expect(screen.getByTestId('wall-editor')).toBeInTheDocument();
    const props = editorProps.current as {
      entry: ActivityWallLibraryEntry;
      save: (entry: ActivityWallLibraryEntry) => Promise<void>;
    };
    expect(props.entry.classIds).toEqual(['class-host']);
    await props.save({
      ...props.entry,
      title: 'Renamed',
      classIds: ['class-host', 'class-mine'],
    });
    const [request] = mockSaveSharedWall.mock.calls[0] as [
      SharedWallEditRequest,
    ];
    expect(request).toMatchObject({
      shareId: 'share-1',
      ownerUid: 'host-1',
      activityId: 'wall-1',
      myClassIds: ['class-mine'],
    });
    expect(request.changes.title).toBe('Renamed');
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('offers no editing to View-Only members', async () => {
    mockReadOnly.current = true;
    sessionDocData = {
      'activity_wall_sessions/host-1_wall-1': hostSession,
      'activity_wall_sessions/host-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    renderWidget();

    expect(await screen.findByText('Host wall')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit wall' })).toBeNull();
  });

  it('keeps the old empty state until the host lists the board', async () => {
    sessionDocData = { 'activity_wall_sessions/host-1_wall-1': hostSession };
    renderWidget();

    expect(await screen.findByText('Choose a wall')).toBeInTheDocument();
    expect(screen.queryByText('Host wall')).toBeNull();
  });

  it('uses the stamped owner over the share host', async () => {
    sessionDocData = {
      'activity_wall_sessions/collab-1_wall-1': {
        ...hostSession,
        id: 'collab-1_wall-1',
        teacherUid: 'collab-1',
        title: 'Collaborator wall',
      },
      'activity_wall_sessions/collab-1_wall-1/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    render(
      <ActivityWallWidget
        widget={{
          ...baseWidget,
          config: {
            activeActivityId: 'wall-1',
            activeActivityOwnerUid: 'collab-1',
          },
        }}
      />
    );

    expect(await screen.findByText('Collaborator wall')).toBeInTheDocument();
  });

  it("lists the board in the owner's private access doc so members can read it", async () => {
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: ['old-share/x'],
      },
    };
    renderWidget();

    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
        }),
        { boardShareIds: ['share-1/host-1', 'old-share/x'] },
        { merge: true }
      )
    );
    await waitFor(() =>
      expect(mockUpdateDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1',
        }),
        { boardAccessAt: expect.any(Number) as number }
      )
    );
    const sessionWrites = mockSetDoc.mock.calls.filter(
      ([ref]) =>
        (ref as { __path: string }).__path ===
        'activity_wall_sessions/teacher-1_wall-1'
    );
    for (const [, payload] of sessionWrites) {
      expect(JSON.stringify(payload)).not.toContain('share-1');
    }
  });

  it("doesn't list the board when the share doc names a different host than recorded", async () => {
    mockRecordedHost.current = 'recorded-host';
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    renderWidget();
    await screen.findByText('Warm Up');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
  });

  it('lists the board pinned to the recorded host when the share doc agrees', async () => {
    mockRecordedHost.current = 'host-1';
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    renderWidget();

    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
        }),
        { boardShareIds: ['share-1/host-1'] },
        { merge: true }
      )
    );
  });

  it('never evicts a live board when the list is full', async () => {
    mockLibraryEntries.current = [makeEntry()];
    mockGetDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ originalAuthor: 'host-1' }),
    });
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: ['a/x', 'b/x', 'c/x'],
      },
    };
    renderWidget();
    await screen.findByText('Warm Up');
    await waitFor(() =>
      expect(mockGetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ __path: 'shared_boards/c' })
      )
    );
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
  });

  it('stamps the owner when a wall is opened on the board', async () => {
    mockLinkedShareId.current = null;
    mockLibraryEntries.current = [makeEntry()];
    render(<ActivityWallWidget widget={{ ...baseWidget, config: {} }} />);

    await userEvent.click(
      (await screen.findAllByRole('button', { name: /open on board/i }))[0]
    );

    await waitFor(() =>
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'widget-1',
        {
          config: {
            activeActivityId: 'wall-1',
            activeActivityOwnerUid: 'teacher-1',
            activeClassWallId: null,
            libraryOverWallId: null,
          },
        },
        { pickItem: true }
      )
    );
  });

  it("never opens the wall to the board when the owner didn't pick it there", async () => {
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      [PICKS_PATH]: { items: ['activityWall_wall-2', 'quiz_wall-1'] },
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    renderWidget();
    await screen.findByText('Warm Up');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('opens the wall once the owner pick arrives', async () => {
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    const pickListener = () =>
      mockOnSnapshot.mock.calls.find(
        ([ref]) => (ref as { __path?: string }).__path === PICKS_PATH
      )?.[1] as ((snap: unknown) => void) | undefined;
    renderWidget();
    await screen.findByText('Warm Up');
    await waitFor(() => expect(pickListener()).toBeDefined());
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
    act(() => {
      pickListener()?.({
        exists: () => true,
        data: () => ({ items: ['activityWall_wall-1'] }),
      });
    });
    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({
          __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
        }),
        { boardShareIds: ['share-1/host-1'] },
        { merge: true }
      )
    );
  });

  it('records a pick for a wall already open to the board before picks existed', async () => {
    mockLibraryEntries.current = [makeEntry({ id: 'wall-legacy' })];
    sessionDocData = {
      'activity_wall_sessions/teacher-1_wall-legacy': { boardAccessAt: 1 },
      'activity_wall_sessions/teacher-1_wall-legacy/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: 'wall-legacy' } }}
      />
    );
    await waitFor(() =>
      expect(mockSetDoc).toHaveBeenCalledWith(
        expect.objectContaining({ __path: PICKS_PATH }),
        { items: { __arrayUnion: ['activityWall_wall-legacy'] } },
        { merge: true }
      )
    );
  });

  it('records no pick for an open wall the owner listed after picks shipped', async () => {
    mockLibraryEntries.current = [makeEntry({ id: 'wall-new' })];
    sessionDocData = {
      'activity_wall_sessions/teacher-1_wall-new': {
        boardAccessAt: Date.UTC(2027, 1, 1),
      },
      'activity_wall_sessions/teacher-1_wall-new/boardAccess/boards': {
        boardShareIds: ['share-1/host-1'],
      },
    };
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: 'wall-new' } }}
      />
    );
    await screen.findByText('Warm Up');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({ __path: PICKS_PATH }),
      expect.anything(),
      expect.anything()
    );
  });

  it("doesn't rewrite the list when the board is already on it", async () => {
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: ['other-board', 'share-1/host-1'],
      },
    };
    renderWidget();
    await screen.findByText('Warm Up');
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('leaves closing the old wall to the board-level cleanup when switching walls', async () => {
    mockLibraryEntries.current = [
      makeEntry(),
      makeEntry({ id: 'wall-2', title: 'Exit Ticket' }),
    ];
    render(
      <ActivityWallWidget
        widget={{
          ...baseWidget,
          config: {
            ...baseWidget.config,
            activeActivityId: 'wall-1',
            libraryOverWallId: 'wall-1',
          },
        }}
      />
    );
    const buttons = await screen.findAllByRole('button', {
      name: /open on board/i,
    });
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(mockUpdateWidget).toHaveBeenLastCalledWith(
        'widget-1',
        {
          config: {
            activeActivityId: 'wall-2',
            activeActivityOwnerUid: 'teacher-1',
            activeClassWallId: null,
            libraryOverWallId: null,
          },
        },
        { pickItem: true }
      )
    );
    expect(mockUpdateDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything()
    );
  });

  it("uses its own board's share, not the active board's, when mounted hidden", async () => {
    mockLibraryEntries.current = [makeEntry()];
    sessionDocData = {
      ...WALL_PICKED,
      'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards': {
        boardShareIds: [],
      },
    };
    render(
      <BoardLinkedShareContext value={null}>
        <ActivityWallWidget widget={baseWidget} />
      </BoardLinkedShareContext>
    );
    await screen.findByText('Warm Up');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      expect.objectContaining({
        __path: 'activity_wall_sessions/teacher-1_wall-1/boardAccess/boards',
      }),
      expect.anything(),
      expect.anything()
    );
  });
});

describe('ActivityWallWidget with the library on the widget', () => {
  it('shows the library on the widget when no wall is open', async () => {
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: null } }}
      />
    );

    expect(await screen.findByText('Warm Up')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'New wall' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Choose a wall')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a wall on the board from the library', async () => {
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: null } }}
      />
    );

    await userEvent.click(
      await screen.findByRole('button', { name: /open on board/i })
    );
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'widget-1',
      {
        config: expect.objectContaining({
          activeActivityId: 'wall-1',
          libraryOverWallId: null,
        }) as object,
      },
      { pickItem: true }
    );
  });

  it('re-picks the wall already on the widget when the teacher opens it again', async () => {
    render(
      <ActivityWallWidget
        widget={{
          ...baseWidget,
          config: { activeActivityId: 'wall-1', libraryOverWallId: 'wall-1' },
        }}
      />
    );

    await userEvent.click(
      await screen.findByRole('button', { name: /open on board/i })
    );
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'widget-1',
      {
        config: expect.objectContaining({
          activeActivityId: 'wall-1',
        }) as object,
      },
      { pickItem: true }
    );
  });

  it('shows the open wall until the teacher goes back to the library', async () => {
    render(<ActivityWallWidget widget={baseWidget} />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open wall library' })
    );
    expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
      config: { libraryOverWallId: 'wall-1' },
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the library when the widget is set to it', async () => {
    render(
      <ActivityWallWidget
        widget={{
          ...baseWidget,
          config: { activeActivityId: 'wall-1', libraryOverWallId: 'wall-1' },
        }}
      />
    );

    expect(
      await screen.findByRole('button', { name: /open on board/i })
    ).toBeInTheDocument();
    expect(screen.getByText('On board')).toBeInTheDocument();
  });

  it('shows a wall opened from somewhere else over the library', async () => {
    mockLibraryEntries.current = [
      makeEntry(),
      makeEntry({ id: 'wall-2', title: 'Exit ticket' }),
    ];
    render(
      <ActivityWallWidget
        widget={{
          ...baseWidget,
          config: { activeActivityId: 'wall-2', libraryOverWallId: 'wall-1' },
        }}
      />
    );

    expect(await screen.findByText('Exit ticket')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'New wall' })
    ).not.toBeInTheDocument();
  });

  it('keeps the library dialog on a View-Only board', async () => {
    mockReadOnly.current = true;
    render(<ActivityWallWidget widget={baseWidget} />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open wall library' })
    );
    expect(mockUpdateWidget).not.toHaveBeenCalledWith('widget-1', {
      config: expect.objectContaining({
        libraryOverWallId: 'wall-1',
      }) as object,
    });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('files a new wall in the open folder', async () => {
    render(
      <ActivityWallWidget
        widget={{ ...baseWidget, config: { activeActivityId: null } }}
      />
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'New wall' })
    );
    expect(await screen.findByTestId('wall-editor')).toBeInTheDocument();
    expect(editorProps.current).toMatchObject({
      entry: null,
      newFolderId: null,
    });
  });
});
