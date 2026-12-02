import React from 'react';
import type { AttemptPolicy } from '@/utils/gradebook/gradebookCore';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedToggle } from './SegmentedToggle';

const OPTIONS: ReadonlyArray<readonly [AttemptPolicy, string]> = [
  ['latest', 'Latest'],
  ['highest', 'Highest'],
  ['average', 'Average'],
];

/** The Results home's "Final score" row: which attempt counts, editable in any assignment state. */
export const FinalScoreRow: React.FC<{
  value: AttemptPolicy;
  onChange: (next: AttemptPolicy) => void;
}> = ({ value, onChange }) => (
  <div
    className="flex flex-wrap items-center justify-between bg-white border border-brand-gray-lighter rounded-lg"
    style={{
      padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
      gap: 'min(8px, 2cqmin)',
    }}
  >
    <p
      className="font-sans font-semibold text-brand-gray-dark"
      style={{
        fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      Final score
    </p>
    <SegmentedToggle
      label="Final score"
      value={value}
      options={OPTIONS}
      onChange={onChange}
      anchor={(v) => tourFieldAttr('quiz-results.final-score', 'quiz', v)}
    />
  </div>
);
