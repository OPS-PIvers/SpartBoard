import { describe, expect, it, vi } from 'vitest';
import { backdateIfExists, recordCreatedItem } from './devGradebookDemo';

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

describe('recordCreatedItem', () => {
  const fakeDb = (items: unknown) => {
    const written: Record<string, unknown>[] = [];
    const tx = {
      get: () => Promise.resolve({ get: () => items }),
      set: (_ref: unknown, data: Record<string, unknown>) => {
        written.push(data);
      },
    };
    const db = {
      doc: () => ({}),
      runTransaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx),
    };
    return {
      db: db as unknown as Parameters<typeof recordCreatedItem>[0],
      written,
    };
  };
  const item = (key: string, sessionId: string) => ({
    key,
    kind: 'quiz' as const,
    sessionId,
    libraryId: `lib-${key}`,
    driveFileId: 'drive1',
  });

  it('adds a new item to the manifest', async () => {
    const { db, written } = fakeDb([item('a01', 's1')]);
    await recordCreatedItem(db, 'u1', item('a02', 's2'));
    expect(written[0].items).toEqual([item('a01', 's1'), item('a02', 's2')]);
  });

  it('replaces an item with the same key instead of adding a second', async () => {
    const { db, written } = fakeDb([item('a01', 'old')]);
    await recordCreatedItem(db, 'u1', item('a01', 'new'));
    expect(written[0].items).toEqual([item('a01', 'new')]);
  });
});
