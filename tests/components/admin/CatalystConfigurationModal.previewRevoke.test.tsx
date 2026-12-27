import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CatalystConfigurationModal } from '@/components/admin/CatalystConfigurationModal';

const mocks = vi.hoisted(() => ({
  dashboard: { activeDashboard: null, addToast: vi.fn() },
  storage: { uploadCatalystImage: vi.fn(), uploading: false },
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => mocks.dashboard,
}));
vi.mock('@/hooks/useStorage', () => ({ useStorage: () => mocks.storage }));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  doc: vi.fn(),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: {
        empty: boolean;
        forEach: (cb: (d: unknown) => void) => void;
      }) => void
    ) => {
      onNext({
        empty: false,
        forEach: (cb) =>
          cb({ id: 's1', data: () => ({ title: 'Set One', routines: [] }) }),
      });
      return vi.fn();
    }
  ),
}));
vi.mock('@/components/common/imagePicker/ImagePicker', () => ({
  ImagePicker: ({ upload }: { upload: (file: File) => Promise<string> }) => (
    <button
      type="button"
      onClick={() =>
        void upload(new File(['x'], 'a.png', { type: 'image/png' }))
      }
    >
      pick image
    </button>
  ),
}));

describe('CatalystConfigurationModal image preview', () => {
  it('is revoked when the modal closes', async () => {
    const revoke = vi.fn();
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = revoke;
    const { unmount } = render(
      <CatalystConfigurationModal onClose={vi.fn()} />
    );

    fireEvent.click(await screen.findByText('Set One'));
    fireEvent.click(screen.getByText('pick image'));
    expect(revoke).not.toHaveBeenCalled();
    unmount();

    expect(revoke).toHaveBeenCalledWith('blob:preview');
  });
});
