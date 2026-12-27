import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizPassage } from '@/types';
import { PassageEditor } from './PassageEditor';

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: {} }),
}));
vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({ openPicker: vi.fn(), isConnected: true }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' }, canAccessFeature: () => false }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));
vi.mock('@/hooks/useImageCompression', () => ({
  useImageCompression: () => (file: File) => Promise.resolve(file),
}));
const upload = vi.hoisted(() => ({
  finish: null as null | ((asset: { id: string }) => void),
}));
vi.mock('@/utils/driveAssetUpload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/driveAssetUpload')>()),
  uploadDriveAsset: () =>
    new Promise((resolve) => {
      upload.finish = resolve;
    }),
}));

describe('PassageEditor picture upload', () => {
  it('keeps what was typed while the picture uploaded', async () => {
    let saved: QuizPassage = {
      title: '',
      blocks: [{ id: 'a', kind: 'paragraph', text: 'One.' }],
    };
    const Host = () => {
      const [passage, setPassage] = useState(saved);
      return (
        <PassageEditor
          passage={passage}
          onRemoveStructure={vi.fn()}
          onChange={(updates) => {
            if (!updates.passage) return;
            saved = updates.passage;
            setPassage(updates.passage);
          }}
        />
      );
    };
    const { container } = render(<Host />);
    if (!container.querySelector('input[type="file"]'))
      fireEvent.click(screen.getByRole('button', { name: /image/i }));
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input as HTMLInputElement, {
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(upload.finish).not.toBeNull());
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Volcanoes' },
    });
    await act(async () => {
      upload.finish?.({ id: 'drive-1' });
      await Promise.resolve();
    });
    await waitFor(() => expect(saved.blocks).toHaveLength(2));
    expect(saved.title).toBe('Volcanoes');
    expect(saved.blocks[1]).toMatchObject({
      kind: 'image',
      driveFileId: 'drive-1',
    });
  });
});
