import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { ScreenCaptureModal } from '@/components/widgets/GuidedLearning/components/ScreenCaptureModal';

afterEach(cleanup);

describe('ScreenCaptureModal — portal root attribute', () => {
  it('has data-widget-portal="" on its portal root so isEscapeFromWidgetInput recognises it as a protected zone', () => {
    render(
      <ScreenCaptureModal
        mode="snap"
        onAddMedia={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />
    );
    expect(document.querySelector('[data-widget-portal]')).not.toBeNull();
  });

  it('calls onClose when Escape is fired from inside the portal root (no self-suppression)', () => {
    const onClose = vi.fn();
    render(
      <ScreenCaptureModal
        mode="snap"
        onAddMedia={vi.fn().mockResolvedValue(undefined)}
        onClose={onClose}
      />
    );

    const portalRoot = document.querySelector('[data-widget-portal]');
    if (!portalRoot) throw new Error('portal root not found');
    const innerEl = portalRoot.querySelector('button') ?? portalRoot;
    innerEl.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ScreenCaptureModal — capture-phase Escape guard', () => {
  it('does not call onClose when Escape is pressed from a text input inside data-draggable-window', () => {
    const onClose = vi.fn();
    render(
      <ScreenCaptureModal
        mode="snap"
        onAddMedia={vi.fn().mockResolvedValue(undefined)}
        onClose={onClose}
      />
    );

    const widgetWindow = document.createElement('div');
    widgetWindow.setAttribute('data-draggable-window', '');
    const input = document.createElement('input');
    widgetWindow.appendChild(input);
    document.body.appendChild(widgetWindow);

    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    );

    expect(onClose).not.toHaveBeenCalled();
    widgetWindow.remove();
  });

  it('does not call onClose when Escape is pressed from a portaled input with data-widget-portal=""', () => {
    const onClose = vi.fn();
    render(
      <ScreenCaptureModal
        mode="snap"
        onAddMedia={vi.fn().mockResolvedValue(undefined)}
        onClose={onClose}
      />
    );

    const portaledInput = document.createElement('input');
    portaledInput.setAttribute('data-widget-portal', '');
    document.body.appendChild(portaledInput);

    portaledInput.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
    );

    expect(onClose).not.toHaveBeenCalled();
    portaledInput.remove();
  });
});

describe('ScreenCaptureModal — unmount cleanup', () => {
  it('nulls onstop before stop() so onAddMedia is never called after unmount', async () => {
    let storedOnStop: (() => void) | null | undefined;

    class MockMediaRecorder {
      state: 'inactive' | 'recording' | 'paused' = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      get onstop() {
        return storedOnStop;
      }
      set onstop(fn: (() => void) | null | undefined) {
        storedOnStop = fn;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
      }
      static isTypeSupported() {
        return true;
      }
    }

    const mockTrack = { stop: vi.fn(), onended: null as (() => void) | null };
    const mockStream = {
      getVideoTracks: () => [mockTrack],
      getAudioTracks: () => [],
      getTracks: () => [mockTrack],
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia: vi.fn().mockResolvedValue(mockStream) },
      writable: true,
      configurable: true,
    });
    global.MediaRecorder = MockMediaRecorder as unknown as typeof MediaRecorder;

    const onAddMedia = vi.fn().mockResolvedValue(undefined);
    const { getByText, unmount } = render(
      <ScreenCaptureModal
        mode="record"
        onAddMedia={onAddMedia}
        onClose={vi.fn()}
      />
    );

    await act(async () => {
      fireEvent.click(getByText('Share your screen'));
      await Promise.resolve();
    });

    fireEvent.click(getByText('Start recording'));

    const onstopBeforeUnmount = storedOnStop;
    expect(onstopBeforeUnmount).toBeTypeOf('function');

    unmount();

    expect(storedOnStop).toBeNull();

    await act(async () => {
      onstopBeforeUnmount?.();
      await Promise.resolve();
    });

    expect(onAddMedia).not.toHaveBeenCalled();
  });
});

describe('ScreenCaptureModal — closing while recording', () => {
  it.each(['Done', 'Close capture'])(
    '%s keeps the recording as a slide',
    async (name) => {
      class Recorder {
        state = 'inactive';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['clip']) });
          this.onstop?.();
        }
        static isTypeSupported() {
          return true;
        }
      }
      const track = { stop: vi.fn(), onended: null };
      Object.defineProperty(navigator, 'mediaDevices', {
        value: {
          getDisplayMedia: vi.fn().mockResolvedValue({
            getVideoTracks: () => [track],
            getTracks: () => [track],
          }),
        },
        writable: true,
        configurable: true,
      });
      global.MediaRecorder = Recorder as unknown as typeof MediaRecorder;
      const onAddMedia = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      const { getByText, getByRole } = render(
        <ScreenCaptureModal
          mode="record"
          onAddMedia={onAddMedia}
          onClose={onClose}
        />
      );
      await act(async () => {
        fireEvent.click(getByText('Share your screen'));
        await Promise.resolve();
      });
      fireEvent.click(getByText('Start recording'));
      fireEvent.click(getByRole('button', { name }));
      expect(onAddMedia).toHaveBeenCalledWith(
        expect.any(Blob),
        'video',
        expect.any(String)
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    }
  );
});
