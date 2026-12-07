import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  unsubs: [] as ReturnType<typeof vi.fn>[],
}));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  doc: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  query: (...a: unknown[]) => a,
  where: (...a: unknown[]) => a,
  getDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
  deleteDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteField: vi.fn(),
  onSnapshot: h.onSnapshot,
}));

const { useDistrictLibraryForTeacher } =
  await import('@/hooks/useDistrictLibrary');

const viewer = { email: 'T@x.org', buildings: ['b1'], grades: ['5'] };

describe('useDistrictLibraryForTeacher', () => {
  beforeEach(() => {
    h.unsubs.length = 0;
    h.onSnapshot.mockReset();
    h.onSnapshot.mockImplementation(() => {
      const u = vi.fn();
      h.unsubs.push(u);
      return u;
    });
  });

  it('opens one index and one named listener for two widgets', () => {
    const a = renderHook(() => useDistrictLibraryForTeacher(viewer, true));
    const b = renderHook(() => useDistrictLibraryForTeacher(viewer, true));
    expect(h.onSnapshot).toHaveBeenCalledTimes(2);
    a.unmount();
    expect(h.unsubs.every((u) => u.mock.calls.length === 0)).toBe(true);
    b.unmount();
    expect(h.unsubs.every((u) => u.mock.calls.length === 1)).toBe(true);
  });

  it('reopens listeners after every widget closed', () => {
    renderHook(() => useDistrictLibraryForTeacher(viewer, true)).unmount();
    renderHook(() => useDistrictLibraryForTeacher(viewer, true));
    expect(h.onSnapshot).toHaveBeenCalledTimes(4);
  });
});
