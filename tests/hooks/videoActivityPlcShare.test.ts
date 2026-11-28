import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoActivityData, VideoActivityMetadata } from '@/types';

const calls: string[] = [];
const createGroup = vi.fn();
const leaveGroup = vi.fn();
const writeEntry = vi.fn();
const logError = vi.fn();

vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  createSyncedVideoActivityGroup: (input: { groupId: string }) =>
    createGroup(input) as Promise<void>,
  callLeaveSyncedVideoActivityGroup: (groupId: string) =>
    leaveGroup(groupId) as Promise<void>,
}));
vi.mock('@/hooks/usePlcVideoActivities', () => ({
  writePlcVideoActivityEntry: (...args: unknown[]) =>
    writeEntry(...args) as Promise<void>,
}));
vi.mock('@/utils/logError', () => ({
  logError: (...args: unknown[]) => {
    logError(...args);
  },
}));

import { shareVideoActivityWithPlc } from '@/hooks/videoActivityPlcShare';

const meta = (over: Partial<VideoActivityMetadata> = {}) =>
  ({
    id: 'va1',
    title: 'Cells',
    driveFileId: 'drive-va1',
    ...over,
  }) as VideoActivityMetadata;
const data = {
  id: 'va1',
  title: 'Cells',
  youtubeUrl: 'https://youtu.be/x',
  questions: [{ id: 'q1' }],
} as unknown as VideoActivityData;

describe('shareVideoActivityWithPlc', () => {
  const attachSyncLinkage = vi.fn();
  const detachSyncLinkage = vi.fn();
  let uuid = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    uuid = 0;
    vi.spyOn(crypto, 'randomUUID').mockImplementation(
      () =>
        `uuid-${++uuid}` as `${string}-${string}-${string}-${string}-${string}`
    );
    createGroup.mockImplementation(({ groupId }: { groupId: string }) => {
      calls.push(`create:${groupId}`);
      return Promise.resolve();
    });
    attachSyncLinkage.mockImplementation(
      (id: string, l: { groupId: string }) => {
        calls.push(`attach:${id}:${l.groupId}`);
        return Promise.resolve();
      }
    );
    detachSyncLinkage.mockImplementation((id: string, g: string) => {
      calls.push(`detach:${id}:${g}`);
      return Promise.resolve();
    });
    leaveGroup.mockImplementation((g: string) => {
      calls.push(`leave:${g}`);
      return Promise.resolve();
    });
    writeEntry.mockImplementation((plcId: string) => {
      calls.push(`header:${plcId}`);
      return Promise.resolve();
    });
  });

  const run = (m = meta()) =>
    shareVideoActivityWithPlc({
      uid: 't1',
      plcId: 'plc-1',
      meta: m,
      data,
      sharedByName: 'Ms. T',
      sharedByEmail: 't@school.org',
      attachSyncLinkage,
      detachSyncLinkage,
      logScope: 'scope',
    });

  it('mints, links, then writes the header', async () => {
    await expect(run()).resolves.toBe('uuid-1');
    expect(calls).toEqual([
      'create:uuid-1',
      'attach:va1:uuid-1',
      'header:plc-1',
    ]);
  });

  it('reuses an existing group and writes only the header', async () => {
    await run(meta({ sync: { groupId: 'g1', lastSyncedVersion: 4 } }));
    expect(calls).toEqual(['header:plc-1']);
  });

  it('leaves the new group when linking fails', async () => {
    attachSyncLinkage.mockRejectedValue(new Error('link failed'));
    await expect(run()).rejects.toThrow('link failed');
    expect(calls).toEqual(['create:uuid-1', 'leave:uuid-1']);
    expect(writeEntry).not.toHaveBeenCalled();
  });

  it('unlinks the activity, then leaves the new group, when the header write fails', async () => {
    writeEntry.mockRejectedValue(new Error('header failed'));
    await expect(run()).rejects.toThrow('header failed');
    expect(calls).toEqual([
      'create:uuid-1',
      'attach:va1:uuid-1',
      'detach:va1:uuid-1',
      'leave:uuid-1',
    ]);
  });

  it('leaves an existing group alone when the header write fails', async () => {
    writeEntry.mockRejectedValue(new Error('header failed'));
    await expect(
      run(meta({ sync: { groupId: 'g1', lastSyncedVersion: 4 } }))
    ).rejects.toThrow('header failed');
    expect(detachSyncLinkage).not.toHaveBeenCalled();
    expect(leaveGroup).not.toHaveBeenCalled();
  });
});
