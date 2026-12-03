import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { AttemptPolicy } from '@/utils/gradebook/gradebookCore';
import { tourTypeAttr } from '@/config/tourAnchors';

const OPTIONS: ReadonlyArray<readonly [AttemptPolicy, string]> = [
  ['latest', 'Latest'],
  ['highest', 'Highest'],
  ['average', 'Average'],
];

const LABEL = {
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
} as const;
const HINT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const HINT_TEXT =
  'Counts in the gradebook, grade pushes and published results.';

/** The Results home's Final score setting: which attempt counts as the grade, in any assignment state. */
export const FinalScoreRow: React.FC<{
  value: AttemptPolicy;
  onChange: (next: AttemptPolicy) => void;
}> = ({ value, onChange }) => (
  <div
    className="flex items-center justify-between bg-white border border-brand-gray-lighter rounded-lg"
    style={{
      padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
      gap: 'min(8px, 2cqmin)',
    }}
  >
    <div className="min-w-0">
      <label
        htmlFor="quiz-results-final-score"
        className="block font-sans font-semibold text-brand-gray-dark"
        style={LABEL}
      >
        Final score
      </label>
      <p className="text-brand-gray-primary" style={HINT}>
        {HINT_TEXT}
      </p>
    </div>
    <div className="relative shrink-0">
      <select
        id="quiz-results-final-score"
        value={value}
        onChange={(e) => onChange(e.target.value as AttemptPolicy)}
        {...tourTypeAttr('quiz-results.final-score', 'quiz')}
        className="appearance-none bg-white border border-brand-gray-lighter hover:border-brand-blue-light rounded-md font-sans font-semibold text-brand-blue-dark transition-colors"
        style={{
          ...LABEL,
          padding:
            'min(6px, 1.5cqmin) min(28px, 7cqmin) min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
        }}
      >
        {OPTIONS.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-brand-gray-primary"
        style={{
          right: 'min(8px, 2cqmin)',
          width: 'min(14px, 4.5cqmin)',
          height: 'min(14px, 4.5cqmin)',
        }}
      />
    </div>
  </div>
);
