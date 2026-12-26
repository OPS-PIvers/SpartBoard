import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ScreenCaptureModal } from './ScreenCaptureModal';

vi.mock('../utils/displayCapture', () => ({
  canCaptureDisplay: () => true,
  grabFrame: () => Promise.resolve(new Blob(['frame'])),
}));

const addFrame = async (added: boolean) => {
  URL.createObjectURL = vi.fn(() => 'blob:video');
  URL.revokeObjectURL = vi.fn();
  render(
    <ScreenCaptureModal
      mode="video-file"
      onAddMedia={() => Promise.resolve(added)}
      onClose={vi.fn()}
    />
  );
  fireEvent.change(
    document.querySelector('input[type="file"]') as HTMLInputElement,
    { target: { files: [new File(['v'], 'a.mp4', { type: 'video/mp4' })] } }
  );
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(
    () => undefined
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add frame' }));
    await Promise.resolve();
  });
};

describe('ScreenCaptureModal slide count', () => {
  it('counts a frame that was added', async () => {
    await addFrame(true);
    expect(screen.getByText('1 slide added')).toBeInTheDocument();
  });

  it('does not count a frame whose upload failed', async () => {
    await addFrame(false);
    expect(screen.queryByText(/slide added/)).not.toBeInTheDocument();
  });
});
