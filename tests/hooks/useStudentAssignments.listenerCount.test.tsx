import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useStudentAssignments } from '@/hooks/useStudentAssignments';

interface WhereConstraint {
  __where: { field: string; op: string; value: unknown };
}

vi.mock('firebase/firestore', async () => {
  const actual =
    await vi.importActual<typeof import('firebase/firestore')>(
      'firebase/firestore'
    );
  return {
    ...actual,
    collection: vi.fn((_db: unknown, name: string) => ({ __name: name })),
    query: vi.fn((ref: unknown, ...constraints: unknown[]) => ({
      ...(ref as object),
      __constraints: constraints,
    })),
    where: vi.fn(
      (field: string, op: string, value: unknown): WhereConstraint => ({
        __where: { field, op, value },
      })
    ),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    onSnapshot: vi.fn(),
  };
});

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
}));

interface FakeDoc {
  id: string;
  data: Record<string, unknown>;
}

interface QueryRef {
  __name?: string;
  __constraints?: unknown[];
}

interface FakeSnapshot {
  docs: { id: string; data: () => Record<string, unknown> }[];
}
type SnapshotCallback = (snap: FakeSnapshot) => void;

function statusEqualityOf(ref: QueryRef): string | null {
  for (const c of ref.__constraints ?? []) {
    const w = (c as Partial<WhereConstraint>).__where;
    if (w && w.field === 'status' && w.op === '==') {
      return typeof w.value === 'string' ? w.value : null;
    }
  }
  return null;
}

function deliverDocsByCollection(
  byCollection: Record<string, FakeDoc[]>
): void {
  const impl = (ref: unknown, onNext: SnapshotCallback): (() => void) => {
    const queryRef = ref as QueryRef;
    const name = queryRef.__name ?? '';
    const statusEq = statusEqualityOf(queryRef);
    const docs = (byCollection[name] ?? [])
      .filter((d) => statusEq === null || d.data.status === statusEq)
      .map((d) => ({
        id: d.id,
        data: () => d.data,
      }));
    onNext({ docs });
    return () => undefined;
  };
  vi.mocked(firestore.onSnapshot).mockImplementation(
    impl as unknown as typeof firestore.onSnapshot
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useStudentAssignments — bounded per-status listener plan (F8)', () => {
  it('opens one listener per (kind, channel, shape, status) — 25 for the current config', async () => {
    deliverDocsByCollection({});

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    expect(vi.mocked(firestore.onSnapshot)).toHaveBeenCalledTimes(25);
  });

  it('cleans up every listener on unmount', async () => {
    const unsubscribe = vi.fn();
    vi.mocked(firestore.onSnapshot).mockImplementation(((
      _ref: unknown,
      onNext: SnapshotCallback
    ) => {
      onNext({ docs: [] });
      return unsubscribe;
    }) as unknown as typeof firestore.onSnapshot);

    const { result, unmount } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const opened = vi.mocked(firestore.onSnapshot).mock.calls.length;
    expect(opened).toBe(25);
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(opened);
  });

  it('surfaces both multi-value quiz active statuses via their per-status listeners', async () => {
    deliverDocsByCollection({
      quiz_sessions: [
        {
          id: 'q-waiting',
          data: {
            quizTitle: 'Waiting Quiz',
            classIds: ['c1'],
            status: 'waiting',
            createdAt: 300,
          },
        },
        {
          id: 'q-active',
          data: {
            quizTitle: 'Active Quiz',
            classIds: ['c1'],
            status: 'active',
            createdAt: 200,
          },
        },
      ],
    });

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const active = result.current.assignments.filter(
      (a) => a.kind === 'quiz' && a.channel === 'active'
    );
    const activeIds = active.map((a) => a.sessionId).sort();
    expect(activeIds).toEqual(['q-active', 'q-waiting']);
  });

  it('keeps a paused quiz listed as active and marks it paused (AB-150)', async () => {
    deliverDocsByCollection({
      quiz_sessions: [
        {
          id: 'q-paused',
          data: {
            quizTitle: 'Paused Quiz',
            classIds: ['c1'],
            status: 'paused',
            sessionMode: 'teacher',
            startedAt: 50,
            currentQuestionIndex: 2,
            createdAt: 100,
          },
        },
        {
          id: 'q-unstarted',
          data: {
            quizTitle: 'Assigned Quiz',
            classIds: ['c1'],
            status: 'paused',
            startedAt: null,
            createdAt: 90,
          },
        },
      ],
    });

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const row = result.current.assignments.find(
      (a) => a.sessionId === 'q-paused'
    );
    expect(row?.channel).toBe('active');
    expect(row?.held).toBe('paused');
    const unstarted = result.current.assignments.find(
      (a) => a.sessionId === 'q-unstarted'
    );
    expect(unstarted?.channel).toBe('active');
    expect(unstarted?.held).toBe('not-open');
    expect(row?.live).toBeUndefined();
  });

  it('never reads a doc whose status no active/ended listener filters for', async () => {
    deliverDocsByCollection({
      quiz_sessions: [
        {
          id: 'q-active',
          data: {
            quizTitle: 'Active Quiz',
            classIds: ['c1'],
            status: 'active',
            createdAt: 200,
          },
        },
        {
          id: 'q-archived',
          data: {
            quizTitle: 'Archived Quiz',
            classIds: ['c1'],
            status: 'archived',
            createdAt: 50,
          },
        },
      ],
    });

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const activeIds = result.current.assignments
      .filter((a) => a.kind === 'quiz' && a.channel === 'active')
      .map((a) => a.sessionId);
    expect(activeIds).toContain('q-active');
    expect(activeIds).not.toContain('q-archived');
    const allIds = result.current.assignments.map((a) => a.sessionId);
    expect(allIds).not.toContain('q-archived');
  });
});

describe('useStudentAssignments — class id chunking', () => {
  it('never passes more than 30 class ids to an in/array-contains-any clause', async () => {
    deliverDocsByCollection({});
    const classIds = Array.from({ length: 35 }, (_, i) => `c${i}`);

    const { result } = renderHook(() => useStudentAssignments({ classIds }));

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const disjunctive = vi
      .mocked(firestore.where)
      .mock.calls.filter(([, op]) => op === 'in' || op === 'array-contains-any')
      .map(([, , value]) => value as string[]);
    expect(disjunctive.length).toBeGreaterThan(0);
    expect(Math.max(...disjunctive.map((v) => v.length))).toBeLessThanOrEqual(
      30
    );
    expect(new Set(disjunctive.flat())).toEqual(new Set(classIds));
  });
});
