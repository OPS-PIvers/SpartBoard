import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  clearMiniAppLibraryCache,
  fillBoardMiniAppsFromCache,
  fillBoardMiniAppsFromWidgets,
  hydrateMiniAppConfig,
  hydrateMiniAppHtml,
  hydrateBoardMiniApps,
} from './hydrateMiniAppHtml';
import type { Dashboard, WidgetData } from '@/types';

const getDocMock = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (...args: unknown[]): unknown => getDocMock(...args),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const miniApp = (id: string, app: Record<string, unknown>): WidgetData =>
  ({
    id: `w-${id}`,
    type: 'miniApp',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    config: { activeApp: { id, title: id, ...app } },
  }) as unknown as WidgetData;

const snap = (data: Record<string, unknown> | null) => ({
  exists: () => data !== null,
  data: () => data,
});

const htmlOf = (w: WidgetData) =>
  (w.config as unknown as { activeApp: { html: string } }).activeApp.html;

describe('hydrateMiniAppHtml', () => {
  beforeEach(() => {
    getDocMock.mockReset();
    clearMiniAppLibraryCache();
  });

  it('fills a slim app from the owner library', async () => {
    getDocMock.mockResolvedValue(
      snap({ html: '<p>full</p>', htmlFile: { driveFileId: 'f', bytes: 4 } })
    );
    const [out] = await hydrateMiniAppHtml(
      [miniApp('a', { html: '' })],
      'owner'
    );
    expect(htmlOf(out)).toBe('<p>full</p>');
    expect(
      (out.config as unknown as { activeApp: { htmlFile: unknown } }).activeApp
        .htmlFile
    ).toEqual({ driveFileId: 'f', bytes: 4 });
    expect(getDocMock).toHaveBeenCalledWith('users/owner/miniapps/a');
  });

  it('leaves inline and Drive-backed apps and other widgets unchanged', async () => {
    const widgets = [
      miniApp('a', { html: '<p>inline</p>' }),
      miniApp('b', { html: '', htmlFile: { driveFileId: 'f', bytes: 1 } }),
      { ...miniApp('c', {}), type: 'clock' } as WidgetData,
    ];
    const out = await hydrateMiniAppHtml(widgets, 'owner');
    expect(out).toBe(widgets);
    expect(getDocMock).not.toHaveBeenCalled();
  });

  it('reads each library doc once for repeated apps', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'x' }));
    const out = await hydrateMiniAppHtml(
      [miniApp('a', {}), miniApp('a', {})],
      'owner'
    );
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(out.map(htmlOf)).toEqual(['x', 'x']);
  });

  it('leaves the widget as-is when the app is missing or the read fails', async () => {
    getDocMock.mockResolvedValueOnce(snap(null));
    const widgets = [miniApp('a', {})];
    expect((await hydrateMiniAppHtml(widgets, 'owner'))[0]).toBe(widgets[0]);
    getDocMock.mockRejectedValueOnce(new Error('denied'));
    expect(await hydrateMiniAppHtml(widgets, 'owner')).toBe(widgets);
  });

  it('keeps the apps that read when another read fails', async () => {
    getDocMock.mockImplementation((path: string) =>
      path.endsWith('/a')
        ? Promise.reject(new Error('denied'))
        : Promise.resolve(snap({ html: 'ok' }))
    );
    const out = await hydrateMiniAppHtml(
      [miniApp('a', {}), miniApp('b', {})],
      'owner'
    );
    expect(htmlOf(out[0])).toBeUndefined();
    expect(htmlOf(out[1])).toBe('ok');
  });

  it('keeps a board slim when hydrating would pass the size budget', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'x'.repeat(950_000) }));
    const slim = {
      id: 'b',
      widgets: [miniApp('a', {})],
    } as unknown as Dashboard;
    expect(await hydrateBoardMiniApps(slim, 'o')).toBe(slim);
  });

  it('leaves the library owner off a filled app', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'ok' }));
    const [out] = await hydrateMiniAppHtml(
      [miniApp('a', { libraryOwnerUid: 'owner' })],
      'owner'
    );
    expect(out.config).not.toHaveProperty('activeApp.libraryOwnerUid');
  });

  it('reports a board that is too large, and only that board', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'x'.repeat(950_000) }));
    const slim = {
      id: 'b',
      widgets: [miniApp('a', {})],
    } as unknown as Dashboard;
    const onTooLarge = vi.fn();
    await hydrateBoardMiniApps(slim, 'o', undefined, onTooLarge);
    expect(onTooLarge).toHaveBeenCalledTimes(1);

    getDocMock.mockResolvedValue(snap({ html: 'ok' }));
    clearMiniAppLibraryCache();
    onTooLarge.mockClear();
    await hydrateBoardMiniApps(slim, 'o', undefined, onTooLarge);
    getDocMock.mockResolvedValue(snap(null));
    clearMiniAppLibraryCache();
    await hydrateBoardMiniApps(slim, 'o', undefined, onTooLarge);
    expect(onTooLarge).not.toHaveBeenCalled();
  });

  it('skips an app id that contains a slash', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'ok' }));
    const widgets = [miniApp('a/b', {}), miniApp('c', {})];
    const out = await hydrateMiniAppHtml(widgets, 'owner');
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(out[0]).toBe(widgets[0]);
    expect(htmlOf(out[1])).toBe('ok');
  });

  it('measures the size budget in bytes', async () => {
    getDocMock.mockResolvedValue(snap({ html: '€'.repeat(350_000) }));
    const slim = {
      id: 'b',
      widgets: [miniApp('a', {})],
    } as unknown as Dashboard;
    expect(await hydrateBoardMiniApps(slim, 'o', 900_000)).toBe(slim);
    expect(await hydrateBoardMiniApps(slim, 'o', 1_200_000)).not.toBe(slim);
  });

  it('reads each app once while the cache is warm and fills from it', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'x' }));
    const board = {
      id: 'b',
      widgets: [miniApp('a', {})],
    } as unknown as Dashboard;
    expect(fillBoardMiniAppsFromCache(board, 'o')).toBe(board);
    await hydrateBoardMiniApps(board, 'o');
    await hydrateBoardMiniApps(board, 'o');
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(htmlOf(fillBoardMiniAppsFromCache(board, 'o').widgets[0])).toBe('x');
  });

  it('does nothing without an owner', async () => {
    const widgets = [miniApp('a', {})];
    expect(await hydrateMiniAppHtml(widgets, undefined)).toBe(widgets);
  });

  it('hydrates a board and returns an inline board unchanged', async () => {
    getDocMock.mockResolvedValue(snap({ html: 'x' }));
    const slim = {
      id: 'b',
      widgets: [miniApp('a', {})],
    } as unknown as Dashboard;
    expect(htmlOf((await hydrateBoardMiniApps(slim, 'o')).widgets[0])).toBe(
      'x'
    );
    const inline = {
      id: 'b',
      widgets: [miniApp('a', { html: 'i' })],
    } as unknown as Dashboard;
    expect(await hydrateBoardMiniApps(inline, 'o')).toBe(inline);
  });

  it('fills a slim app from the share widgets a collaborator keeps', () => {
    const slim = {
      id: 'b',
      widgets: [miniApp('a', { html: '' })],
    } as unknown as Dashboard;
    const out = fillBoardMiniAppsFromWidgets(slim, [
      miniApp('a', { html: '<p>share</p>' }),
    ]);
    expect(htmlOf(out.widgets[0])).toBe('<p>share</p>');
  });

  it('keeps an inline board and a board with no matching share app as is', () => {
    const inline = {
      id: 'b',
      widgets: [miniApp('a', { html: 'i' })],
    } as unknown as Dashboard;
    expect(
      fillBoardMiniAppsFromWidgets(inline, [miniApp('a', { html: 's' })])
    ).toBe(inline);
    const slim = {
      id: 'b',
      widgets: [miniApp('a', { html: '' })],
    } as unknown as Dashboard;
    expect(
      fillBoardMiniAppsFromWidgets(slim, [miniApp('z', { html: 's' })])
    ).toBe(slim);
    expect(fillBoardMiniAppsFromWidgets(slim, undefined)).toBe(slim);
  });

  it('prefers the share widget with the same widget id over another with the same app', () => {
    const slim = {
      id: 'b',
      widgets: [miniApp('a', { html: '' })],
    } as unknown as Dashboard;
    const other = { ...miniApp('a', { html: '<p>other</p>' }), id: 'w-zzz' };
    const out = fillBoardMiniAppsFromWidgets(slim, [
      other,
      miniApp('a', { html: '<p>same</p>' }),
    ]);
    expect(htmlOf(out.widgets[0])).toBe('<p>same</p>');
  });
});

