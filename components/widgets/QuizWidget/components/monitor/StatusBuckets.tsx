import React from 'react';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { MonitorData } from './useMonitorData';

export type BucketKey = 'notStarted' | 'inProgress' | 'done';

const BUCKETS: { key: BucketKey; label: string }[] = [
  { key: 'notStarted', label: 'Not started' },
  { key: 'inProgress', label: 'In progress' },
  { key: 'done', label: 'Done' },
];

interface StatusBucketsProps {
  counts: MonitorData['counts'];
  handCount: number;
  idleCount: number;
  openBucket: BucketKey | null;
  onToggle: (key: BucketKey) => void;
  /** Each count's tour anchor; defaults to the Quiz monitor's. */
  anchor?: (key: BucketKey) => TourAnchorAttrs;
  /** Buckets to show, in order; defaults to all three. */
  keys?: BucketKey[];
  /** Replaces a bucket's label, e.g. Submitted for a Flashcards Check. */
  labels?: Partial<Record<BucketKey, string>>;
  /** Extra line under a bucket's label. */
  notes?: Partial<Record<BucketKey, React.ReactNode>>;
}

export const StatusBuckets: React.FC<StatusBucketsProps> = ({
  counts,
  handCount,
  idleCount,
  openBucket,
  onToggle,
  anchor = (key) => tourFieldAttr('quiz-monitor.status-bucket', 'quiz', key),
  keys,
  labels,
  notes,
}) => (
  <div
    className="grid"
    style={{
      gap: 'min(10px, 2.5cqmin)',
      gridTemplateColumns: `repeat(${keys?.length ?? BUCKETS.length}, minmax(0, 1fr))`,
    }}
    role="group"
    aria-label="Student status"
  >
    {BUCKETS.filter(({ key }) => !keys || keys.includes(key)).map(
      ({ key, label }) => {
        const selected = openBucket === key;
        return (
          <button
            key={key}
            onClick={() => onToggle(key)}
            {...anchor(key)}
            aria-expanded={selected}
            className={`flex flex-col items-center rounded-xl border transition-colors ${
              selected
                ? 'bg-brand-blue-lighter border-brand-blue-primary'
                : 'bg-white border-brand-gray-lighter hover:border-brand-blue-light'
            }`}
            style={{ padding: 'min(12px, 3cqmin) min(6px, 1.5cqmin)' }}
          >
            <span
              className="font-sans font-bold text-brand-blue-dark tabular-nums"
              style={{
                fontSize:
                  'calc(min(26px, 10cqmin) * var(--widget-text-scale, 1))',
                lineHeight: 1.1,
              }}
            >
              {counts[key]}
            </span>
            <span
              className="font-sans font-medium text-brand-gray-primary"
              style={{
                fontSize:
                  'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {labels?.[key] ?? label}
            </span>
            {notes?.[key]}
            {key === 'inProgress' && (handCount > 0 || idleCount > 0) && (
              <span
                className="flex items-center font-sans font-semibold tabular-nums"
                style={{
                  gap: 'min(4px, 1cqmin)',
                  fontSize:
                    'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  marginTop: 'min(2px, 0.5cqmin)',
                }}
              >
                {handCount > 0 && (
                  <span className="text-brand-blue-primary">
                    {handCount} hand{handCount === 1 ? '' : 's'}
                  </span>
                )}
                {handCount > 0 && idleCount > 0 && (
                  <span className="text-brand-gray-primary" aria-hidden>
                    ·
                  </span>
                )}
                {idleCount > 0 && (
                  <span className="text-amber-700">{idleCount} idle</span>
                )}
              </span>
            )}
          </button>
        );
      }
    )}
  </div>
);
