import type React from 'react';
import { useEffect, useRef } from 'react';

export const SCOREBOARD_HOLD_MS = 500;
const MOVE_TOLERANCE_PX = 12;

type HoldButtonProps = Pick<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  | 'onClick'
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerLeave'
  | 'onPointerCancel'
  | 'onContextMenu'
>;

/** Tap runs onTap; holding (or right-click) runs onHold instead. Without onHold it is a plain click. */
export function useHoldButton(
  onTap: () => void,
  onHold: (() => void) | undefined
): HoldButtonProps {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);

  const clearTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  if (!onHold) return { onClick: onTap };

  const endPress = () => {
    clearTimer();
    start.current = null;
    // The click that follows a hold is swallowed, then the next tap counts again.
    if (held.current) setTimeout(() => (held.current = false), 0);
  };

  return {
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      held.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimer();
      timer.current = setTimeout(() => {
        timer.current = null;
        held.current = true;
        onHold();
      }, SCOREBOARD_HOLD_MS);
    },
    onPointerMove: (e) => {
      if (!start.current || !timer.current) return;
      const moved = Math.hypot(
        e.clientX - start.current.x,
        e.clientY - start.current.y
      );
      if (moved > MOVE_TOLERANCE_PX) clearTimer();
    },
    onPointerUp: endPress,
    onPointerLeave: endPress,
    onPointerCancel: endPress,
    onContextMenu: (e) => {
      e.preventDefault();
      if (held.current) return;
      const pressing = start.current !== null;
      clearTimer();
      onHold();
      held.current = pressing;
    },
    onClick: () => {
      if (held.current) {
        held.current = false;
        return;
      }
      onTap();
    },
  };
}
