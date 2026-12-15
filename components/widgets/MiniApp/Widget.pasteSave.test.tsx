import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setDoc } from 'firebase/firestore';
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
  setDoc: vi.fn(() => Promise.resolve()),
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

const pasted: MiniAppItem = {
  id: 'pasted-1',
  title: 'Fraction Wall',
  html: '<html><body>App</body></html>',
  createdAt: 1712000000000,
  order: 0,
};

const widget = (unsaved: boolean): WidgetData =>
  ({
    id: 'widget-1',
    type: 'miniApp',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    config: { activeApp: pasted, activeAppUnsaved: unsaved },
  }) as unknown as WidgetData;

let updateWidget: ReturnType<typeof vi.fn>;
let addToast: ReturnType<typeof vi.fn>;

const clearedUnsaved = () =>
  updateWidget.mock.calls.some(
    ([id, patch]) =>
      id === 'widget-1' &&
      (patch as { config?: { activeAppUnsaved?: boolean } }).config
        ?.activeAppUnsaved === false
  );

function mockHooks({
  flagOn,
  library = [],
  loaded = true,
}: {
  flagOn: boolean;
  library?: MiniAppItem[];
  loaded?: boolean;
}) {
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
    canAccessFeature: (id: string) => flagOn && id === 'mini-app-paste-save',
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

describe('MiniAppWidget pasted app saving', () => {
  beforeEach(() => mockHooks({ flagOn: true }));

  it('saves a pasted app to the library once, at the top', async () => {
    mockHooks({
      flagOn: true,
      library: [{ ...pasted, id: 'old', order: 3 }],
    });
    const { rerender } = render(<MiniAppWidget widget={widget(true)} />);
    rerender(<MiniAppWidget widget={widget(true)} />);

    await waitFor(() => expect(setDoc).toHaveBeenCalledTimes(1));
    expect(vi.mocked(setDoc).mock.calls[0][1]).toMatchObject({
      id: 'pasted-1',
      title: 'Fraction Wall',
      order: -1,
    });
    await waitFor(() => expect(clearedUnsaved()).toBe(true));
    expect(addToast).toHaveBeenCalledWith(
      '"Fraction Wall" added to your library',
      'success'
    );
  });

  it('waits for the library to load before saving', () => {
    mockHooks({ flagOn: true, loaded: false });
    render(<MiniAppWidget widget={widget(true)} />);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('only clears the unsaved mark when the library already has the app', async () => {
    mockHooks({ flagOn: true, library: [pasted] });
    render(<MiniAppWidget widget={widget(true)} />);
    await waitFor(() => expect(clearedUnsaved()).toBe(true));
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('leaves pasted apps unsaved with the flag off', () => {
    mockHooks({ flagOn: false });
    render(<MiniAppWidget widget={widget(true)} />);
    expect(setDoc).not.toHaveBeenCalled();
    expect(screen.queryByText('Library')).toBeNull();
  });

  it('shows Library and Assign inside the widget without selecting it', () => {
    render(<MiniAppWidget widget={widget(false)} />);
    expect(screen.getByText('Library')).toBeTruthy();
    expect(screen.getByText('Assign')).toBeTruthy();
    expect(screen.getByLabelText('More actions')).toBeTruthy();
  });
});
