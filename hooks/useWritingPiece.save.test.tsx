import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWritingPiece } from './useWritingPiece';

const SERVER = {
  status: 'draft',
  tabId: 'other',
  classId: 'c1',
  saveCount: 1,
  html: '',
  logChunk: 0,
  summary: { wordCount: 0, savedAt: 0 },
};

const state = vi.hoisted(() => ({
  updates: [] as Record<string, unknown>[],
  listened: true,
}));

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => () =>
    Promise.resolve({ data: { logChunk: 0, logs: [''] } }),
}));
vi.mock('firebase/firestore', () => {
  const snap = (exists: boolean) => ({
    exists: () => exists,
    data: () => (exists ? SERVER : undefined),
  });
  return {
    doc: () => ({}),
    getDoc: () => Promise.resolve(snap(state.listened)),
    getDocFromServer: () => Promise.resolve(snap(state.listened)),
    runTransaction: (
      _db: unknown,
      run: (tx: { get: () => Promise<unknown> }) => Promise<unknown>
    ) => run({ get: () => Promise.resolve(snap(true)) }),
    onSnapshot: (_ref: unknown, next: (s: unknown) => void) => {
      next(snap(state.listened));
      return () => undefined;
    },
    serverTimestamp: () => 'now',
    writeBatch: () => ({
      update: (_ref: unknown, patch: Record<string, unknown>) =>
        state.updates.push(patch),
      set: vi.fn(),
      commit: () => Promise.resolve(),
    }),
  };
});

const mount = () =>
  renderHook(
    (props: { closed: boolean }) =>
      useWritingPiece({
        sessionId: 's1',
        studentUid: 'stu',
        allowPaste: false,
        closed: props.closed,
      }),
    { initialProps: { closed: false } }
  );

beforeEach(() => {
  window.localStorage.clear();
  state.updates = [];
  state.listened = true;
});

describe('useWritingPiece opening', () => {
  it('starts while the page listener still reports the new piece as missing', async () => {
    state.listened = false;
    const hook = mount();
    expect(hook.result.current.holding).toBe(false);
    await act(() => hook.result.current.start());
    expect(hook.result.current.notice).toBeNull();
    expect(hook.result.current.holding).toBe(true);
  });
});
