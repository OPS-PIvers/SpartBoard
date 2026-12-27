import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import { PdfLibraryModal } from '@/components/admin/PdfLibraryModal';

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  storage: {
    uploadAdminPdf: vi
      .fn()
      .mockResolvedValue({ url: 'new-url', storagePath: 'new-path' }),
    deleteAdminAsset: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mocks.addToast }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => mocks.storage,
  MAX_PDF_SIZE_BYTES: 50 * 1024 * 1024,
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  doc: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
  setDoc: vi.fn().mockRejectedValue(new Error('permission-denied')),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { id: string; data: () => unknown }[] }) => void
    ) => {
      onNext({
        docs: [
          {
            id: 'p1',
            data: () => ({
              id: 'p1',
              name: 'Handbook',
              storageUrl: 'old-url',
              storagePath: 'old-path',
              size: 1,
              buildings: [],
              order: 0,
              uploadedAt: 1,
            }),
          },
        ],
      });
      return vi.fn();
    }
  ),
}));

const setDocMock = setDoc as unknown as Mock;

const replaceFile = async () => {
  const { container } = render(<PdfLibraryModal onClose={vi.fn()} />);
  fireEvent.click(await screen.findByTitle('Edit'));
  const input =
    container.ownerDocument.querySelector<HTMLInputElement>(
      'input[type="file"]'
    );
  if (!input) throw new Error('no file input');
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] },
  });
  fireEvent.click(screen.getByText('Update PDF'));
};

describe('PdfLibraryModal replacing a file', () => {
  it('keeps the old file and drops the new one when the save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await replaceFile();

    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith('Save failed', 'error')
    );
    expect(mocks.storage.deleteAdminAsset.mock.calls).toEqual([['new-path']]);
  });

  it('deletes the old file only after the save succeeds', async () => {
    mocks.storage.deleteAdminAsset.mockClear();
    setDocMock.mockClear();
    setDocMock.mockResolvedValueOnce(undefined);
    await replaceFile();

    await waitFor(() =>
      expect(mocks.storage.deleteAdminAsset.mock.calls).toEqual([['old-path']])
    );
    expect(setDocMock.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storage.deleteAdminAsset.mock.invocationCallOrder[0]
    );
  });
});
