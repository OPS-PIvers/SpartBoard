import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { EmbedConfigEditor } from '@/components/admin/Announcements/EmbedConfigEditor';

const { addToast, driveService } = vi.hoisted(() => ({
  addToast: vi.fn(),
  driveService: {
    uploadFile: vi.fn(() => Promise.resolve({ id: 'f1', name: 'a.mp4' })),
    makePublic: vi.fn(() => Promise.resolve()),
    deleteFile: vi.fn(),
  },
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService, userDomain: 'orono.k12.mn.us' }),
}));
vi.mock('@/hooks/useScreenRecord', () => ({
  useScreenRecord: () => ({
    isRecording: false,
    duration: 0,
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'test-uid' }, googleAccessToken: null }),
}));

describe('EmbedConfigEditor video upload', () => {
  it('saves no embed when Drive returns no link', async () => {
    const onChange = vi.fn();
    const { container, getByRole } = render(
      <EmbedConfigEditor config={{}} onChange={onChange} />
    );
    fireEvent.click(getByRole('button', { name: 'Code' }));
    onChange.mockClear();
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error('no file input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.mp4', { type: 'video/mp4' })] },
    });
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Failed to upload video. Please try again.',
        'error'
      )
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});
