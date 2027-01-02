// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoActivityData, VideoActivityMetadata } from '@/types';

const copyText = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>());
const shareVideoActivity = vi.hoisted(() => vi.fn());
const logError = vi.hoisted(() => vi.fn());
const isSandboxed = vi.hoisted(() => vi.fn<(id: string) => boolean>());
vi.mock('@/utils/copyText', () => ({ copyText }));
vi.mock('@/hooks/useShortLinks', () => ({ useCreateShortLink: vi.fn() }));
vi.mock('@/utils/libraryItemShare', () => ({ shareVideoActivity }));
vi.mock('@/utils/logError', () => ({ logError }));
vi.mock('@/utils/tourSandbox', () => ({ isSandboxed }));

import {
  libraryCopyLink,
  ShareRefusedError,
  videoActivityCopyLink,
} from './libraryCopyLink';

const URL_1 = 'https://example.test/share/video/share-1';
const item = { id: 'item-1' };
const notify = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  copyText.mockResolvedValue(true);
  isSandboxed.mockReturnValue(false);
});

describe('libraryCopyLink', () => {
  it('creates a link for the item and copies it', async () => {
    const create = vi.fn().mockResolvedValue(URL_1);
    await libraryCopyLink(create, notify, 'scope').copy(item);
    expect(create).toHaveBeenCalledWith(item);
    expect(copyText).toHaveBeenCalledWith(URL_1);
    expect(notify.mock.calls).toEqual([['Share link copied.', 'success']]);
  });

  it('shows the link when the browser blocks copying', async () => {
    copyText.mockResolvedValue(false);
    await libraryCopyLink(() => Promise.resolve(URL_1), notify, 'scope').copy(
      item
    );
    expect(notify.mock.calls).toEqual([[`Share link: ${URL_1}`, 'info']]);
  });

  it('says why a refused item has no link', async () => {
    await libraryCopyLink(
      () => Promise.reject(new ShareRefusedError('Not this one.')),
      notify,
      'scope'
    ).copy(item);
    expect(logError).not.toHaveBeenCalled();
    expect(notify.mock.calls).toEqual([['Not this one.', 'error']]);
  });

  it('reports a link that could not be created', async () => {
    const err = new Error('offline');
    await libraryCopyLink(() => Promise.reject(err), notify, 'scope').copy(
      item
    );
    expect(copyText).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith('scope', err, { itemId: 'item-1' });
    expect(notify.mock.calls).toEqual([
      ["Couldn't create a share link. Try again.", 'error'],
    ]);
  });
});

describe('videoActivityCopyLink', () => {
  const meta = { id: 'va-1', driveFileId: 'drive-1' } as VideoActivityMetadata;
  const data = { id: 'va-1', title: 'Mitosis' } as VideoActivityData;

  it('shares the activity content saved in Drive', async () => {
    const load = vi.fn().mockResolvedValue(data);
    shareVideoActivity.mockResolvedValue(URL_1);
    const url = await videoActivityCopyLink('uid-1', load, notify).create(meta);
    expect(load).toHaveBeenCalledWith('drive-1');
    expect(shareVideoActivity).toHaveBeenCalledWith('uid-1', data);
    expect(url).toBe(URL_1);
  });

  it('publishes nothing for a tour sample', async () => {
    isSandboxed.mockReturnValue(true);
    const load = vi.fn();
    await videoActivityCopyLink('uid-1', load, notify).create(meta);
    expect(load).not.toHaveBeenCalled();
    expect(shareVideoActivity).not.toHaveBeenCalled();
  });
});
