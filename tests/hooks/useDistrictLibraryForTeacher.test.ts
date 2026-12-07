import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

type Handlers = {
  path: string;
  next: (snap: unknown) => void;
  error: (err: unknown) => void;
  unsub: ReturnType<typeof vi.fn>;
};
const h = vi.hoisted(() => ({
  listeners: [] as Handlers[],
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  doc: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  query: (c: { path: string }, w: unknown[]) => ({ path: c.path, w }),
  where: (...a: unknown[]) => a,
  getDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
  deleteDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteField: vi.fn(),
  onSnapshot: (
    ref: { path: string; w?: unknown[] },
    next: (s: unknown) => void,
    error: (e: unknown) => void
  ) => {
    const unsub = vi.fn();
    h.listeners.push({
      path: ref.w ? `${ref.path}?${JSON.stringify(ref.w)}` : ref.path,
      next,
      error,
      unsub,
    });
    return unsub;
  },
}));

type Hook =
  typeof import('@/hooks/useDistrictLibrary').useDistrictLibraryForTeacher;
let useLib: Hook;

const viewer = { email: 'T@x.org', buildings: ['b1'], grades: ['5'] };
const indexSnap = (data: unknown) => ({
  exists: () => data !== null,
  data: () => data,
});
const pick = (pred: (l: Handlers) => boolean): Handlers => {
  const found = h.listeners.find(pred);
  if (!found) throw new Error('listener not opened');
  return found;
};
const isIndex = (l: Handlers) => !l.path.includes('?');

describe('useDistrictLibraryForTeacher', () => {
  beforeEach(async () => {
    h.listeners.length = 0;
    vi.resetModules();
    useLib = (await import('@/hooks/useDistrictLibrary'))
      .useDistrictLibraryForTeacher;
  });

  it('opens one index and one named listener for two widgets', () => {
    const a = renderHook(() => useLib(viewer, true));
    const b = renderHook(() => useLib(viewer, true));
    expect(h.listeners).toHaveLength(2);
    a.unmount();
    expect(h.listeners.every((l) => l.unsub.mock.calls.length === 0)).toBe(
      true
    );
    b.unmount();
    expect(h.listeners.every((l) => l.unsub.mock.calls.length === 1)).toBe(
      true
    );
  });

  it('reopens listeners after every widget closed', () => {
    renderHook(() => useLib(viewer, true)).unmount();
    renderHook(() => useLib(viewer, true));
    expect(h.listeners).toHaveLength(4);
  });

  it('gives a late subscriber the cached index and stops loading', () => {
    renderHook(() => useLib(viewer, true));
    act(() => pick(isIndex).next(indexSnap({ items: [] })));
    const late = renderHook(() => useLib(viewer, true));
    expect(h.listeners).toHaveLength(2);
    expect(late.result.current.loading).toBe(false);
  });

  it('delivers an index error to every widget and reopens for a later one', () => {
    const a = renderHook(() => useLib(viewer, true));
    const b = renderHook(() => useLib(viewer, true));
    expect(a.result.current.loading).toBe(true);
    act(() => pick(isIndex).error(new Error('denied')));
    expect(a.result.current.loading).toBe(false);
    expect(b.result.current.loading).toBe(false);
    renderHook(() => useLib(viewer, true));
    expect(h.listeners.filter(isIndex)).toHaveLength(2);
  });

  it('reopens the named listener after it errors', () => {
    renderHook(() => useLib(viewer, true));
    act(() => pick((l) => !isIndex(l)).error(new Error('x')));
    renderHook(() => useLib(viewer, true));
    expect(h.listeners.filter((l) => !isIndex(l))).toHaveLength(2);
    expect(h.listeners.filter(isIndex)).toHaveLength(1);
  });

  it('opens a named listener per email', () => {
    renderHook(() => useLib(viewer, true));
    renderHook(() => useLib({ ...viewer, email: 'other@x.org' }, true));
    expect(h.listeners.filter((l) => !isIndex(l))).toHaveLength(2);
    expect(h.listeners.filter(isIndex)).toHaveLength(1);
  });

  it('keeps the last index when a later error arrives', () => {
    const a = renderHook(() => useLib(viewer, true));
    const idx = pick(isIndex);
    act(() => idx.next(indexSnap({ items: [] })));
    act(() => idx.error(new Error('later')));
    expect(a.result.current.loading).toBe(false);
    const late = renderHook(() => useLib(viewer, true));
    expect(h.listeners.filter(isIndex)).toHaveLength(2);
    expect(late.result.current.loading).toBe(true);
  });
});
