import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn().mockResolvedValue({ data: {} });
vi.mock('firebase/functions', () => ({
  httpsCallable: () => call,
}));
vi.mock('@/config/firebase', () => ({ functions: {}, isAuthBypass: false }));

import { countTourPrompt, flushTourPromptsForTest } from './tourPromptCounts';

beforeEach(() => {
  call.mockClear();
});

describe('tourPromptCounts', () => {
  it('sends one row per prompt with its counts', async () => {
    countTourPrompt('first-use', 'time-tool', 'set1', 'shown');
    countTourPrompt('first-use', 'time-tool', 'set1', 'played');
    countTourPrompt('widget-update', 'time-tool', 'set1', 'shown');
    await flushTourPromptsForTest();
    expect(call).toHaveBeenCalledWith({
      rows: [
        {
          source: 'first-use',
          setId: 'set1',
          widget: 'time-tool',
          shown: 1,
          played: 1,
          dismissed: 0,
        },
        {
          source: 'widget-update',
          setId: 'set1',
          widget: 'time-tool',
          shown: 1,
          played: 0,
          dismissed: 0,
        },
      ],
    });
  });

  it('sends nothing when nothing happened, and never resends a batch', async () => {
    countTourPrompt('first-use', 'time-tool', 'set1', 'dismissed');
    await flushTourPromptsForTest();
    await flushTourPromptsForTest();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('sends when the tab is hidden', async () => {
    countTourPrompt('first-use', 'time-tool', 'set1', 'shown');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
  });
});
