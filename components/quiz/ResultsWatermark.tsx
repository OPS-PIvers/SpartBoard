import React from 'react';

interface ResultsWatermarkProps {
  studentName: string;
  publishedAt: number;
  light?: boolean;
}

export const ResultsWatermark: React.FC<ResultsWatermarkProps> = ({
  studentName,
  publishedAt,
  light = false,
}) => {
  const patternId = React.useId();
  const label = `${studentName} • ${new Date(publishedAt).toLocaleString()}`;
  return (
    <svg
      role="presentation"
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-50 h-full w-full select-none ${
        light ? 'text-slate-900' : 'text-white'
      }`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <pattern
          id={patternId}
          x="0"
          y="0"
          width="360"
          height="120"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-30)"
        >
          <text
            x="0"
            y="60"
            fontFamily="'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="14"
            fill="currentColor"
            opacity="0.12"
          >
            {label}
          </text>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
};
