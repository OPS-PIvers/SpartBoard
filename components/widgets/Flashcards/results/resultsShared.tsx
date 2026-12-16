import React from 'react';
import type { FlashcardStudyRow } from '@/utils/flashcardResults';
import { SectionLabel } from '@/components/common/SectionLabel';
import { RosterProgressBar } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';

const BUCKET_BARS: {
  key: keyof FlashcardStudyRow['buckets'];
  label: string;
  className: string;
}[] = [
  { key: 'mastered', label: 'Mastered', className: 'bg-emerald-500' },
  { key: 'familiar', label: 'Familiar', className: 'bg-sky-500' },
  { key: 'learning', label: 'Learning', className: 'bg-amber-500' },
  { key: 'new', label: 'New', className: 'bg-slate-300' },
];

/** One line naming how many cards sit in each bucket. */
export const BucketSummary: React.FC<{
  buckets: FlashcardStudyRow['buckets'];
}> = ({ buckets }) => (
  <>
    {BUCKET_BARS.map((bar) => `${bar.label} ${buckets[bar.key]}`).join(' · ')}
  </>
);

export const BucketBar: React.FC<{ buckets: FlashcardStudyRow['buckets'] }> = ({
  buckets,
}) => (
  <RosterProgressBar
    segments={BUCKET_BARS.map((bar) => ({
      key: bar.key,
      label: bar.label,
      value: buckets[bar.key],
      className: bar.className,
    }))}
  />
);

export const SectionEmpty: React.FC<{ message: string }> = ({ message }) => (
  <p
    className="text-slate-500"
    style={{
      fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
      padding: 'min(14px, 3cqmin)',
    }}
  >
    {message}
  </p>
);

export const ResultsSection: React.FC<{
  title: string;
  count?: number;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, count, actions, children }) => (
  <section className="rounded-2xl border border-slate-200/70 bg-white/70">
    <header
      className="flex items-center justify-between border-b border-slate-200/70"
      style={{ padding: 'min(10px, 2.2cqmin) min(12px, 2.6cqmin)' }}
    >
      <SectionLabel
        as="h3"
        size="inherit"
        weight="black"
        space="none"
        style={{
          fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {title}
        {count !== undefined && ` (${count})`}
      </SectionLabel>
      {actions}
    </header>
    {children}
  </section>
);
