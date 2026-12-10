// Blocks every request that could save from a Playground working widget (UI_PLAYGROUND.md D25, D26).
import { guardWorkerScope, workerBootstrap } from './workerGuard';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Thrown (or reported) for a blocked request, so callers see an ordinary failed save. */
export const BLOCKED_MESSAGE = 'Saving is off in the Playground.';

/** True when the request could change something: any method but a read, or a beacon. */
export const isBlockedRequest = (method: string | undefined): boolean =>
  !READ_METHODS.has((method ?? 'GET').toUpperCase());

// Firebase Auth refreshes the shared session's token on its own; blocked quietly, since no widget asked to save.
const QUIET_HOSTS = [
  'securetoken.googleapis.com',
  'identitytoolkit.googleapis.com',
];
const isQuiet = (url: string): boolean => {
  try {
    return QUIET_HOSTS.includes(new URL(url, 'http://localhost').hostname);
  } catch {
    return false;
  }
};

// Google Drive and Docs APIs: the page runs on a placeholder Drive token, so their reads fail quietly instead of going out.
const DRIVE_HOSTS = [
  'www.googleapis.com',
  'content.googleapis.com',
  'docs.googleapis.com',
  'sheets.googleapis.com',
  'slides.googleapis.com',
];
const hostOf = (url: string): string => {
  try {
    return new URL(url, 'http://localhost').hostname;
  } catch {
    return '';
  }
};
/** True for a request to a Drive or Docs API, which the page never sends. */
export const isDriveRequest = (url: string): boolean =>
  DRIVE_HOSTS.includes(hostOf(url));

/** Answers a read-only callable from a scene's sample data; undefined leaves it blocked. */
export type CallableAnswer = (name: string, data: unknown) => unknown;
let callableAnswer: CallableAnswer | null = null;

/** Lets a Playground scene answer lookups, such as student names, that are POSTs but change nothing. */
export const answerCallables = (answer: CallableAnswer | null): void => {
  callableAnswer = answer;
};

const CALLABLE_HOST = /\.cloudfunctions\.net$/;
const callableName = (url: string): string | null => {
  try {
    const u = new URL(url, 'http://localhost');
    if (!CALLABLE_HOST.test(u.hostname)) return null;
    return u.pathname.split('/').filter(Boolean).pop() ?? null;
  } catch {
    return null;
  }
};

const readData = (body: unknown): { ok: boolean; data: unknown } => {
  if (typeof body !== 'string') return { ok: true, data: null };
  try {
    return { ok: true, data: (JSON.parse(body) as { data?: unknown }).data };
  } catch {
    return { ok: false, data: null };
  }
};

