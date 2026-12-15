import React from 'react';

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

interface DieFaceProps {
  value: number;
  sides: number;
  size: number;
  rolling: boolean;
  dieColor: string;
  pipColor: string;
}

/** Flat die: pips for a six-sided die, a numeral for every other kind. */
export const DieFace: React.FC<DieFaceProps> = ({
  value,
  sides,
  size,
  rolling,
  dieColor,
  pipColor,
}) => (
  <div
    data-testid="dice-face"
    data-value={value}
    role="img"
    aria-label={String(value)}
    className="relative flex items-center justify-center motion-safe:transition-transform motion-safe:duration-100"
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.2,
      backgroundColor: dieColor,
      boxShadow:
        'inset 0 0 0 1px rgba(15,23,42,0.10), 0 1px 2px rgba(15,23,42,0.16), 0 6px 14px -6px rgba(15,23,42,0.30)',
      transform: rolling
        ? `rotate(${(value % 2 ? 1 : -1) * 6}deg) translateY(${-size * 0.04}px)`
        : 'none',
    }}
  >
    {sides === 6 ? (
      <div
        className="grid grid-cols-3 grid-rows-3 w-full h-full"
        style={{ padding: size * 0.16 }}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex items-center justify-center">
            {PIPS[value]?.includes(i) && (
              <div
                data-testid="dice-pip"
                className="rounded-full"
                style={{
                  width: size * 0.17,
                  height: size * 0.17,
                  backgroundColor: pipColor,
                }}
              />
            )}
          </div>
        ))}
      </div>
    ) : (
      <span
        className="font-bold tabular-nums leading-none"
        style={{
          color: pipColor,
          fontSize: size * (value >= 10 ? 0.44 : 0.52),
        }}
      >
        {value}
      </span>
    )}
  </div>
);
