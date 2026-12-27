import { act, renderHook, waitFor } from '@testing-library/react';
import { EXTENSION_PROTOCOL_VERSION } from './extensionProtocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDER_PORT } from './recorderProtocol';
import { RECORD_END_WAIT_MS, useWebTourRecorder } from './useWebTourRecorder';

type Listener = (msg: unknown) => void;

const fakePort = () => {
  const onMessage: Listener[] = [];
  const onDisconnect: (() => void)[] = [];
  return {
    posted: [] as unknown[],
    postMessage(msg: unknown) {
      this.posted.push(msg);
    },
    disconnect: vi.fn(),
    onMessage: { addListener: (fn: Listener) => onMessage.push(fn) },
    onDisconnect: { addListener: (fn: () => void) => onDisconnect.push(fn) },
    emit: (msg: unknown) => onMessage.forEach((fn) => fn(msg)),
    fireDisconnect: () => onDisconnect.forEach((fn) => fn()),
  };
};

const step = (id: string) => ({
  id,
  urlPattern: 'https://orono.schoology.com/home',
  action: 'click',
  locator: { name: 'Courses' },
});

let port: ReturnType<typeof fakePort>;
const connect = vi.fn();

beforeEach(() => {
  port = fakePort();
  connect.mockReset().mockImplementation(() => port);
  vi.stubEnv('VITE_SPART_EXTENSION_ID', 'ext-id');
  (globalThis as { chrome?: unknown }).chrome = { runtime: { connect } };
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe('useWebTourRecorder', () => {
  it('attaches, saves each step once and acknowledges it', async () => {
    const onStep = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() =>
      useWebTourRecorder({ setId: 't1', title: 'Tour', onStep })
    );
    act(() => result.current.connect());
    expect(connect).toHaveBeenCalledWith('ext-id', { name: RECORDER_PORT });
    expect(port.posted[0]).toEqual({
      type: 'recorder/hello',
      setId: 't1',
      protocol: EXTENSION_PROTOCOL_VERSION,
    });
    expect(port.posted[1]).toEqual({
      type: 'recorder/attach',
      setId: 't1',
      title: 'Tour',
    });
    act(() => port.emit({ type: 'recorder/attached', setId: 't1' }));
    expect(result.current.link).toBe('connected');
    act(() => {
      port.emit({ type: 'recorder/step', setId: 't1', step: step('a') });
      port.emit({ type: 'recorder/step', setId: 't1', step: step('a') });
    });
    await waitFor(() => expect(port.posted).toHaveLength(4));
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(port.posted.slice(2)).toEqual([
      { type: 'recorder/ack', setId: 't1', stepId: 'a' },
      { type: 'recorder/ack', setId: 't1', stepId: 'a' },
    ]);
  });

  it('ignores other tours, bad steps and steps it failed to save', async () => {
    const onStep = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useWebTourRecorder({ setId: 't1', title: 'Tour', onStep })
    );
    act(() => result.current.connect());
    act(() => {
      port.emit({ type: 'recorder/step', setId: 't2', step: step('x') });
      port.emit({
        type: 'recorder/step',
        setId: 't1',
        step: { ...step('../evil'), id: '../evil' },
      });
      port.emit({ type: 'recorder/step', setId: 't1', step: step('b') });
    });
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(port.posted).toHaveLength(2);
  });

  it('reports a recording over only once its last step is saved', async () => {
    let saved: () => void = () => undefined;
    const onStep = vi.fn(
      () => new Promise<void>((resolve) => (saved = resolve))
    );
    const onRecordEnded = vi.fn();
    const { result } = renderHook(() =>
      useWebTourRecorder({
        setId: 't1',
        title: 'Tour',
        onStep,
        onRecordEnded,
      })
    );
    act(() => result.current.connect());
    act(() => {
      port.emit({ type: 'recorder/step', setId: 't1', step: step('a') });
      port.emit({
        type: 'recorder/record-ended',
        setId: 't1',
        added: 1,
        failed: false,
      });
    });
    await waitFor(() => expect(onStep).toHaveBeenCalled());
    expect(onRecordEnded).not.toHaveBeenCalled();
    act(() => saved());
    await waitFor(() => expect(onRecordEnded).toHaveBeenCalledWith(1, false));
  });

  it('stops waiting on a save that never finishes and reports the recording over', async () => {
    vi.useFakeTimers();
    try {
      const onRecordEnded = vi.fn();
      const { result } = renderHook(() =>
        useWebTourRecorder({
          setId: 't1',
          title: 'Tour',
          onStep: () => new Promise<void>(() => undefined),
          onRecordEnded,
        })
      );
      act(() => result.current.connect());
      act(() => {
        port.emit({ type: 'recorder/step', setId: 't1', step: step('a') });
        port.emit({
          type: 'recorder/record-ended',
          setId: 't1',
          added: 1,
          failed: false,
        });
      });
      await act(() => vi.advanceTimersByTimeAsync(RECORD_END_WAIT_MS - 1));
      expect(onRecordEnded).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(onRecordEnded).toHaveBeenCalledWith(1, false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnects when the extension restarts after attaching', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() =>
        useWebTourRecorder({ setId: 't1', title: 'Tour', onStep: vi.fn() })
      );
      act(() => result.current.connect());
      act(() => port.emit({ type: 'recorder/attached', setId: 't1' }));
      const first = port;
      port = fakePort();
      act(() => first.fireDisconnect());
      expect(result.current.link).toBe('connecting');
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(connect).toHaveBeenCalledTimes(2);
      expect(port.posted[1]).toMatchObject({ type: 'recorder/attach' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps saving steps after a stop that lands mid-save', async () => {
    let finish = () => undefined as void;
    const onStep = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<void>((r) => (finish = () => r()))
      )
      .mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useWebTourRecorder({ setId: 't1', title: 'Tour', onStep })
    );
    act(() => result.current.connect());
    const first = port;
    first.postMessage = () => {
      if (first.disconnect.mock.calls.length)
        throw new Error('Attempting to use a disconnected port object');
      first.posted.push('posted');
    };
    act(() =>
      first.emit({ type: 'recorder/step', setId: 't1', step: step('a') })
    );
    await waitFor(() => expect(onStep).toHaveBeenCalledTimes(1));
    act(() => result.current.disconnect());
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    port = fakePort();
    act(() => result.current.connect());
    act(() =>
      port.emit({ type: 'recorder/step', setId: 't1', step: step('b') })
    );
    await waitFor(() =>
      expect(port.posted).toContainEqual({
        type: 'recorder/ack',
        setId: 't1',
        stepId: 'b',
      })
    );
  });

  it('asks to re-pick a step once attached, then saves and acks the new pick', async () => {
    const onStep = vi.fn(() => Promise.resolve());
    const onRepicked = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() =>
      useWebTourRecorder({ setId: 't1', title: 'Tour', onStep, onRepicked })
    );
    act(() => result.current.repick('a'));
    expect(connect).toHaveBeenCalledTimes(1);
    act(() => port.emit({ type: 'recorder/attached', setId: 't1' }));
    expect(port.posted).toContainEqual({
      type: 'recorder/repick',
      setId: 't1',
      stepId: 'a',
    });
    act(() =>
      port.emit({ type: 'recorder/repicked', setId: 't1', step: step('a') })
    );
    await waitFor(() =>
      expect(port.posted).toContainEqual({
        type: 'recorder/ack',
        setId: 't1',
        stepId: 'a',
      })
    );
    expect(onRepicked).toHaveBeenCalledTimes(1);
    expect(onStep).not.toHaveBeenCalled();
    act(() => result.current.repick('b'));
    expect(port.posted.at(-1)).toEqual({
      type: 'recorder/repick',
      setId: 't1',
      stepId: 'b',
    });
  });

  it('asks the extension to open the site for a fix, and reports one that ended without a pick', () => {
    const onFixEnded = vi.fn();
    const { result } = renderHook(() =>
      useWebTourRecorder({
        setId: 't1',
        title: 'Tour',
        onStep: vi.fn(),
        onFixEnded,
      })
    );
    const site = { url: 'https://example.com/a', n: 3, retake: true };
    act(() => result.current.repick('a', site));
    act(() => port.emit({ type: 'recorder/attached', setId: 't1' }));
    expect(port.posted).toContainEqual({
      type: 'recorder/fix',
      setId: 't1',
      stepId: 'a',
      ...site,
    });
    act(() =>
      port.emit({
        type: 'recorder/fix-ended',
        setId: 't1',
        stepId: 'a',
        why: 'cancelled',
      })
    );
    expect(onFixEnded).toHaveBeenCalledWith('a', 'cancelled');
  });

  it('reports no extension', () => {
    delete (globalThis as { chrome?: unknown }).chrome;
    const { result } = renderHook(() =>
      useWebTourRecorder({ setId: 't1', title: 'Tour', onStep: vi.fn() })
    );
    act(() => result.current.connect());
    expect(result.current.link).toBe('unavailable');
  });
});
