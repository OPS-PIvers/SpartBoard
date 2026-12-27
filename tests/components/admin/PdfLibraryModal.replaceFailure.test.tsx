import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

describe('PdfLibraryModal replacing a file', () => {
  it('keeps the old file and drops the new one when the save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container } = render(<PdfLibraryModal onClose={vi.fn()} />);
    fireEvent.click(await screen.findByTitle('Edit'));
    const input = (container.ownerDocument.querySelector(
      'input[type="file"]'
    ) ?? null) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })],
      },
    });
    fireEvent.click(screen.getByText('Update PDF'));

    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith('Save failed', 'error')
    );
    expect(mocks.storage.deleteAdminAsset.mock.calls).toEqual([['new-path']]);
  });
});
