// DeepLinkShareImporter: the /share/mini-app/{id} deep-link import path.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, screen, fireEvent } from '@testing-library/react';

const addToast = vi.fn();
const clearPendingLibraryShare = vi.fn();
const importSharedMiniApp = vi.fn();
const addWidget = vi.fn();

let shareFlagOn = true;
let pendingLibraryShare: { kind: 'miniApp'; shareId: string } | null = {
  kind: 'miniApp',
  shareId: 'share-abc',
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1' },
    orgId: 'orono',
    canAccessFeature: (id: string) =>
      id === 'mini-app-share-link' && shareFlagOn,
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { id: 'd1', widgets: [] },
    addWidget,
    updateWidget: vi.fn(),
    bringToFront: vi.fn(),
    addToast,
    setPendingAssignmentSetup: vi.fn(),
    pendingLibraryShare,
    clearPendingLibraryShare,
  }),
}));

vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({ importSharedRubric: vi.fn() }),
}));

vi.mock('@/utils/miniAppShare', () => ({
  SHARED_MINI_APPS_COLLECTION: 'shared_mini_apps',
  importSharedMiniApp: (...args: unknown[]): unknown =>
    importSharedMiniApp(...args) as unknown,
}));

vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({
    importSharedQuiz: vi.fn(),
    saveQuiz: vi.fn(),
    deleteQuiz: vi.fn(),
    attachSyncLinkage: vi.fn(),
  }),
}));

vi.mock('@/hooks/useQuizAssignments', () => ({
  useQuizAssignments: () => ({
    importSharedAssignment: vi.fn(),
    peekSharedAssignment: vi.fn(),
  }),
}));

vi.mock('@/hooks/useVideoActivity', () => ({
  useVideoActivity: () => ({
    saveActivity: vi.fn(),
    attachSyncLinkage: vi.fn(),
  }),
}));

vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: () => ({ importSharedAssignment: vi.fn() }),
}));

vi.mock('@/hooks/useQuestionBanks', () => ({
  useQuestionBanks: () => ({ saveBank: vi.fn() }),
}));

vi.mock('@/utils/shareImportPeek', () => ({
  peekShareHeader: () =>
    Promise.resolve({ title: 'Cells', originalAuthor: 'attacker-uid' }),
  lookupOrgSharer: (orgId: string, uid: string) =>
    Promise.resolve(
      orgId === 'orono' && uid === 'attacker-uid'
        ? { name: 'Sam Rivera', email: 'sam@orono.k12.mn.us' }
        : null
    ),
  describeSharer: (
    _uid: string,
    _me: string,
    _plcs: unknown,
    org: { name: string } | null
  ) => (org ? org.name : 'Someone outside your organization'),
}));

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({ plcs: [], loading: false }),
}));

import { DeepLinkShareImporter } from '@/components/layout/DeepLinkShareImporter';

describe('DeepLinkShareImporter: mini app deep link', () => {
  beforeEach(() => {
    addToast.mockReset();
    addWidget.mockReset();
    clearPendingLibraryShare.mockReset();
    importSharedMiniApp.mockReset();
    pendingLibraryShare = { kind: 'miniApp', shareId: 'share-abc' };
    shareFlagOn = true;
  });

  it('does not offer the import when the share flag is off', async () => {
    shareFlagOn = false;
    render(<DeepLinkShareImporter />);

    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Mini app share links are not available on your account.',
        'info'
      )
    );
    expect(screen.queryByText('Import shared mini app?')).toBeNull();
    expect(importSharedMiniApp).not.toHaveBeenCalled();
    expect(addWidget).not.toHaveBeenCalled();
  });

  it('imports only after the teacher confirms, then opens Mini Apps', async () => {
    importSharedMiniApp.mockResolvedValue({ id: 'a1', title: 'Cells' });
    render(<DeepLinkShareImporter />);

    await screen.findByText('Sam Rivera');
    expect(screen.getByText('Import shared mini app?')).toBeTruthy();
    expect(importSharedMiniApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(importSharedMiniApp).toHaveBeenCalledWith('uid-1', 'share-abc')
    );
    expect(clearPendingLibraryShare).toHaveBeenCalled();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        '"Cells" added to your library',
        'success'
      )
    );
    expect(addWidget).toHaveBeenCalledWith('miniApp');
  });

  it('toasts a failure when the shared app cannot be imported', async () => {
    importSharedMiniApp.mockRejectedValue(
      new Error('Shared mini app not found.')
    );
    render(<DeepLinkShareImporter />);

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Failed to import shared mini app: Shared mini app not found.',
        'error'
      )
    );
    expect(addWidget).not.toHaveBeenCalled();
  });
});
