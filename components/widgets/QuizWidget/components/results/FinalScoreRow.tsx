import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { AttemptPolicy } from '@/utils/gradebook/gradebookCore';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';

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
  layout?: 'select' | 'list';
}> = ({
  value,
  onChange,
  layout = import.meta.env.DEV &&
  new URLSearchParams(window.location.search).get('finalLayout') === 'list'
    ? 'list'
    : 'select',
}) =>
  layout === 'select' ? (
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
  ) : (
    <fieldset
      className="bg-white border border-brand-gray-lighter rounded-lg"
      style={{ padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)' }}
    >
      <legend className="sr-only">Final score</legend>
      <p className="font-sans font-semibold text-brand-gray-dark" style={LABEL}>
        Final score
      </p>
      <p className="text-brand-gray-primary" style={HINT}>
        {HINT_TEXT}
      </p>
      <div
        className="flex flex-col divide-y divide-brand-gray-lightest"
        style={{ marginTop: 'min(6px, 1.5cqmin)' }}
      >
        {OPTIONS.map(([v, text]) => {
          const on = v === value;
          return (
            <label
              key={v}
              className="flex items-center cursor-pointer font-sans text-brand-gray-dark"
              style={{
                ...LABEL,
                gap: 'min(8px, 2cqmin)',
                padding: 'min(8px, 2cqmin) 0',
              }}
            >
              <input
                type="radio"
                name="quiz-results-final-score"
                value={v}
                checked={on}
                onChange={() => onChange(v)}
                {...tourFieldAttr('quiz-results.final-score', 'quiz', v)}
                className="accent-brand-blue-primary"
                style={{
                  width: 'min(16px, 4.5cqmin)',
                  height: 'min(16px, 4.5cqmin)',
                }}
              />
              <span className={on ? 'font-semibold text-brand-blue-dark' : ''}>
                {text}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
