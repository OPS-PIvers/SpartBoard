import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  answerCallables,
  installNetworkGuard,
  serveDriveFiles,
  isBlockedRequest,
  isDriveRequest,
} from './networkGuard';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  parseWorkingWidgetUrl,
  workingWidgetLayout,
  workingWidgetUrl,
} from './frameParams';

describe('installNetworkGuard', () => {
  let undo: (() => void) | null = null;
  afterEach(() => {
    undo?.();
    undo = null;
    answerCallables(null);
    serveDriveFiles(null);
  });

  it('serves sample Drive files to reads and still blocks other Drive requests', async () => {
    window.fetch = vi.fn(() => Promise.resolve(new Response('real')));
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);
    serveDriveFiles({ 'drive-1': { title: 'Fractions Review' } });

    const res = await fetch(
      'https://www.googleapis.com/drive/v3/files/drive-1?alt=media'
    );
    expect(await res.json()).toEqual({ title: 'Fractions Review' });
    await expect(
      fetch('https://www.googleapis.com/drive/v3/files/other?alt=media')
    ).rejects.toThrow();
    await expect(
      fetch('https://www.googleapis.com/upload/drive/v3/files/drive-1', {
        method: 'PATCH',
        body: '{}',
      })
    ).rejects.toThrow();
  });

  it('lets the real Drive service open a sample quiz on the offline token', async () => {
    const real = vi.fn(() => Promise.reject(new Error('went out')));
    window.fetch = real;
    undo = installNetworkGuard(window, vi.fn());
    serveDriveFiles({
      'drive-q': { id: 'q', title: 'Fractions Review', questions: [] },
    });
    const drive = new QuizDriveService('playground-offline');
    await expect(drive.loadQuiz('drive-q')).resolves.toMatchObject({
      title: 'Fractions Review',
    });
    expect(real).not.toHaveBeenCalled();
  });

  it('answers a callable a scene registered and blocks the rest', async () => {
    window.fetch = vi.fn(() => Promise.resolve(new Response('ok')));
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);
    answerCallables((name, data) =>
      name === 'lookupV1' ? { echo: data } : undefined
    );

    const res = await fetch(
      'https://us-central1-x.cloudfunctions.net/lookupV1',
      { method: 'POST', body: JSON.stringify({ data: { id: 'a' } }) }
    );
    expect(await res.json()).toEqual({ result: { echo: { id: 'a' } } });
    expect(onBlocked).not.toHaveBeenCalled();

    await expect(
      fetch('https://us-central1-x.cloudfunctions.net/saveV1', {
        method: 'POST',
        body: '{"data":{}}',
      })
    ).rejects.toThrow(TypeError);
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('fails writes like a dropped connection and lets reads through', async () => {
    const realFetch = vi.fn(() => Promise.resolve(new Response('ok')));
    window.fetch = realFetch;
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);

    await expect(
      fetch('https://us-central1-x.cloudfunctions.net/save', { method: 'POST' })
    ).rejects.toThrow(TypeError);
    await expect(
      fetch(
        new Request('https://www.googleapis.com/drive/v3/files/1', {
          method: 'PATCH',
        })
      )
    ).rejects.toThrow(TypeError);
    expect(onBlocked).toHaveBeenCalledTimes(2);

    await fetch('/assets/chunk.js');
    expect(realFetch).toHaveBeenCalledTimes(1);
  });

  it('refuses foreign WebSocket and EventSource, and restores them', () => {
    const FakeSocket = vi.fn();
    const FakeSource = vi.fn();
    const win = window as unknown as Record<string, unknown>;
    const realSocket = win.WebSocket;
    const realSource = win.EventSource;
    win.WebSocket = FakeSocket;
    win.EventSource = FakeSource;
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);
    expect(() => new WebSocket('wss://example.com/save')).toThrow();
    expect(() => new EventSource('https://example.com/stream')).toThrow();
    expect(onBlocked).toHaveBeenCalledTimes(2);
    new WebSocket(`ws://${window.location.host}/hmr`);
    expect(FakeSocket).toHaveBeenCalledTimes(1);
    undo();
    undo = null;
    expect(win.WebSocket).toBe(FakeSocket);
    expect(win.EventSource).toBe(FakeSource);
    win.WebSocket = realSocket;
    win.EventSource = realSource;
  });

  it('errors a blocked XMLHttpRequest instead of sending it', async () => {
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', 'https://firebasestorage.googleapis.com/upload');
    const failed = new Promise<void>((resolve) => {
      xhr.onerror = () => resolve();
    });
    xhr.send('data');
    await failed;
    expect(onBlocked).toHaveBeenCalledOnce();
  });

  it('keeps Drive reads from going out without a save message', async () => {
    const realFetch = vi.fn(() => Promise.resolve(new Response('ok')));
    window.fetch = realFetch;
    const onBlocked = vi.fn();
    undo = installNetworkGuard(window, onBlocked);
    await expect(
      fetch('https://www.googleapis.com/drive/v3/files?q=x')
    ).rejects.toThrow(TypeError);
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://sheets.googleapis.com/v4/spreadsheets/1');
    const failed = new Promise<void>((resolve) => {
      xhr.onerror = () => resolve();
    });
    xhr.send();
    await failed;
    expect(realFetch).not.toHaveBeenCalled();
    expect(onBlocked).not.toHaveBeenCalled();
    expect(isDriveRequest('https://firebasestorage.googleapis.com/x')).toBe(
      false
    );
  });

  it('treats only reads as safe', () => {
    expect(isBlockedRequest('get')).toBe(false);
    expect(isBlockedRequest('HEAD')).toBe(false);
    expect(isBlockedRequest(undefined)).toBe(false);
    expect(isBlockedRequest('POST')).toBe(true);
    expect(isBlockedRequest('DELETE')).toBe(true);
  });
});

