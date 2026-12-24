import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { TAB_EXITS_MAX, type TabExit, type TabExitOutcome } from '@/types';
import { useKeepTabInPage } from '@/hooks/useKeepTabInPage';
import { useFocusLossPoll } from '@/hooks/useFocusLossPoll';
import {
  enterFullscreen,
  fullscreenSupported,
  isFullscreenNow,
} from '@/hooks/usePageProtections';
import { logError } from '@/utils/logError';
import {
  isHandedOff,
  markHandedOff,
  subscribeHandOff,
} from '@/utils/attemptHandOff';
import {
  isPermissionPromptOpen,
  subscribePermissionPrompt,
} from '@/utils/permissionPrompt';

export interface TabAwayState {
  leftAtPerf: number;
  durationMs: number | null;
  outcome: TabExitOutcome | null;
}

export interface UseTabAwayTrackerArgs {
  enabled: boolean;
  sessionActive: boolean;
  ready: boolean;
  serverExits: TabExit[] | undefined;
  attempt: number;
  getPosition: () => Pick<TabExit, 'questionIndex' | 'videoTime'>;
  onLeave: () => Promise<boolean>;
  saveExits: ((exits: TabExit[]) => Promise<void>) | undefined;
  limitMs: number | null;
  autoSubmit: boolean;
  onAwayTooLong: () => void;
  fullscreenRequired?: boolean;
  resetKey?: unknown;
  onExitClosed?: (outcome: TabExitOutcome, durationMs: number) => void;
}

interface OpenExit {
  leftAt: number;
  leftAtPerf: number;
}

const outcomeFor = (ms: number, limitMs: number | null): TabExitOutcome =>
  limitMs !== null && ms > limitMs ? 'over-limit' : 'returned';

