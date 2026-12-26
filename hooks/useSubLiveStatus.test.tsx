import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';

const callable = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => callable),
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));
const logError = vi.fn();
vi.mock('@/utils/logError', () => ({
  logError: (...args: unknown[]) => logError(...args) as unknown,
}));

import { useSubLiveStatus } from './useSubLiveStatus';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SubShareContentContext.Provider value={subShareContextValue()}>
    {children}
  </SubShareContentContext.Provider>
);

beforeEach(() => vi.clearAllMocks());

describe('useSubLiveStatus', () => {
  it('asks the server about the host and any open live run', async () => {
    callable.mockResolvedValue({
      data: { liveLaunch: true, openSessionId: 'run-1' },
    });
    const { result } = renderHook(() => useSubLiveStatus('va-1', true), {
      wrapper,
    });

    await waitFor(() => expect(result.current.openSessionId).toBe('run-1'));
    expect(result.current.liveLaunch).toBe(true);
    expect(callable).toHaveBeenCalledWith({
      shareId: 'share-1',
      kind: 'videoActivity',
      action: 'live-status',
      itemId: 'va-1',
    });
  });

  it('asks nothing until the activity has loaded', () => {
    const { result } = renderHook(() => useSubLiveStatus('va-1', false), {
      wrapper,
    });
    expect(callable).not.toHaveBeenCalled();
    expect(result.current).toEqual({ liveLaunch: false, openSessionId: null });
  });

  it('stays off when the server refuses, without logging a refusal', async () => {
    callable.mockRejectedValue(
      Object.assign(new Error('off'), { code: 'functions/permission-denied' })
    );
    const { result } = renderHook(() => useSubLiveStatus('va-1', true), {
      wrapper,
    });
    await waitFor(() => expect(callable).toHaveBeenCalled());
    expect(result.current.liveLaunch).toBe(false);
    expect(logError).not.toHaveBeenCalled();
  });
});
