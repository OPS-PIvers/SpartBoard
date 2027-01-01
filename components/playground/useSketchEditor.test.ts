import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Snap = {
  id: string;
  exists: () => boolean;
  data: () => unknown;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
};

const h = vi.hoisted(() => ({
  listener: null as ((snap: Snap) => void) | null,
  updateDoc: vi.fn((..._args: unknown[]) => Promise.resolve()),
  server: null as null | object,
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coll: string, id: string) => ({ path: `${coll}/${id}` }),
  deleteField: () => '__delete__',
  runTransaction: async (
    _db: unknown,
    run: (tx: {
      get: () => Promise<unknown>;
      update: (...args: unknown[]) => void;
    }) => Promise<unknown>
  ) => {
    const updates: unknown[][] = [];
    const result = await run({
      get: () =>
        Promise.resolve({ exists: () => true, data: () => h.server ?? stored }),
      update: (...args) => {
        updates.push(args);
      },
    });
    for (const args of updates) await h.updateDoc(...args);
    return result;
  },
  onSnapshot: (_ref: unknown, next: (snap: Snap) => void) => {
    h.listener = next;
    return () => undefined;
  },
}));

import { editorUpdate, useSketchEditor } from './useSketchEditor';
import { createEmptySketch } from '@/functions/src/shared/sketch/parse';

const person = { uid: 'u1', name: 'Ada', email: 'a@example.com' };
const stored = createEmptySketch('s1', person, 1);

const snap = (exists: boolean, fromCache = false): Snap => ({
  id: 's1',
  exists: () => exists,
  data: () => stored,
  metadata: { fromCache, hasPendingWrites: false },
});

const emit = (s: Snap) =>
  act(() => {
    h.listener?.(s);
  });

