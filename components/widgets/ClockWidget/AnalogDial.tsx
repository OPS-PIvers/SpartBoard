import React from 'react';
import { STANDARD_COLORS } from '@/config/colors';

export type DialAngles = { hour: number; minute: number; second: number };

// Degrees clockwise from 12; the hour hand creeps with the minutes and the minute hand with the seconds.
// eslint-disable-next-line react-refresh/only-export-components
export const getDialAngles = (date: Date): DialAngles => {
  const h = date.getHours() % 12;
  const m = date.getMinutes();
  const s = date.getSeconds();
  return {
    hour: h * 30 + m * 0.5,
    minute: m * 6 + s * 0.1,
    second: s * 6,
  };
};

const parseRgb = (color: string): [number, number, number] | null => {
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(color);
  const parts = short ? short.slice(1).map((c) => c + c) : long?.slice(1);
  return parts
    ? (parts.map((p) => parseInt(p, 16)) as [number, number, number])
    : null;
};

// Red unless the theme color is itself red-ish, so the two hands never match.
// eslint-disable-next-line react-refresh/only-export-components
export const getMinuteHandColor = (themeColor: string): string => {
  const rgb = parseRgb(themeColor);
  if (!rgb) return STANDARD_COLORS.red;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const redish = r === max && max - min > 40 && g - b < 90 && b - g < 90;
  return redish ? STANDARD_COLORS.blue : STANDARD_COLORS.red;
};

const NUMERALS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

interface AnalogDialProps {
  angles: DialAngles;
  themeColor: string;
  showSecondHand: boolean;
  fontClass: string;
  label?: string;
  size: string;
}

export const AnalogDial: React.FC<AnalogDialProps> = ({
  angles,
  themeColor,
  showSecondHand,
  fontClass,
  label,
  size,
}) => (
  <svg
    data-testid="clock-dial"
    viewBox="-50 -50 100 100"
    className={`shrink-0 ${fontClass}`}
    style={{ width: size, height: size }}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  >
    <circle
      r="47"
      fill="none"
      stroke={themeColor}
      strokeWidth="2"
      opacity="0.9"
    />
    {NUMERALS.map((n, i) => {
      const rad = (i * 30 * Math.PI) / 180;
      return (
        <text
          key={n}
          x={Math.sin(rad) * 36}
          y={-Math.cos(rad) * 36}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="11"
          fontWeight="700"
          fill={themeColor}
        >
          {n}
        </text>
      );
    })}
    <line
      data-testid="clock-hand-hour"
      x1="0"
      y1="3"
      x2="0"
      y2="-22"
      stroke={themeColor}
      strokeWidth="4"
      strokeLinecap="round"
      transform={`rotate(${angles.hour})`}
    />
    <line
      data-testid="clock-hand-minute"
      x1="0"
      y1="3"
      x2="0"
      y2="-31"
      stroke={getMinuteHandColor(themeColor)}
      strokeWidth="2.6"
      strokeLinecap="round"
      transform={`rotate(${angles.minute})`}
    />
    {showSecondHand && (
      <line
        data-testid="clock-hand-second"
        x1="0"
        y1="6"
        x2="0"
        y2="-34"
        stroke="#94a3b8"
        strokeWidth="1"
        strokeLinecap="round"
        transform={`rotate(${angles.second})`}
      />
    )}
    <circle r="2.6" fill={themeColor} />
  </svg>
);
