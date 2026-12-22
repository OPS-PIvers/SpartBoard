import { describe, expect, it, vi } from 'vitest';

const docs = new Map<string, unknown>();
const getDoc = vi.fn((ref: string) =>
  Promise.resolve({
    exists: () => docs.has(ref),
    data: () => docs.get(ref),
  })
);
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (ref: string) => getDoc(ref),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));

import { bankSyncOf, quizSyncOf, withFreshSync } from './freshSync';

describe('withFreshSync', () => {
  it('reads only the items it is given and drops a malformed sync', async () => {
    docs.set('users/u/quizzes/legacy', {
      syncGroupId: 'g1',
      lastSyncedVersion: 2,
    });
    docs.set('users/u/quizzes/bad', { sync: { groupId: 7 } });
    const items = [{ id: 'legacy' }, { id: 'bad' }, { id: 'gone' }];
    const fresh = await withFreshSync('u', 'quizzes', items, quizSyncOf);
    expect(fresh.map((i) => (i as { sync?: unknown }).sync)).toEqual([
      { groupId: 'g1', lastSyncedVersion: 2 },
      undefined,
      undefined,
    ]);
    expect(getDoc).toHaveBeenCalledTimes(3);
  });

  it('refuses a bank sync without a PLC list', () => {
    expect(bankSyncOf({ sync: { groupId: 'g' } })).toBeUndefined();
    expect(bankSyncOf({ sync: { groupId: 'g', plcIds: ['p'] } })).toEqual({
      groupId: 'g',
      plcIds: ['p'],
    });
  });
});