describe('useSketchEditor after a delete', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.updateDoc.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps saving after a cache-only missing snapshot', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    emit(snap(false, true));
    expect(result.current.load).toBe('ready');
    act(() => result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('stops saving once the server says the Sketch is gone', async () => {
    const { result, unmount } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    emit(snap(false));
    expect(result.current.load).toBe('deleted');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    unmount();
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('treats a save refused as not-found as deleted, without retrying', async () => {
    h.updateDoc.mockRejectedValueOnce({ code: 'not-found' });
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.load).toBe('deleted');
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('writes only editor fields and removes ones the Sketch lacks', () => {
    const update = editorUpdate({ ...stored, chosenFrameId: undefined });
    expect(update.title).toBe('Untitled sketch');
    expect(update.chosenFrameId).toBe('__delete__');
    expect(update).not.toHaveProperty('status');
    expect(update).not.toHaveProperty('createdBy');
  });
});

describe('useSketchEditor save failures', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.updateDoc.mockReset();
    h.updateDoc.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    h.updateDoc.mockReset();
    h.updateDoc.mockResolvedValue(undefined);
  });

  const edit = () => {
    const hook = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => hook.result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    return hook;
  };

  it('stops retrying a refused save and says so', async () => {
    h.updateDoc.mockRejectedValue({ code: 'permission-denied' });
    const { result } = edit();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('refused');
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('maps an oversize invalid-argument error to too-big', async () => {
    h.updateDoc.mockRejectedValue(
      Object.assign(new Error('Document size exceeds 1048576 bytes'), {
        code: 'invalid-argument',
      })
    );
    const { result } = edit();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('too-big');
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('saves a Sketch just under the limit', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    const near = 'x'.repeat(900_000);
    act(() => result.current.commit((s) => ({ ...s, title: near })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
    expect(result.current.save).toBe('saved');
  });

  it('keeps retrying a network failure', async () => {
    h.updateDoc.mockRejectedValueOnce({ code: 'unavailable' });
    const { result } = edit();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('error');
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(h.updateDoc).toHaveBeenCalledTimes(2);
  });

  it('does not write a Sketch past the document limit', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    const big = 'x'.repeat(1_100_000);
    act(() => result.current.commit((s) => ({ ...s, title: big })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('too-big');
    expect(h.updateDoc).not.toHaveBeenCalled();
    act(() => result.current.commit((s) => ({ ...s, title: 'Short' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('does not save a Sketch from a newer schema', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    h.listener?.({
      ...snap(true),
      data: () => ({ ...stored, schemaVersion: 99 }),
    });
    act(() => result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('newer');
    expect(h.updateDoc).not.toHaveBeenCalled();
  });
});

describe('useSketchEditor with another store', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves through the store and stops once it reports a newer save', async () => {
    const write = vi.fn(() => Promise.resolve('stale' as const));
    const store = {
      subscribe: (
        _id: string,
        next: (s: {
          sketch: ReturnType<typeof createEmptySketch>;
          fromCache: boolean;
          hasPendingWrites: boolean;
        }) => void
      ) => {
        next({ sketch: stored, fromCache: false, hasPendingWrites: false });
        return () => undefined;
      },
      write,
    };
    const { result } = renderHook(() => useSketchEditor('s1', person, store));
    expect(result.current.load).toBe('ready');
    act(() => result.current.commit((s) => ({ ...s, title: 'Renamed' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.current.load).toBe('stale');
    act(() => result.current.commit((s) => ({ ...s, title: 'Again' })));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(write).toHaveBeenCalledTimes(1);
    expect(h.updateDoc).not.toHaveBeenCalled();
  });
});

describe('useSketchEditor when the sketch changed elsewhere', () => {
  const other = { uid: 'u2', name: 'Bea', email: 'b@example.com' };
  const theirs = {
    ...stored,
    title: 'Theirs',
    updatedAt: 50,
    updatedBy: other,
  };
  const theirSnap: Snap = {
    ...snap(true),
    data: () => theirs,
  };

  beforeEach(() => {
    vi.useFakeTimers();
    h.updateDoc.mockReset();
    h.updateDoc.mockResolvedValue(undefined);
    h.server = null;
  });
  afterEach(() => {
    vi.useRealTimers();
    h.server = null;
  });

  const editThenReceive = () => {
    const hook = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => hook.result.current.commit((s) => ({ ...s, title: 'Mine' })));
    h.server = theirs;
    emit(theirSnap);
    return hook;
  };

  const writtenTitle = () =>
    (h.updateDoc.mock.calls[0]?.[1] as { title: string }).title;

  it('warns and stops saving while edits are unsaved', async () => {
    const { result } = editThenReceive();
    expect(result.current.save).toBe('conflict');
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine again' })));
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(result.current.save).toBe('conflict');
    expect(result.current.sketch?.title).toBe('Mine again');
    expect(h.updateDoc).not.toHaveBeenCalled();
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
  });

  it('shows their version on reload and writes nothing', async () => {
    const { result } = editThenReceive();
    act(() => result.current.reloadTheirs());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.sketch?.title).toBe('Theirs');
    expect(result.current.save).toBe('saved');
    expect(result.current.canUndo).toBe(false);
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('saves my version on keep mine', async () => {
    const { result } = editThenReceive();
    await act(async () => {
      result.current.keepMine();
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
    expect(writtenTitle()).toBe('Mine');
    expect(result.current.save).toBe('saved');
  });

  it('refuses a write when the change arrives before the listener', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    h.server = theirs;
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('conflict');
    expect(h.updateDoc).not.toHaveBeenCalled();
    act(() => result.current.reloadTheirs());
    expect(result.current.sketch?.title).toBe('Theirs');
  });

  it('warns after a gesture that was under way', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.beginGesture());
    act(() => result.current.preview((s) => ({ ...s, title: 'Dragged' })));
    emit(theirSnap);
    act(() => result.current.endGesture());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(result.current.save).toBe('conflict');
    expect(h.updateDoc).not.toHaveBeenCalled();
  });

  it('takes their version without a warning when nothing is unsaved', () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    emit(theirSnap);
    expect(result.current.sketch?.title).toBe('Theirs');
    expect(result.current.save).toBe('saved');
  });

  it('does not warn about its own earlier save', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'First' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const first = result.current.sketch;
    h.server = first;
    act(() => result.current.commit((s) => ({ ...s, title: 'Second' })));
    emit({ ...snap(true), data: () => first });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('saved');
    expect(h.updateDoc).toHaveBeenCalledTimes(2);
  });

  const slowWrite = () => {
    let finish: () => void = () => undefined;
    h.updateDoc.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => (finish = () => resolve(undefined)))
    );
    return () => finish();
  };

  it('warns when the same person changed it in another tab', () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    emit({
      ...snap(true),
      data: () => ({ ...stored, title: 'Other tab', updatedAt: 70 }),
    });
    expect(result.current.save).toBe('conflict');
  });

  it('keeps the bar down after reload while a save is in flight', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    const finish = slowWrite();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine again' })));
    h.server = theirs;
    emit(theirSnap);
    act(() => result.current.reloadTheirs());
    await act(async () => {
      finish();
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.save).toBe('saved');
    expect(result.current.sketch?.title).toBe('Theirs');
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('keeps the bar up when a save fails under it', async () => {
    let fail: () => void = () => undefined;
    h.updateDoc.mockImplementationOnce(
      () =>
        new Promise<undefined>(
          (_resolve, reject) =>
            (fail = () =>
              reject(Object.assign(new Error('x'), { code: 'unavailable' })))
        )
    );
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine again' })));
    emit(theirSnap);
    await act(async () => {
      fail();
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(result.current.save).toBe('conflict');
    expect(h.updateDoc).toHaveBeenCalledTimes(1);
  });

  const builtOnly = {
    ...stored,
    status: 'built',
    updatedAt: 60,
    updatedBy: other,
  };

  it('merges a server-field update without a warning', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    h.server = builtOnly;
    emit({ ...snap(true), data: () => builtOnly });
    expect(result.current.save).toBe('saving');
    expect(result.current.sketch?.status).toBe('built');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('saved');
    expect(writtenTitle()).toBe('Mine');
  });

  it('saves over a server-field update the listener has not sent', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    h.server = builtOnly;
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.save).toBe('saved');
    expect(writtenTitle()).toBe('Mine');
  });

  it('holds the page open while a save is in flight', async () => {
    const { result } = renderHook(() => useSketchEditor('s1', person));
    emit(snap(true));
    const leave = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leave()).toBe(false);
    act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
    const finish = slowWrite();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(leave()).toBe(true);
    await act(async () => {
      finish();
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(leave()).toBe(false);
  });

  it.each(['aborted', 'failed-precondition'])(
    'retries a save that ends %s',
    async (code) => {
      h.updateDoc.mockRejectedValueOnce({ code });
      const { result } = renderHook(() => useSketchEditor('s1', person));
      emit(snap(true));
      act(() => result.current.commit((s) => ({ ...s, title: 'Mine' })));
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.save).toBe('error');
      await act(() => vi.advanceTimersByTimeAsync(3500));
      expect(result.current.save).toBe('saved');
      expect(h.updateDoc).toHaveBeenCalledTimes(2);
    }
  );
});
