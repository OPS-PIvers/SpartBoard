import React from 'react';
import { scoreColorClasses } from '@/utils/scoreColor';

interface ScorePillProps {
  score: number;
  display: 'percent' | 'count' | 'points' | 'hidden';
  count?: number;
  total?: number;
  gamified?: boolean;
  points?: number;
  suffix?: string;
}

export const ScorePill: React.FC<ScorePillProps> = ({
  score,
  display,
  count,
  total,
  gamified = false,
  points,
  suffix,
}) => {
  if (display === 'hidden') return null;
  const colorClass = gamified
    ? 'text-brand-blue-dark'
    : display === 'count'
      ? 'text-slate-600'
      : scoreColorClasses(score).text;
  let text: string;
  if (gamified) text = `${points ?? 0}`;
  else if (display === 'count') text = `${count ?? 0}/${total ?? 0}`;
  else if (display === 'points') text = `${points ?? 0}/${total ?? 0}`;
  else
    text = `${Number.isFinite(score) ? Math.round(Math.max(0, Math.min(100, score))) : 0}%`;
  if (suffix) text += suffix;
  return (
    <span
      data-testid="score-pill"
      className={`font-black tabular-nums shrink-0 ${colorClass}`}
      style={{
        fontSize: 'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {text}
    </span>
  );
};