describe('hydrateMiniAppConfig', () => {
  beforeEach(() => {
    getDocMock.mockReset();
    clearMiniAppLibraryCache();
  });

  it('fills a slim app in a live session config before it is broadcast', async () => {
    getDocMock.mockResolvedValue(snap({ html: '<p>full</p>' }));
    const config = { activeApp: { id: 'a', title: 'a', html: '' } };
    const out = await hydrateMiniAppConfig(config, 'teacher');
    expect(out.activeApp.html).toBe('<p>full</p>');
    expect(getDocMock).toHaveBeenCalledWith('users/teacher/miniapps/a');
  });

  it('returns configs without an app and inline apps untouched', async () => {
    const plain = { other: 1 };
    expect(await hydrateMiniAppConfig(plain, 'teacher')).toBe(plain);
    const inline = { activeApp: { id: 'a', title: 'a', html: '<p>x</p>' } };
    expect(await hydrateMiniAppConfig(inline, 'teacher')).toBe(inline);
    expect(getDocMock).not.toHaveBeenCalled();
  });

  it('keeps the slim config when the library read fails', async () => {
    getDocMock.mockRejectedValue(new Error('denied'));
    const config = { activeApp: { id: 'a', title: 'a', html: '' } };
    expect(await hydrateMiniAppConfig(config, 'teacher')).toBe(config);
  });
});

describe('library fields follow the library doc', () => {
  beforeEach(() => {
    getDocMock.mockReset();
    clearMiniAppLibraryCache();
  });

  it('overwrites the slim results fields from the library doc', async () => {
    getDocMock.mockResolvedValue(
      snap({
        html: '<p>x</p>',
        collectsResults: false,
        submitCheck: { len: 2 },
      })
    );
    const [out] = await hydrateMiniAppHtml(
      [miniApp('a', { html: '', collectsResults: true, manifest: { q: 1 } })],
      'owner'
    );
    const app = (
      out.config as unknown as { activeApp: Record<string, unknown> }
    ).activeApp;
    expect(app.collectsResults).toBe(false);
    expect(app.submitCheck).toEqual({ len: 2 });
    expect(app.manifest).toBeUndefined();
  });

  it('keeps the slim values when the library doc is missing', async () => {
    getDocMock.mockResolvedValue(snap(null));
    const widgets = [miniApp('a', { html: '', collectsResults: true })];
    const out = await hydrateMiniAppHtml(widgets, 'owner');
    expect(out).toBe(widgets);
  });
});
