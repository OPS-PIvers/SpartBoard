import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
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
    query: vi.fn((ref: unknown, ...constraints: unknown[]) => ({
      ...(ref as object),
      __constraints: constraints,
    })),
    where: vi.fn((field: string, op: string, value: unknown) => ({
      __where: { field, op, value },
    })),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    onSnapshot: vi.fn(),
    doc: vi.fn((_db: unknown, collectionName: string, id: string) => ({
      __docPath: `${collectionName}/${id}`,
    })),
    getDoc: vi.fn(),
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

interface WhereConstraint {
  __where: { field: string; op: string; value: unknown };
}

function statusEqualityOf(ref: QueryRef): string | null {
  for (const c of ref.__constraints ?? []) {
    const w = (c as Partial<WhereConstraint>).__where;
    if (w && w.field === 'status' && w.op === '==') {
      return typeof w.value === 'string' ? w.value : null;
    }
  }
  return null;
}

function makeSnapshotRig() {
  const docsByCollection: Record<string, FakeDoc[]> = {};
  const registrations: {
    name: string;
    statusEq: string | null;
    onNext: SnapshotCallback;
  }[] = [];

  const deliverTo = (reg: (typeof registrations)[number]) => {
    const docs = (docsByCollection[reg.name] ?? [])
      .filter((d) => reg.statusEq === null || d.data.status === reg.statusEq)
      .map((d) => ({ id: d.id, data: () => d.data }));
    reg.onNext({ docs });
  };

  vi.mocked(firestore.onSnapshot).mockImplementation(((
    ref: unknown,
    onNext: SnapshotCallback
  ) => {
    const queryRef = ref as QueryRef;
    const reg = {
      name: queryRef.__name ?? '',
      statusEq: statusEqualityOf(queryRef),
      onNext,
    };
    registrations.push(reg);
    deliverTo(reg);
    return () => {
      const idx = registrations.indexOf(reg);
      if (idx >= 0) registrations.splice(idx, 1);
    };
  }) as unknown as typeof firestore.onSnapshot);

  return {
    setDocs(name: string, docs: FakeDoc[]) {
      docsByCollection[name] = docs;
      for (const reg of registrations) {
        if (reg.name === name) deliverTo(reg);
      }
    },
  };
}

function makeGetDocRig() {
  const byPath: Record<string, FakeDoc | undefined> = {};
  vi.mocked(firestore.getDoc).mockImplementation(((ref: unknown) => {
    const path = (ref as { __docPath?: string }).__docPath ?? '';
    const entry = byPath[path];
    return Promise.resolve({
      exists: () => entry !== undefined,
      data: () => entry?.data,
    });
  }) as unknown as typeof firestore.getDoc);
  return {
    setDoc(path: string, data: Record<string, unknown>) {
      byPath[path] = { id: path, data };
    },
  };
}

