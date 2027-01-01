import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StickerLibraryModal } from '@/components/admin/StickerLibraryModal';

const showConfirm = vi.fn();

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm, showAlert: vi.fn() }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploadAdminSticker: vi.fn(),
    deleteAdminAsset: vi.fn(),
  }),
}));
vi.mock('@/hooks/useImageUpload', () => ({
  useImageUpload: () => ({ processAndUploadImage: vi.fn() }),
}));
vi.mock('@/components/common/imagePicker/ImagePicker', () => ({
  ImagePicker: () => null,
}));

const renderModal = (hasUnsavedChanges: boolean) => {
  const onClose = vi.fn();
  render(
    <StickerLibraryModal
      stickers={[]}
      onClose={onClose}
      onDiscard={vi.fn()}
      onStickersChange={vi.fn()}
      onSave={vi.fn()}
      isSaving={false}
      hasUnsavedChanges={hasUnsavedChanges}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /close/i }));
  return onClose;
};

describe('StickerLibraryModal close button', () => {
  beforeEach(() => showConfirm.mockReset());

  it('stays open when discarding is cancelled', async () => {
    showConfirm.mockResolvedValue(false);
    const onClose = renderModal(true);

    await waitFor(() => expect(showConfirm).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without asking when nothing changed', () => {
    const onClose = renderModal(false);

    expect(onClose).toHaveBeenCalled();
    expect(showConfirm).not.toHaveBeenCalled();
  });
});
