import { afterEach, describe, expect, it, vi } from 'vitest';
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

const snap = async (added: boolean) => {
  const track = { stop: vi.fn(), onended: null };
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getDisplayMedia: () =>
        Promise.resolve({
          getTracks: () => [track],
          getVideoTracks: () => [track],
        }),
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  render(
    <ScreenCaptureModal
      mode="snap"
      onAddMedia={() => Promise.resolve(added)}
      onClose={vi.fn()}
    />
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Share your screen' }));
    await Promise.resolve();
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Snap frame' }));
    await Promise.resolve();
  });
};

describe('ScreenCaptureModal snap count', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('counts a snap that was added', async () => {
    await snap(true);
    expect(screen.getByText('1 slide added')).toBeInTheDocument();
  });

  it('does not count a snap whose upload failed', async () => {
    await snap(false);
    expect(screen.queryByText(/slide added/)).not.toBeInTheDocument();
  });
});
