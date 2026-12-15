import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MINI_APP_INLINE_MAX_BYTES,
  MINI_APP_NEEDS_DRIVE_MESSAGE,
  MINI_APP_TOO_BIG_MESSAGE,
  isDriveHtml,
  loadMiniAppHtml,
  miniAppSize,
  storeMiniAppHtml,
} from './miniAppHtmlFile';
import type { DriveAssetDrive } from './driveAssetUpload';

const drive = () => {
  const d = {
    uploadFile: vi.fn(() => Promise.resolve({ id: 'file-1' })),
    makePublic: vi.fn(() => Promise.resolve()),
    deleteFile: vi.fn(() => Promise.resolve()),
  };
  return d as typeof d & DriveAssetDrive;
};

const big = 'x'.repeat(MINI_APP_INLINE_MAX_BYTES + 1);
const huge = 'x'.repeat(1_048_577);

describe('storeMiniAppHtml', () => {
  it('keeps small HTML inline and drops an old Drive file', async () => {
    const d = drive();
    const out = await storeMiniAppHtml(
      {
        title: 'A',
        html: '<p>hi</p>',
        htmlFile: { driveFileId: 'old', bytes: 5 },
      },
      { largeFilesOn: true, drive: d }
    );
    expect(out).toEqual({ title: 'A', html: '<p>hi</p>' });
    expect(d.uploadFile).not.toHaveBeenCalled();
  });

  it('moves big HTML to a link-shared Drive file when the flag is on', async () => {
    const d = drive();
    const out = await storeMiniAppHtml(
      { title: 'Escape', html: big },
      { largeFilesOn: true, drive: d }
    );
    expect(out).toEqual({
      title: 'Escape',
      html: '',
      htmlFile: { driveFileId: 'file-1', bytes: big.length },
    });
    expect(d.uploadFile).toHaveBeenCalledWith(
      expect.any(Blob),
      'Escape.html',
      'Assets/MiniApps'
    );
    expect(d.makePublic).toHaveBeenCalledWith('file-1', undefined);
    expect(isDriveHtml(out)).toBe(true);
    expect(miniAppSize(out)).toBe(big.length);
  });

  it('leaves an already stored app alone', async () => {
    const d = drive();
    const app = {
      title: 'A',
      html: '',
      htmlFile: { driveFileId: 'f', bytes: 2_000_000 },
    };
    expect(await storeMiniAppHtml(app, { largeFilesOn: true, drive: d })).toBe(
      app
    );
    expect(d.uploadFile).not.toHaveBeenCalled();
  });

  it('with the flag off saves inline as before, and names the limit only past 1 MiB', async () => {
    const d = drive();
    const ctx = { largeFilesOn: false, drive: d };
    expect((await storeMiniAppHtml({ title: 'A', html: big }, ctx)).html).toBe(
      big
    );
    await expect(
      storeMiniAppHtml({ title: 'A', html: huge }, ctx)
    ).rejects.toThrow(MINI_APP_TOO_BIG_MESSAGE);
    expect(d.uploadFile).not.toHaveBeenCalled();
  });

  it('asks for Drive when a big app has no Drive connection', async () => {
    await expect(
      storeMiniAppHtml(
        { title: 'A', html: big },
        { largeFilesOn: true, drive: null }
      )
    ).rejects.toThrow(MINI_APP_NEEDS_DRIVE_MESSAGE);
  });
});

describe('loadMiniAppHtml', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('downloads from the Drive file API without credentials, once per file', async () => {
    fetchMock.mockResolvedValue(new Response('<p>app</p>', { status: 200 }));
    const file = { driveFileId: 'load-1', bytes: 10 };
    expect(await loadMiniAppHtml(file)).toBe('<p>app</p>');
    expect(await loadMiniAppHtml(file)).toBe('<p>app</p>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(
      /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/load-1\?alt=media&key=/
    );
    expect(init.credentials).toBe('omit');
  });

  it('lets a failed download be tried again', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
    const file = { driveFileId: 'load-2', bytes: 10 };
    await expect(loadMiniAppHtml(file)).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(new Response('<p>ok</p>'));
    expect(await loadMiniAppHtml(file)).toBe('<p>ok</p>');
  });
});
