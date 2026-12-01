import { beforeEach, describe, expect, it, vi } from 'vitest';

const logError = vi.fn();
vi.mock('@/utils/logError', () => ({
  logError: (...args: unknown[]) => {
    logError(...args);
  },
}));

import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';

describe('rollbackMintedSyncGroup', () => {
  beforeEach(() => logError.mockClear());

  it('unlinks the local copy before leaving the group', async () => {
    const calls: string[] = [];
    const outcome = await rollbackMintedSyncGroup({
      itemId: 'q1',
      groupId: 'g1',
      detachSyncLinkage: vi.fn((id: string, g: string) => {
        calls.push(`detach:${id}:${g}`);
        return Promise.resolve();
      }),
      leaveGroup: vi.fn((g: string) => {
        calls.push(`leave:${g}`);
        return Promise.resolve();
      }),
      logScope: 'scope',
    });
    expect(outcome).toBe('rolledBack');
    expect(calls).toEqual(['detach:q1:g1', 'leave:g1']);
    expect(logError).not.toHaveBeenCalled();
  });

  it('keeps the group when unlinking fails so the copy never points at a group it left', async () => {
    const leaveGroup = vi.fn();
    const outcome = await rollbackMintedSyncGroup({
      itemId: 'q1',
      groupId: 'g1',
      detachSyncLinkage: vi.fn().mockRejectedValue(new Error('offline')),
      leaveGroup,
      logScope: 'scope',
    });
    expect(outcome).toBe('linkageKept');
    expect(leaveGroup).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      'scope.rollbackDetach',
      expect.any(Error),
      expect.objectContaining({ itemId: 'q1', syncGroupId: 'g1' })
    );
  });

  it('logs a failed leave after the copy is unlinked', async () => {
    const outcome = await rollbackMintedSyncGroup({
      itemId: 'q1',
      groupId: 'g1',
      detachSyncLinkage: vi.fn().mockResolvedValue(undefined),
      leaveGroup: vi.fn().mockRejectedValue(new Error('cf down')),
      logScope: 'scope',
      context: { plcId: 'p1' },
    });
    expect(outcome).toBe('groupLeftBehind');
    expect(logError).toHaveBeenCalledWith(
      'scope.rollbackLeave',
      expect.any(Error),
      { plcId: 'p1', syncGroupId: 'g1' }
    );
  });
});
