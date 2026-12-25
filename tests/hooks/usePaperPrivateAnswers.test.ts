import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizResponse } from '@/types';

interface Listener {
  path: string;
  next: (snap: {
    forEach: (fn: (d: { id: string; data: () => unknown }) => void) => void;
  }) => void;
  error: (err: Error) => void;
  unsubscribe: ReturnType<typeof vi.fn>;
}

const listeners: Listener[] = [];

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segments: string[]) => segments.join('/'),
  onSnapshot: (
    path: string,
    next: Listener['next'],
    error: Listener['error']
  ) => {
    const unsubscribe = vi.fn();
    listeners.push({ path, next, error, unsubscribe });
    return unsubscribe;
  },
}));

import { usePaperPrivateAnswers } from '@/hooks/usePaperPrivateAnswers';

const response = (key: string) =>
  ({
    studentUid: key,
    answers: [{ questionId: 'q1', answer: '', paperTranscript: 'ready' }],
  }) as unknown as QuizResponse;

const responses = [response('a'), response('b')];

const snapshot = (docs: Record<string, unknown>) => ({
  forEach: (fn: (d: { id: string; data: () => unknown }) => void) =>
    Object.entries(docs).forEach(([id, value]) =>
      fn({ id, data: () => value })
    ),
});

const listenerFor = (key: string) => {
  const found = listeners.find((l) => l.path.includes(`/responses/${key}/`));
  if (!found) throw new Error(`no listener for ${key}`);
  return found;
};

const denied = new Error('permission-denied');

describe('usePaperPrivateAnswers on a failed read', () => {
  beforeEach(() => {
    listeners.length = 0;
  });

  it('stays empty when every read fails', () => {
    const { result } = renderHook(() =>
      usePaperPrivateAnswers('s1', responses, true)
    );
    act(() => listeners.forEach((l) => l.error(denied)));
    expect(listeners).toHaveLength(2);
    expect(result.current.size).toBe(0);
  });

  it('keeps the answers from the responses that did load', () => {
    const { result } = renderHook(() =>
      usePaperPrivateAnswers('s1', responses, true)
    );
    act(() => {
      listenerFor('a').error(denied);
      listenerFor('b').next(snapshot({ q1: { transcript: 'b text' } }));
    });
    expect([...result.current.keys()]).toEqual(['b::q1']);
  });

  it('keeps the last loaded answers when a listener fails later', () => {
    const { result } = renderHook(() =>
      usePaperPrivateAnswers('s1', responses, true)
    );
    act(() =>
      listenerFor('a').next(snapshot({ q1: { transcript: 'a text' } }))
    );
    act(() => listenerFor('a').error(denied));
    expect(result.current.get('a::q1')).toEqual({ transcript: 'a text' });
  });

  it('does not show another session its answers after that read fails', () => {
    const { result, rerender, unmount } = renderHook(
      ({ sessionId }) => usePaperPrivateAnswers(sessionId, responses, true),
      { initialProps: { sessionId: 's1' } }
    );
    act(() =>
      listenerFor('a').next(snapshot({ q1: { transcript: 'a text' } }))
    );
    const first = listeners.splice(0);
    rerender({ sessionId: 's2' });
    first.forEach((l) => expect(l.unsubscribe).toHaveBeenCalledTimes(1));
    act(() => listeners.forEach((l) => l.error(denied)));
    expect(result.current.size).toBe(0);
    unmount();
    listeners.forEach((l) => expect(l.unsubscribe).toHaveBeenCalledTimes(1));
  });
});
