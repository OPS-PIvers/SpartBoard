import vm from 'node:vm';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  answerCallables,
  installNetworkGuard,
  serveDriveFiles,
  isBlockedRequest,
  isDriveRequest,
} from './networkGuard';
import { guardWorkerScope, workerBootstrap } from './workerGuard';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  parseWorkingWidgetUrl,
  workingWidgetLayout,
  workingWidgetUrl,
} from './frameParams';

// Runs a worker's source text against a stand-in scope.
const runWorker = (source: string, ...names: string[]) =>
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function(...names, source) as (...args: unknown[]) => void;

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

  it('guards a worker it starts, and the workers that worker starts', async () => {
    const win = window as unknown as Record<string, unknown>;
    const realWorker = win.Worker;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const realCreate = URL.createObjectURL;
    const sources: string[] = [];
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const realRevoke = URL.revokeObjectURL;
    const revoked: string[] = [];
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      sources.push(blob as unknown as string);
      return `blob:${window.location.origin}/${sources.length}`;
    };
    const started: unknown[][] = [];
    win.Worker = class {
      constructor(...args: unknown[]) {
        started.push(args);
      }
    };
    const onBlocked = vi.fn();
    try {
      undo = installNetworkGuard(window, onBlocked);
      new Worker('/assets/w.js');
      expect(started[0][0]).toBe(`blob:${window.location.origin}/1`);
      const source = await (sources[0] as unknown as Blob).text();

      const realFetch = vi.fn(() => Promise.resolve(new Response('ok')));
      const NestedWorker = vi.fn();
      const scope: Record<string, unknown> = {
        fetch: realFetch,
        Worker: NestedWorker,
        SharedWorker: vi.fn(),
      };
      const importScripts = vi.fn();
      runWorker(source, 'self', 'importScripts')(scope, importScripts);
      const href = `${window.location.origin}/assets/w.js`;
      expect(importScripts).toHaveBeenCalledWith(href);
      expect(revoked).toEqual([`blob:${window.location.origin}/1`]);
      expect((scope.location as URL).href).toBe(href);
      expect(new URL('model.bin', (scope.location as URL).href).href).toBe(
        `${window.location.origin}/assets/model.bin`
      );

      const workerFetch = scope.fetch as typeof fetch;
      await expect(
        workerFetch('https://us-central1-x.cloudfunctions.net/save', {
          method: 'POST',
        })
      ).rejects.toThrow(TypeError);
      await vi.waitFor(() => expect(onBlocked).toHaveBeenCalledOnce());
      await expect(
        workerFetch('https://www.googleapis.com/drive/v3/files/1')
      ).rejects.toThrow(TypeError);
      await workerFetch('model.bin');
      expect(realFetch).toHaveBeenCalledWith(
        `${window.location.origin}/assets/model.bin`,
        undefined
      );
      expect(realFetch).toHaveBeenCalledOnce();
      expect(
        () => new (scope.SharedWorker as new (u: string) => object)('s.js')
      ).toThrow();

      new (scope.Worker as new (u: string) => object)('nested.js');
      expect(NestedWorker).toHaveBeenCalledWith(
        `blob:${window.location.origin}/2`
      );
      expect(await (sources[1] as unknown as Blob).text()).toContain(
        JSON.stringify(`${window.location.origin}/assets/nested.js`)
      );
    } finally {
      undo?.();
      undo = null;
      expect(win.Worker).not.toBe(realWorker);
      win.Worker = realWorker;
      URL.createObjectURL = realCreate;
      URL.revokeObjectURL = realRevoke;
    }
  });

  it('keeps its own names out of a classic worker, so the real script can reuse them', () => {
    const href = 'https://localhost/assets/classic.js';
    const source = workerBootstrap(
      guardWorkerScope.toString(),
      workerBootstrap.toString(),
      href,
      false,
      'unused'
    );
    const context = vm.createContext({ fetch: vi.fn(), seen: null });
    context.self = context;
    // Scripts in one global share top-level names, as importScripts does in a worker.
    context.importScripts = (url: string) => {
      expect(url).toBe(href);
      vm.runInContext(
        'const boot = 1; const held = 2; seen = boot + held;',
        context
      );
    };
    vm.runInContext(source, context);
    expect(context.seen).toBe(3);
  });

  it('holds messages until a module worker has loaded', async () => {
    const href = 'https://localhost/assets/speak.js';
    const source = workerBootstrap(
      guardWorkerScope.toString(),
      workerBootstrap.toString(),
      href,
      true,
      'unused'
    );
    expect(source).toContain(`import(${JSON.stringify(href)})`);
    const scope = Object.assign(new EventTarget(), { fetch: vi.fn() });
    const seen: unknown[] = [];
    let loaded = (): void => undefined;
    // Node can't run import() here, so a stand-in loads the worker's code when the test says.
    const load = (url: string) =>
      new Promise<void>((resolve) => {
        loaded = () => {
          expect(url).toBe(href);
          scope.addEventListener('message', (e) =>
            seen.push((e as MessageEvent).data)
          );
          resolve();
        };
      });
    runWorker(
      source.replace(
        `import(${JSON.stringify(href)})`,
        `load(${JSON.stringify(href)})`
      ),
      'self',
      'load'
    )(scope, load);
    scope.dispatchEvent(new MessageEvent('message', { data: 'early' }));
    expect(seen).toEqual([]);
    loaded();
    await vi.waitFor(() => expect(seen).toEqual(['early']));
    scope.dispatchEvent(new MessageEvent('message', { data: 'late' }));
    expect(seen).toEqual(['early', 'late']);
  });

  it('refuses shared and service workers, and restores them', async () => {
    const win = window as unknown as Record<string, unknown>;
    const FakeShared = vi.fn();
    const register = vi.fn();
    win.SharedWorker = FakeShared;
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register },
    });
    try {
      undo = installNetworkGuard(window, vi.fn());
      expect(() => new SharedWorker('/s.js')).toThrow();
      await expect(
        navigator.serviceWorker.register('/sw.js')
      ).rejects.toThrow();
      expect(FakeShared).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
      undo();
      undo = null;
      expect(win.SharedWorker).toBe(FakeShared);
      expect(Reflect.get(navigator.serviceWorker, 'register')).toBe(register);
    } finally {
      delete win.SharedWorker;
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  describe('same-origin child frames', () => {
    const frames: HTMLIFrameElement[] = [];
    const addFrame = (into: Document = document, srcdoc?: string) => {
      const frame = into.createElement('iframe');
      if (srcdoc) frame.srcdoc = srcdoc;
      into.body.appendChild(frame);
      if (into === document) frames.push(frame);
      return frame;
    };
    const socketOf = (w: Window | null) =>
      (w as unknown as { WebSocket: new (url: string) => unknown }).WebSocket;
    const xhrBlocked = (w: Window | null) => {
      const Xhr = (w as unknown as typeof globalThis).XMLHttpRequest;
      const xhr = new Xhr();
      xhr.open('POST', 'https://firestore.googleapis.com/v1/save');
      const failed = new Promise<void>((resolve) => {
        xhr.onerror = () => resolve();
      });
      xhr.send('{}');
      return failed;
    };
    afterEach(() => {
      frames.splice(0).forEach((f) => f.remove());
    });

    it('guards a frame reached through contentWindow and contentDocument', async () => {
      const onBlocked = vi.fn();
      undo = installNetworkGuard(window, onBlocked);
      const frame = addFrame();
      await xhrBlocked(frame.contentWindow);
      expect(onBlocked).toHaveBeenCalledOnce();
      const viaDoc = addFrame().contentDocument?.defaultView ?? null;
      expect(() => new (socketOf(viaDoc))('wss://example.com/save')).toThrow(
        DOMException
      );
      expect(onBlocked).toHaveBeenCalledTimes(2);
    });

    it('guards an added frame through the page observer, without its getters', async () => {
      const onBlocked = vi.fn();
      undo = installNetworkGuard(window, onBlocked);
      addFrame(document, '<p>Hi</p>');
      await Promise.resolve();
      const child = window.frames[window.frames.length - 1];
      expect(() => new (socketOf(child))('wss://example.com/save')).toThrow(
        DOMException
      );
      expect(onBlocked).toHaveBeenCalledOnce();
    });

    it('guards the new realm a frame gets on another page, and undoes only that one', () => {
      const onBlocked = vi.fn();
      undo = installNetworkGuard(window, onBlocked);
      const frame = addFrame();
      const child = frame.contentWindow as unknown as Record<string, unknown>;
      // Model a navigation: same window object, fresh realm globals.
      const FreshXhr = vi.fn() as unknown as { prototype: object };
      FreshXhr.prototype = { open: vi.fn(), send: vi.fn() };
      const FreshSocket = vi.fn();
      child.XMLHttpRequest = FreshXhr;
      child.WebSocket = FreshSocket;
      frame.dispatchEvent(new Event('load'));
      expect(
        () => new (socketOf(frame.contentWindow))('wss://example.com/save')
      ).toThrow(DOMException);
      expect(onBlocked).toHaveBeenCalledOnce();
      undo();
      undo = null;
      expect(child.WebSocket).toBe(FreshSocket);
    });

    it('guards the new realm a popup gets on another page', () => {
      vi.useFakeTimers();
      // A frame window stands in for the popup; no load event reaches the opener here.
      const popup = addFrame().contentWindow;
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const realOpen = window.open;
      window.open = () => popup;
      try {
        const onBlocked = vi.fn();
        undo = installNetworkGuard(window, onBlocked);
        expect(window.open()).toBe(popup);
        const child = popup as unknown as Record<string, unknown>;
        const FreshXhr = vi.fn() as unknown as { prototype: object };
        FreshXhr.prototype = { open: vi.fn(), send: vi.fn() };
        const FreshSocket = vi.fn();
        child.XMLHttpRequest = FreshXhr;
        child.WebSocket = FreshSocket;
        vi.advanceTimersByTime(100);
        expect(() => new (socketOf(popup))('wss://example.com/save')).toThrow(
          DOMException
        );
        expect(onBlocked).toHaveBeenCalledOnce();
        undo();
        undo = null;
        expect(child.WebSocket).toBe(FreshSocket);
      } finally {
        window.open = realOpen;
        vi.useRealTimers();
      }
    });

    it('guards frames inside a guarded frame, and undoes them all', () => {
      const getter = () =>
        // eslint-disable-next-line @typescript-eslint/unbound-method
        Object.getOwnPropertyDescriptor(
          HTMLIFrameElement.prototype,
          'contentWindow'
        )?.get;
      const realGetter = getter();
      const onBlocked = vi.fn();
      undo = installNetworkGuard(window, onBlocked);
      const outer = addFrame();
      const innerDoc = outer.contentDocument;
      if (!innerDoc) throw new Error('no frame document');
      const inner = addFrame(innerDoc);
      const Inner = socketOf(inner.contentWindow);
      expect(() => new Inner('wss://example.com/save')).toThrow(DOMException);
      expect(onBlocked).toHaveBeenCalledOnce();
      undo();
      undo = null;
      expect(socketOf(inner.contentWindow)).not.toBe(Inner);
      expect(getter()).toBe(realGetter);
    });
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
