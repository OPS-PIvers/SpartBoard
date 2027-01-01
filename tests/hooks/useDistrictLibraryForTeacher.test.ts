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
  orgId: 'orono',
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: {
    currentUser: {
      getIdTokenResult: () => Promise.resolve({ claims: { orgId: h.orgId } }),
    },
  },
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  doc: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  query: (c: { path: string; w?: unknown[] }, ...w: unknown[]) => ({
    path: c.path,
    w: [...(c.w ?? []), ...w],
  }),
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

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const open = async (v = viewer) => {
  const hook = renderHook(() => useLib(v, true));
  await settle();
  return hook;
};

describe('useDistrictLibraryForTeacher', () => {
  beforeEach(async () => {
    h.listeners.length = 0;
    h.orgId = 'orono';
    vi.resetModules();
    useLib = (await import('@/hooks/useDistrictLibrary'))
      .useDistrictLibraryForTeacher;
  });

  it('opens one index and one named listener for two widgets', async () => {
    const a = await open();
    const b = await open();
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

  it('reopens listeners after every widget closed', async () => {
    (await open()).unmount();
    await open();
    expect(h.listeners).toHaveLength(4);
  });

  it('gives a late subscriber the cached index and stops loading', async () => {
    await open();
    act(() => pick(isIndex).next(indexSnap({ items: [] })));
    const late = await open();
    expect(h.listeners).toHaveLength(2);
    expect(late.result.current.loading).toBe(false);
  });

  it('delivers an index error to every widget and reopens for a later one', async () => {
    const a = await open();
    const b = await open();
    expect(a.result.current.loading).toBe(true);
    act(() => pick(isIndex).error(new Error('denied')));
    expect(a.result.current.loading).toBe(false);
    expect(b.result.current.loading).toBe(false);
    await open();
    expect(h.listeners.filter(isIndex)).toHaveLength(2);
  });

  it('reopens the named listener after it errors', async () => {
    await open();
    act(() => pick((l) => !isIndex(l)).error(new Error('x')));
    await open();
    expect(h.listeners.filter((l) => !isIndex(l))).toHaveLength(2);
    expect(h.listeners.filter(isIndex)).toHaveLength(1);
  });

  it('opens a named listener per email', async () => {
    await open();
    await open({ ...viewer, email: 'other@x.org' });
    expect(h.listeners.filter((l) => !isIndex(l))).toHaveLength(2);
    expect(h.listeners.filter(isIndex)).toHaveLength(1);
  });

  it('keeps the last index when a later error arrives', async () => {
    const a = await open();
    const idx = pick(isIndex);
    act(() => idx.next(indexSnap({ items: [] })));
    act(() => idx.error(new Error('later')));
    expect(a.result.current.loading).toBe(false);
    const late = await open();
    expect(h.listeners.filter(isIndex)).toHaveLength(2);
    expect(late.result.current.loading).toBe(true);
  });

  it('reads Orono’s docs with no district filter and drops another district’s item', async () => {
    const a = await open();
    expect(pick(isIndex).path).toBe('district_library_index/published');
    const named = pick((l) => !isIndex(l));
    expect(named.path).not.toContain('orgId');
    act(() =>
      named.next({
        docs: [
          { id: 'a', title: 'A' },
          { id: 'b', title: 'B', orgId: 'lakeview' },
        ].map((item) => ({ data: () => item })),
      })
    );
    expect(a.result.current.items.map((i) => i.id)).toEqual(['a']);
  });

  it('reads another district’s own index and filters items on it', async () => {
    h.orgId = 'lakeview';
    const a = await open();
    expect(pick(isIndex).path).toBe(
      'district_library_index/published__lakeview'
    );
    const named = pick((l) => !isIndex(l));
    expect(named.path).toContain('["orgId","==","lakeview"]');
    act(() =>
      named.next({
        docs: [{ data: () => ({ id: 'b', title: 'B', orgId: 'lakeview' }) }],
      })
    );
    expect(a.result.current.items.map((i) => i.id)).toEqual(['b']);
  });

  it('opens nothing for a widget closed before its district is known', async () => {
    renderHook(() => useLib(viewer, true)).unmount();
    await settle();
    expect(h.listeners).toHaveLength(0);
  });
});
