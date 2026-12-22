import React from 'react';
import {
  sectionSubtotalScore,
  type SectionSubtotal,
} from '@/utils/quizSectionSubtotals';

export const SectionSubtotalLine: React.FC<{
  subtotals: readonly SectionSubtotal[] | undefined;
  style?: React.CSSProperties;
}> = ({ subtotals, style }) => {
  if (!subtotals || subtotals.length === 0) return null;
  return (
    <ul
      aria-label="Section scores"
      className="flex flex-wrap font-sans text-brand-gray-dark"
      style={{
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
        gap: 'min(2px, 0.5cqmin) min(14px, 3.5cqmin)',
        ...style,
      }}
    >
      {subtotals.map((s) => (
        <li key={s.id} className="min-w-0 wrap-break-word">
          {s.title}{' '}
          <span className="font-semibold tabular-nums">
            {sectionSubtotalScore(s)}
          </span>
        </li>
      ))}
    </ul>
  );
};
