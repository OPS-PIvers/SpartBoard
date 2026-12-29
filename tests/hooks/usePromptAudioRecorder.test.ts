import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePromptAudioRecorder } from '@/components/widgets/QuizWidget/components/usePromptAudioRecorder';

describe('usePromptAudioRecorder', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['build', 'start'] as const)(
    'releases the mic when the recorder fails to %s',
    async (failure) => {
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
          constructor() {
            if (failure === 'build') throw new Error('refused');
          }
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
    }
  );
});
