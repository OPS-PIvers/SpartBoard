import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import { subShareContextValue } from '@/tests/helpers/subShareContext';
import { useSubShareActivityWall } from '@/components/widgets/ActivityWall/useSubShareActivityWall';
import { buildDefaultWall } from '@/utils/activityWallNormalize';

const payload = (layout: 'timeline' | 'wall') => ({
  hostUid: 'host-1',
  entry: { ...buildDefaultWall(), layout },
});

const wrapWith = (load: () => Promise<unknown>) =>
  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          load,
          loadKey: noSubShareKey,
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  };

describe('useSubShareActivityWall', () => {
  it('derives a dated timeline session for a timeline wall', async () => {
    const { result } = renderHook(() => useSubShareActivityWall('wall-1'), {
      wrapper: wrapWith(vi.fn().mockResolvedValue(payload('timeline'))),
    });
    await waitFor(() => expect(result.current.session).not.toBeNull());
    expect(result.current.session?.timelineDates).toBe(true);
  });

  it('leaves other layouts undated', async () => {
    const { result } = renderHook(() => useSubShareActivityWall('wall-1'), {
      wrapper: wrapWith(vi.fn().mockResolvedValue(payload('wall'))),
    });
    await waitFor(() => expect(result.current.session).not.toBeNull());
    expect(result.current.session?.timelineDates).toBe(false);
  });
});
