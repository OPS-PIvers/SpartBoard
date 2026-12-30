import { describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { UploadPart } from '@/components/professionalLearning/learn/UploadPart';
import { usePartUploads } from '@/components/professionalLearning/learn/usePartUploads';

const auth = vi.hoisted(() => ({ connect: vi.fn(() => Promise.resolve()) }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ connectGoogleDrive: auth.connect }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  completePart: vi.fn(),
}));

describe('UploadPart', () => {
  it('asks to connect Drive when it is not connected', () => {
    render(
      <UploadPart
        anchorKey="1"
        upload={undefined}
        onPick={vi.fn()}
        onRetry={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect Google Drive' })
    );
    expect(auth.connect).toHaveBeenCalled();
  });

  it('refuses an empty file without touching Drive', async () => {
    const drive = {
      uploadFile: vi.fn(),
      makePublic: vi.fn(),
      deleteFile: vi.fn(),
    };
    const { result } = renderHook(() => usePartUploads('m1', []));
    await act(() =>
      result.current.pick('cert', drive, new File([], 'empty.pdf'))
    );
    expect(result.current.states.cert?.error).toBe(
      "That file couldn't be uploaded. Try again."
    );
    expect(drive.uploadFile).not.toHaveBeenCalled();
  });
});
