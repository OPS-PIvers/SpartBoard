// Blocks every request that could save from a Playground working widget (UI_PLAYGROUND.md D25, D26).

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Thrown (or reported) for a blocked request, so callers see an ordinary failed save. */
export const BLOCKED_MESSAGE = 'Saving is off in the Playground.';

/** True when the request could change something: any method but a read, or a beacon. */
export const isBlockedRequest = (method: string | undefined): boolean =>
  !READ_METHODS.has((method ?? 'GET').toUpperCase());

const methodOf = (input: RequestInfo | URL, init?: RequestInit): string =>
  init?.method ?? (input instanceof Request ? input.method : 'GET');

/**
 * Patches fetch, XMLHttpRequest and sendBeacon in this window so a write fails like a network error.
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
  const originalBeacon = win.navigator.sendBeacon?.bind(win.navigator);
  const methods = new WeakMap<XMLHttpRequest, string>();

  win.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (isBlockedRequest(methodOf(input, init))) {
      onBlocked();
      return Promise.reject(new TypeError(BLOCKED_MESSAGE));
    }
    return originalFetch.call(win, input, init);
  };

  proto.open = function open(
    this: XMLHttpRequest,
    method: string,
    ...rest: unknown[]
  ) {
    methods.set(this, method);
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
    if (!isBlockedRequest(methods.get(this))) {
      originalSend.call(this, body);
      return;
    }
    onBlocked();
    // Same shape as a dropped connection: status 0, then error and loadend.
    queueMicrotask(() => {
      this.dispatchEvent(new ProgressEvent('error'));
      this.dispatchEvent(new ProgressEvent('loadend'));
    });
  };

  if (originalBeacon) {
    win.navigator.sendBeacon = () => {
      onBlocked();
      return false;
    };
  }

  return () => {
    win.fetch = originalFetch;
    proto.open = originalOpen;
    proto.send = originalSend;
    if (originalBeacon) win.navigator.sendBeacon = originalBeacon;
  };
};