function makeFlakyGetDocRig() {
  const byPath: Record<string, FakeDoc | undefined> = {};
  const rejectRemaining: Record<string, number> = {};
  vi.mocked(firestore.getDoc).mockImplementation(((ref: unknown) => {
    const path = (ref as { __docPath?: string }).__docPath ?? '';
    if ((rejectRemaining[path] ?? 0) > 0) {
      rejectRemaining[path] -= 1;
      return Promise.reject(new Error('transient fetch failure'));
    }
    const entry = byPath[path];
    return Promise.resolve({
      exists: () => entry !== undefined,
      data: () => entry?.data,
    });
  }) as unknown as typeof firestore.getDoc);
  return {
    setDoc(path: string, data: Record<string, unknown>) {
      byPath[path] = { id: path, data };
    },
    rejectNextNCalls(path: string, n: number) {
      rejectRemaining[path] = n;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useStudentAssignments — fan-out channel (M17 C1)', () => {
  it('real wiring: studentUid present + zero pointers + no individualTargeting matches the legacy hook output byte-for-byte', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q1',
        data: {
          quizTitle: 'Plain Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
        },
      },
    ]);

    const legacy = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'] })
    );
    const real = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(legacy.result.current.loadState).toBe('ready');
      expect(real.result.current.loadState).toBe('ready');
    });

    expect(real.result.current.assignments).toEqual(
      legacy.result.current.assignments
    );
    expect(real.result.current.hasErrors).toBe(false);
    expect(real.result.current.hasClassErrors).toBe(false);
  });

  it('real wiring: loading state does not wait on the pointer channel beyond its own resolution', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q1',
        data: {
          quizTitle: 'Plain Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });
    expect(result.current.assignments.map((a) => a.sessionId)).toEqual(['q1']);
  });

  it('real wiring: opens exactly one additional listener for the pointer channel (26 total for the current KIND_CONFIG + studentUid)', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', []);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    expect(vi.mocked(firestore.onSnapshot)).toHaveBeenCalledTimes(26);
  });

  it('dedupes by the shared assignment UUID, pointer wins window/override, session wins title', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q-targeted',
        data: {
          quizTitle: 'Targeted Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
          individualTargeting: true,
          openAt: 1000,
          closeAt: 2000,
        },
      },
    ]);
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'q-targeted',
        data: {
          kind: 'quiz',
          sessionId: 'q-targeted',
          teacherUid: 't1',
          classId: 'c1',
          openAt: 1500,
          closeAt: 2500,
          override: { timeMultiplier: 2 },
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    const rows = result.current.assignments.filter(
      (a) => a.sessionId === 'q-targeted'
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Targeted Quiz');
    expect(rows[0].openAt).toBe(1500);
    expect(rows[0].closeAt).toBe(2500);
    expect(rows[0].override).toEqual({ timeMultiplier: 2 });
  });

  it('hides a class-channel session from a student whose pointer is marked excluded', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q-skipped',
        data: {
          quizTitle: 'Class Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
        },
      },
    ]);
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'q-skipped',
        data: {
          kind: 'quiz',
          sessionId: 'q-skipped',
          teacherUid: 't1',
          classId: 'c1',
          excluded: true,
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    expect(
      result.current.assignments.filter((a) => a.sessionId === 'q-skipped')
    ).toHaveLength(0);
  });

  describe('mixed class and student targets (D5b)', () => {
    const mixedSession = {
      id: 'q-mixed',
      data: {
        quizTitle: 'Mixed Quiz',
        classIds: ['c1', 'c2'],
        studentTargetClassIds: ['c2'],
        status: 'active',
        createdAt: 100,
      },
    };
    const pointerDoc = {
      id: 'q-mixed',
      data: {
        kind: 'quiz',
        sessionId: 'q-mixed',
        teacherUid: 't1',
        classId: 'c2',
        createdAt: 100,
        updatedAt: 100,
      },
    };
    const mixedRowsFor = async (classIds: string[], withPointer: boolean) => {
      const rig = makeSnapshotRig();
      makeGetDocRig();
      rig.setDocs('quiz_sessions', [mixedSession]);
      rig.setDocs(
        'student_assignments/student-a/items',
        withPointer ? [pointerDoc] : []
      );
      const { result } = renderHook(() =>
        useStudentAssignments({ classIds, studentUid: 'student-a' })
      );
      await waitFor(() => {
        expect(result.current.loadState).toBe('ready');
      });
      return result.current.assignments.filter(
        (a) => a.sessionId === 'q-mixed'
      );
    };

    it('reaches a student in a whole class through the class channel', async () => {
      expect(await mixedRowsFor(['c1'], false)).toHaveLength(1);
    });

    it('hides it from an unpicked student in the narrowed class', async () => {
      expect(await mixedRowsFor(['c2'], false)).toHaveLength(0);
    });

    it('reaches a picked student in the narrowed class through the pointer', async () => {
      expect(await mixedRowsFor(['c2'], true)).toHaveLength(1);
    });

    it('still reaches a student also enrolled in a whole class', async () => {
      expect(await mixedRowsFor(['c1', 'c2'], false)).toHaveLength(1);
    });
  });

  it('removes an already-rendered class-channel row when individualTargeting arrives late (no pointer for this student)', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q-race',
        data: {
          quizTitle: 'Race Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(
        result.current.assignments.some((a) => a.sessionId === 'q-race')
      ).toBe(true);
    });

    rig.setDocs('quiz_sessions', [
      {
        id: 'q-race',
        data: {
          quizTitle: 'Race Quiz',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
          individualTargeting: true,
        },
      },
    ]);

    await waitFor(() => {
      expect(
        result.current.assignments.some((a) => a.sessionId === 'q-race')
      ).toBe(false);
    });
  });

  it('hydrates a pointer via direct getDoc when the session is in no class-channel bucket (GL has no ended channel)', async () => {
    const rig = makeSnapshotRig();
    const getDocRig = makeGetDocRig();
    rig.setDocs('guided_learning_sessions', []);
    getDocRig.setDoc('guided_learning_sessions/gl-hidden', {
      title: 'Hidden GL',
      classIds: ['c1'],
    });
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'gl-hidden',
        data: {
          kind: 'guided-learning',
          sessionId: 'gl-hidden',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      const row = result.current.assignments.find(
        (a) => a.sessionId === 'gl-hidden'
      );
      expect(row).toBeDefined();
      expect(row?.kind).toBe('guided-learning');
      expect(row?.title).toBe('Hidden GL');
    });
  });

  it("files a paper session with no classIds under the pointer's class", async () => {
    const rig = makeSnapshotRig();
    const getDocRig = makeGetDocRig();
    rig.setDocs('quiz_sessions', []);
    getDocRig.setDoc('quiz_sessions/paper-1', {
      quizTitle: 'Paper test',
      status: 'ended',
      endedAt: 200,
    });
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'paper-1',
        data: {
          kind: 'quiz',
          sessionId: 'paper-1',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: 100,
          updatedAt: 100,
        },
      },
      {
        id: 'paper-2',
        data: {
          kind: 'quiz',
          sessionId: 'paper-2',
          teacherUid: 't1',
          classId: 'c-other',
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);
    getDocRig.setDoc('quiz_sessions/paper-2', {
      quizTitle: 'Other class',
      status: 'ended',
    });

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      const row = result.current.assignments.find(
        (a) => a.sessionId === 'paper-1'
      );
      expect(row?.classIds).toEqual(['c1']);
      expect(row?.channel).toBe('ended');
    });
    expect(
      result.current.assignments.find((a) => a.sessionId === 'paper-2')
        ?.classIds
    ).toEqual([]);
  });

  it('drops a pointer whose session doc is missing entirely (deleted assignment)', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', []);
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'quiz-deleted',
        data: {
          kind: 'quiz',
          sessionId: 'quiz-deleted',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(
      result.current.assignments.some((a) => a.sessionId === 'quiz-deleted')
    ).toBe(false);
  });

  it('race (pointer-before-flag): pointer arrives first, individualTargeting flag arrives late — row survives merged', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q-race-2',
        data: {
          quizTitle: 'Race Quiz 2',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
          openAt: 1000,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(
        result.current.assignments.some((a) => a.sessionId === 'q-race-2')
      ).toBe(true);
    });

    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'q-race-2',
        data: {
          kind: 'quiz',
          sessionId: 'q-race-2',
          teacherUid: 't1',
          classId: 'c1',
          openAt: 1500,
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    await waitFor(() => {
      const row = result.current.assignments.find(
        (a) => a.sessionId === 'q-race-2'
      );
      expect(row?.openAt).toBe(1500);
    });

    rig.setDocs('quiz_sessions', [
      {
        id: 'q-race-2',
        data: {
          quizTitle: 'Race Quiz 2',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
          openAt: 1000,
          individualTargeting: true,
        },
      },
    ]);

    await waitFor(() => {
      const rows = result.current.assignments.filter(
        (a) => a.sessionId === 'q-race-2'
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].openAt).toBe(1500);
      expect(rows[0].title).toBe('Race Quiz 2');
    });
  });

  it('race (flag-before-pointer): individualTargeting flag arrives first, pointer arrives late — row appears merged once the pointer lands', async () => {
    const rig = makeSnapshotRig();
    makeGetDocRig();
    rig.setDocs('quiz_sessions', [
      {
        id: 'q-race-3',
        data: {
          quizTitle: 'Race Quiz 3',
          classIds: ['c1'],
          status: 'active',
          createdAt: 100,
          openAt: 1000,
          individualTargeting: true,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });
    expect(
      result.current.assignments.some((a) => a.sessionId === 'q-race-3')
    ).toBe(false);

    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'q-race-3',
        data: {
          kind: 'quiz',
          sessionId: 'q-race-3',
          teacherUid: 't1',
          classId: 'c1',
          openAt: 1500,
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    await waitFor(() => {
      const rows = result.current.assignments.filter(
        (a) => a.sessionId === 'q-race-3'
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].openAt).toBe(1500);
      expect(rows[0].title).toBe('Race Quiz 3');
    });
  });

  it('a transient getDoc rejection surfaces as an error and is not cached as missing — retry recovers the row', async () => {
    const rig = makeSnapshotRig();
    const getDocRig = makeFlakyGetDocRig();
    rig.setDocs('guided_learning_sessions', []);
    getDocRig.setDoc('guided_learning_sessions/gl-transient', {
      title: 'Transient GL',
      classIds: ['c1'],
    });
    getDocRig.rejectNextNCalls('guided_learning_sessions/gl-transient', 1);
    rig.setDocs('student_assignments/student-a/items', [
      {
        id: 'gl-transient',
        data: {
          kind: 'guided-learning',
          sessionId: 'gl-transient',
          teacherUid: 't1',
          classId: 'c1',
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ]);

    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['c1'], studentUid: 'student-a' })
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
      expect(result.current.hasErrors).toBe(true);
    });
    expect(
      result.current.assignments.some((a) => a.sessionId === 'gl-transient')
    ).toBe(false);

    result.current.retry();

    await waitFor(() => {
      const row = result.current.assignments.find(
        (a) => a.sessionId === 'gl-transient'
      );
      expect(row).toBeDefined();
      expect(row?.title).toBe('Transient GL');
    });
    expect(result.current.hasErrors).toBe(false);
  });

  it('a PIN sign-in token reads no pointers (rules scope it to one session)', async () => {
    makeSnapshotRig();
    makeGetDocRig();
    const { result } = renderHook(() =>
      useStudentAssignments({
        classIds: ['c1', 'c2'],
        studentUid: 'student-a',
        pinLogin: true,
      })
    );
    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });
    const pointerRef = vi
      .mocked(firestore.onSnapshot)
      .mock.calls.map(([ref]) => ref as QueryRef)
      .find((ref) => ref.__name === 'student_assignments/student-a/items');
    expect(pointerRef).toBeUndefined();
  });
});
