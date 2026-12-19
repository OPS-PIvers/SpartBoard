import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { rhythmOf, SETTLE_CAP_MS, waitForSettle } from './playbackEngine';
import { domSettleHost } from './settleDom';

export interface RhythmRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RhythmPhase = 'settle' | 'tick' | 'glide' | 'ready';

export interface StepRhythm {
  rect: RhythmRect | null;
  phase: RhythmPhase;
  tick: boolean;
  tickAt: RhythmRect | null;
  tipShown: boolean;
  act: (
    near: () => Element | null,
    then?: () => void,
    gone?: () => boolean
  ) => void;
}

interface Options {
  enabled: boolean;
  reducedMotion: boolean;
  stepKey: string;
  rect: RhythmRect | null;
  actedChange?: boolean;
  near?: () => Element | null;
  doc?: Document;
  ignore?: (el: Element) => boolean;
  onPhase?: (phase: RhythmPhase) => void;
  finishedGone?: () => boolean;
  immediate?: boolean;
}

interface State {
  phase: RhythmPhase;
  held: RhythmRect | null;
  acted?: boolean;
}

const sameRect = (a: RhythmRect | null, b: RhythmRect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);

const READY: State = { phase: 'ready', held: null };

export function useStepRhythm({
  enabled,
  reducedMotion,
  stepKey,
  rect,
  actedChange = false,
  near,
  doc = typeof document === 'undefined' ? undefined : document,
  ignore,
  onPhase,
  finishedGone,
  immediate = false,
}: Options): StepRhythm {
  const { tickMs, glideMs } = rhythmOf(reducedMotion, immediate);
  const hasRect = rect !== null;
  const [state, setState] = useState<State>(READY);
  const [seenKey, setSeenKey] = useState(stepKey);
  const [lastRect, setLastRect] = useState<RhythmRect | null>(rect);
  const afterTick: State =
    glideMs > 0 ? { phase: 'glide', held: lastRect } : READY;
  const holdingRing = state.held !== null;
  const then = useRef<(() => void) | null>(null);
  const nearRef = useRef<() => Element | null>(() => null);
  const live = useRef({ ignore, onPhase, finishedGone });
  const goneRef = useRef<(() => boolean) | null>(null);
  const [tickAt, setTickAt] = useState<{
    rect: RhythmRect;
    n: number;
  } | null>(null);
  const tickN = useRef(0);
  const tickGone = useRef<(() => boolean) | null>(null);

  if (seenKey !== stepKey) {
    setSeenKey(stepKey);
    if (!enabled) setState(READY);
    else if (state.acted) setState({ phase: state.phase, held: state.held });
    else if (actedChange && state.phase === 'ready')
      setState({ phase: 'settle', held: lastRect });
    else if (state.phase === 'ready' || state.phase === 'glide')
      setState(afterTick);
  } else if (
    enabled &&
    rect &&
    (state.phase === 'ready' || state.phase === 'glide') &&
    !sameRect(rect, lastRect)
  ) {
    setLastRect(rect);
  }

  useLayoutEffect(() => {
    live.current = { ignore, onPhase, finishedGone };
    if (actedChange && near) nearRef.current = near;
  });

  useEffect(() => {
    if (enabled) live.current.onPhase?.(state.phase);
  }, [enabled, state.phase]);

  useEffect(() => {
    if (!enabled) return undefined;
    const finishTick = (gone = false) => {
      const done = then.current;
      then.current = null;
      setState(gone ? { phase: 'glide', held: null } : afterTick);
      done?.();
    };
    if (state.phase === 'settle') {
      if (!doc) {
        finishTick();
        return undefined;
      }
      const goneCheck = goneRef.current ?? live.current.finishedGone;
      goneRef.current = null;
      const isGone = () => goneCheck?.() ?? false;

      if (isGone() && state.held) setState({ phase: 'settle', held: null });
      const wait = waitForSettle(
        domSettleHost(doc, {
          near: () => nearRef.current(),
          ignore: (el) => live.current.ignore?.(el) ?? false,
        })
      );
      void wait.done.then(() => {
        const gone = isGone();
        if (tickMs > 0 && !gone)
          setState((s) => ({ phase: 'tick', held: s.held }));
        else finishTick(gone);
      });
      return () => wait.cancel();
    }
    if (state.phase === 'tick') {
      const id = setTimeout(() => finishTick(), tickMs);
      return () => clearTimeout(id);
    }
    if (state.phase === 'glide' && immediate && !hasRect && state.held) {
      const gone = goneRef.current;
      let raf = 0;
      const check = () => {
        if (gone?.()) setState((s) => ({ ...s, held: null }));
        else raf = requestAnimationFrame(check);
      };
      raf = requestAnimationFrame(check);
      const id = setTimeout(() => setState(READY), SETTLE_CAP_MS);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(id);
      };
    }
    if (state.phase === 'glide') {
      const id = setTimeout(
        () => setState(READY),
        hasRect ? glideMs : SETTLE_CAP_MS
      );
      return () => clearTimeout(id);
    }
    return undefined;
    // afterTick is derived from glideMs, which is a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    enabled,
    doc,
    state.phase,
    tickMs,
    glideMs,
    hasRect,
    immediate,
    holdingRing,
  ]);

  useEffect(() => {
    if (!tickAt) return undefined;
    const gone = tickGone.current;
    let raf = 0;
    const clear = () => setTickAt((t) => (t?.n === tickAt.n ? null : t));
    const check = () => {
      if (gone?.()) clear();
      else raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    const id = setTimeout(clear, Math.max(tickMs, 1));
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(id);
    };
  }, [tickAt, tickMs]);

  const act = useCallback(
    (find: () => Element | null, next?: () => void, gone?: () => boolean) => {
      if (!enabled) {
        next?.();
        return;
      }
      if (immediate) {
        const isGone = gone?.() ?? false;
        then.current = null;
        goneRef.current = gone ?? null;
        tickGone.current = gone ?? null;
        if (tickMs > 0 && lastRect && !isGone)
          setTickAt({ rect: lastRect, n: ++tickN.current });
        setState(
          glideMs > 0
            ? { phase: 'glide', held: isGone ? null : lastRect, acted: true }
            : { ...READY, acted: true }
        );
        next?.();
        return;
      }
      then.current = next ?? null;
      nearRef.current = find;
      goneRef.current = gone ?? null;
      setState({ phase: 'settle', held: lastRect });
    },
    [enabled, lastRect, immediate, tickMs, glideMs]
  );

  const holding = state.phase === 'settle' || state.phase === 'tick';
  const shown = !enabled
    ? rect
    : holding
      ? state.held
      : state.phase === 'glide'
        ? (rect ?? state.held)
        : rect;
  return {
    rect: shown,
    phase: enabled ? state.phase : 'ready',
    tick: enabled && state.phase === 'tick',
    tickAt: enabled && tickAt ? tickAt.rect : null,
    tipShown:
      !enabled ||
      state.phase === 'ready' ||
      (immediate && state.phase === 'glide' && hasRect),
    act,
  };
}
