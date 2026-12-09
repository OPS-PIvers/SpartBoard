// Cards shared by every Analytics tab.
import React from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import {
  ANALYTICS_DAY_RANGES,
  ANALYTICS_NUMBER,
  type AnalyticsDayRange,
} from './analyticsTheme';

/** The dark chart tooltip every Analytics chart uses. */
export const CustomTooltip = ({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ name?: string; value?: number | string }>;
}) => {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-200 shadow-lg">
      {label != null && <p className="mb-1 text-slate-400">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <p key={`${entry.name ?? 'item'}-${idx}`} className="font-medium">
            {entry.name}: {ANALYTICS_NUMBER.format(Number(entry.value ?? 0))}
          </p>
        ))}
      </div>
    </div>
  );
};

export const KpiCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  onClick?: () => void;
}> = ({ title, value, subtitle, onClick }) => (
  <div
    {...tourFieldAttr('admin.analytics.kpi-card', 'admin', title)}
    className={`bg-white border border-slate-200 rounded-2xl p-5 shadow-sm${onClick ? ' cursor-pointer hover:border-slate-300 hover:shadow-md transition-all' : ''}`}
    onClick={onClick}
    onKeyDown={
      onClick
        ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onClick();
            }
          }
        : undefined
    }
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
  >
    <SectionLabel
      as="p"
      size="xs"
      weight="semibold"
      tracking="wider"
      space="none"
    >
      {title}
    </SectionLabel>
    <p className="text-3xl font-black text-slate-900 mt-1">{value}</p>
    {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
  </div>
);

export const PanelCard: React.FC<
  React.PropsWithChildren<{ title: string; className?: string }>
> = ({ title, className = '', children }) => (
  <div
    className={`bg-white border border-slate-200 rounded-2xl p-5 shadow-xs ${className}`}
  >
    <SectionLabel as="h3" size="sm" tracking="wider" tone="strong" space="xl">
      {title}
    </SectionLabel>
    {children}
  </div>
);

/** The 7d / 30d / 90d buttons; pass a tour anchor when a tour should reach them. */
export const DayRangeToggle: React.FC<{
  value: AnalyticsDayRange;
  onChange: (days: AnalyticsDayRange) => void;
  anchor?: (label: string) => Record<string, string>;
}> = ({ value, onChange, anchor }) => (
  <div className="flex gap-0.5 text-sm font-semibold" role="group">
    {ANALYTICS_DAY_RANGES.map((r) => (
      <button
        // no-tour-anchor: callers pass their own anchor through `anchor`
        {...anchor?.(r.label)}
        key={r.days}
        type="button"
        aria-pressed={value === r.days}
        onClick={() => onChange(r.days)}
        className={`px-2.5 py-1 rounded-md transition-colors ${
          value === r.days
            ? 'bg-slate-200 text-slate-900'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        {r.label}
      </button>
    ))}
  </div>
);
