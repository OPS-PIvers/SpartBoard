import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { doc, getDoc, onSnapshot, updateDoc } from 'firebase/firestore';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn((ref: unknown) => ref),
}));
vi.mock('@/config/firebase', () => ({ db: { __mock: 'db' } }));
vi.mock('@/hooks/useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));

function withRows(rows: Record<string, unknown>[]) {
  (onSnapshot as Mock).mockImplementation(
    (_q: unknown, next: (snap: unknown) => void) => {
      next({ docs: rows.map((r) => ({ id: r.id, data: () => r })) });
      return () => undefined;
    }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  (doc as Mock).mockImplementation((_db: unknown, ...segs: string[]) =>
    segs.join('/')
  );
  (updateDoc as Mock).mockResolvedValue(undefined);
});

describe('results version backfill', () => {
  it('copies results version 2 from the session onto a row without it', async () => {
    withRows([{ id: 'row-1', sessionId: 'sess-1' }]);
    (getDoc as Mock).mockResolvedValue({ data: () => ({ resultsVersion: 2 }) });
    renderHook(() => useMiniAppAssignments('t1'));
    await waitFor(() =>
      expect(updateDoc).toHaveBeenCalledWith(
        'users/t1/miniapp_assignments/row-1',
        { resultsVersion: 2 }
      )
    );
  });

  it('copies staff from the session it already reads', async () => {
    withRows([
      { id: 'row-1', sessionId: 'sess-1' },
      { id: 'row-2', sessionId: 'sess-2', audience: 'staff' },
    ]);
    (getDoc as Mock).mockResolvedValue({
      data: () => ({ audience: 'staff' }),
    });
    renderHook(() => useMiniAppAssignments('t1'));
    await waitFor(() =>
      expect(updateDoc).toHaveBeenCalledWith(
        'users/t1/miniapp_assignments/row-1',
        { audience: 'staff' }
      )
    );
    expect(updateDoc).toHaveBeenCalledTimes(1);
  });

  it('leaves a row alone when its session has no results version', async () => {
    withRows([{ id: 'row-1', sessionId: 'sess-1' }]);
    (getDoc as Mock).mockResolvedValue({ data: () => ({}) });
    renderHook(() => useMiniAppAssignments('t1'));
    await waitFor(() => expect(getDoc).toHaveBeenCalled());
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('skips rows that already have it', () => {
    withRows([{ id: 'row-1', sessionId: 'sess-1', resultsVersion: 2 }]);
    renderHook(() => useMiniAppAssignments('t1'));
    expect(getDoc).not.toHaveBeenCalled();
  });
});
