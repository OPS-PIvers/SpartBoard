import React from 'react';
import { SECTION_COLORS, SPIN_MS } from './chanceStyles';

interface SpinnerWheelProps {
  sections: number;
  rotation: number;
  spinning: boolean;
  size: number;
  label: string;
}

const point = (deg: number, r: number) => {
  const rad = ((deg - 90) * Math.PI) / 180;
  return `${100 + r * Math.cos(rad)} ${100 + r * Math.sin(rad)}`;
};

/** Wheel of numbered sections with a fixed pointer at the top. */
export const SpinnerWheel: React.FC<SpinnerWheelProps> = ({
  sections,
  rotation,
  spinning,
  size,
  label,
}) => {
  const step = 360 / sections;
  const fontSize = sections > 8 ? 15 : sections > 4 ? 19 : 24;
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="spinner-wheel"
      className="relative"
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 200 200"
        className="absolute inset-0 w-full h-full"
        style={{
          transform: `rotate(${rotation}deg)`,
          transition: spinning
            ? `transform ${SPIN_MS}ms cubic-bezier(0.15, 0.75, 0.2, 1)`
            : 'none',
          filter: 'drop-shadow(0 4px 8px rgba(15,23,42,0.25))',
        }}
        aria-hidden="true"
      >
        {Array.from({ length: sections }, (_, i) => {
          const [fill, ink] = SECTION_COLORS[i % SECTION_COLORS.length];
          const a0 = i * step;
          const a1 = (i + 1) * step;
          const mid = a0 + step / 2;
          const large = step > 180 ? 1 : 0;
          return (
            <g key={i}>
              <path
                d={`M 100 100 L ${point(a0, 96)} A 96 96 0 ${large} 1 ${point(a1, 96)} Z`}
                fill={fill}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              <text
                x={100}
                y={100 - 66}
                transform={`rotate(${mid} 100 100)`}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={ink}
                fontSize={fontSize}
                fontWeight={700}
              >
                {i + 1}
              </text>
            </g>
          );
        })}
        <circle
          cx={100}
          cy={100}
          r={96}
          fill="none"
          stroke="#ffffff"
          strokeWidth={3}
        />
        <circle cx={100} cy={100} r={11} fill="#ffffff" />
        <circle cx={100} cy={100} r={5} fill="#334155" />
      </svg>
      <svg
        viewBox="0 0 40 40"
        className="absolute left-1/2 -translate-x-1/2"
        style={{ top: -size * 0.035, width: size * 0.13, height: size * 0.13 }}
        aria-hidden="true"
      >
        <path
          d="M 6 4 L 34 4 L 20 32 Z"
          fill="#1e293b"
          stroke="#ffffff"
          strokeWidth={3}
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
