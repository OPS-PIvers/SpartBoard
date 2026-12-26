// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useNotebookSharing } from './useNotebookSharing';

const storage = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'uid-1' } }),
}));
vi.mock('@/hooks/useStorage', () => ({ useStorage: () => storage }));
vi.mock('@/utils/storageObjectPath', () => ({
  storageObjectPath: () => 'users/other/page',
}));

describe('importSharedNotebookCopy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('deletes uploads that finish after another page has failed', async () => {
    (firestore.getDoc as unknown as Mock).mockResolvedValue({
      exists: () => true,
      data: () => ({
        title: 'Shared',
        pageUrls: [
          'https://firebasestorage.googleapis.com/v0/b/x/o/a',
          'https://firebasestorage.googleapis.com/v0/b/x/o/b',
        ],
      }),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        blob: () =>
          Promise.resolve(new Blob(['<svg/>'], { type: 'image/svg+xml' })),
      })
    );
    let finishSlowUpload: (url: string) => void = () => undefined;
    storage.uploadFile.mockImplementation((path: string) =>
      path.endsWith('page0.svg')
        ? Promise.reject(new Error('upload failed'))
        : new Promise<string>((resolve) => {
            finishSlowUpload = resolve;
          })
    );
    storage.deleteFile.mockResolvedValue(undefined);

    const { result } = renderHook(() => useNotebookSharing());
    const outcome = result.current.importSharedNotebookCopy('share-1');
    const rejected = expect(outcome).rejects.toThrow('upload failed');
    await new Promise((resolve) => setTimeout(resolve, 0));
    finishSlowUpload('http://example.com/page1');
    await rejected;

    expect(storage.deleteFile).toHaveBeenCalledWith(
      expect.stringMatching(/page1\.svg$/)
    );
  });
});
