import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GradebookTargetTag } from '@/functions/src/shared/gradebookCore';

const store = vi.hoisted(() => ({
  existing: null as Record<string, unknown> | null,
  readError: null as (Error & { code: string }) | null,
  writes: [] as { path: string; data: Record<string, unknown> }[],
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/context/useAuth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coll: string, id: string) => `${coll}/${id}`,
  getDoc: () => {
    if (store.readError) return Promise.reject(store.readError);
    return Promise.resolve({
      exists: () => store.existing !== null,
      data: () => store.existing,
    });
  },
  setDoc: (path: string, data: Record<string, unknown>) => {
    store.writes.push({ path, data });
    return Promise.resolve();
  },
}));

import {
  loadColumnTargets,
  saveAssignedStandards,
  saveColumnTargets,
  STANDARDS_NOT_SAVED,
} from '@/hooks/gradebook/useGradebookColumnWrites';

const tag: GradebookTargetTag = {
  id: 'mn-ela-RL.5.1',
  kind: 'standard',
  code: 'RL.5.1',
  label: 'Quote accurately',
};

const failure = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  store.existing = null;
  store.readError = null;
  store.writes = [];
});

describe('saveColumnTargets', () => {
  it('creates the session column with the tags when none exists', async () => {
    store.readError = failure('permission-denied');
    await saveColumnTargets('t1', 's1', 'flashcards', [tag]);
    expect(store.writes).toHaveLength(1);
    expect(store.writes[0].path).toBe('gradebook_columns/s1');
    expect(store.writes[0].data).toMatchObject({
      kind: 'flashcards',
      sessionId: 's1',
      ownerUid: 't1',
      targets: [tag],
      attemptPolicy: 'latest',
    });
  });

  it('keeps the other column settings already saved', async () => {
    store.existing = {
      kind: 'quiz',
      sessionId: 's1',
      ownerUid: 't1',
      attemptPolicy: 'highest',
      category: 'tests',
      targets: [],
    };
    await saveColumnTargets('t1', 's1', 'quiz', [tag]);
    expect(store.writes[0].data).toMatchObject({
      attemptPolicy: 'highest',
      category: 'tests',
      targets: [tag],
    });
  });
});

describe('loadColumnTargets', () => {
  it('reads the saved tags, none for a missing column, null on a failed read', async () => {
    store.existing = { targets: [tag] };
    expect(await loadColumnTargets('s1')).toEqual([tag]);
    store.existing = null;
    expect(await loadColumnTargets('s1')).toEqual([]);
    store.readError = failure('permission-denied');
    expect(await loadColumnTargets('s1')).toEqual([]);
    store.readError = failure('unavailable');
    expect(await loadColumnTargets('s1')).toBeNull();
  });
});

describe('saveAssignedStandards', () => {
  it('writes nothing for an untagged assignment', () => {
    const onError = vi.fn();
    saveAssignedStandards('t1', 'writing', 's1', undefined, onError);
    saveAssignedStandards('t1', 'writing', 's1', [], onError);
    saveAssignedStandards(undefined, 'writing', 's1', [tag], onError);
    expect(store.writes).toHaveLength(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports a failed save without throwing', async () => {
    store.readError = failure('unavailable');
    const onError = vi.fn();
    saveAssignedStandards('t1', 'writing', 's1', [tag], onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(onError).toHaveBeenCalledWith(STANDARDS_NOT_SAVED);
  });
});
