import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  session: undefined as Record<string, unknown> | undefined,
  writes: [] as Array<[string, Record<string, unknown>]>,
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  getDoc: vi.fn(() => Promise.resolve({ data: () => store.session })),
  writeBatch: () => {
    const ops: Array<[string, Record<string, unknown>]> = [];
    return {
      update: (p: string, f: Record<string, unknown>) => ops.push([p, f]),
      commit: () => {
        store.writes.push(...ops);
        return Promise.resolve();
      },
    };
  },
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
const sync = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/utils/pointerWindowSync', () => ({ syncPointerWindows: sync }));
vi.mock('@/hooks/useQuizSession', () => ({
  QUIZ_SESSIONS_COLLECTION: 'quiz_sessions',
}));
vi.mock('@/hooks/quizAssignments/writers', () => ({
  QUIZ_ASSIGNMENTS_COLLECTION: 'quiz_assignments',
}));

import { liftExpiredQuizClose } from '@/hooks/quizAssignments/liftExpiredClose';

const NOW = 1_000_000;
const targets = vi.fn();

beforeEach(() => {
  store.session = undefined;
  store.writes = [];
  vi.clearAllMocks();
});

describe('liftExpiredQuizClose', () => {
  it('clears a passed quiz-wide close on both records and the student copies', async () => {
    store.session = { closeAt: NOW - 1 };
    await expect(liftExpiredQuizClose('t1', 'a1', targets, NOW)).resolves.toBe(
      true
    );
    expect(store.writes).toEqual([
      ['quiz_sessions/a1', { closeAt: null }],
      ['users/t1/quiz_assignments/a1', { closeAt: null }],
    ]);
    expect(sync).toHaveBeenCalledWith(
      targets,
      expect.objectContaining({ uid: 't1', assignmentId: 'a1', kind: 'quiz' }),
      { closeAt: null },
      { closeAt: 'all', futureOpenAt: false }
    );
  });

  it('leaves a close that is still ahead, and a quiz with none', async () => {
    store.session = { closeAt: NOW + 1 };
    await expect(liftExpiredQuizClose('t1', 'a1', targets, NOW)).resolves.toBe(
      false
    );
    store.session = {};
    await expect(liftExpiredQuizClose('t1', 'a1', targets, NOW)).resolves.toBe(
      false
    );
    expect(store.writes).toEqual([]);
    expect(sync).not.toHaveBeenCalled();
  });
});
