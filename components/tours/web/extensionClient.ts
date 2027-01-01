import {
  CHECK_PROTOCOL,
  EXTENSION_PROTOCOL_VERSION,
  isCheckRunId,
  OPEN_PROTOCOL,
  parseWebTourLocator,
  SAVED_STEP_PROTOCOL,
  SCHOOLOGY_CONNECT_PROTOCOL,
  SCORED_MATCH_PROTOCOL,
  WEB_TOUR_PORT,
  type ExtensionInstall,
  type ExtensionProfile,
  type ExtensionUpdateStatus,
  type WebTourCheckProgress,
  type WebTourOpenFailure,
  type WebTourProgressMessage,
  type WebTourSavedStep,
  type WebTourStartTour,
  type WebTourSuggestPost,
} from './extensionProtocol';
import { isCapturedPicture } from './recorderProtocol';

export const WEB_TOUR_PROTOCOL = 2;

export const REPICK_PROTOCOL = 3;

export type WebTourPortEvent = WebTourProgressMessage | WebTourSuggestPost;

export type WebTourCheckEvent = WebTourCheckProgress | WebTourSuggestPost;

export type ExtensionStatus =
  | { kind: 'none' }
  | {
      kind: 'ready';
      protocol: number;
      version: string;
      profile: ExtensionProfile;
      install?: ExtensionInstall;
    };

interface ChromePort {
  postMessage: (message: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (cb: (message: unknown) => void) => void };
  onDisconnect: { addListener: (cb: () => void) => void };
}

interface ChromeRuntime {
  sendMessage: (
    extensionId: string,
    message: unknown,
    callback: (reply: unknown) => void
  ) => void;
  connect: (extensionId: string, info: { name: string }) => ChromePort;
  lastError?: unknown;
}

const PING_TIMEOUT_MS = 1500;

export const extensionId = (): string | null => {
  const id: unknown = import.meta.env.VITE_SPART_EXTENSION_ID;
  return typeof id === 'string' && /^[a-p]{32}$/.test(id) ? id : null;
};

