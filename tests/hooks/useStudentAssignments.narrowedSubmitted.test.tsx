import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useStudentAssignments } from '@/hooks/useStudentAssignments';

// A class narrowed to picked students after the class took the quiz must not hide it from students who submitted.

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
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({
      __docPath: segments.join('/'),
    })),
    getDoc: vi.fn(),
  };
});

vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));

type Docs = Record<string, { id: string; data: Record<string, unknown> }[]>;

function rig(collections: Docs, docsByPath: Record<string, unknown>) {
  vi.mocked(firestore.onSnapshot).mockImplementation(((
    ref: { __name?: string; __constraints?: unknown[] },
    onNext: (s: unknown) => void
  ) => {
    const statusEq = (ref.__constraints ?? [])
      .map(
        (c) => (c as { __where?: { field: string; value: unknown } }).__where
      )
      .find((w) => w?.field === 'status')?.value;
    const docs = (collections[ref.__name ?? ''] ?? [])
      .filter((d) => statusEq === undefined || d.data.status === statusEq)
      .map((d) => ({ id: d.id, data: () => d.data }));
    onNext({ docs });
    return () => undefined;
  }) as unknown as typeof firestore.onSnapshot);
  vi.mocked(firestore.getDoc).mockImplementation(((ref: {
    __docPath?: string;
  }) => {
    const data = docsByPath[ref.__docPath ?? ''];
    return Promise.resolve({
      exists: () => data !== undefined,
      data: () => data,
    });
  }) as unknown as typeof firestore.getDoc);
}

// Shape of Sarah Cole's Week 4 quiz: two classes, P7 later narrowed to one picked student.
const narrowedSession = {
  quizTitle: 'Novel Study Week 4',
  classIds: ['p4', 'p7'],
  studentTargetClassIds: ['p7'],
  individualTargeting: false,
  status: 'ended',
  endedAt: 200,
  scoreVisibility: 'score-and-responses',
  scorePublishedAt: 300,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useStudentAssignments: class narrowed after students submitted', () => {
  it('keeps the published quiz for a student in the narrowed class who submitted', async () => {
    rig(
      { quiz_sessions: [{ id: 'q1', data: narrowedSession }] },
      { 'quiz_sessions/q1/responses/student-a': { status: 'completed' } }
    );
    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['p7'], studentUid: 'student-a' })
    );
    await waitFor(() =>
      expect(result.current.assignments.map((a) => a.sessionId)).toEqual(['q1'])
    );
    expect(result.current.assignments[0].gradingState).toBe('graded');
  });

  it('still hides it from a classmate who never submitted', async () => {
    rig(
      { quiz_sessions: [{ id: 'q1', data: narrowedSession }] },
      { 'quiz_sessions/q1/responses/student-b': { status: 'in-progress' } }
    );
    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['p7'], studentUid: 'student-b' })
    );
    await waitFor(() => expect(result.current.loadState).toBe('ready'));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.assignments).toEqual([]);
  });

  it('keeps hiding it from a submitted student the teacher skipped', async () => {
    rig(
      {
        quiz_sessions: [{ id: 'q1', data: narrowedSession }],
        'student_assignments/student-a/items': [
          {
            id: 'q1',
            data: { kind: 'quiz', sessionId: 'q1', excluded: true },
          },
        ],
      },
      { 'quiz_sessions/q1/responses/student-a': { status: 'completed' } }
    );
    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['p7'], studentUid: 'student-a' })
    );
    await waitFor(() => expect(result.current.loadState).toBe('ready'));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.assignments).toEqual([]);
  });
});

describe('useStudentAssignments: narrowed class when pointers fail to load', () => {
  it('keeps hiding the row, since a skip may live on the unread pointer', async () => {
    rig(
      { quiz_sessions: [{ id: 'q1', data: narrowedSession }] },
      { 'quiz_sessions/q1/responses/student-a': { status: 'completed' } }
    );
    const ok = vi.mocked(firestore.onSnapshot).getMockImplementation();
    vi.mocked(firestore.onSnapshot).mockImplementation(((
      ref: { __name?: string },
      onNext: (s: unknown) => void,
      onError: (e: unknown) => void
    ) => {
      if (ref.__name?.startsWith('student_assignments')) {
        onError(Object.assign(new Error('denied'), { code: 'unavailable' }));
        return () => undefined;
      }
      return (ok as unknown as (r: unknown, n: unknown) => () => void)(
        ref,
        onNext
      );
    }) as unknown as typeof firestore.onSnapshot);
    const { result } = renderHook(() =>
      useStudentAssignments({ classIds: ['p7'], studentUid: 'student-a' })
    );
    await waitFor(() => expect(result.current.hasErrors).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.assignments).toEqual([]);
  });
});
