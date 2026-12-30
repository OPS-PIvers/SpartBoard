import { sparkPath } from './sparkPath';
import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { ANALYTICS_NUMBER, INK } from './analyticsTheme';
import { formatChange, percentChange } from './widgetUsage';

export const Section: React.FC<
  React.PropsWithChildren<{
    title: string;
    note?: string;
    actions?: React.ReactNode;
    className?: string;
    flush?: boolean;
  }>
> = ({ title, note, actions, className = '', flush = false, children }) => (
  <section
    className={`min-w-0 rounded-2xl border border-slate-200 bg-white ${className}`}
  >
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-3 sm:px-5">
      <div className="min-w-0">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        {note && <p className="mt-0.5 text-sm text-slate-500">{note}</p>}
      </div>
      {actions}
    </div>
    <div className={flush ? '' : 'px-4 pb-4 sm:px-5 sm:pb-5'}>{children}</div>
  </section>
);

export const EmptyNote: React.FC<React.PropsWithChildren> = ({ children }) => (
  <p className="py-2 text-sm text-slate-500">{children}</p>
);

export const Change: React.FC<{
  current: number;
  prev: number | null | undefined;
  neutral?: boolean;
}> = ({ current, prev, neutral = false }) => {
  const pct = percentChange(current, prev);
  if (pct === null) return null;
  const tone =
    neutral || pct === 0
      ? 'text-slate-500'
      : pct > 0
        ? 'text-emerald-700'
        : 'text-red-700';
  return (
    <span className={`text-xs font-semibold tabular-nums ${tone}`}>
      {formatChange(pct)}
    </span>
  );
};

export interface Metric {
  label: string;
  value: string;
  detail?: React.ReactNode;
  anchor?: TourAnchorAttrs;
  onClick?: () => void;
}

const METRIC_COLUMNS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
};

const MetricBody: React.FC<{ metric: Metric }> = ({ metric }) => (
  <>
    <span className="block text-sm text-slate-600">{metric.label}</span>
    <span className="mt-0.5 block text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl">
      {metric.value}
    </span>
    {metric.detail && (
      <span className="mt-0.5 block text-xs text-slate-500">
        {metric.detail}
      </span>
    )}
  </>
);

export const MetricRow: React.FC<{ metrics: Metric[] }> = ({ metrics }) => (
  <div
    className={`grid gap-px bg-slate-200 ${METRIC_COLUMNS[metrics.length] ?? 'grid-cols-2'}`}
  >
    {metrics.map((m) =>
      m.onClick ? (
        <button
          {...m.anchor}
          key={m.label}
          type="button"
          onClick={m.onClick}
          className="flex flex-col items-start bg-white px-4 py-3 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue-primary sm:px-5"
        >
          <MetricBody metric={m} />
        </button>
      ) : (
        <div key={m.label} className="bg-white px-4 py-3 sm:px-5">
          <MetricBody metric={m} />
        </div>
      )
    )}
  </div>
);

export const GrowBar: React.FC<{
  share: number;
  color?: string;
  index?: number;
  className?: string;
}> = ({ share, color = INK.navy, index = 0, className = 'h-3' }) => (
  <span className={`block overflow-hidden rounded-sm ${className}`}>
    <span
      className="block h-full rounded-sm transition-transform duration-500 ease-out-strong starting:-translate-x-full motion-reduce:transition-none"
      style={{
        transform: `translateX(${(Math.max(0, Math.min(1, share)) - 1) * 100}%)`,
        background: color,
        transitionDelay: `${Math.min(index, 12) * 25}ms`,
      }}
    />
  </span>
);

export const BarRow: React.FC<{
  label: string;
  value: number;
  max: number;
  index: number;
  color?: string;
  suffix?: React.ReactNode;
  anchor?: TourAnchorAttrs;
  onClick?: () => void;
}> = ({ label, value, max, index, color, suffix, anchor, onClick }) => {
  const body = (
    <>
      <span className="min-w-0 text-sm text-slate-700 [overflow-wrap:anywhere]">
        {label}
      </span>
      <GrowBar
        share={max > 0 ? value / max : 0}
        color={color}
        index={index}
        className="col-span-full row-start-2 h-3 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:h-4"
      />
      <span className="col-start-2 row-start-1 flex items-center justify-end gap-1 text-sm font-semibold sm:col-start-3 text-slate-900 tabular-nums">
        {ANALYTICS_NUMBER.format(value)}
        {suffix}
        {onClick && (
          <ChevronRight
            aria-hidden
            className="h-4 w-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        )}
      </span>
    </>
  );
  const grid =
    'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[11rem_minmax(0,1fr)_4.5rem]';
  return onClick ? (
    <button
      // no-tour-anchor: callers pass their own anchor
      {...anchor}
      type="button"
      onClick={onClick}
      className={`group -mx-2 w-[calc(100%+1rem)]! rounded-md px-2 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${grid}`}
    >
      {body}
    </button>
  ) : (
    <div className={grid}>{body}</div>
  );
};

const SPARK_W = 112;
const SPARK_H = 24;

export const Sparkline: React.FC<{
  values: readonly (number | null)[];
  label: string;
  color?: string;
  className?: string;
}> = ({ values, label, color = INK.navy, className = 'h-7 w-28' }) => {
  const max = Math.max(1, ...values.map((v) => v ?? 0));
  const last = values.at(-1);
  if (values.filter((v) => v !== null).length < 2)
    return <span className="text-xs text-slate-400">Not enough days yet</span>;
  return (
    <svg
      viewBox={`-3 -3 ${SPARK_W + 6} ${SPARK_H + 6}`}
      preserveAspectRatio="xMinYMid meet"
      className={`inline-block overflow-visible ${className}`}
      role="img"
      aria-label={label}
    >
      <path
        d={sparkPath(values, SPARK_W, SPARK_H)}
        pathLength={1}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="transition-[stroke-dashoffset] duration-700 ease-out-strong [stroke-dasharray:1] [stroke-dashoffset:0] starting:[stroke-dashoffset:1] motion-reduce:transition-none"
      />
      {typeof last === 'number' && (
        <circle
          cx={SPARK_W}
          cy={SPARK_H - (last / max) * SPARK_H}
          r={2.5}
          fill={color}
        />
      )}
    </svg>
  );
};

export const LegendKey: React.FC<{ color: string; label: string }> = ({
  color,
  label,
}) => (
  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
    <span
      aria-hidden
      className="inline-block h-2.5 w-2.5 rounded-xs"
      style={{ background: color }}
    />
    {label}
  </span>
);
