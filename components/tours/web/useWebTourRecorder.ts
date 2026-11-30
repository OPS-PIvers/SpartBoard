import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { logError } from '@/utils/logError';
import { EXTENSION_PROTOCOL_VERSION } from './extensionProtocol';
import {
  parseRecorderPortMessage,
  RECORDER_PORT,
  type RecordedWebStep,
} from './recorderProtocol';

const KEEP_ALIVE_MS = 25_000;
const RECONNECT_MS = 1_000;
const MAX_RECONNECTS = 5;

export type RecorderLink = 'off' | 'connecting' | 'connected' | 'unavailable';

interface ChromePort {
  postMessage: (msg: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (fn: (msg: unknown) => void) => void };
  onDisconnect: { addListener: (fn: () => void) => void };
}

interface ChromeRuntime {
  connect?: (id: string, info: { name: string }) => ChromePort;
}

const extensionId = (): string =>
  (import.meta.env.VITE_SPART_EXTENSION_ID as string | undefined) ?? '';

const runtime = (): ChromeRuntime | null =>
  (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime ??
  null;

/** Where a fix happens: the step's page, its number for the Page bar, and whether only its picture changes. */
export interface FixSite {
  url: string;
  n: number;
  retake: boolean;
  /** The bar waits for a run that is playing up to the step (PLAY_TO_PROTOCOL). */
  play?: true;
  /** The site tab is already at the step and is used as it stands (RESUME_PROTOCOL). */
  keep?: true;
}

/** Opens the recorder port for one web tour draft; each recorded step is saved by `onStep`, then acknowledged. */
export function useWebTourRecorder({
  setId,
  title,
  onStep,
  onRepicked,
  onFixEnded,
  onRecordEnded,
  onRecheck,
  onRestart,
}: {
  setId: string;
  title: string;
  onStep: (step: RecordedWebStep) => Promise<void>;
  /** A step picked again on the site; it carries the id of the step it replaces. */
  onRepicked?: (step: RecordedWebStep) => Promise<void>;
  /** A fix on the site that ended with no pick. */
  onFixEnded?: (stepId: string, why: 'cancelled' | 'failed') => void;
  /** A recording on the site ended: how many steps it added, or that the site couldn't be opened. */
  onRecordEnded?: (added: number, failed: boolean) => void;
  /** A fix made from a check on the site has been saved; the tour is ready to be checked again. */
  onRecheck?: () => void;
  /** Start over was pressed on the Page bar. */
  onRestart?: () => void;
}): {
  link: RecorderLink;
  connect: () => void;
  disconnect: () => void;
  /** With `site`, the extension opens the step's page with the Page bar (PAGE_BAR_PROTOCOL). */
  repick: (stepId: string, site?: FixSite) => void;
  /** Records on the site from the Page bar (RECORD_BAR_PROTOCOL); `n` is the step new steps go after. */
  record: (url: string, n: number, how?: 'play' | 'keep') => void;
} {
  const [link, setLink] = useState<RecorderLink>('off');
  const port = useRef<ChromePort | null>(null);
  const onStepRef = useRef(onStep);
  const onRepickedRef = useRef(onRepicked);
  // Posts on the attached port; null until the extension answers the attach.
  const attachedPost = useRef<((msg: object) => void) | null>(null);
  const pendingRepick = useRef<object | null>(null);
  const onFixEndedRef = useRef(onFixEnded);
  const onRecordEndedRef = useRef(onRecordEnded);
  const onRecheckRef = useRef(onRecheck);
  const onRestartRef = useRef(onRestart);
  const done = useRef(new Set<string>());
  const queue = useRef<Promise<void>>(Promise.resolve());

  useLayoutEffect(() => {
    onStepRef.current = onStep;
    onRepickedRef.current = onRepicked;
    onFixEndedRef.current = onFixEnded;
    onRecordEndedRef.current = onRecordEnded;
    onRecheckRef.current = onRecheck;
    onRestartRef.current = onRestart;
  }, [onStep, onRepicked, onFixEnded, onRecordEnded, onRecheck, onRestart]);

  const wanted = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };

  const disconnect = useCallback(() => {
    wanted.current = false;
    clearTimers();
    port.current?.disconnect();
    port.current = null;
    attachedPost.current = null;
    pendingRepick.current = null;
    setLink('off');
  }, []);

  const open = useCallback(
    (retries: number) => {
      const openPort = (left: number): void => {
        if (port.current) return;
        const id = extensionId();
        const connectFn = runtime()?.connect;
        if (!id || !connectFn) {
          setLink('unavailable');
          return;
        }
        let p: ChromePort;
        try {
          p = connectFn(id, { name: RECORDER_PORT });
        } catch {
          setLink('unavailable');
          return;
        }
        port.current = p;
        setLink('connecting');
        let attached = false;
        // Re-attaching is harmless and keeps the extension's worker from going idle.
        // Posts only while this port is the live one; Chrome throws on a closed port.
        const post = (msg: object) => {
          if (port.current !== p) return;
          try {
            p.postMessage(msg);
          } catch {
            // Closed meanwhile; onDisconnect handles it.
          }
        };
        const keepAlive = setInterval(() => {
          if (port.current !== p) clearInterval(keepAlive);
          else post({ type: 'recorder/attach', setId, title });
        }, KEEP_ALIVE_MS);
        p.onDisconnect.addListener(() => {
          clearInterval(keepAlive);
          if (port.current !== p) return;
          port.current = null;
          attachedPost.current = null;
          // The worker restarted: reconnect, and unacknowledged steps are re-sent.
          if (attached && wanted.current && left > 0) {
            setLink('connecting');
            timers.current.push(
              setTimeout(() => openPort(left - 1), RECONNECT_MS)
            );
            return;
          }
          setLink(attached ? 'off' : 'unavailable');
        });
        p.onMessage.addListener((raw) => {
          const msg = parseRecorderPortMessage(raw);
          if (!msg || msg.setId !== setId) return;
          if (msg.type === 'recorder/attached') {
            attached = true;
            attachedPost.current = post;
            setLink('connected');
            const pending = pendingRepick.current;
            pendingRepick.current = null;
            if (pending) post(pending);
          }
          if (msg.type === 'recorder/recheck') {
            // Queued behind the fix it follows, so that fix is saved first.
            queue.current = queue.current.then(() => {
              if (port.current === p) onRecheckRef.current?.();
            });
            return;
          }
          if (msg.type === 'recorder/restart') {
            onRestartRef.current?.();
            return;
          }
          if (msg.type === 'recorder/record-ended') {
            onRecordEndedRef.current?.(msg.added, msg.failed);
            return;
          }
          if (msg.type === 'recorder/fix-ended') {
            onFixEndedRef.current?.(msg.stepId, msg.why);
            return;
          }
          if (msg.type === 'recorder/repicked') {
            const step = msg.step;
            queue.current = queue.current.then(async () => {
              if (port.current !== p || !onRepickedRef.current) return;
              try {
                await onRepickedRef.current(step);
              } catch (err) {
                logError('web tour recorder repick', err, { setId });
                return;
              }
              post({ type: 'recorder/ack', setId, stepId: step.id });
            });
            return;
          }
          if (msg.type !== 'recorder/step') return;
          const step = msg.step;
          // One at a time, so steps keep their recorded order.
          // A closed port skips its steps unacknowledged, so the extension re-sends them.
          queue.current = queue.current.then(async () => {
            if (port.current !== p) return;
            if (!done.current.has(step.id)) {
              try {
                await onStepRef.current(step);
                done.current.add(step.id);
              } catch (err) {
                logError('web tour recorder step', err, { setId });
                return;
              }
            }
            post({ type: 'recorder/ack', setId, stepId: step.id });
          });
        });
        // Says which clues this page reviews before any step arrives.
        post({
          type: 'recorder/hello',
          setId,
          protocol: EXTENSION_PROTOCOL_VERSION,
        });
        post({ type: 'recorder/attach', setId, title });
      };
      openPort(retries);
    },
    [setId, title]
  );

  const connect = useCallback(() => {
    wanted.current = true;
    open(MAX_RECONNECTS);
  }, [open]);

  const ask = useCallback(
    (msg: object) => {
      if (attachedPost.current) {
        attachedPost.current(msg);
        return;
      }
      // Sent once the extension answers the attach.
      pendingRepick.current = msg;
      if (!port.current) connect();
    },
    [connect]
  );

  const repick = useCallback(
    (stepId: string, site?: FixSite) =>
      ask(
        site
          ? { type: 'recorder/fix', setId, stepId, ...site }
          : { type: 'recorder/repick', setId, stepId }
      ),
    [setId, ask]
  );

  const record = useCallback(
    (url: string, n: number, how?: 'play' | 'keep') =>
      ask({
        type: 'recorder/record',
        setId,
        url,
        n,
        ...(how ? { [how]: true } : {}),
      }),
    [setId, ask]
  );

  useEffect(() => disconnect, [disconnect, setId]);

  return { link, connect, disconnect, repick, record };
}
