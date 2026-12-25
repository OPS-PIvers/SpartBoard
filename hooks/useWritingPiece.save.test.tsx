import { act, renderHook, waitFor } from '@testing-library/react';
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
  refuse: false,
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
      commit: () =>
        state.refuse
          ? Promise.reject(
              Object.assign(new Error('no'), { code: 'permission-denied' })
            )
          : Promise.resolve(),
    }),
  };
});

const mount = (startPaused = false) =>
  renderHook(
    (props: { paused: boolean; closed: boolean }) =>
      useWritingPiece({
        sessionId: 's1',
        studentUid: 'stu',
        allowPaste: false,
        closed: props.closed,
        isPaused: (classId) => props.paused && classId === 'c1',
      }),
    { initialProps: { paused: startPaused, closed: false } }
  );

beforeEach(() => {
  window.localStorage.clear();
  state.updates = [];
  state.listened = true;
  state.refuse = false;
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

describe('useWritingPiece saving', () => {
  it.each(['paused', 'closed'] as const)(
    'sends unsaved words as soon as the class is %s',
    async (gate) => {
      const hook = mount();
      await waitFor(() => expect(hook.result.current.holding).toBe(true));
      const before = state.updates.length;
      act(() => hook.result.current.onEditorChange('<p>last words</p>'));
      hook.rerender({ paused: false, closed: false, [gate]: true });
      await waitFor(
        () => expect(state.updates.length).toBeGreaterThan(before),
        { timeout: 500 }
      );
      expect(state.updates.at(-1)).toMatchObject({
        html: '<p>last words</p>',
      });
      expect(hook.result.current.unsent).toEqual([]);
    }
  );

  it('says the assignment closed when the last save is refused', async () => {
    const hook = mount();
    await waitFor(() => expect(hook.result.current.holding).toBe(true));
    act(() => hook.result.current.onEditorChange('<p>last words</p>'));
    state.refuse = true;
    hook.rerender({ paused: false, closed: true });
    await waitFor(() =>
      expect(hook.result.current.unsent).toMatchObject([{ reason: 'closed' }])
    );
  });

  it('waits for a paused class to start again before opening', async () => {
    const hook = mount(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(hook.result.current.holding).toBe(false);
    expect(hook.result.current.notice).toBeNull();
    hook.rerender({ paused: false, closed: false });
    await waitFor(() => expect(hook.result.current.holding).toBe(true));
  });
});