const runtime = (): ChromeRuntime | null => {
  const chrome = (globalThis as { chrome?: { runtime?: ChromeRuntime } })
    .chrome;
  return typeof chrome?.runtime?.sendMessage === 'function'
    ? chrome.runtime
    : null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function send(message: unknown, timeoutMs: number): Promise<unknown> {
  const id = extensionId();
  const rt = runtime();
  if (!id || !rt) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      rt.sendMessage(id, message, (reply) => {
        clearTimeout(timer);
        resolve(rt.lastError ? null : reply);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export function parsePing(reply: unknown): ExtensionStatus {
  if (!isRecord(reply) || reply.ok !== true) return { kind: 'none' };
  const { protocol, version, profile, install } = reply;
  if (!Number.isInteger(protocol) || typeof version !== 'string') {
    return { kind: 'none' };
  }
  return {
    kind: 'ready',
    protocol: protocol as number,
    version,
    profile: profile === 'staff' || profile === 'other' ? profile : 'none',
    ...(install === 'policy' || install === 'user' || install === 'dev'
      ? { install }
      : {}),
  };
}

export async function pingExtension(): Promise<ExtensionStatus> {
  return parsePing(await send({ type: 'ping' }, PING_TIMEOUT_MS));
}

export const canPlayWebTours = (status: ExtensionStatus): boolean =>
  status.kind === 'ready' &&
  status.protocol >= WEB_TOUR_PROTOCOL &&
  status.profile === 'staff';

export const canCheckWebTours = (status: ExtensionStatus): boolean =>
  canPlayWebTours(status) &&
  status.kind === 'ready' &&
  status.protocol >= CHECK_PROTOCOL;

export type StartResult =
  { ok: true; tabId: number } | { ok: false; error: string };

export async function startWebTour(
  tour: WebTourStartTour,
  startUrl: string,
  stepIndex: number,
  checkRunId?: string
): Promise<StartResult> {
  const {
    press: _press,
    fastTo: _fastTo,
    stopAt: _stopAt,
    resume: _resume,
    ...plain
  } = tour;
  const reply = await send(
    checkRunId
      ? {
          type: 'web-tour/check',
          startUrl,
          stepIndex,
          tour,
          runId: checkRunId,
        }
      : { type: 'web-tour/start', startUrl, stepIndex, tour: plain },
    30_000
  );
  if (isRecord(reply) && reply.ok === true && Number.isInteger(reply.tabId)) {
    return { ok: true, tabId: reply.tabId as number };
  }
  const error =
    isRecord(reply) && typeof reply.error === 'string'
      ? reply.error
      : 'no-reply';
  return { ok: false, error };
}

export const canOpenWebTours = (status: ExtensionStatus): boolean =>
  canPlayWebTours(status) &&
  status.kind === 'ready' &&
  status.protocol >= OPEN_PROTOCOL;

export interface OpenedWebTour {
  title?: string;
  steps?: number;
}

export type OpenResult =
  | ({ ok: true; tabId: number } & OpenedWebTour)
  | { ok: false; error: string; why?: WebTourOpenFailure };

const OPEN_FAILURES: readonly WebTourOpenFailure[] = [
  'signed-out',
  'no-access',
  'not-set-up',
  'not-found',
  'offline',
  'needs-update',
];

const isCount = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0;

export async function openWebTour(
  setId: string,
  stepIndex?: number
): Promise<OpenResult> {
  const reply = await send(
    {
      type: 'web-tour/open',
      setId,
      ...(stepIndex === undefined ? {} : { stepIndex }),
    },
    60_000
  );
  if (!isRecord(reply)) return { ok: false, error: 'no-reply' };
  const { tabId, title, steps, error } = reply;
  if (reply.ok === true && Number.isInteger(tabId)) {
    return {
      ok: true,
      tabId: tabId as number,
      ...(typeof title === 'string' && title.trim() ? { title } : {}),
      ...(isCount(steps) && steps > 0 ? { steps } : {}),
    };
  }
  const why = OPEN_FAILURES.find((w) => w === reply.why);
  return {
    ok: false,
    error: typeof error === 'string' ? error : 'no-reply',
    ...(why ? { why } : {}),
  };
}

export async function savedWebTourStep(
  setId: string,
  extensionProtocol: number
): Promise<WebTourSavedStep | null> {
  if (extensionProtocol < SAVED_STEP_PROTOCOL) return null;
  const reply = await send({ type: 'web-tour/saved', setId }, 5_000);
  if (!isRecord(reply) || reply.ok !== true || !isRecord(reply.saved))
    return null;
  const { stepIndex, steps, resumeAt } = reply.saved;
  return isCount(stepIndex) &&
    isCount(steps) &&
    isCount(resumeAt) &&
    stepIndex < steps &&
    resumeAt <= stepIndex
    ? { stepIndex, steps, resumeAt }
    : null;
}

export async function updateExtension(): Promise<ExtensionUpdateStatus | null> {
  const reply = await send({ type: 'extension/update' }, 30_000);
  return isRecord(reply) &&
    reply.ok === true &&
    (reply.update === 'available' ||
      reply.update === 'none' ||
      reply.update === 'throttled')
    ? reply.update
    : null;
}

export const canConnectSchoology = (status: ExtensionStatus): boolean =>
  status.kind === 'ready' &&
  status.profile === 'staff' &&
  status.protocol >= SCHOOLOGY_CONNECT_PROTOCOL;

const signedInReply = (reply: unknown): boolean | null =>
  isRecord(reply) && reply.ok === true && typeof reply.signedIn === 'boolean'
    ? reply.signedIn
    : null;

export async function extensionSignedIn(): Promise<boolean | null> {
  return signedInReply(
    await send({ type: 'schoology/signed-in' }, PING_TIMEOUT_MS)
  );
}

export async function connectExtension(): Promise<boolean> {
  return (
    signedInReply(await send({ type: 'schoology/connect' }, 300_000)) === true
  );
}

export function watchWebTour(
  setId: string,
  onEvent: (event: WebTourPortEvent) => void,
  onGone: () => void,
  extensionProtocol = 0
): () => void {
  return openWatch(
    setId,
    (m) => parseWebTourPortEvent(m, setId),
    onEvent,
    onGone,
    extensionProtocol
  );
}

export function watchWebTourCheck(
  setId: string,
  onEvent: (event: WebTourCheckEvent) => void,
  onGone: () => void
): () => void {
  return openWatch(
    setId,
    (m) => parseWebTourCheckEvent(m, setId),
    onEvent,
    onGone,
    CHECK_PROTOCOL
  );
}

function openWatch<E>(
  setId: string,
  parse: (message: unknown) => E | null,
  onEvent: (event: E) => void,
  onGone: () => void,
  extensionProtocol: number
): () => void {
  const id = extensionId();
  const rt = runtime();
  if (!id || !rt) {
    onGone();
    return () => undefined;
  }
  let port: ChromePort;
  try {
    port = rt.connect(id, { name: WEB_TOUR_PORT });
  } catch {
    onGone();
    return () => undefined;
  }
  let closed = false;
  port.onMessage.addListener((message) => {
    const event = parse(message);
    if (event && !closed) onEvent(event);
  });
  port.onDisconnect.addListener(() => {
    if (!closed) onGone();
  });
  port.postMessage(
    extensionProtocol >= SCORED_MATCH_PROTOCOL
      ? { type: 'web-tour/watch', setId, protocol: EXTENSION_PROTOCOL_VERSION }
      : { type: 'web-tour/watch', setId }
  );
  return () => {
    closed = true;
    port.disconnect();
  };
}

const CHECK_RESULTS = ['found', 'weak', 'ambiguous', 'none'] as const;

export function parseWebTourSuggest(
  message: unknown,
  setId: string
): WebTourSuggestPost | null {
  if (!isRecord(message) || message.type !== 'web-tour/suggest') return null;
  if (message.setId !== setId) return null;
  const { stepIndex, stepId, runId } = message;
  if (!Number.isInteger(stepIndex) || (stepIndex as number) < 0) return null;
  if (typeof stepId !== 'string' || !stepId || stepId.length > 200) return null;
  if (runId !== undefined && !isCheckRunId(runId)) return null;
  const raw = message.locator;
  if (isRecord(raw) && 'frames' in raw) return null;
  const locator = parseWebTourLocator(raw);
  if (!locator) return null;
  return {
    type: 'web-tour/suggest',
    setId,
    stepIndex: stepIndex as number,
    stepId,
    locator,
    ...(typeof runId === 'string' ? { runId } : {}),
    ...(isCapturedPicture(message.picture) ? { picture: message.picture } : {}),
  };
}

export function parseWebTourCheckEvent(
  message: unknown,
  setId: string
): WebTourCheckEvent | null {
  if (!isRecord(message) || message.setId !== setId) return null;
  const { runId } = message;
  if (!isCheckRunId(runId)) return null;
  if (message.type === 'web-tour/suggest')
    return parseWebTourSuggest(message, setId);
  const index = message.stepIndex;
  if (!Number.isInteger(index) || (index as number) < 0) return null;
  const stepIndex = index as number;
  if (message.type === 'web-tour/check-end') {
    return typeof message.done === 'boolean'
      ? {
          type: 'web-tour/check-end',
          setId,
          runId,
          stepIndex,
          done: message.done,
        }
      : null;
  }
  if (message.type !== 'web-tour/check-step') return null;
  const { stepId } = message;
  const result = CHECK_RESULTS.find((r) => r === message.result);
  if (typeof stepId !== 'string' || !result) return null;
  return {
    type: 'web-tour/check-step',
    setId,
    runId,
    stepIndex,
    stepId,
    result,
  };
}

export function parseWebTourPortEvent(
  message: unknown,
  setId: string
): WebTourPortEvent | null {
  if (!isRecord(message) || message.setId !== setId) return null;
  const index = message.stepIndex;
  const validIndex = Number.isInteger(index) && (index as number) >= 0;
  switch (message.type) {
    case 'web-tour/step': {
      const { stepId, match } = message;
      if (!validIndex || typeof stepId !== 'string') return null;
      if (
        match !== 'role' &&
        match !== 'text' &&
        match !== 'css' &&
        match !== 'score' &&
        match !== 'none'
      ) {
        return null;
      }
      return {
        type: 'web-tour/step',
        setId,
        stepIndex: index as number,
        stepId,
        match,
      };
    }
    case 'web-tour/done':
      return { type: 'web-tour/done', setId };
    case 'web-tour/suggest':
      return message.runId === undefined
        ? parseWebTourSuggest(message, setId)
        : null;
    case 'web-tour/exit':
    case 'web-tour/closed':
      return validIndex
        ? { type: message.type, setId, stepIndex: index as number }
        : null;
    default:
      return null;
  }
}
