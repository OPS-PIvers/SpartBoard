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
});