describe('working widget URL', () => {
  it('round-trips through the page parser', () => {
    const params = {
      widgetType: 'poll' as const,
      fixture: 'stress' as const,
      w: 420,
      h: 360,
      showChrome: false,
      showSettings: true,
      showToolbar: false,
      view: null,
    };
    const url = workingWidgetUrl(params);
    expect(parseWorkingWidgetUrl(url.slice(url.indexOf('?')))).toEqual({
      ok: true,
      params,
    });
  });

  it('carries a widget view and the toolbar, and drops a view the widget lacks', () => {
    const params = {
      widgetType: 'quiz' as const,
      fixture: 'typical' as const,
      w: 900,
      h: 600,
      showChrome: true,
      showSettings: false,
      showToolbar: true,
      view: 'monitor',
    };
    const url = workingWidgetUrl(params);
    expect(parseWorkingWidgetUrl(url.slice(url.indexOf('?')))).toEqual({
      ok: true,
      params,
    });
    const stray = parseWorkingWidgetUrl('?type=clock&scene=monitor');
    expect(stray.ok && stray.params.view).toBeNull();
  });

  it('leaves room under the window for a widget toolbar', () => {
    const base = { w: 400, h: 300, showChrome: false, showSettings: false };
    const layout = workingWidgetLayout({ ...base, showToolbar: true });
    expect(layout.windowY).toBeGreaterThan(0);
    expect(layout.pageH - layout.windowY - 300).toBeGreaterThanOrEqual(64);
  });

  it('refuses an unknown widget and clamps sizes', () => {
    expect(parseWorkingWidgetUrl('?type=nope').ok).toBe(false);
    expect(parseWorkingWidgetUrl('?type=__proto__').ok).toBe(false);
    const parsed = parseWorkingWidgetUrl('?type=clock&w=5&h=99999');
    expect(parsed.ok && [parsed.params.w, parsed.params.h]).toEqual([80, 4000]);
  });

  it('makes room for the drawer beside the window', () => {
    const layout = workingWidgetLayout({
      w: 400,
      h: 300,
      showChrome: true,
      showSettings: true,
    });
    expect(layout.pageW).toBeGreaterThan(900);
    expect(layout.pageH).toBeGreaterThanOrEqual(640);
    expect(
      workingWidgetLayout({
        w: 400,
        h: 300,
        showChrome: false,
        showSettings: false,
      })
    ).toEqual({ windowX: 0, windowY: 0, pageW: 400, pageH: 300 });
  });
});
