// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizSession } from '@/types';
import {
  useAllStudentTimes,
  useOwnStudentTimes,
  useRowsWithOwnTimes,
} from './useStudentTimeDocs';

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'u1' } },
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const path = (parent: unknown, ...segs: string[]) =>
    [...(typeof parent === 'string' ? [parent] : []), ...segs].join('/');
  return {
    ...(await importOriginal<typeof import('firebase/firestore')>()),
    doc: path,
    collection: path,
    getDoc: vi.fn(),
    onSnapshot: vi.fn(),
  };
});

type Listener = {
  path: string;
  next: (snap: unknown) => void;
  fail: (err: unknown) => void;
  stop: ReturnType<typeof vi.fn>;
};
let listeners: Listener[] = [];

const session = (over: Partial<QuizSession> = {}) =>
  ({
    id: 's1',
    studentTimesHidden: true,
    studentAccess: { u1: 100, u2: 200 },
    ...over,
  }) as QuizSession;

beforeEach(() => {
  vi.useFakeTimers();
  listeners = [];
  vi.mocked(onSnapshot).mockImplementation(((
    path: string,
    next: Listener['next'],
    fail: Listener['fail']
  ) => {
    const stop = vi.fn();
    listeners.push({ path, next, fail, stop });
    return stop;
  }) as never);
});
afterEach(() => vi.useRealTimers());

describe('useOwnStudentTimes', () => {
  it("follows the student's own doc and keeps the session's times until it arrives", () => {
    const s = session();
    const { result, unmount } = renderHook(() => useOwnStudentTimes('s1', s));
    expect(listeners.map((l) => l.path)).toEqual([
      'quiz_sessions/s1/student_times/u1',
    ]);
    expect(result.current.session?.studentAccess?.u1).toBe(100);
    act(() =>
      listeners[0].next({ data: () => ({ studentAccess: { u1: 900 } }) })
    );
    expect(result.current.session?.studentAccess).toEqual({ u1: 900, u2: 200 });
    unmount();
    expect(listeners[0].stop).toHaveBeenCalled();
  });

  it("keeps the session's times when the doc is missing or refused, and tries again", () => {
    const s = session();
    const { result } = renderHook(() => useOwnStudentTimes('s1', s));
    act(() => listeners[0].fail(new Error('permission-denied')));
    expect(result.current.session?.studentAccess?.u1).toBe(100);
    act(() => void vi.advanceTimersByTime(1000));
    expect(listeners).toHaveLength(2);
    act(() => listeners[1].next({ data: () => undefined }));
    expect(result.current.session?.studentAccess?.u1).toBe(100);
  });

  it('reads nothing on a session that does not hide times', () => {
    const s = session({ studentTimesHidden: undefined });
    const { result } = renderHook(() => useOwnStudentTimes('s1', s));
    expect(listeners).toHaveLength(0);
    expect(result.current.session).toBe(s);
  });
});

describe('useAllStudentTimes', () => {
  it("gives the teacher every student's doc", () => {
    const s = session();
    const { result } = renderHook(() => useAllStudentTimes('s1', s));
    expect(listeners[0].path).toBe('quiz_sessions/s1/student_times');
    act(() =>
      listeners[0].next({
        docs: [{ id: 'u2', data: () => ({ studentAccess: { u2: 900 } }) }],
      })
    );
    expect(result.current?.studentAccess).toEqual({ u1: 100, u2: 900 });
  });
});

describe('useRowsWithOwnTimes', () => {
  it('puts own times on the rows that hide them and leaves the rest alone', () => {
    const rows = [
      { sessionId: 's1', periodGate: { studentTimesHidden: true } },
      { sessionId: 's2', periodGate: { studentAccess: { u1: 5 } } },
      { sessionId: 's3' },
    ];
    const { result } = renderHook(() => useRowsWithOwnTimes(rows, 'u1'));
    expect(listeners.map((l) => l.path)).toEqual([
      'quiz_sessions/s1/student_times/u1',
    ]);
    act(() =>
      listeners[0].next({ data: () => ({ studentAccess: { u1: 9 } }) })
    );
    expect(result.current[0].periodGate).toMatchObject({
      studentAccess: { u1: 9 },
    });
    expect(result.current.slice(1)).toEqual(rows.slice(1));
  });
});
