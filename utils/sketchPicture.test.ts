import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

import {
  MAX_PICTURE_SIDE,
  createSketchPictureSaver,
  pictureRatio,
  sketchPicturePath,
} from './sketchPicture';
import { sketchPicturePath as serverPath } from '@/functions/src/mcp/sketchTools';

describe('sketch picture', () => {
  it('stores at the path the connector reads', () => {
    expect(sketchPicturePath('s1')).toBe('playground_sketches/s1/picture.png');
    expect(serverPath('s1')).toBe(sketchPicturePath('s1'));
  });

  it('keeps the longest side within the cap and never upscales past 2x', () => {
    expect(pictureRatio(600, 400)).toBe(2);
    expect(pictureRatio(4800, 1000) * 4800).toBe(MAX_PICTURE_SIDE);
    expect(pictureRatio(0, 0)).toBe(2);
  });
});

describe('createSketchPictureSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const el = {} as HTMLElement;

  it('waits for changes to stop, then saves once', async () => {
    const save = vi.fn(() => Promise.resolve());
    const saver = createSketchPictureSaver('s1', () => el, 1000, save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(500);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('s1', el);
  });

  it('runs one save at a time and takes one more after a change mid-save', async () => {
    let finish: () => void = () => undefined;
    const save = vi.fn(
      () =>
        new Promise<void>((r) => {
          finish = r;
        })
    );
    const saver = createSketchPictureSaver('s1', () => el, 10, save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(save).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('flushes a waiting picture now and cancel drops it', async () => {
    const save = vi.fn(() => Promise.resolve());
    const saver = createSketchPictureSaver('s1', () => el, 1000, save);
    saver.schedule();
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
    saver.schedule();
    saver.cancel();
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flush waits for the newest picture queued behind a running save', async () => {
    const done: (() => void)[] = [];
    const save = vi.fn(() => new Promise<void>((r) => done.push(r)));
    const saver = createSketchPictureSaver('s1', () => el, 10, save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    saver.schedule();
    let flushed = false;
    const f = saver.flush().then(() => {
      flushed = true;
    });
    done[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(flushed).toBe(false);
    done[1]();
    await f;
    expect(flushed).toBe(true);
  });

  it('keeps going after a failed save', async () => {
    const save = vi.fn(() => Promise.reject(new Error('offline')));
    const saver = createSketchPictureSaver('s1', () => el, 10, save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('does nothing without an element', async () => {
    const save = vi.fn(() => Promise.resolve());
    const saver = createSketchPictureSaver('s1', () => null, 10, save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(save).not.toHaveBeenCalled();
  });
});
