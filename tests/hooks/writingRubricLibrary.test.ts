import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  rememberReplacedWritingRubric,
  saveWritingRubricToLibrary,
} from '@/hooks/writingRubricLibrary';
import type { Rubric, WritingGrading } from '@/types';

const ITEM = 'users/t1/writing_assignments/w1';
const LIBRARY = 'users/t1/rubrics/lib-1';

const store = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  beforeTransaction: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<object>()),
  doc: (_db: unknown, ...parts: string[]) => ({ path: parts.join('/') }),
  getDoc: (ref: { path: string }) =>
    Promise.resolve({
      exists: () => store.docs.has(ref.path),
      data: () => store.docs.get(ref.path),
    }),
  setDoc: store.setDoc,
  runTransaction: async (
    _db: unknown,
    run: (tx: {
      get: (ref: { path: string }) => Promise<unknown>;
      update: (...args: unknown[]) => void;
    }) => Promise<unknown>
  ) => {
    store.beforeTransaction();
    const writes: unknown[][] = [];
    const out = await run({
      get: (ref) => Promise.resolve({ data: () => store.docs.get(ref.path) }),
      update: (...args) => void writes.push(args),
    });
    for (const w of writes) await store.updateDoc(...w);
    return out;
  },
}));

const rubric = (over: Partial<Rubric> = {}, examples = ['A strong lead']) =>
  ({
    id: 'r1',
    title: 'Essay',
    createdAt: 1,
    updatedAt: 1,
    criteria: [
      {
        id: 'c1',
        name: 'Ideas',
        guide: { examples },
        levels: [
          { id: 'l1', label: 'Low', points: 0 },
          { id: 'l2', label: 'High', points: 4 },
        ],
      },
    ],
    ...over,
  }) satisfies Rubric;

const seed = (item: WritingGrading | null, library: Rubric | null) => {
  store.docs.clear();
  if (item) store.docs.set(ITEM, { id: 'w1', title: 'Essay', grading: item });
  if (library) store.docs.set(LIBRARY, { ...library });
};
const graded = (rubricSnapshot: Rubric): WritingGrading => ({
  mode: 'rubric',
  rubricId: 'lib-1',
  rubricSnapshot,
});
const save = (edited: Rubric) =>
  saveWritingRubricToLibrary({
    uid: 't1',
    sessionId: 's1',
    itemId: 'w1',
    rubricId: 'lib-1',
    before: rubric(),
    edited,
  });

beforeEach(() => {
  store.setDoc.mockReset().mockResolvedValue(undefined);
  store.beforeTransaction.mockReset();
  store.updateDoc.mockReset().mockResolvedValue(undefined);
});

describe('saveWritingRubricToLibrary', () => {
  it('updates the Writing library item and the library rubric', async () => {
    seed(graded(rubric()), rubric({ id: 'lib-1', createdAt: 7 }));
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: false });
    expect(store.updateDoc).toHaveBeenCalledWith(
      { path: ITEM },
      {
        'grading.rubricSnapshot': expect.objectContaining({
          id: 'r1',
          title: 'v2',
        }),
        updatedAt: expect.any(Number),
      }
    );
    expect(store.setDoc).toHaveBeenCalledWith(
      { path: LIBRARY },
      expect.objectContaining({ id: 'lib-1', title: 'v2', createdAt: 7 })
    );
  });

  it('keeps a newer edit in either place and still updates the other', async () => {
    seed(graded(rubric({ title: 'newer' })), rubric({ id: 'lib-1' }));
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: true });
    expect(store.updateDoc).not.toHaveBeenCalled();
    expect(store.setDoc).toHaveBeenCalledTimes(1);

    store.setDoc.mockClear();
    seed(graded(rubric()), rubric({ id: 'lib-1', title: 'newer' }));
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: true });
    expect(store.updateDoc).toHaveBeenCalledTimes(1);
    expect(store.setDoc).not.toHaveBeenCalled();
  });

  it('does not take untrimmed sample responses for a newer edit', async () => {
    const untrimmed = [' A strong lead ', ' '];
    seed(graded(rubric({}, untrimmed)), rubric({ id: 'lib-1' }, untrimmed));
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: false });
    expect(store.updateDoc).toHaveBeenCalledTimes(1);
    expect(store.setDoc).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['gained', [...rubric().criteria, { ...rubric().criteria[0], id: 'c2' }]],
    ['lost', []],
  ])('keeps an item whose rubric %s a category', async (_, criteria) => {
    seed(graded(rubric({ criteria })), null);
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: true });
    expect(store.updateDoc).not.toHaveBeenCalled();
  });

  it('keeps an item edited while the save was running', async () => {
    seed(graded(rubric()), null);
    store.beforeTransaction.mockImplementation(() =>
      seed(graded(rubric({ title: 'newer' })), null)
    );
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: true });
    expect(store.updateDoc).not.toHaveBeenCalled();
  });

  it.each([
    ['is gone', null],
    ['is graded with points now', { mode: 'points', points: 5 } as const],
    ['has another rubric now', graded(rubric({ id: 'r2' }))],
  ])('writes nothing to an item that %s', async (_, item) => {
    seed(item, null);
    expect(await save(rubric({ title: 'v2' }))).toEqual({ kept: false });
    expect(store.updateDoc).not.toHaveBeenCalled();
    expect(store.setDoc).not.toHaveBeenCalled();
  });

  it('syncs the library on a retry after the assignment save threw', async () => {
    const edited = rubric({ title: 'v2' });
    const source = {
      uid: 't1',
      sessionId: 's-threw',
      itemId: 'w1',
      rubricId: 'lib-1',
    };
    seed(graded(rubric()), rubric({ id: 'lib-1' }));
    rememberReplacedWritingRubric({ ...source, before: rubric() });
    expect(
      await saveWritingRubricToLibrary({
        ...source,
        before: edited,
        edited,
      })
    ).toEqual({ kept: false });
    expect(store.updateDoc).toHaveBeenCalledTimes(1);
    expect(store.setDoc).toHaveBeenCalledTimes(1);
  });

  it('reports a failed library save and finishes it on a retry', async () => {
    const edited = rubric({ title: 'v2' });
    seed(graded(rubric()), null);
    store.updateDoc.mockRejectedValueOnce(new Error('offline'));
    await expect(save(edited)).rejects.toThrow(
      'Rubric saved to this assignment. Your library did not update. Try again.'
    );
    expect(
      await saveWritingRubricToLibrary({
        uid: 't1',
        sessionId: 's1',
        itemId: 'w1',
        rubricId: 'lib-1',
        before: edited,
        edited,
      })
    ).toEqual({ kept: false });
    expect(store.updateDoc).toHaveBeenCalledTimes(2);
  });
});
