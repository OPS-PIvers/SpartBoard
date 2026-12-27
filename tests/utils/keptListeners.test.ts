import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endKeptListeners,
  KEEP_LISTENER_MS,
  keptListeners,
  setKeptListenersOwner,
} from '@/utils/keptListeners';

const feed = () => {
  const opened: Array<{
    id: string;
    emit: (value: number) => void;
    fail: (fallback?: number) => void;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const subscribe = keptListeners<number>((id, emit, fail) => {
    const stop = vi.fn();
    opened.push({ id, emit, fail, stop });
    return stop;
  });
  return { opened, subscribe };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  endKeptListeners();
  setKeptListenersOwner(null);
  vi.useRealTimers();
});

describe('keptListeners', () => {
  it('reuses a lingering listener and replays its latest value', () => {
    const { opened, subscribe } = feed();
    const release = subscribe('a', vi.fn());
    opened[0].emit(1);
    release('linger');
    opened[0].emit(2);
    vi.advanceTimersByTime(KEEP_LISTENER_MS - 1);
    const back = vi.fn();
    subscribe('a', back);
    expect(back.mock.calls).toEqual([[2]]);
    expect(opened).toHaveLength(1);
    vi.advanceTimersByTime(KEEP_LISTENER_MS);
    expect(opened[0].stop).not.toHaveBeenCalled();
  });

  it('stops a lingering listener once its time is up', () => {
    const { opened, subscribe } = feed();
    subscribe('a', vi.fn())('linger');
    vi.advanceTimersByTime(KEEP_LISTENER_MS);
    expect(opened[0].stop).toHaveBeenCalledTimes(1);
    subscribe('a', vi.fn());
    expect(opened).toHaveLength(2);
  });

  it('stops at once when the reader no longer wants it', () => {
    const { opened, subscribe } = feed();
    subscribe('a', vi.fn())();
    expect(opened[0].stop).toHaveBeenCalledTimes(1);
  });

  it('shares one listener until the last reader leaves', () => {
    const { opened, subscribe } = feed();
    const first = subscribe('a', vi.fn());
    const second = subscribe('a', vi.fn());
    expect(opened).toHaveLength(1);
    first();
    expect(opened[0].stop).not.toHaveBeenCalled();
    second();
    expect(opened[0].stop).toHaveBeenCalledTimes(1);
  });

  it('ends every listener when the account changes', () => {
    const { opened, subscribe } = feed();
    setKeptListenersOwner('teacher-1');
    const release = subscribe('a', vi.fn());
    subscribe('b', vi.fn())('linger');
    setKeptListenersOwner('teacher-1');
    expect(opened[0].stop).not.toHaveBeenCalled();
    setKeptListenersOwner('teacher-2');
    expect(opened.map((o) => o.stop.mock.calls.length)).toEqual([1, 1]);
    release();
    vi.advanceTimersByTime(KEEP_LISTENER_MS);
    expect(opened.map((o) => o.stop.mock.calls.length)).toEqual([1, 1]);
    const next = vi.fn();
    subscribe('a', next);
    expect(opened).toHaveLength(3);
    expect(next).not.toHaveBeenCalled();
  });

  it('keeps a reopened listener when the failed one was lingering', () => {
    const { opened, subscribe } = feed();
    subscribe('a', vi.fn())('linger');
    opened[0].fail();
    const release = subscribe('a', vi.fn());
    vi.advanceTimersByTime(KEEP_LISTENER_MS);
    subscribe('a', vi.fn())();
    expect(opened).toHaveLength(2);
    release();
    expect(opened[1].stop).toHaveBeenCalledTimes(1);
  });

  it('opens a fresh listener after an error', () => {
    const { opened, subscribe } = feed();
    const seen = vi.fn();
    const release = subscribe('a', seen);
    opened[0].fail(0);
    expect(seen.mock.calls).toEqual([[0]]);
    release('linger');
    subscribe('a', vi.fn());
    expect(opened).toHaveLength(2);
  });

  it('tells every reader when a listener fails without a fallback', () => {
    const { opened, subscribe } = feed();
    const firstFail = vi.fn();
    const secondFail = vi.fn();
    subscribe('a', vi.fn(), firstFail);
    subscribe('a', vi.fn(), secondFail);
    opened[0].fail();
    expect([firstFail.mock.calls.length, secondFail.mock.calls.length]).toEqual(
      [1, 1]
    );
    subscribe('a', vi.fn());
    expect(opened).toHaveLength(2);
  });

  it('does not tell a reader that already left about a failure', () => {
    const { opened, subscribe } = feed();
    const gone = vi.fn();
    const lingering = vi.fn();
    const stays = vi.fn();
    subscribe('a', vi.fn(), gone)();
    subscribe('b', vi.fn(), lingering)('linger');
    subscribe('b', vi.fn(), stays);
    opened[0].fail();
    opened[1].fail();
    expect(gone).not.toHaveBeenCalled();
    expect(lingering).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('sends the fallback instead of a failure when one is given', () => {
    const { opened, subscribe } = feed();
    const seen = vi.fn();
    const failed = vi.fn();
    subscribe('a', seen, failed);
    opened[0].fail(0);
    expect(seen.mock.calls).toEqual([[0]]);
    expect(failed).not.toHaveBeenCalled();
  });
});
