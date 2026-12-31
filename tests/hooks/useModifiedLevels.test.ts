import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { QuizResponse, QuizSession } from '@/types';

type Listener = {
  next: (snap: { exists: () => boolean; data: () => unknown }) => void;
  error: (err: { code: string }) => void;
};
const { listeners, stopped, pointer } = vi.hoisted(() => {
  const pointer: { current: unknown } = { current: undefined };
  return {
    listeners: new Map<string, unknown[]>(),
    stopped: [] as string[],
    pointer,
  };
});

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: { uid: 'me' } },
}));
vi.mock('@/utils/serverTime', () => ({ getServerNow: () => Date.now() }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: (
    _uid: unknown,
    _id: unknown,
    enabled: boolean
  ) => (enabled ? pointer.current : null),
}));
vi.mock('firebase/firestore', () => ({
  doc: (_base: unknown, ...path: string[]) => path.join('/'),
  deleteDoc: vi.fn(),
  onSnapshot: (
    ref: string,
    next: Listener['next'],
    error: Listener['error']
  ) => {
    listeners.set(ref, [...(listeners.get(ref) ?? []), { next, error }]);
    return () => stopped.push(ref);
  },
}));

import { useStudentModifiedSession } from '@/hooks/useModifiedLevels';

const PERIODS = ['p1'];
const LEVEL1 = 'modified/level1';
const LEVEL2 = 'modified/level2';
const latest = (ref: string) => listeners.get(ref)?.at(-1) as Listener;
const send = (ref: string, questions: unknown[]) =>
  act(() =>
    latest(ref).next({ exists: () => true, data: () => ({ questions }) })
  );

const session = (extra: Partial<QuizSession> = {}) =>
  ({
    id: 's1',
    assignmentId: 's1',
    teacherUid: 't1',
    modifiedHidden: true,
    publicQuestions: [{ id: 'q1', type: 'FIB', text: 'Hard', timeLimit: 0 }],
    ...extra,
  }) as QuizSession;

interface RenderProps {
  r: Partial<QuizResponse> | null;
  s?: QuizSession;
}

const render = (
  s: QuizSession | null = session(),
  response: Partial<QuizResponse> | null = null,
  isStudentRole = true
) =>
  renderHook<ReturnType<typeof useStudentModifiedSession>, RenderProps>(
    (p) =>
      useStudentModifiedSession(
        p.s ?? s,
        p.r as QuizResponse | null,
        isStudentRole,
        PERIODS
      ),
    { initialProps: { r: response } }
  );

