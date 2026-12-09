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
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coll: string, id: string) => ({ path: `${coll}/${id}` }),
  deleteField: () => '__delete__',
  updateDoc: h.updateDoc,
  onSnapshot: (_ref: unknown, next: (snap: Snap) => void) => {
    h.listener = next;
    return () => undefined;
  },
}));

import { editorUpdate, useSketchEditor } from './useSketchEditor';
import { createEmptySketch } from '@/utils/sketch';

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
