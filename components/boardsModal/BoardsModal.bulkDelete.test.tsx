import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Collection, Dashboard } from '@/types';
import en from '@/locales/en.json';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const entry = key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          en
        );
      const text = typeof entry === 'string' ? entry : opts?.defaultValue;
      return typeof text === 'string'
        ? text.replace(/{{(\w+)}}/g, (_m, name: string) => String(opts?.[name]))
        : key;
    },
  }),
}));

const collections: Collection[] = [
  {
    id: 'c1',
    name: 'Period 1',
    parentCollectionId: null,
    order: 0,
    createdAt: 1,
  },
];
const dashboards = [
  {
    id: 'b2',
    name: 'Board Two',
    background: '',
    widgets: [],
    createdAt: 1,
    order: 1,
    collectionId: null,
  },
  {
    id: 'b1',
    name: 'Board One',
    background: '',
    widgets: [],
    createdAt: 1,
    order: 0,
    collectionId: null,
  },
] as Dashboard[];

const addToast = vi.fn();
const deleteDashboard = vi.fn();
const deleteCollection = vi.fn();

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    dashboards,
    activeDashboard: null,
    countLinkedBoardRemovals: () => ({ boards: 0, links: 0 }),
    loadDashboard: vi.fn(),
    createNewDashboard: vi.fn(),
    deleteDashboard,
    moveBoardToCollection: vi.fn(),
    pinBoard: vi.fn(),
    unpinBoard: vi.fn(),
    renameDashboard: vi.fn(),
    duplicateDashboard: vi.fn(),
    duplicateCollection: vi.fn(),
    setDefaultDashboard: vi.fn(),
    reorderDashboards: vi.fn(),
    addToast,
    collectionsApi: {
      collections,
      createCollection: vi.fn(),
      deleteCollection,
      renameCollection: vi.fn(),
      setCollectionMetadata: vi.fn(),
      moveCollection: vi.fn(),
      reorderSiblings: vi.fn(),
    },
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ isAdmin: false, canAccessFeature: () => false }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showPrompt: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(true),
  }),
}));
vi.mock('./useSubShares', () => ({
  useSubShares: () => ({
    shares: [],
    busyShareId: null,
    endsAtFor: () => null,
    refresh: vi.fn(),
    copyLink: vi.fn(),
    updateNow: vi.fn(),
    extend: vi.fn(),
    end: vi.fn(),
  }),
}));

import { BoardsModal } from './BoardsModal';

describe('BoardsModal bulk delete', () => {
  beforeEach(() => vi.clearAllMocks());

  const deleteAll = () => {
    render(<BoardsModal onClose={vi.fn()} />);
    while (screen.queryAllByRole('button', { name: 'Select' }).length > 0) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Select' })[0]);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  };

  it('says deleted, not updated, on a partial failure', async () => {
    deleteDashboard
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    deleteAll();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Deleted 2 item(s). 1 failed.',
        'error'
      )
    );
  });

  it('says nothing could be deleted when every delete fails', async () => {
    deleteDashboard.mockRejectedValue(new Error('offline'));
    deleteCollection.mockRejectedValue(new Error('offline'));
    deleteAll();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'No items could be deleted. Try again.',
        'error'
      )
    );
  });
});
