import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDrawRefused, runBankDraw } from '@/utils/bankDrawRetry';

const refused = Object.assign(new Error('This quiz is not for you.'), {
  code: 'functions/permission-denied',
});

describe('runBankDraw', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('recognizes a refused draw', () => {
    expect(isDrawRefused(refused)).toBe(true);
    expect(isDrawRefused(new Error('offline'))).toBe(false);
    expect(isDrawRefused(null)).toBe(false);
  });

  it('stops retrying once the draw is refused', async () => {
    const draw = vi.fn(() => Promise.reject(refused));
    const onRefused = vi.fn();
    const onFailure = vi.fn(() => false);
    runBankDraw({ draw, onDrawn: vi.fn(), onRefused, onFailure });
    await vi.advanceTimersByTimeAsync(60000);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('keeps retrying other failures until the draw lands', async () => {
    const draw = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(['q1']);
    const onDrawn = vi.fn();
    const onFailure = vi.fn(() => false);
    runBankDraw({ draw, onDrawn, onRefused: vi.fn(), onFailure });
    await vi.advanceTimersByTimeAsync(5000);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onDrawn).toHaveBeenCalledWith(['q1']);
  });

  it('retries a draw sent before the join write reached the server', async () => {
    const notJoined = Object.assign(new Error('Join the quiz first.'), {
      code: 'functions/permission-denied',
    });
    expect(isDrawRefused(notJoined)).toBe(false);
    const draw = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(notJoined)
      .mockResolvedValueOnce(['q1']);
    const onDrawn = vi.fn();
    const onRefused = vi.fn();
    runBankDraw({ draw, onDrawn, onRefused, onFailure: vi.fn(() => false) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(onRefused).not.toHaveBeenCalled();
    expect(onDrawn).toHaveBeenCalledWith(['q1']);
  });

  it('treats a bare permission-denied code as refused', () => {
    expect(
      isDrawRefused({
        code: 'permission-denied',
        message: 'Not your response.',
      })
    ).toBe(true);
  });

  it('stops when onFailure returns true', async () => {
    const draw = vi.fn(() => Promise.reject(new Error('offline')));
    runBankDraw({
      draw,
      onDrawn: vi.fn(),
      onRefused: vi.fn(),
      onFailure: () => true,
    });
    await vi.advanceTimersByTimeAsync(60000);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('cancel clears a pending retry', async () => {
    const draw = vi.fn(() => Promise.reject(new Error('offline')));
    const cancel = runBankDraw({
      draw,
      onDrawn: vi.fn(),
      onRefused: vi.fn(),
      onFailure: () => false,
    });
    await vi.advanceTimersByTimeAsync(0);
    cancel();
    await vi.advanceTimersByTimeAsync(60000);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('ignores a draw that resolves after cancel', async () => {
    let resolve: (ids: string[]) => void = () => undefined;
    const onDrawn = vi.fn();
    const cancel = runBankDraw({
      draw: () => new Promise<string[]>((r) => (resolve = r)),
      onDrawn,
      onRefused: vi.fn(),
      onFailure: () => false,
    });
    cancel();
    resolve(['q1']);
    await vi.advanceTimersByTimeAsync(0);
    expect(onDrawn).not.toHaveBeenCalled();
  });
});
