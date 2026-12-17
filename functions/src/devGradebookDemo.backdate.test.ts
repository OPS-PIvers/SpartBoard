import { describe, expect, it, vi } from 'vitest';
import { backdateIfExists } from './devGradebookDemo';

type Ref = Parameters<typeof backdateIfExists>[0];

const refWith = (update: () => Promise<unknown>) => {
  const set = vi.fn();
  const updateFn = vi.fn(update);
  const ref = { update: updateFn, set };
  return { ref: ref as unknown as Ref, set, update: updateFn };
};

describe('backdateIfExists', () => {
  it('updates an existing doc', async () => {
    const { ref, update } = refWith(() => Promise.resolve());
    await backdateIfExists(ref, 1000);
    expect(update).toHaveBeenCalledWith({
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it('never creates a stub for a deleted library item', async () => {
    const { ref, set } = refWith(() =>
      Promise.reject(Object.assign(new Error('NOT_FOUND'), { code: 5 }))
    );
    await expect(backdateIfExists(ref, 1000)).resolves.toBeUndefined();
    expect(set).not.toHaveBeenCalled();
  });

  it('rethrows other errors', async () => {
    const { ref } = refWith(() =>
      Promise.reject(Object.assign(new Error('denied'), { code: 7 }))
    );
    await expect(backdateIfExists(ref, 1000)).rejects.toThrow('denied');
  });
});
