import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
let commitGate: Promise<void> = Promise.resolve();
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  runTransaction: async (
    _db: unknown,
    update: (tx: unknown) => Promise<unknown>
  ) => {
    const writes: Promise<unknown>[] = [];
    const result = await update({
      get: (ref: string) => Promise.resolve({ data: () => store.get(ref) }),
      set: (ref: string, data: unknown) =>
        writes.push(commitGate.then(() => store.set(ref, data))),
      delete: (ref: string) => store.delete(ref),
    });
    await Promise.all(writes);
    return result;
  },
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

import { withFolderSyncLock } from './folderSyncLock';

beforeEach(() => store.clear());

describe('withFolderSyncLock', () => {
  it('lets only one run hold a scope and releases it after', async () => {
    let finish = () => undefined as void;
    const first = withFolderSyncLock(
      'u1',
      'quiz',
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    await vi.waitFor(() => expect(store.size).toBe(1));
    const run = vi.fn(() => Promise.resolve('x'));
    expect(await withFolderSyncLock('u1', 'quiz', run)).toEqual({ ran: false });
    expect(run).not.toHaveBeenCalled();
    finish();
    await first;
    expect(await withFolderSyncLock('u1', 'quiz', run)).toEqual({
      ran: true,
      value: 'x',
    });
    expect(store.size).toBe(0);
  });

  it('takes over an expired lease', async () => {
    store.set('users/u1/userProfile/folderSync_quiz', {
      owner: 'closed-tab',
      until: Date.now() - 1,
    });
    expect(
      await withFolderSyncLock('u1', 'quiz', () => Promise.resolve(1))
    ).toEqual({ ran: true, value: 1 });
  });

  it('keeps a late heartbeat from bringing the lease back', async () => {
    vi.useFakeTimers();
    let finish = () => undefined as void;
    let commit = () => undefined as void;
    const locked = withFolderSyncLock(
      'u1',
      'quiz',
      () => new Promise<void>((resolve) => (finish = resolve))
    );
    await vi.advanceTimersByTimeAsync(0);
    commitGate = new Promise<void>((resolve) => (commit = resolve));
    await vi.advanceTimersByTimeAsync(30_000);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    commit();
    await locked;
    await vi.advanceTimersByTimeAsync(0);
    expect(store.size).toBe(0);
    vi.useRealTimers();
  });
});