beforeEach(() => {
  listeners.clear();
  stopped.length = 0;
  pointer.current = undefined;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useStudentModifiedSession', () => {
  it('reads nothing while the session still publishes the wording', () => {
    pointer.current = { override: { modifiedQuestions: true } };
    const s = session({ modifiedHidden: undefined });
    const { result } = render(s);
    expect(result.current).toEqual({ session: s, pending: false });
    expect(listeners.size).toBe(0);
  });

  it('holds the quiz until the pointer answers, then lets an unmodified student in', () => {
    const { result, rerender } = render();
    expect(result.current.pending).toBe(true);
    pointer.current = null;
    rerender({ r: null });
    expect(result.current.pending).toBe(false);
    expect(listeners.size).toBe(0);
  });

  it('holds a Level 1 student until their wording is in, and never asks for Level 2', () => {
    pointer.current = { override: { modifiedQuestions: true } };
    const { result } = render();
    expect(result.current.pending).toBe(true);
    expect([...listeners.keys()]).toEqual([LEVEL1]);
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier' }]);
    expect(result.current.pending).toBe(false);
    expect(result.current.session?.publicQuestions[0].modifiedText).toBe(
      'Easier'
    );
  });

  it('waits for both levels for a Level 2 student', () => {
    pointer.current = {
      override: { modifiedQuestions: true, modificationLevel: 2 },
    };
    const { result } = render();
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier' }]);
    expect(result.current.pending).toBe(true);
    send(LEVEL2, [{ id: 'q1', modifiedLevel2: { text: 'Easiest' } }]);
    expect(result.current.pending).toBe(false);
    expect(result.current.session?.publicQuestions[0]).toMatchObject({
      modifiedText: 'Easier',
      modifiedLevel2: { text: 'Easiest' },
    });
  });

  it('uses the level saved on the response, without waiting for the pointer', () => {
    const { result } = render(session(), { modificationLevel: 1 });
    expect([...listeners.keys()]).toEqual([LEVEL1]);
    send(LEVEL1, []);
    expect(result.current.pending).toBe(false);
  });

  it('waits for the class’s questions before asking for the wording', () => {
    pointer.current = { override: { modifiedQuestions: true } };
    render(session({ publicQuestions: [] }));
    expect(listeners.size).toBe(0);
  });

  it('fills numbers into modified wording of a calculated question', () => {
    pointer.current = { override: { modifiedQuestions: true } };
    const raw = {
      id: 'q1',
      type: 'FIB',
      text: 'What is {a} doubled?',
      timeLimit: 0,
      calcVariables: [{ name: 'a', min: 4, max: 4, decimals: 0 }],
      calcSeed: 'seed',
    };
    const { result } = render(
      session({
        publicQuestions: [
          { ...raw, text: 'What is 4 doubled?', calcUnfilled: raw },
        ] as unknown as QuizSession['publicQuestions'],
      }),
      { _responseKey: 'me', studentUid: 'me' }
    );
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Double {a}' }]);
    expect(result.current.session?.publicQuestions[0]).toMatchObject({
      text: 'What is 4 doubled?',
      modifiedText: 'Double 4',
    });
  });

  it('tries a refused read again and keeps the quiz held meanwhile', () => {
    vi.useFakeTimers();
    pointer.current = { override: { modifiedQuestions: true } };
    const { result } = render();
    act(() => latest(LEVEL1).error({ code: 'permission-denied' }));
    expect(result.current.pending).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(listeners.get(LEVEL1)).toHaveLength(2);
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier' }]);
    expect(result.current.pending).toBe(false);
  });

  it('opens the quiz after the last refused try', () => {
    vi.useFakeTimers();
    pointer.current = { override: { modifiedQuestions: true } };
    const { result } = render();
    for (let i = 0; i < 4; i += 1) {
      act(() => latest(LEVEL1).error({ code: 'permission-denied' }));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    }
    expect(listeners.get(LEVEL1)).toHaveLength(4);
    expect(result.current.pending).toBe(false);
  });

  const inClass = (state: 'open' | 'paused') =>
    session({
      questionsInContent: true,
      periodAccess: { p1: { state } },
    } as unknown as Partial<QuizSession>);
  const refuseUntilItGivesUp = () => {
    for (let i = 0; i < 4; i += 1) {
      act(() => latest(LEVEL1).error({ code: 'permission-denied' }));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    }
  };

  it('keeps loaded wording through a refusal and listens again when the class reopens', () => {
    vi.useFakeTimers();
    pointer.current = { override: { modifiedQuestions: true } };
    const { result, rerender } = render(inClass('open'));
    const wording = () =>
      result.current.session?.publicQuestions[0].modifiedText;
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier' }]);
    rerender({ r: null, s: inClass('paused') });
    refuseUntilItGivesUp();
    expect(wording()).toBe('Easier');
    expect(result.current.pending).toBe(false);
    const before = listeners.get(LEVEL1)?.length ?? 0;
    rerender({ r: null, s: inClass('open') });
    expect(listeners.get(LEVEL1)).toHaveLength(before + 1);
    expect(wording()).toBe('Easier');
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier, fixed' }]);
    expect(wording()).toBe('Easier, fixed');
  });

  it('holds the quiz again when the class reopens after a first load that was refused', () => {
    vi.useFakeTimers();
    pointer.current = { override: { modifiedQuestions: true } };
    const { result, rerender } = render(inClass('paused'));
    refuseUntilItGivesUp();
    expect(result.current.pending).toBe(false);
    rerender({ r: null, s: inClass('open') });
    expect(result.current.pending).toBe(true);
    send(LEVEL1, [{ id: 'q1', modifiedText: 'Easier' }]);
    expect(result.current.pending).toBe(false);
  });
});
