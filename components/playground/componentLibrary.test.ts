import { describe, expect, it, vi } from 'vitest';
import {
  lazyComponentLibrary,
  memoryComponentLibrary,
} from './componentLibrary';

const draft = { name: 'Card', w: 10, h: 10, pieces: [] };

describe('lazyComponentLibrary', () => {
  it('loads once, on first use', async () => {
    const inner = memoryComponentLibrary();
    const load = vi.fn(() => Promise.resolve(inner));
    const lib = lazyComponentLibrary(load);
    expect(load).not.toHaveBeenCalled();
    const next = vi.fn();
    lib.subscribe(next, vi.fn());
    await lib.save(draft);
    expect(load).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenLastCalledWith([
      expect.objectContaining({ name: 'Card' }),
    ]);
  });

  it('never subscribes after an early unsubscribe', async () => {
    const inner = memoryComponentLibrary();
    const spy = vi.spyOn(inner, 'subscribe');
    const lib = lazyComponentLibrary(() => Promise.resolve(inner));
    lib.subscribe(vi.fn(), vi.fn())();
    await lib.remove('x');
    expect(spy).not.toHaveBeenCalled();
  });

  it('reports a failed load', async () => {
    const lib = lazyComponentLibrary(() => Promise.reject(new Error('no')));
    const fail = vi.fn();
    lib.subscribe(vi.fn(), fail);
    await expect(lib.save(draft)).rejects.toThrow('no');
    expect(fail).toHaveBeenCalled();
  });
});
