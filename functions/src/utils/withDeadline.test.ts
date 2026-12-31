import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readWithin } from './withDeadline';

describe('readWithin', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const hang = () => new Promise<never>(() => undefined);

  it('returns what a quick read found', async () => {
    await expect(
      readWithin(() => Promise.resolve(3), { untilMs: 1000, maxMs: 500 })
    ).resolves.toBe(3);
  });

  it.each([
    [10_000, 500],
    [500, 10_000],
  ])('gives up on a slow read (until %i, most %i)', async (untilMs, maxMs) => {
    const read = expect(readWithin(hang, { untilMs, maxMs })).rejects.toThrow(
      'timed out after 500 ms'
    );
    await vi.advanceTimersByTimeAsync(500);
    await read;
  });

  it('does not start a read once the time is up', async () => {
    const work = vi.fn(hang);
    await expect(readWithin(work, { untilMs: 0, maxMs: 500 })).rejects.toThrow(
      'no time left'
    );
    expect(work).not.toHaveBeenCalled();
  });
});
