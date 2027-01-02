import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, screen, fireEvent } from '@testing-library/react';

const addToast = vi.fn();
const clearPendingLibraryShare = vi.fn();
const importSharedMiniApp = vi.fn();
const addWidget = vi.fn();

const readFolderLink = vi.fn();
const importFolderLink = vi.fn();
const importSharedQuiz = vi.fn();

const importSharedVideoActivity = vi.fn();
const importSharedFlashcardSet = vi.fn();
const importSharedQuestionBank = vi.fn();

let pendingLibraryShare: {
  kind: 'folder' | 'flashcards' | 'videoActivityCopy' | 'questionBank';
  shareId: string;
} | null = {
  kind: 'folder',
  shareId: 'folder-abc',
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-1' },
    orgId: 'orono',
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

vi.mock('@/utils/libraryItemShare', () => ({
  SHARED_LIBRARY_ITEMS_COLLECTION: 'shared_library_items',
  importSharedVideoActivity: (...args: unknown[]): unknown =>
    importSharedVideoActivity(...args) as unknown,
  importSharedFlashcardSet: (...args: unknown[]): unknown =>
    importSharedFlashcardSet(...args) as unknown,
}));

vi.mock('@/utils/questionBankLink', () => ({
  SHARED_QUESTION_BANKS_COLLECTION: 'shared_quizzes',
  importSharedQuestionBank: (...args: unknown[]): unknown =>
    importSharedQuestionBank(...args) as unknown,
}));

vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({
    importSharedQuiz,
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

vi.mock('@/components/common/library/folderLink', () => ({
  SHARED_FOLDERS_COLLECTION: 'shared_folders',
  readFolderLink: (...args: unknown[]): unknown =>
    readFolderLink(...args) as unknown,
  importFolderLink: (...args: unknown[]): unknown =>
    importFolderLink(...args) as unknown,
}));

import { DeepLinkShareImporter } from '@/components/layout/DeepLinkShareImporter';

const shared = (
  library: 'quiz' | 'miniApp' | 'videoActivity' | 'flashcards'
) => ({
  library,
  title: 'Unit 3',
  folders: [{ id: 'f1', name: 'Unit 3', parentId: null }],
  items: [{ shareId: 's1', folderId: 'f1', title: 'Cells' }],
  originalAuthor: 'attacker-uid',
  sharedAt: 1,
});

describe('DeepLinkShareImporter: folder link', () => {
  beforeEach(() => {
    addToast.mockReset();
    addWidget.mockReset();
    clearPendingLibraryShare.mockReset();
    readFolderLink.mockReset();
    importFolderLink.mockReset();
    importSharedQuiz.mockReset();
    importSharedMiniApp.mockReset();
    importSharedVideoActivity.mockReset();
    importSharedFlashcardSet.mockReset();
    importSharedQuestionBank.mockReset();
    pendingLibraryShare = { kind: 'folder', shareId: 'folder-abc' };
  });

  it('imports a quiz folder only after the teacher confirms', async () => {
    readFolderLink.mockResolvedValue(shared('quiz'));
    importSharedQuiz.mockResolvedValue('new-quiz');
    importFolderLink.mockImplementation(
      async (
        _uid: string,
        _shared: unknown,
        importOne: (id: string) => Promise<string>
      ) => {
        expect(await importOne('s1')).toBe('new-quiz');
        return { added: 1, failed: [] };
      }
    );
    render(<DeepLinkShareImporter />);

    await screen.findByText('Sam Rivera');
    expect(screen.getByText('Import shared folder?')).toBeTruthy();
    expect(readFolderLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        '"Unit 3" was added to your library with 1 item.',
        'success'
      )
    );
    expect(readFolderLink).toHaveBeenCalledWith('folder-abc');
    expect(importSharedQuiz).toHaveBeenCalledWith(
      's1',
      expect.anything(),
      expect.any(Map)
    );
  });

  it('gives the bank and quiz imports one record of saved banks', async () => {
    readFolderLink.mockResolvedValue(shared('quiz'));
    importSharedQuiz.mockResolvedValue('new-quiz');
    importSharedQuestionBank.mockResolvedValue({ id: 'bank-1', title: 'B' });
    importFolderLink.mockImplementation(
      async (
        _uid: string,
        _shared: unknown,
        importOne: (id: string) => Promise<string>,
        importBank: (id: string) => Promise<string>
      ) => {
        expect(await importBank('b1')).toBe('bank-1');
        await importOne('s1');
        return { added: 2, failed: [] };
      }
    );
    render(<DeepLinkShareImporter />);

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() => expect(importSharedQuiz).toHaveBeenCalled());
    const savedBanks: unknown = importSharedQuestionBank.mock.calls[0][2];
    expect(savedBanks).toBeInstanceOf(Map);
    expect(importSharedQuiz.mock.calls[0][2]).toBe(savedBanks);
  });

  it('imports mini apps through the mini app import and names the skipped ones', async () => {
    readFolderLink.mockResolvedValue(shared('miniApp'));
    importSharedMiniApp.mockResolvedValue({ id: 'app-1', title: 'Cells' });
    importFolderLink.mockImplementation(
      async (
        _uid: string,
        _shared: unknown,
        importOne: (id: string) => Promise<string>
      ) => {
        expect(await importOne('s1')).toBe('app-1');
        return { added: 1, failed: ['Atoms'] };
      }
    );
    render(<DeepLinkShareImporter />);

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        '"Unit 3" was added with 1 of 2 items. Could not add Atoms.',
        'warning'
      )
    );
    expect(importSharedMiniApp).toHaveBeenCalledWith('uid-1', 's1');
    expect(addWidget).toHaveBeenCalledWith('miniApp');
  });

  it.each([
    ['videoActivity' as const, importSharedVideoActivity, 'video-activity'],
    ['flashcards' as const, importSharedFlashcardSet, 'flashcards'],
  ])('imports a %s folder', async (library, importer, widget) => {
    readFolderLink.mockResolvedValue(shared(library));
    importer.mockResolvedValue({ id: 'copy-1', title: 'Cells' });
    importFolderLink.mockImplementation(
      async (
        _uid: string,
        _shared: unknown,
        importOne: (id: string) => Promise<string>
      ) => {
        expect(await importOne('s1')).toBe('copy-1');
        return { added: 1, failed: [] };
      }
    );
    render(<DeepLinkShareImporter />);

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() => expect(addWidget).toHaveBeenCalled());
    expect(addWidget.mock.calls[0][0]).toBe(widget);
  });

  it.each([
    [
      'videoActivityCopy' as const,
      importSharedVideoActivity,
      'video activity',
      'video-activity',
    ],
    [
      'flashcards' as const,
      importSharedFlashcardSet,
      'flashcard set',
      'flashcards',
    ],
    [
      'questionBank' as const,
      importSharedQuestionBank,
      'question bank',
      'quiz',
    ],
  ])('imports one %s link', async (kind, importer, noun, widget) => {
    pendingLibraryShare = { kind, shareId: 's1' };
    importer.mockResolvedValue({ id: 'copy-1', title: 'Cells' });
    render(<DeepLinkShareImporter />);

    await screen.findByText(`Import shared ${noun}?`);
    expect(importer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        '"Cells" added to your library',
        'success'
      )
    );
    expect(addWidget.mock.calls[0][0]).toBe(widget);
  });

  it('toasts a failure when the link cannot be read', async () => {
    readFolderLink.mockRejectedValue(new Error('Shared folder not found.'));
    render(<DeepLinkShareImporter />);

    fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Failed to import shared folder: Shared folder not found.',
        'error'
      )
    );
    expect(importFolderLink).not.toHaveBeenCalled();
  });
});
