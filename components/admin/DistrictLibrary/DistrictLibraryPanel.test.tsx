import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mocks = vi.hoisted(() => ({
  publish: vi.fn(),
  move: vi.fn(),
  folders: { f1: { name: 'Grade 6', parentId: null, order: 0 } },
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' }, isAdmin: true, adminDoc: null }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({ useAdminBuildings: () => [] }));
vi.mock('@/utils/superAdmin', () => ({ isSiteAdminActor: () => true }));
vi.mock('@/hooks/useDistrictLibraryAdmin', () => ({
  deleteDistrictLibraryItem: vi.fn(),
  publishDistrictPackage: mocks.publish,
  setDistrictLibraryStatus: vi.fn(),
  previewPackageChanges: vi.fn(() => Promise.resolve({})),
  useDistrictLibraryItems: () => ({ items: [], loading: false, error: null }),
}));
vi.mock('@/hooks/useDistrictLibraryFolders', () => ({
  moveDistrictItems: mocks.move,
  useDistrictFolderAudiences: () => [],
  useDistrictFolders: () => mocks.folders,
}));
vi.mock('@/utils/districtLibraryPackageReader', () => ({
  readDistrictPackage: vi.fn(() =>
    Promise.resolve({
      ok: true,
      pkg: {
        warnings: [],
        contents: {
          manifest: {
            title: 'Pack',
            generatedAt: 1,
            entries: [
              { id: 'a', title: 'Quiz A', kind: 'quiz', questionCount: 2 },
            ],
          },
          files: {},
        },
      },
    })
  ),
}));
vi.mock('@/utils/districtLibraryPublish', async (orig) => ({
  ...(await orig<typeof import('@/utils/districtLibraryPublish')>()),
  checkPackageUpload: () => [],
}));
vi.mock('./DistrictLibraryFolderView', () => ({
  DistrictLibraryFolderView: () => null,
}));

import { DistrictLibraryPanel } from './DistrictLibraryPanel';

const chooseFile = async (container: HTMLElement) => {
  const input = container.querySelector('input[type="file"]') as HTMLElement;
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'pack.zip')] },
  });
  await screen.findByText('Quiz A');
};

describe('DistrictLibraryPanel upload into a folder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('files the added items on a retry after a failed move', async () => {
    mocks.publish
      .mockResolvedValueOnce({
        added: ['a'],
        updated: [],
        addedIds: ['a'],
        failed: [],
      })
      .mockResolvedValueOnce({
        added: [],
        updated: ['a'],
        addedIds: [],
        failed: [],
      });
    mocks.move
      .mockRejectedValueOnce(new Error('Move failed'))
      .mockResolvedValueOnce(undefined);
    const { container } = render(<DistrictLibraryPanel />);
    await chooseFile(container);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'f1' } });
    const add = screen.getByRole('button', { name: 'Add to library' });
    fireEvent.click(add);
    await screen.findByText('Move failed');
    fireEvent.click(screen.getByRole('button', { name: 'Add to library' }));
    await waitFor(() => expect(mocks.move).toHaveBeenCalledTimes(2));
    expect(mocks.move.mock.calls[0][0]).toEqual(['a']);
    expect(mocks.move.mock.calls[1][0]).toEqual(['a']);
    expect(mocks.move.mock.calls[1][1]).toBe('f1');
  });
});
