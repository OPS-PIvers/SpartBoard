import React, { useCallback, useEffect, useRef } from 'react';

const HOLD_DELAY_MS = 400;
const TICK_INTERVAL_MS = 250;

const multiplierForHeldMs = (heldMs: number): number => {
  if (heldMs < 1000) return 1;
  if (heldMs < 2000) return 2;
  return 5;
};

export const useHoldAccelerate = (onTick: (multiplier: number) => void) => {
  const onTickRef = useRef(onTick);
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync
  onTickRef.current = onTick;

  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickStartRef = useRef<number>(0);

  const stop = useCallback(() => {
    if (holdTimeoutRef.current != null) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (tickIntervalRef.current != null) {
      clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }
  }, []);

  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      stop();
      onTickRef.current(1);
      holdTimeoutRef.current = setTimeout(() => {
        tickStartRef.current = Date.now();
        tickIntervalRef.current = setInterval(() => {
          const heldMs = Date.now() - tickStartRef.current;
          onTickRef.current(multiplierForHeldMs(heldMs));
        }, TICK_INTERVAL_MS);
      }, HOLD_DELAY_MS);
    },
    [stop]
  );

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) onTickRef.current(1);
    }
  }, []);

  return {
    onPointerDown,
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onKeyDown,
  };
};
