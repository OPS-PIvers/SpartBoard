import React, { useEffect, useRef, useState } from 'react';
import type { CoinSide } from '@/types';
import { prefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { COIN_FLIP_MS, SIDE_STYLE } from './chanceStyles';

interface CoinFaceProps {
  side: CoinSide;
  /** Side shown before this flip started. */
  from: CoinSide;
  /** Changes once per flip; 0 means no flip has run yet. */
  flipId: number;
  /** Extra half-turns, so several coins don't spin in step. */
  spins: number;
  size: number;
  headsMark: string;
  tailsMark: string;
  label: string;
}

const Face: React.FC<{
  side: CoinSide;
  size: number;
  mark: string;
  back?: boolean;
}> = ({ side, size, mark, back }) => {
  const s = SIDE_STYLE[side];
  return (
    <div
      className="absolute inset-0 flex items-center justify-center rounded-full"
      style={{
        backgroundColor: s.face,
        boxShadow: `inset 0 0 0 ${Math.max(2, size * 0.045)}px ${s.rim}, inset 0 0 0 ${Math.max(3, size * 0.09)}px ${s.face}, inset 0 0 0 ${Math.max(4, size * 0.1)}px ${s.rim}`,
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        transform: back ? 'rotateX(180deg)' : undefined,
      }}
    >
      <span
        className="font-bold leading-none select-none"
        style={{ color: s.ink, fontSize: size * 0.42 }}
      >
        {mark}
      </span>
    </div>
  );
};

/** Coin that tosses up and spins end over end when `flipId` changes. */
export const CoinFace: React.FC<CoinFaceProps> = ({
  side,
  from,
  flipId,
  spins,
  size,
  headsMark,
  tailsMark,
  label,
}) => {
  const tossRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  // A coin added or remounted after a flip must not replay that flip.
  const [mountedAt] = useState(flipId);

  useEffect(() => {
    if (flipId === mountedAt || prefersReducedMotion()) return;
    const toss = tossRef.current;
    const spin = spinRef.current;
    if (!toss?.animate || !spin?.animate) return;
    const start = from === 'tails' ? 180 : 0;
    const end = (side === 'tails' ? 180 : 0) + 360 * spins;
    const a = spin.animate(
      [
        { transform: `rotateX(${start}deg)` },
        { transform: `rotateX(${end}deg)` },
      ],
      { duration: COIN_FLIP_MS, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)' }
    );
    const b = toss.animate(
      [
        {
          transform: 'translateY(0) scale(1)',
          easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)',
        },
        {
          transform: `translateY(${-size * 0.12}px) scale(1.22)`,
          offset: 0.42,
          easing: 'cubic-bezier(0.55, 0, 0.8, 0.4)',
        },
        { transform: 'translateY(0) scale(1)', offset: 0.82 },
        { transform: `translateY(${-size * 0.04}px) scale(1)`, offset: 0.91 },
        { transform: 'translateY(0) scale(1)' },
      ],
      { duration: COIN_FLIP_MS }
    );
    return () => {
      a.cancel();
      b.cancel();
    };
    // Runs once per flip; side, from and spins are fixed for that flip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipId]);

  return (
    <div
      ref={tossRef}
      role="img"
      aria-label={label}
      data-testid="coin-face"
      data-side={side}
      style={{
        width: size,
        height: size,
        perspective: size * 4,
        filter: 'drop-shadow(0 4px 6px rgba(15,23,42,0.25))',
      }}
    >
      <div
        ref={spinRef}
        className="relative w-full h-full rounded-full"
        style={{
          transformStyle: 'preserve-3d',
          transform: `rotateX(${side === 'tails' ? 180 : 0}deg)`,
        }}
      >
        <Face side="heads" size={size} mark={headsMark} />
        <Face side="tails" size={size} mark={tailsMark} back />
      </div>
    </div>
  );
};
