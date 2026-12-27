import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const onSnapshotMock = vi.hoisted(() => vi.fn());
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  onSnapshot: onSnapshotMock,
}));

import { useFirestore } from './useFirestore';

describe('subscribeToDashboards', () => {
  it('reports a refused listen to the caller', () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    onSnapshotMock.mockReturnValue(() => undefined);
    const { result } = renderHook(() => useFirestore('user-a'));
    const callback = vi.fn();
    const onError = vi.fn();
    result.current.subscribeToDashboards(callback, onError);
    const [, , reportError] = onSnapshotMock.mock.calls[0] as [
      unknown,
      unknown,
      (error: Error & { code: string }) => void,
    ];
    reportError(
      Object.assign(new Error('denied'), { code: 'permission-denied' })
    );
    expect(onError).toHaveBeenCalledTimes(1);
    expect(callback).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('confirms a cached empty list with the server', () => {
    type Snap = {
      docs: unknown[];
      metadata: { fromCache: boolean; hasPendingWrites: boolean };
    };
    const empty = (fromCache: boolean): Snap => ({
      docs: [],
      metadata: { fromCache, hasPendingWrites: false },
    });
    const stopMain = vi.fn();
    const stopConfirm = vi.fn();
    onSnapshotMock.mockReset();
    onSnapshotMock
      .mockReturnValueOnce(stopMain)
      .mockReturnValueOnce(stopConfirm);
    const { result } = renderHook(() => useFirestore('user-a'));
    const callback = vi.fn();
    const stop = result.current.subscribeToDashboards(callback);
    const emit = onSnapshotMock.mock.calls[0]?.[1] as (s: Snap) => void;
    emit(empty(true));
    expect(onSnapshotMock.mock.calls[1]?.[1]).toEqual({
      includeMetadataChanges: true,
    });
    const confirm = onSnapshotMock.mock.calls[1]?.[2] as (s: Snap) => void;
    confirm(empty(true));
    expect(callback).toHaveBeenCalledTimes(1);
    confirm(empty(false));
    expect(callback).toHaveBeenLastCalledWith([], false, new Set(), false);
    expect(stopConfirm).toHaveBeenCalledTimes(1);
    stop();
    expect(stopMain).toHaveBeenCalledTimes(1);
  });
});
