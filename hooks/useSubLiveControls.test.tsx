import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import React from 'react';

const callable = vi.fn(() => Promise.resolve({ data: { state: 'active' } }));
const httpsCallable = vi.fn((..._args: unknown[]) => callable);
vi.mock('firebase/functions', () => ({
  httpsCallable: (...args: unknown[]) => httpsCallable(...args),
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));

import { useSubLiveControls } from './useSubLiveControls';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

const inShare = (shareId: string | null) =>
  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({ shareId } as never)}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  };

beforeEach(() => vi.clearAllMocks());

describe('useSubLiveControls', () => {
  it('sends each live step to the sub control callable', async () => {
    const { result } = renderHook(() => useSubLiveControls('session-1'), {
      wrapper: inShare('share-1'),
    });

    await result.current.openQuestion('q1', 12);
    await result.current.revealAnswer(true, 'Light');
    await result.current.end(40);

    expect(httpsCallable).toHaveBeenCalledWith({}, 'controlSubAssignmentV1');
    expect(callable.mock.calls).toEqual([
      [
        {
          shareId: 'share-1',
          sessionId: 'session-1',
          kind: 'videoActivity',
          action: 'live',
          event: { type: 'open', questionId: 'q1', playheadSeconds: 12 },
        },
      ],
      [
        expect.objectContaining({
          event: { type: 'reveal', revealed: true, correctAnswer: 'Light' },
        }),
      ],
      [
        expect.objectContaining({
          event: { type: 'end', playheadSeconds: 40 },
        }),
      ],
    ]);
  });

  it('fails a step outside a share so the player can say so', async () => {
    const { result } = renderHook(() => useSubLiveControls('session-1'), {
      wrapper: inShare(null),
    });

    await expect(result.current.start()).rejects.toThrow();
    expect(callable).not.toHaveBeenCalled();
  });
});
