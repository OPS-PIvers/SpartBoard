import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePromptAudioRecorder } from '@/components/widgets/QuizWidget/components/usePromptAudioRecorder';

describe('usePromptAudioRecorder', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('releases the mic when the recorder fails to start', async () => {
    const track = { stop: vi.fn() };
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }),
      },
    });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported = () => true;
        start() {
          throw new Error('refused');
        }
      }
    );
    const onMicBlocked = vi.fn();
    const { result } = renderHook(() =>
      usePromptAudioRecorder({ onTake: vi.fn(), onMicBlocked })
    );

    await act(async () => {
      await result.current.start();
    });

    expect(track.stop).toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
    expect(onMicBlocked).toHaveBeenCalled();
  });
});
