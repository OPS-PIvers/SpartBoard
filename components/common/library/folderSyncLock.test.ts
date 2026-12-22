import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  runTransaction: (_db: unknown, update: (tx: unknown) => Promise<unknown>) =>
    update({
      get: (ref: string) => Promise.resolve({ data: () => store.get(ref) }),
      set: (ref: string, data: unknown) => store.set(ref, data),
      delete: (ref: string) => store.delete(ref),
    }),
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
});
