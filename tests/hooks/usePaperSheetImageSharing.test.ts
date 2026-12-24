import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PaperSheetStimulus } from '@/types';

const driveService = {
  listFilePermissions: vi.fn(),
  isInAppFolder: vi.fn(),
  makePublic: vi.fn(),
};

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService }),
}));

import { usePaperSheetImageSharing } from '@/hooks/usePaperSheetImageSharing';

const FIRST = 'drive-file-first';
const SECOND = 'drive-file-second';
const stimuli: PaperSheetStimulus[] = [
  { id: 's1', label: 'Graph', source: 'image', driveFileId: FIRST },
  { id: 's2', label: 'Map', source: 'image', driveFileId: SECOND },
];

const failOn =
  <T>(failing: string, value: T) =>
  (fileId: string) =>
    fileId === failing
      ? Promise.reject(new Error('drive'))
      : Promise.resolve(value);

const check = async () => {
  const hook = renderHook(() => usePaperSheetImageSharing(stimuli, true));
  await waitFor(() => expect(hook.result.current.checking).toBe(false));
  return hook.result;
};

describe('usePaperSheetImageSharing on a failed read', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    driveService.isInAppFolder.mockResolvedValue(true);
    driveService.listFilePermissions.mockResolvedValue([]);
    driveService.makePublic.mockResolvedValue(undefined);
  });

  it('leaves out an image whose folder cannot be read', async () => {
    driveService.isInAppFolder.mockImplementation(failOn(FIRST, true));
    const result = await check();
    expect(result.current.unshared.map((s) => s.id)).toEqual(['s2']);
    expect(driveService.listFilePermissions).not.toHaveBeenCalledWith(FIRST);
  });

  it('treats an image whose permissions cannot be read as shared', async () => {
    driveService.listFilePermissions.mockImplementation(failOn(FIRST, []));
    const result = await check();
    expect(result.current.unshared.map((s) => s.id)).toEqual(['s2']);
  });

  it('finishes checking with nothing to share when Drive is unreadable', async () => {
    driveService.isInAppFolder.mockRejectedValue(new Error('drive'));
    const result = await check();
    expect(result.current.unshared).toEqual([]);
    await act(async () => {
      expect(await result.current.share()).toEqual([]);
    });
    expect(driveService.makePublic).not.toHaveBeenCalled();
  });

  it('keeps an image that could not be shared so it can be retried', async () => {
    driveService.makePublic.mockImplementation(failOn(SECOND, undefined));
    const result = await check();
    let failed: PaperSheetStimulus[] = [];
    await act(async () => {
      failed = await result.current.share();
    });
    expect(failed.map((s) => s.id)).toEqual(['s2']);
    expect(result.current.unshared.map((s) => s.id)).toEqual(['s2']);
  });
});
