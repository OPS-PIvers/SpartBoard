// Runs the Playground network guard inside workers; both functions are sent as source text, so they use nothing from outside.

type Ctor = new (...args: unknown[]) => object;

/** The parts of a window or worker scope the worker guard patches. */
export interface WorkerGuardScope {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  XMLHttpRequest?: { prototype: XMLHttpRequest };
  WebSocket?: unknown;
  EventSource?: unknown;
  Worker?: unknown;
  SharedWorker?: unknown;
}

/** Patches a worker scope so writes, Drive calls and foreign sockets fail, and wraps the workers it starts. */
export function guardWorkerScope(
  scope: WorkerGuardScope,
  scriptUrl: string,
  channel: string,
  boot: (href: string, isModule: boolean) => string
): void {
  const message = 'Saving is off in the Playground.';
  const reads = ['GET', 'HEAD', 'OPTIONS'];
  const quietHosts = [
    'securetoken.googleapis.com',
    'identitytoolkit.googleapis.com',
  ];
  const driveHosts = [
    'www.googleapis.com',
    'content.googleapis.com',
    'docs.googleapis.com',
    'sheets.googleapis.com',
    'slides.googleapis.com',
  ];
  // A worker started from a blob has a blob address, so relative paths resolve against the real script.
  const resolve = (url: unknown): string => {
    try {
      return new URL(String(url), scriptUrl).href;
    } catch {
      return String(url);
    }
  };
  const parse = (url: string): URL | null => {
    try {
      return new URL(url);
    } catch {
      return null;
    }
  };
  const isWrite = (method: string | undefined): boolean =>
    !reads.includes((method ?? 'GET').toUpperCase());
  const isDrive = (url: string): boolean =>
    driveHosts.includes(parse(url)?.hostname ?? '');
  const report = (url: string): void => {
    if (quietHosts.includes(parse(url)?.hostname ?? '')) return;
    try {
      const out = new BroadcastChannel(channel);
      out.postMessage('blocked');
      out.close();
    } catch {
      // No channel: the request still fails.
    }
  };

  // Built workers read self.location.href for import.meta.url, so it names the real script, not the blob.
  try {
    Object.defineProperty(scope, 'location', {
      configurable: true,
      value: new URL(scriptUrl),
    });
  } catch {
    // Left as the blob address.
  }

  const realFetch = scope.fetch.bind(scope);
  scope.fetch = (input, init) => {
    const isRequest =
      typeof Request !== 'undefined' && input instanceof Request;
    const url = isRequest ? input.url : resolve(input);
    const method = init?.method ?? (isRequest ? input.method : 'GET');
    if (isWrite(method) || isDrive(url)) {
      if (isWrite(method)) report(url);
      return Promise.reject(new TypeError(message));
    }
    return realFetch(isRequest ? input : url, init);
  };

  const proto = scope.XMLHttpRequest?.prototype;
  if (proto) {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const open = proto.open as (...args: unknown[]) => void;
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const send = proto.send;
    const requests = new WeakMap<object, { method: string; url: string }>();
    proto.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ) {
      const href = resolve(url);
      requests.set(this, { method, url: href });
      open.call(this, method, href, ...rest);
    };
    proto.send = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ) {
      const request = requests.get(this);
      const write = isWrite(request?.method);
      if (!write && !(request && isDrive(request.url))) {
        send.call(this, body);
        return;
      }
      if (write) report(request?.url ?? '');
      queueMicrotask(() => {
        this.dispatchEvent(new ProgressEvent('error'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      });
    };
  }

  const origin = parse(scriptUrl)?.origin;
  const sameOrigin = (url: unknown): string | null => {
    const href = resolve(url);
    return parse(href)?.origin === origin ? href : null;
  };
  const wrap = (
    key: 'WebSocket' | 'EventSource' | 'Worker' | 'SharedWorker',
    construct: (target: Ctor, args: unknown[], newTarget: Ctor) => object
  ): void => {
    const Original = scope[key];
    if (typeof Original !== 'function') return;
    scope[key] = new Proxy(Original as Ctor, {
      construct: (target, args: unknown[], newTarget: Ctor) =>
        construct(target, args, newTarget),
    });
  };
  const socket = (target: Ctor, args: unknown[], newTarget: Ctor): object => {
    const href = sameOrigin(args[0]);
    if (href === null) {
      report(String(args[0]));
      throw new DOMException(message, 'SecurityError');
    }
    return Reflect.construct(target, [href, ...args.slice(1)], newTarget);
  };
  wrap('WebSocket', socket);
  wrap('EventSource', socket);
  wrap('Worker', (target, args, newTarget) => {
    const options = args[1] as { type?: string } | undefined;
    const source = boot(resolve(args[0]), options?.type === 'module');
    const blob = URL.createObjectURL(
      new Blob([source], { type: 'text/javascript' })
    );
    try {
      return Reflect.construct(target, [blob, ...args.slice(1)], newTarget);
    } finally {
      URL.revokeObjectURL(blob);
    }
  });
  wrap('SharedWorker', () => {
    throw new DOMException(message, 'SecurityError');
  });
}

/** The source of a worker that guards itself, then runs the script at href, holding messages until it has loaded. */
export function workerBootstrap(
  guardSource: string,
  bootSource: string,
  href: string,
  isModule: boolean,
  channel: string
): string {
  const text = JSON.stringify;
  // A block keeps these names out of a classic worker's global scope, where the real script runs.
  const guard = [
    '{',
    `const boot = ${bootSource};`,
    `(${guardSource})(self, ${text(href)}, ${text(channel)}, (h, m) => boot(${text(guardSource)}, ${text(bootSource)}, h, m, ${text(channel)}));`,
  ].join('\n');
  if (!isModule) return `${guard}\n}\nimportScripts(${text(href)});`;
  return [
    guard,
    'const held = [];',
    'const hold = (e) => { e.stopImmediatePropagation(); held.push(e); };',
    "self.addEventListener('message', hold);",
    `import(${text(href)}).then(() => {`,
    "  self.removeEventListener('message', hold);",
    "  for (const e of held) self.dispatchEvent(new MessageEvent('message', { data: e.data, ports: [...e.ports] }));",
    '}, (err) => { setTimeout(() => { throw err; }); });',
    '}',
  ].join('\n');
}
