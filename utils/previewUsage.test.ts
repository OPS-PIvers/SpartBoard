import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn().mockResolvedValue({ data: {} });
vi.mock('firebase/functions', () => ({
  httpsCallable: () => call,
}));
vi.mock('@/config/firebase', () => ({ functions: {}, isAuthBypass: false }));

import {
  flushPreviewUsageForTest,
  markPreviewUsed,
  reportPreviewReach,
} from './previewUsage';

beforeEach(() => {
  call.mockClear();
  window.localStorage.clear();
});

describe('previewUsage', () => {
  it('sends reach and use once a day', async () => {
    reportPreviewReach(['smart-poll', 'personal-spotify']);
    markPreviewUsed('smart-poll');
    await flushPreviewUsageForTest();
    expect(call).toHaveBeenCalledWith({
      reach: ['smart-poll', 'personal-spotify'],
      used: ['smart-poll'],
    });
    reportPreviewReach(['smart-poll']);
    markPreviewUsed('smart-poll');
    await flushPreviewUsageForTest();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('sends a newly used preview the same day', async () => {
    reportPreviewReach(['smart-poll']);
    await flushPreviewUsageForTest();
    markPreviewUsed('smart-poll');
    await flushPreviewUsageForTest();
    expect(call).toHaveBeenLastCalledWith({ reach: [], used: ['smart-poll'] });
  });

  it('tries again after a failed send', async () => {
    call.mockRejectedValueOnce(new Error('offline'));
    reportPreviewReach(['smart-poll']);
    await flushPreviewUsageForTest();
    reportPreviewReach(['smart-poll']);
    await flushPreviewUsageForTest();
    expect(call).toHaveBeenCalledTimes(2);
  });
});
