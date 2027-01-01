import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardActionsContext,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import type { LibraryFolder } from '@/types';
import { useLibraryFolderShare } from './useLibraryFolderShare';

const URL_1 = 'https://example.test/share/folder/share-1';
const copyText = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>());
const publishFolderLink = vi.hoisted(() => vi.fn());
vi.mock('@/utils/copyText', () => ({ copyText }));
vi.mock('./folderLink', () => ({ publishFolderLink }));
vi.mock('@/hooks/usePlcs', () => ({ usePlcs: () => ({ plcs: [] }) }));

const folder: LibraryFolder = {
  id: 'f1',
  name: 'Unit 1',
  parentId: null,
  order: 0,
  createdAt: 0,
};
const addToast = vi.fn();

const Harness: React.FC = () => {
  const { onCopyFolderLink } = useLibraryFolderShare({
    folders: [folder],
    setFolderPlcSync: vi.fn(),
    link: { library: 'flashcards', items: [], shareOne: vi.fn() },
  });
  return <button onClick={() => onCopyFolderLink?.(folder)}>copy</button>;
};

const copyFolder = (skipped: string[] = []) => {
  publishFolderLink.mockResolvedValue({
    url: URL_1,
    shared: 1,
    failed: [],
    skipped,
  });
  render(
    <AuthContext.Provider
      value={{ user: { uid: 'u1' } } as unknown as AuthContextType}
    >
      <DashboardActionsContext.Provider
        value={{ addToast } as unknown as DashboardActions}
      >
        <Harness />
      </DashboardActionsContext.Provider>
    </AuthContext.Provider>
  );
  fireEvent.click(screen.getByText('copy'));
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe('copying a folder link', () => {
  it('confirms the copied link', async () => {
    copyText.mockResolvedValue(true);
    copyFolder();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Link copied. It adds a copy of "Unit 1" to their library.',
        'success'
      )
    );
    expect(copyText).toHaveBeenCalledWith(URL_1);
  });

  it('shows the link and what it leaves out when copying is blocked', async () => {
    copyText.mockResolvedValue(false);
    copyFolder(['Cells bank']);
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(`Share link: ${URL_1}`, 'info')
    );
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'The link leaves out Cells bank.',
        'warning'
      )
    );
  });
});
