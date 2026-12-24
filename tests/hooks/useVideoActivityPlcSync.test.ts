import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useVideoActivityPlcSync } from '@/hooks/useVideoActivityPlcSync';

let flagOn = false;
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: (id: string) => id === 'plc-video-results' && flagOn,
  }),
}));

const linkage = {
  attachSyncLinkage: vi.fn(() => Promise.resolve()),
  detachSyncLinkage: vi.fn(() => Promise.resolve()),
};

describe('useVideoActivityPlcSync', () => {
  it.each([
    [false, undefined],
    [true, linkage],
  ])('with the flag %s returns %o', (on, expected) => {
    flagOn = on;
    const { result } = renderHook(() => useVideoActivityPlcSync(linkage));
    expect(result.current).toEqual(expected);
  });
});
