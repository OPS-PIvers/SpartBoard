import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDrawRefused, runBankDraw } from '@/utils/bankDrawRetry';

const refused = Object.assign(new Error('denied'), {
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
});
