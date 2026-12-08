import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { bucketScores } from '@/utils/scoreColor';
import { SectionLabel } from '@/components/common/SectionLabel';

const LABEL_STYLE = {
  fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
} as const;

/** The Results home's hero card: a label, the big number and a line under it. */
export const ResultsSummaryCard: React.FC<{
  label: string;
  value: string;
  detail: string;
  note?: React.ReactNode;
}> = ({ label, value, detail, note }) => (
  <div
    className="bg-brand-blue-lighter rounded-lg"
    style={{ padding: 'min(12px, 3cqmin)' }}
  >
    <SectionLabel
      as="p"
      size="inherit"
      weight="semibold"
      tracking="wider"
      tone="brand"
      space="none"
      className="font-sans"
      style={LABEL_STYLE}
    >
      {label}
    </SectionLabel>
    <p
      className="font-sans font-bold text-brand-blue-dark tabular-nums"
      style={{
        fontSize: 'calc(min(26px, 10cqmin) * var(--widget-text-scale, 1))',
        lineHeight: 1.15,
      }}
    >
      {value}
    </p>
    <p
      className="text-brand-blue-dark/70"
      style={{
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {detail}
    </p>
    {note}
  </div>
);

/** Score distribution bars over whole-number percents. */
export const ScoreDistributionBars: React.FC<{ scores: readonly number[] }> = ({
  scores,
}) => (
  <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
    <SectionLabel
      as="p"
      size="inherit"
      weight="semibold"
      tracking="wider"
      tone="brand"
      space="none"
      className="font-sans"
      style={LABEL_STYLE}
    >
      Score distribution
    </SectionLabel>
    {bucketScores(scores).map(({ band: b, count }) => {
      const pct =
        scores.length > 0 ? Math.round((count / scores.length) * 100) : 0;
      return (
        <div key={b.label}>
          <div
            className="flex items-center justify-between"
            style={{
              gap: 'min(8px, 2cqmin)',
              marginBottom: 'min(2px, 0.5cqmin)',
            }}
          >
            <span
              className="font-sans text-brand-gray-dark"
              style={{
                fontSize:
                  'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {b.label}
            </span>
            <span
              className="text-brand-gray-primary tabular-nums shrink-0"
              style={{
                fontSize:
                  'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {count} · {pct}%
            </span>
          </div>
          <div
            className="bg-brand-gray-lightest rounded-full overflow-hidden"
            style={{ height: 'min(8px, 2cqmin)' }}
          >
            <div
              className={`h-full rounded-full ${b.color}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      );
    })}
  </div>
);

/** A Results home row that opens a drill-down screen; without `onClick` it is a plain tally row. */
export const ResultsDrillRow: React.FC<{
  label: string;
  detail: string;
  /** A muted line under the label. */
  secondary?: string;
  /** 'danger' colors the detail rose, e.g. a miss count. */
  tone?: 'danger';
  onClick?: () => void;
  anchor?: TourAnchorAttrs;
}> = ({ label, detail, secondary, tone, onClick, anchor }) => {
  const body = (
    <>
      <div className="min-w-0">
        <p
          className="font-sans font-semibold text-brand-gray-dark truncate"
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {label}
        </p>
        {secondary && (
          <p
            className="text-brand-gray-primary truncate"
            style={{
              fontSize:
                'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {secondary}
          </p>
        )}
      </div>
      <span
        className={`flex items-center shrink-0 ${tone === 'danger' ? 'font-semibold text-rose-600' : 'text-brand-gray-primary'}`}
        style={{
          gap: 'min(6px, 1.5cqmin)',
          fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {detail}
        {onClick && (
          <ChevronRight
            className="text-brand-gray-light"
            aria-hidden
            style={{
              width: 'min(14px, 4.5cqmin)',
              height: 'min(14px, 4.5cqmin)',
            }}
          />
        )}
      </span>
    </>
  );
  const shell =
    'flex items-center justify-between bg-white border border-brand-gray-lighter rounded-lg text-left';
  const style = {
    padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
    gap: 'min(8px, 2cqmin)',
  };
  return onClick ? (
    <button
      onClick={onClick}
      {...anchor}
      className={`${shell} hover:border-brand-blue-light transition-colors`}
      style={style}
    >
      {body}
    </button>
  ) : (
    <div {...anchor} className={shell} style={style}>
      {body}
    </div>
  );
};
