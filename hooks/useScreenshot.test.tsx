import { act, renderHook } from '@testing-library/react';
import { toPng } from 'html-to-image';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useScreenshot } from './useScreenshot';

vi.mock('html-to-image', () => ({ toPng: vi.fn() }));
vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('./useStorage', () => ({
  useStorage: () => ({ uploadScreenshot: vi.fn() }),
}));
vi.mock('@/components/tours/snapshotFonts', () => ({
  snapshotFontEmbedCss: () => Promise.resolve(''),
}));

const capture = async () => {
  const onSuccess = vi.fn();
  const onError = vi.fn();
  const node = document.createElement('div');
  const { result } = renderHook(() =>
    useScreenshot(node, 'Clock', { onSuccess, onError })
  );
  await act(async () => {
    await result.current.takeScreenshot();
  });
  return { node, onSuccess, onError, result };
};

describe('useScreenshot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('downloads the picture once the library has loaded', async () => {
    vi.mocked(toPng).mockResolvedValue('data:image/png;base64,abc');
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('Clock.png');
      });
    const { node, onSuccess, onError, result } = await capture();
    expect(vi.mocked(toPng).mock.calls[0][0]).toBe(node);
    expect(click).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.isCapturing).toBe(false);
    click.mockRestore();
  });

  it('reports a failure and unlocks the button', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(toPng).mockRejectedValue(new Error('chunk'));
    const { onError, result } = await capture();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.isCapturing).toBe(false);
  });
});