const answered = (url: string, body: unknown): Response | null => {
  const name = callableAnswer && callableName(url);
  if (!name || !callableAnswer) return null;
  const parsed = readData(body);
  if (!parsed.ok) return null;
  let result: unknown;
  try {
    result = callableAnswer(name, parsed.data);
  } catch {
    return null;
  }
  if (result === undefined) return null;
  return new Response(JSON.stringify({ result }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

/** Sample Drive files by id, served to Drive reads so a widget opens its sample items. */
const driveFiles = new Map<string, unknown>();

/** Lets the page's sample data answer Drive file reads; null clears them. */
export const serveDriveFiles = (
  files: Record<string, unknown> | null
): void => {
  driveFiles.clear();
  for (const [id, body] of Object.entries(files ?? {}))
    driveFiles.set(id, body);
};

const DRIVE_FILE = /^\/(?:upload\/)?drive\/v3\/files\/([^/]+)$/;

/** A sample file's content or metadata for a Drive read, else null. */
export const driveAnswer = (url: string): Response | null => {
  let u: URL;
  try {
    u = new URL(url, 'http://localhost');
  } catch {
    return null;
  }
  if (!isDriveRequest(url)) return null;
  const id = DRIVE_FILE.exec(u.pathname)?.[1];
  if (!id || !driveFiles.has(decodeURIComponent(id))) return null;
  const fileId = decodeURIComponent(id);
  const body =
    u.searchParams.get('alt') === 'media'
      ? driveFiles.get(fileId)
      : { id: fileId, name: fileId, mimeType: 'application/json' };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);

const methodOf = (input: RequestInfo | URL, init?: RequestInit): string =>
  init?.method ?? (input instanceof Request ? input.method : 'GET');

// Sockets and event streams can carry writes; the page's own origin (dev hot reload) stays open.
/** The resolved address when it is on the page's own origin, else null. */
const ownSocketHref = (win: Window, url: string | URL): string | null => {
  try {
    const u = new URL(String(url), win.location.href);
    return u.host === win.location.host ? u.href : null;
  } catch {
    return null;
  }
};

const GUARD_SOURCE = guardWorkerScope.toString();
const BOOT_SOURCE = workerBootstrap.toString();
let channels = 0;

type ServiceWorkers = { register: (...args: unknown[]) => Promise<unknown> };

type Guarded = Window & typeof globalThis;
const FRAME_TYPES = [
  'HTMLIFrameElement',
  'HTMLFrameElement',
  'HTMLObjectElement',
] as const;

/** A same-origin window this page can patch, else null (cross-origin children never see our credentials). */
const sameOriginWindow = (child: Window | null | undefined): Guarded | null => {
  try {
    const w = child as Guarded | null | undefined;
    return w && typeof w.XMLHttpRequest === 'function' ? w : null;
  } catch {
    return null;
  }
};

/** Guards every same-origin child frame and popup of win as it appears; returns the undo. */
const guardChildWindows = (
  win: Guarded,
  onBlocked: () => void
): (() => void) => {
  // A frame keeps its window object across pages but gets a new realm, so realms are tracked by their own XMLHttpRequest.
  const seen = new WeakSet<object>();
  const undos: { w: Guarded; realm: object; undo: () => void }[] = [];
  const guard = (child: Window | null | undefined) => {
    const w = sameOriginWindow(child);
    if (!w || w === win) return;
    const realm = w.XMLHttpRequest;
    if (seen.has(realm)) return;
    seen.add(realm);
    undos.push({ w, realm, undo: installNetworkGuard(w, onBlocked) });
  };

  const restores: (() => void)[] = [];
  const getters = new Map<string, () => unknown>();
  const scope = win as unknown as Record<string, unknown>;
  for (const type of FRAME_TYPES) {
    const proto = (scope[type] as { prototype?: object } | undefined)
      ?.prototype;
    if (!proto) continue;
    for (const key of ['contentWindow', 'contentDocument'] as const) {
      const desc = Object.getOwnPropertyDescriptor(proto, key);
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const get = desc?.get;
      if (!desc || !get || !desc.configurable) continue;
      getters.set(`${type}.${key}`, get);
      Object.defineProperty(proto, key, {
        ...desc,
        get(this: Element) {
          const value = get.call(this) as Window | Document | null;
          guard(
            key === 'contentWindow'
              ? (value as Window | null)
              : (value as Document | null)?.defaultView
          );
          return value;
        },
      });
      restores.push(() => Object.defineProperty(proto, key, desc));
    }
  }
  const guardFrame = (el: Element) => {
    for (const type of FRAME_TYPES) {
      const get = getters.get(`${type}.contentWindow`);
      const ctor = scope[type] as (new () => Element) | undefined;
      if (get && ctor && el instanceof ctor)
        guard(get.call(el) as Window | null);
    }
  };
  const guardTree = (node: Node) => {
    if (!(node instanceof win.Element)) return;
    guardFrame(node);
    node.querySelectorAll('iframe, frame, object').forEach(guardFrame);
  };

  // Guards a new frame's first window; a frame that later moves to another page is guarded again at load.
  const doc = win.document;
  guardTree(doc.documentElement);
  if (typeof win.MutationObserver === 'function') {
    const observer = new win.MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach(guardTree);
    });
    observer.observe(doc, { childList: true, subtree: true });
    restores.push(() => observer.disconnect());
  }
  // A frame that later moves to another page gets a new realm.
  const onLoad = (e: Event) => {
    if (e.target instanceof win.Element) guardFrame(e.target);
  };
  doc.addEventListener('load', onLoad, true);
  restores.push(() => doc.removeEventListener('load', onLoad, true));

  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalOpen = win.open;
  if (typeof originalOpen === 'function') {
    // A popup's listeners die with its page, so the opener re-checks its realm until it closes.
    const timers = new Set<number>();
    win.open = (...args: Parameters<Window['open']>) => {
      const popup = originalOpen.apply(win, args);
      guard(popup);
      if (!popup) return popup;
      const timer = win.setInterval(() => {
        if (popup.closed) {
          win.clearInterval(timer);
          timers.delete(timer);
        } else guard(popup);
      }, 50);
      timers.add(timer);
      return popup;
    };
    restores.push(() => {
      win.open = originalOpen;
      timers.forEach((t) => win.clearInterval(t));
    });
  }

  return () => {
    restores.forEach((restore) => restore());
    for (const { w, realm, undo } of undos) {
      try {
        // A frame that moved on has a new realm; the old one's undo would write stale functions onto it.
        if (sameOriginWindow(w)?.XMLHttpRequest === realm) undo();
      } catch {
        // A closed frame has nothing left to restore.
      }
    }
  };
};

/**
 * Patches fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon and workers in this window and its same-origin child frames so a write fails like a network error.
 * Reads still go through: chunks, fonts and pictures load as usual. Returns the undo.
 */
export const installNetworkGuard = (
  win: Window & typeof globalThis,
  onBlocked: () => void
): (() => void) => {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalFetch = win.fetch;
  const proto = win.XMLHttpRequest.prototype;
  // Restored as they were, on the same prototype.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalOpen = proto.open;
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalSend = proto.send;
  // jsdom has no sendBeacon.
  const hasBeacon = typeof win.navigator.sendBeacon === 'function';
  const originalBeacon = hasBeacon
    ? win.navigator.sendBeacon.bind(win.navigator)
    : null;
  const OriginalWebSocket = win.WebSocket;
  const OriginalEventSource = win.EventSource;
  const requests = new WeakMap<
    XMLHttpRequest,
    { method: string; url: string }
  >();
  const scope = win as unknown as Record<string, unknown>;
  const OriginalWorker = scope.Worker;
  const OriginalSharedWorker = scope.SharedWorker;
  const serviceWorkers = (
    win.navigator as unknown as { serviceWorker?: ServiceWorkers }
  ).serviceWorker;
  const originalRegister = serviceWorkers?.register;
  // Workers report their blocked writes back over this channel.
  const channelName = `playground-network-guard-${(channels += 1)}-${Math.random().toString(36).slice(2)}`;
  const channel =
    typeof BroadcastChannel === 'function'
      ? new BroadcastChannel(channelName)
      : null;
  if (channel) channel.onmessage = () => onBlocked();

  const patchFetch = typeof originalFetch === 'function';
  if (patchFetch)
    win.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      if (isBlockedRequest(methodOf(input, init))) {
        const answer = answered(urlOf(input), init?.body);
        if (answer) return Promise.resolve(answer);
        if (!isQuiet(urlOf(input))) onBlocked();
        return Promise.reject(new TypeError(BLOCKED_MESSAGE));
      }
      if (isDriveRequest(urlOf(input))) {
        const file = driveAnswer(urlOf(input));
        if (file) return Promise.resolve(file);
        return Promise.reject(new TypeError(BLOCKED_MESSAGE));
      }
      return originalFetch.call(win, input, init);
    };

  proto.open = function open(
    this: XMLHttpRequest,
    method: string,
    ...rest: unknown[]
  ) {
    requests.set(this, { method, url: String(rest[0]) });
    return (originalOpen as (...args: unknown[]) => void).call(
      this,
      method,
      ...rest
    );
  };

  proto.send = function send(
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null
  ) {
    const request = requests.get(this);
    const write = isBlockedRequest(request?.method);
    if (!write && !(request && isDriveRequest(request.url))) {
      originalSend.call(this, body);
      return;
    }
    if (write && (!request || !isQuiet(request.url))) onBlocked();
    // Same shape as a dropped connection: status 0, then error and loadend.
    queueMicrotask(() => {
      this.dispatchEvent(new ProgressEvent('error'));
      this.dispatchEvent(new ProgressEvent('loadend'));
    });
  };

  const guardCtor = <T extends object>(
    Original: T | undefined,
    set: (c: T) => void
  ) => {
    if (!Original) return;
    set(
      new Proxy(Original as unknown as new (...a: unknown[]) => object, {
        construct(target, args: [string | URL, ...unknown[]], newTarget) {
          const href = ownSocketHref(win, args[0]);
          if (href === null) {
            onBlocked();
            throw new DOMException(BLOCKED_MESSAGE, 'SecurityError');
          }
          const [, ...rest] = args;
          return Reflect.construct(
            target,
            [href, ...rest],
            newTarget
          ) as object;
        },
      }) as unknown as T
    );
  };
  guardCtor(OriginalWebSocket, (c) => (win.WebSocket = c));
  guardCtor(OriginalEventSource, (c) => (win.EventSource = c));

  if (hasBeacon) {
    win.navigator.sendBeacon = () => {
      onBlocked();
      return false;
    };
  }

  // Each dedicated worker starts from a blob that guards its own scope first.
  if (typeof OriginalWorker === 'function') {
    scope.Worker = new Proxy(
      OriginalWorker as new (...a: unknown[]) => object,
      {
        construct(target, args: unknown[], newTarget) {
          const href = new URL(String(args[0]), win.location.href).href;
          const isModule =
            (args[1] as { type?: string } | undefined)?.type === 'module';
          const source = workerBootstrap(
            GUARD_SOURCE,
            BOOT_SOURCE,
            href,
            isModule,
            channelName
          );
          const blob = URL.createObjectURL(
            new Blob([source], { type: 'text/javascript' })
          );
          try {
            return Reflect.construct(
              target,
              [blob, ...args.slice(1)],
              newTarget
            ) as object;
          } finally {
            URL.revokeObjectURL(blob);
          }
        },
      }
    );
  }
  // Shared and service workers outlive this page, so the Playground never starts one.
  if (typeof OriginalSharedWorker === 'function') {
    scope.SharedWorker = new Proxy(
      OriginalSharedWorker as new (...a: unknown[]) => object,
      {
        construct() {
          throw new DOMException(BLOCKED_MESSAGE, 'SecurityError');
        },
      }
    );
  }
  if (serviceWorkers && originalRegister) {
    serviceWorkers.register = () =>
      Promise.reject(new DOMException(BLOCKED_MESSAGE, 'SecurityError'));
  }

  const undoChildren = guardChildWindows(win, onBlocked);

  return () => {
    undoChildren();
    if (OriginalWorker) scope.Worker = OriginalWorker;
    if (OriginalSharedWorker) scope.SharedWorker = OriginalSharedWorker;
    if (serviceWorkers && originalRegister)
      serviceWorkers.register = originalRegister;
    channel?.close();
    if (patchFetch) win.fetch = originalFetch;
    proto.open = originalOpen;
    proto.send = originalSend;
    if (OriginalWebSocket) win.WebSocket = OriginalWebSocket;
    if (OriginalEventSource) win.EventSource = OriginalEventSource;
    if (originalBeacon) win.navigator.sendBeacon = originalBeacon;
  };
};
