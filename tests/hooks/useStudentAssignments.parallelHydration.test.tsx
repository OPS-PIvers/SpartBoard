import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useStudentAssignments } from '@/hooks/useStudentAssignments';

vi.mock('firebase/firestore', async () => {
  const actual =
    await vi.importActual<typeof import('firebase/firestore')>(
      'firebase/firestore'
    );
  return {
    ...actual,
    collection: vi.fn((_db: unknown, ...segments: string[]) => ({
      __name: segments.join('/'),
    })),
    query: vi.fn((ref: unknown) => ({ ...(ref as object) })),
    where: vi.fn(() => ({})),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    onSnapshot: vi.fn(),
    doc: vi.fn((_db: unknown, _collectionName: string, id: string) => ({
      __id: id,
    })),
    getDoc: vi.fn(),
  };
});

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/utils/studentLoadIssue', () => ({
  reportStudentLoadIssue: vi.fn(),
}));

type Snapshot = Awaited<ReturnType<typeof firestore.getDoc>>;
interface PendingRead {
  id: string;
  resolve: (snap: Snapshot) => void;
  reject: (err: unknown) => void;
}

let reads: PendingRead[] = [];

const readsFor = (id: string) => reads.filter((r) => r.id === id);

const found = (title: string, createdAt = 1): Snapshot =>
  ({
    exists: () => true,
    data: () => ({ title, classIds: ['other-class'], createdAt }),
  }) as unknown as Snapshot;

const missing = { exists: () => false } as unknown as Snapshot;

function servePointers(sessionIds: string[]) {
  vi.mocked(firestore.onSnapshot).mockImplementation(((
    ref: { __name: string },
    onNext: (snap: { docs: { id: string; data: () => object }[] }) => void
  ) => {
    onNext({
      docs: ref.__name.startsWith('student_assignments/')
        ? sessionIds.map((id) => ({
            id: `pointer-${id}`,
            data: () => ({
              kind: 'guided-learning',
              sessionId: id,
              teacherUid: 't1',
              classId: 'c1',
              createdAt: 100,
              updatedAt: 100,
            }),
          }))
        : [],
    });
    return () => undefined;
  }) as unknown as typeof firestore.onSnapshot);
}

const renderAssignments = () =>
  renderHook(
    ({ studentUid }: { studentUid: string }) =>
      useStudentAssignments({ classIds: ['c1'], studentUid }),
    { initialProps: { studentUid: 'student-a' } }
  );

const settle = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  reads = [];
  vi.mocked(firestore.getDoc).mockImplementation(
    ((ref: { __id: string }) =>
      new Promise<Snapshot>((resolve, reject) => {
        reads.push({ id: ref.__id, resolve, reject });
      })) as unknown as typeof firestore.getDoc
  );
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('useStudentAssignments: parallel pointer hydration', () => {
  it('starts every session read at once', () => {
    const ids = Array.from({ length: 11 }, (_, i) => `s${i}`);
    servePointers(ids);
    renderAssignments();
    expect(reads.map((r) => r.id)).toEqual(ids);
  });

  it('keeps the good row, caches the missing one and leaves the failed one uncached', async () => {
    servePointers(['fails', 'gone', 'good']);
    const { result } = renderAssignments();
    expect(reads).toHaveLength(3);

    await settle(() => {
      readsFor('fails')[0].reject({ code: 'unavailable' });
      readsFor('gone')[0].resolve(missing);
      readsFor('good')[0].resolve(found('Good'));
    });

    expect(result.current.assignments.map((a) => a.sessionId)).toEqual([
      'good',
    ]);
    expect(result.current.hasErrors).toBe(true);
    expect(readsFor('fails')).toHaveLength(2);
    expect(readsFor('gone')).toHaveLength(1);
    expect(readsFor('good')).toHaveLength(1);

    await settle(() => readsFor('fails')[1].resolve(found('Recovered')));
    expect(result.current.assignments.map((a) => a.sessionId).sort()).toEqual([
      'fails',
      'good',
    ]);
  });

  it('gives the same list whichever order the reads finish in', async () => {
    const ids = ['s0', 's1', 's2', 's3'];
    const listFor = async (finishOrder: string[]) => {
      reads = [];
      servePointers(ids);
      const { result, unmount } = renderAssignments();
      expect(reads).toHaveLength(ids.length);
      for (const id of finishOrder) {
        await settle(() => readsFor(id)[0].resolve(found('Same title')));
      }
      const list = result.current.assignments;
      unmount();
      return list;
    };
    const forward = await listFor(ids);
    expect(forward.map((a) => a.sessionId)).toEqual(ids);
    expect(await listFor([...ids].reverse())).toEqual(forward);
  });

  it("shows a session no class query returned under the pointer's class", async () => {
    servePointers(['s0']);
    const { result } = renderAssignments();
    await settle(() => readsFor('s0')[0].resolve(found('Targeted')));
    expect(result.current.assignments).toHaveLength(1);
    expect(result.current.assignments[0].classIds).toEqual(['c1']);
  });

  it.each(['uid change', 'retry'])(
    'drops results still on the way at a %s and reads them again',
    async (change) => {
      servePointers(['s0', 's1']);
      const { result, rerender } = renderAssignments();
      expect(reads).toHaveLength(2);
      await settle(() => readsFor('s0')[0].resolve(found('Stale')));

      await settle(() => {
        if (change === 'retry') result.current.retry();
        else rerender({ studentUid: 'student-b' });
      });
      expect(reads.map((r) => r.id)).toEqual(['s0', 's1', 's0', 's1']);

      await settle(() => readsFor('s1')[0].reject({ code: 'unavailable' }));
      expect(result.current.assignments).toEqual([]);
      expect(result.current.hasErrors).toBe(false);

      await settle(() => {
        readsFor('s0')[1].resolve(found('Fresh 0', 2));
        readsFor('s1')[1].resolve(found('Fresh 1', 1));
      });
      expect(result.current.assignments.map((a) => a.title)).toEqual([
        'Fresh 0',
        'Fresh 1',
      ]);
      expect(reads).toHaveLength(4);
    }
  );

  it('ignores reads that finish after unmount', async () => {
    servePointers(['s0', 's1']);
    const { result, unmount } = renderAssignments();
    expect(reads).toHaveLength(2);
    unmount();
    await settle(() => {
      readsFor('s0')[0].resolve(found('Late'));
      readsFor('s1')[0].resolve(found('Late'));
    });
    expect(result.current.assignments).toEqual([]);
    expect(reads).toHaveLength(2);
  });
});