export function useTabAwayTracker(args: UseTabAwayTrackerArgs) {
  const argsRef = useRef(args);
  // eslint-disable-next-line react-hooks/refs
  argsRef.current = args;

  const guardRef = useRef(false);
  const lastLeaveRef = useRef(0);
  const didInitialCheckRef = useRef(false);
  const reopenCheckedRef = useRef(false);
  const openRef = useRef<OpenExit | null>(null);
  const localExitsRef = useRef<TabExit[] | null>(null);
  const seenFullscreenRef = useRef(false);
  const promptLossRef = useRef<OpenExit | null>(null);
  const [away, setAway] = useState<TabAwayState | null>(null);
  const handedOff = useSyncExternalStore(
    subscribeHandOff,
    isHandedOff,
    () => false
  );
  const enabled = args.enabled && !handedOff;

  const watchesFullscreen = useCallback(
    () => argsRef.current.fullscreenRequired === true && fullscreenSupported(),
    []
  );
  const fullscreenOk = useCallback(
    () =>
      !watchesFullscreen() || !seenFullscreenRef.current || isFullscreenNow(),
    [watchesFullscreen]
  );

  const currentExits = useCallback((): TabExit[] => {
    const server = argsRef.current.serverExits ?? [];
    const local = localExitsRef.current;
    return local && local.length >= server.length ? local : server;
  }, []);

  const persist = useCallback((next: TabExit[]) => {
    localExitsRef.current = next;
    const save = argsRef.current.saveExits;
    if (!save) return;
    save(next).catch((err: unknown) => {
      localExitsRef.current = null;
      logError('useTabAwayTracker.saveExits', err);
    });
  }, []);

  const closeOpen = useCallback(
    (outcome: TabExitOutcome, durationMs: number) => {
      const open = openRef.current;
      if (!open) return;
      openRef.current = null;
      setAway({ leftAtPerf: open.leftAtPerf, durationMs, outcome });
      argsRef.current.onExitClosed?.(outcome, durationMs);
      const exits = currentExits();
      const last = exits[exits.length - 1];
      if (!last || last.outcome || last.leftAt !== open.leftAt) return;
      const back = outcome === 'returned' || outcome === 'over-limit';
      persist([
        ...exits.slice(0, -1),
        {
          ...last,
          ...(back ? { returnedAt: Date.now() } : {}),
          durationMs: Math.round(durationMs),
          outcome,
        },
      ]);
    },
    [currentExits, persist]
  );

  const handleLeave = useCallback(async () => {
    const a = argsRef.current;
    if (!a.enabled || isHandedOff() || guardRef.current || openRef.current)
      return;
    const now = Date.now();
    if (now - lastLeaveRef.current < 1000) return;
    const visible = document.visibilityState !== 'hidden';
    if (visible && document.hasFocus() && fullscreenOk()) return;
    const promptLoss = promptLossRef.current;
    if (visible && fullscreenOk() && isPermissionPromptOpen()) {
      promptLossRef.current ??= { leftAt: now, leftAtPerf: performance.now() };
      return;
    }
    promptLossRef.current = null;
    lastLeaveRef.current = now;
    guardRef.current = true;

    const open: OpenExit = promptLoss ?? {
      leftAt: now,
      leftAtPerf: performance.now(),
    };
    openRef.current = open;
    setAway({ leftAtPerf: open.leftAtPerf, durationMs: null, outcome: null });
    const exits = currentExits();
    if (exits.length < TAB_EXITS_MAX) {
      persist([
        ...exits,
        { leftAt: open.leftAt, attempt: a.attempt, ...a.getPosition() },
      ]);
    }

    let ends = false;
    try {
      ends = await a.onLeave();
    } catch (err) {
      logError('useTabAwayTracker.onLeave', err);
    }
    if (ends && openRef.current === open) {
      closeOpen('auto-submitted', performance.now() - open.leftAtPerf);
    }
  }, [closeOpen, currentExits, fullscreenOk, persist]);

  useEffect(() => {
    if (!enabled) return;
    const onEvent = () => void handleLeave();
    document.addEventListener('visibilitychange', onEvent);
    window.addEventListener('blur', onEvent);
    if (!didInitialCheckRef.current) {
      didInitialCheckRef.current = true;
      if (document.visibilityState === 'hidden') onEvent();
    }
    return () => {
      document.removeEventListener('visibilitychange', onEvent);
      window.removeEventListener('blur', onEvent);
    };
  }, [enabled, handleLeave]);

  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = subscribePermissionPrompt(() => {
      if (isPermissionPromptOpen() || !promptLossRef.current) return;
      if (document.visibilityState !== 'hidden' && document.hasFocus()) {
        promptLossRef.current = null;
        return;
      }
      void handleLeave();
    });
    return () => {
      unsubscribe();
      promptLossRef.current = null;
    };
  }, [enabled, handleLeave]);

  const watchFullscreen = enabled && args.fullscreenRequired === true;
  useEffect(() => {
    if (!watchFullscreen || !fullscreenSupported()) return;
    const onChange = () => {
      if (isFullscreenNow()) seenFullscreenRef.current = true;
      else if (seenFullscreenRef.current) void handleLeave();
    };
    seenFullscreenRef.current = isFullscreenNow();
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [watchFullscreen, handleLeave, args.attempt]);

  useFocusLossPoll({
    enabled,
    onFocusLoss: () => void handleLeave(),
  });

  useKeepTabInPage(enabled && args.sessionActive);

  const awayOpen = away !== null && away.outcome === null;
  useEffect(() => {
    if (!awayOpen) return;
    let confirming = false;
    let frame = 0;
    const check = (fromFrame: boolean) => {
      const open = openRef.current;
      if (!open) return;
      const a = argsRef.current;
      const closedElsewhere = (a.serverExits ?? []).some(
        (e) => e.leftAt === open.leftAt && e.outcome != null
      );
      if (closedElsewhere || isHandedOff()) {
        openRef.current = null;
        guardRef.current = false;
        setAway(null);
        if (closedElsewhere) markHandedOff();
        return;
      }
      const ms = performance.now() - open.leftAtPerf;
      if (a.limitMs !== null && a.autoSubmit && ms >= a.limitMs) {
        closeOpen('auto-submitted', a.limitMs);
        a.onAwayTooLong();
      } else if (!a.sessionActive) {
        closeOpen('session-ended', ms);
      } else if (
        document.visibilityState === 'visible' &&
        document.hasFocus() &&
        fullscreenOk()
      ) {
        if (!watchesFullscreen() || fromFrame) {
          closeOpen(outcomeFor(ms, a.limitMs), ms);
        } else if (!confirming) {
          confirming = true;
          frame = requestAnimationFrame(() =>
            window.setTimeout(() => {
              confirming = false;
              check(true);
            }, 0)
          );
        }
      }
    };
    const tick = () => check(false);
    const id = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    document.addEventListener('fullscreenchange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(id);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', tick);
      document.removeEventListener('fullscreenchange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [awayOpen, closeOpen, fullscreenOk, watchesFullscreen]);

  const lastResetKeyRef = useRef(args.resetKey);
  useEffect(() => {
    if (lastResetKeyRef.current === args.resetKey) return;
    lastResetKeyRef.current = args.resetKey;
    localExitsRef.current = null;
  }, [args.resetKey]);

  useEffect(() => {
    if (!args.ready || !enabled || reopenCheckedRef.current) return;
    reopenCheckedRef.current = true;
    const a = argsRef.current;
    const exits = a.serverExits ?? [];
    const last = exits[exits.length - 1];
    if (!last || last.outcome || openRef.current) return;
    const now = Date.now();
    const ms = Math.max(0, now - last.leftAt);
    const timedOut =
      a.limitMs !== null &&
      a.autoSubmit &&
      ms >= a.limitMs &&
      last.attempt === a.attempt;
    persist([
      ...exits.slice(0, -1),
      timedOut
        ? { ...last, durationMs: a.limitMs ?? ms, outcome: 'auto-submitted' }
        : {
            ...last,
            returnedAt: now,
            durationMs: ms,
            outcome: outcomeFor(ms, a.limitMs),
          },
    ]);
    if (timedOut) a.onAwayTooLong();
  }, [args.ready, enabled, persist]);

  const release = useCallback(() => {
    guardRef.current = false;
  }, []);

  const resume = useCallback(() => {
    guardRef.current = false;
    if (watchesFullscreen() && !isFullscreenNow()) void enterFullscreen();
  }, [watchesFullscreen]);

  return { away, release, resume, handedOff };
}
