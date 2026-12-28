import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScreenRecord } from '@/hooks/useScreenRecord';

let recorderOnStop: (() => void) | null | undefined;
let recorderOnDataAvailable: ((e: { data: Blob }) => void) | null | undefined;

class MockMediaRecorder {
  state: 'inactive' | 'recording' | 'paused' = 'inactive';

  get ondataavailable(): ((e: { data: Blob }) => void) | null | undefined {
    return recorderOnDataAvailable;
  }
  set ondataavailable(
    handler: ((e: { data: Blob }) => void) | null | undefined
  ) {
    recorderOnDataAvailable = handler;
  }

  get onstop(): (() => void) | null | undefined {
    return recorderOnStop;
  }
  set onstop(handler: (() => void) | null | undefined) {
    recorderOnStop = handler;
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    void Promise.resolve().then(() => {
      this.onstop?.();
    });
  }

  static isTypeSupported(_type: string) {
    return true;
  }
}

describe('useScreenRecord', () => {
  let mockTrack: {
    stop: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  };

  beforeEach(() => {
    recorderOnStop = undefined;
    recorderOnDataAvailable = undefined;
    mockTrack = { stop: vi.fn(), onended: null };
    const mockStream = {
      getVideoTracks: () => [mockTrack],
      getAudioTracks: () => [],
      getTracks: () => [mockTrack],
    };

    global.MediaRecorder = MockMediaRecorder as unknown as typeof MediaRecorder;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia: vi.fn().mockResolvedValue(mockStream) },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('stops the MediaRecorder on cleanup even when no video track was wired (empty getVideoTracks)', async () => {
    const mockStreamNoVideo = {
      getVideoTracks: () => [],
      getAudioTracks: () => [],
      getTracks: () => [mockTrack],
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getDisplayMedia: vi.fn().mockResolvedValue(mockStreamNoVideo),
      },
      writable: true,
      configurable: true,
    });

    const stopSpy = vi.spyOn(MockMediaRecorder.prototype, 'stop');

    const { result, unmount } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });

    stopSpy.mockClear();

    unmount();

    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('nulls videoTrack.onended before stopping tracks so track.stop does not trigger stopRecording during cleanup', async () => {
    const { result, unmount } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });

    expect(mockTrack.onended).not.toBeNull();

    let onendedAtStopTime: (() => void) | null = null;
    mockTrack.stop.mockImplementation(() => {
      onendedAtStopTime = mockTrack.onended;
    });

    unmount();

    expect(onendedAtStopTime).toBeNull();
  });

  it('is a no-op when called while already recording (re-entrancy guard)', async () => {
    const startSpy = vi.spyOn(MockMediaRecorder.prototype, 'start');

    const { result } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });

    expect(startSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.startRecording();
    });

    expect(startSpy).toHaveBeenCalledTimes(1);
  });

  it('is a no-op for a concurrent second call during the getDisplayMedia await (isStartingRef gap)', async () => {
    let resolveGetDisplayMedia!: (value: unknown) => void;
    const deferred = new Promise((resolve) => {
      resolveGetDisplayMedia = resolve;
    });
    const mockStream = {
      getVideoTracks: () => [mockTrack],
      getAudioTracks: () => [],
      getTracks: () => [mockTrack],
    };
    const getDisplayMediaSpy = vi.fn().mockReturnValue(deferred);
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia: getDisplayMediaSpy },
      writable: true,
      configurable: true,
    });

    const { result } = renderHook(() => useScreenRecord());

    await act(async () => {
      const p1 = result.current.startRecording();
      const p2 = result.current.startRecording();
      resolveGetDisplayMedia(mockStream);
      await Promise.all([p1, p2]);
    });

    expect(getDisplayMediaSpy).toHaveBeenCalledTimes(1);
  });

  it('stale onstop from a superseded recorder is a no-op (identity guard)', async () => {
    const onSuccess = vi.fn();

    const stopMock = vi
      .spyOn(MockMediaRecorder.prototype, 'stop')
      .mockImplementation(function (this: MockMediaRecorder) {
        this.state = 'inactive';
        // onstop deliberately NOT fired here — we fire it manually below.
      });

    const { result } = renderHook(() => useScreenRecord({ onSuccess }));

    await act(async () => {
      await result.current.startRecording();
    });

    const staleOnStop = recorderOnStop;
    expect(staleOnStop).toBeTruthy();

    act(() => {
      result.current.stopRecording();
    });

    stopMock.mockRestore();

    await act(async () => {
      await result.current.startRecording();
    });

    act(() => {
      staleOnStop?.();
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(true);
  });

  it('stops stream1 tracks when stale onstop fires even though identity guard bails (stream leak fix)', async () => {
    const track1 = { stop: vi.fn(), onended: null as (() => void) | null };
    const stream1 = {
      getVideoTracks: () => [track1],
      getAudioTracks: () => [],
      getTracks: () => [track1],
    };
    const track2 = { stop: vi.fn(), onended: null as (() => void) | null };
    const stream2 = {
      getVideoTracks: () => [track2],
      getAudioTracks: () => [],
      getTracks: () => [track2],
    };

    let callCount = 0;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getDisplayMedia: vi.fn().mockImplementation(() => {
          callCount++;
          return Promise.resolve(callCount === 1 ? stream1 : stream2);
        }),
      },
      writable: true,
      configurable: true,
    });

    const stopMock = vi
      .spyOn(MockMediaRecorder.prototype, 'stop')
      .mockImplementation(function (this: MockMediaRecorder) {
        this.state = 'inactive';
      });

    const { result } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });
    const staleOnStop = recorderOnStop;
    act(() => {
      result.current.stopRecording();
    });

    stopMock.mockRestore();

    await act(async () => {
      await result.current.startRecording();
    });

    expect(track1.stop).not.toHaveBeenCalled();

    act(() => {
      staleOnStop?.();
    });

    expect(track1.stop).toHaveBeenCalledTimes(1);
    expect(track2.stop).not.toHaveBeenCalled();
    expect(result.current.isRecording).toBe(true);
  });

  it('stops acquired stream tracks and does not start recording when the component unmounts during the getDisplayMedia await', async () => {
    let resolveGetDisplayMedia!: (value: unknown) => void;
    const deferred = new Promise((resolve) => {
      resolveGetDisplayMedia = resolve;
    });
    const track = { stop: vi.fn(), onended: null as (() => void) | null };
    const mockStream = {
      getVideoTracks: () => [track],
      getAudioTracks: () => [],
      getTracks: () => [track],
    };
    const startSpy = vi.spyOn(MockMediaRecorder.prototype, 'start');

    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia: vi.fn().mockReturnValue(deferred) },
      writable: true,
      configurable: true,
    });

    const { result, unmount } = renderHook(() => useScreenRecord());

    const recordingPromise = result.current.startRecording();

    unmount();

    resolveGetDisplayMedia(mockStream);

    await act(async () => {
      await recordingPromise;
    });

    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(startSpy).not.toHaveBeenCalled();
  });

  it('delivers recorder1 chunks to onSuccess even when recorder2 starts before the onstop microtask fires', async () => {
    const onSuccess = vi.fn();

    const track1 = { stop: vi.fn(), onended: null as (() => void) | null };
    const stream1 = {
      getVideoTracks: () => [track1],
      getAudioTracks: () => [],
      getTracks: () => [track1],
    };
    const track2 = { stop: vi.fn(), onended: null as (() => void) | null };
    const stream2 = {
      getVideoTracks: () => [track2],
      getAudioTracks: () => [],
      getTracks: () => [track2],
    };

    let resolveStream2!: (value: unknown) => void;
    const deferredStream2 = new Promise((resolve) => {
      resolveStream2 = resolve;
    });

    let gdmCallCount = 0;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getDisplayMedia: vi.fn().mockImplementation(() => {
          gdmCallCount++;
          return gdmCallCount === 1
            ? Promise.resolve(stream1)
            : deferredStream2;
        }),
      },
      writable: true,
      configurable: true,
    });

    const { result } = renderHook(() => useScreenRecord({ onSuccess }));

    await act(async () => {
      await result.current.startRecording();
    });

    recorderOnDataAvailable?.({ data: new Blob(['chunk-data']) });

    let recorder2Promise!: Promise<void>;
    await act(async () => {
      result.current.stopRecording();
      recorder2Promise = result.current.startRecording();
      await Promise.resolve();
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);
    const deliveredBlob = onSuccess.mock.calls[0][0] as Blob;
    expect(deliveredBlob.size).toBeGreaterThan(0);

    resolveStream2(stream2);
    await act(async () => {
      await recorder2Promise;
    });
  });

  it('nulls out onstop on cleanup so onSuccess is not called after unmount', async () => {
    const onSuccess = vi.fn();
    const { result, unmount } = renderHook(() =>
      useScreenRecord({ onSuccess })
    );

    await act(async () => {
      await result.current.startRecording();
    });

    expect(recorderOnStop).not.toBeNull();

    unmount();

    expect(recorderOnStop).toBeNull();

    await act(async () => {
      await Promise.resolve();
    });

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('releases the screen share when the recorder fails to start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const startSpy = vi
      .spyOn(MockMediaRecorder.prototype, 'start')
      .mockImplementation(() => {
        throw new Error('refused');
      });
    const { result } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });

    expect(mockTrack.stop).toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
    startSpy.mockRestore();
  });

  it('releases the screen share when the recorder cannot be built', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    global.MediaRecorder = class {
      static isTypeSupported = () => true;
      constructor() {
        throw new Error('refused');
      }
    } as unknown as typeof MediaRecorder;
    const { result } = renderHook(() => useScreenRecord());

    await act(async () => {
      await result.current.startRecording();
    });

    expect(mockTrack.stop).toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
  });
});
