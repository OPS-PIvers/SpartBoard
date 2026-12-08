import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db, isAuthBypass } from '@/config/firebase';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { useSharedHelpItems } from '@/hooks/useHelpResources';
import { logError } from '@/utils/logError';
import {
  CustomTooltip,
  DayRangeToggle,
  KpiCard,
  PanelCard,
} from './AnalyticsCards';
import {
  ANALYTICS_DAY_RANGES,
  ANALYTICS_NUMBER,
  chartTheme,
  type AnalyticsDayRange,
} from './analyticsTheme';
import { WIDGET_LABELS } from './widgetLabels';
import {
  centralDay,
  startRate,
  summarizeTourPrompts,
  type TourPromptSource,
} from './tourPrompts';

const DAY_MS = 86_400_000;
const NAVY = '#2d3f89';
const SLATE = '#94a3b8';
const RED = '#ad2122';

const SOURCE_LABELS: Record<TourPromptSource, string> = {
  'first-use': 'First use',
  'widget-update': 'Update note',
};

/** How often teachers start, dismiss or ignore the live tour prompts, from `tour_prompt_days`. */
export const TourPromptsPanel: React.FC = () => {
  const [range, setRange] = useState<AnalyticsDayRange>(30);
  const [docs, setDocs] = useState<Record<string, unknown>[] | null>(
    isAuthBypass ? [] : null
  );
  const [failed, setFailed] = useState(false);
  const helpItems = useSharedHelpItems();
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (isAuthBypass) return;
    let cancelled = false;
    const longest = ANALYTICS_DAY_RANGES[ANALYTICS_DAY_RANGES.length - 1].days;
    const since = centralDay(now - (longest - 1) * DAY_MS);
    getDocs(
      query(collection(db, 'tour_prompt_days'), where('day', '>=', since))
    )
      .then((snap) => {
        if (!cancelled) setDocs(snap.docs.map((d) => d.data()));
      })
      .catch((err: unknown) => {
        logError('analytics.tourPrompts', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [now]);

  const today = centralDay(now);
  const since = centralDay(now - (range - 1) * DAY_MS);
  const summary = useMemo(
    () => summarizeTourPrompts(docs ?? [], since, today),
    [docs, since, today]
  );
  const chartDays = useMemo(
    () =>
      summary.days.map((d) => ({
        day: d.day.slice(5),
        Started: d.played,
        Dismissed: d.dismissed,
        Ignored: d.ignored,
      })),
    [summary.days]
  );
  const tourTitles = useMemo(
    () =>
      new Map(
        helpItems.flatMap((item) =>
          item.setId ? [[item.setId, item.title] as const] : []
        )
      ),
    [helpItems]
  );

  const { totals } = summary;
  const loading = docs === null && !failed;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionLabel
          as="h3"
          size="sm"
          tracking="wider"
          tone="strong"
          space="none"
        >
          Tour prompts
        </SectionLabel>
        <DayRangeToggle
          value={range}
          onChange={setRange}
          anchor={(label) =>
            tourFieldAttr('admin.analytics.tour-range', 'admin', label)
          }
        />
      </div>

      {failed ? (
        <PanelCard title="Tour prompts">
          <p className="text-sm text-slate-500">
            Couldn&apos;t load tour prompts.
          </p>
        </PanelCard>
      ) : (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              title="Shown"
              value={ANALYTICS_NUMBER.format(totals.shown)}
            />
            <KpiCard
              title="Started"
              value={ANALYTICS_NUMBER.format(totals.played)}
              subtitle={
                totals.shown > 0 ? `${startRate(totals)} of shown` : undefined
              }
            />
            <KpiCard
              title="Dismissed"
              value={ANALYTICS_NUMBER.format(totals.dismissed)}
            />
            <KpiCard
              title="Ignored"
              value={ANALYTICS_NUMBER.format(totals.ignored)}
            />
          </div>

          <PanelCard title="By day" className="min-w-0">
            {loading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={chartDays} margin={{ left: 0, right: 12 }}>
                  <CartesianGrid stroke={chartTheme.grid} vertical={false} />
                  <XAxis
                    dataKey="day"
                    tick={{ fill: chartTheme.axisText, fontSize: 12 }}
                    minTickGap={16}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: chartTheme.axisText, fontSize: 12 }}
                    width={40}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12 }} itemSorter={null} />
                  <Bar dataKey="Started" stackId="answers" fill={NAVY} />
                  <Bar dataKey="Dismissed" stackId="answers" fill={RED} />
                  <Bar
                    dataKey="Ignored"
                    stackId="answers"
                    fill={SLATE}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </PanelCard>

          <PanelCard title="By widget" className="min-w-0">
            {loading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : summary.rows.length === 0 ? (
              <p className="text-sm text-slate-500">
                No tour prompts shown in this range.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-4">Widget</th>
                      <th className="py-2 pr-4">Prompt</th>
                      <th className="py-2 pr-4 text-right">Shown</th>
                      <th className="py-2 pr-4 text-right">Started</th>
                      <th className="py-2 pr-4 text-right">Dismissed</th>
                      <th className="py-2 pr-4 text-right">Ignored</th>
                      <th className="py-2 text-right">Started rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.rows.map((r) => (
                      <tr
                        key={`${r.source}|${r.widget}|${r.setId}`}
                        className="border-b border-slate-100 last:border-0"
                      >
                        <td className="py-2 pr-4">
                          <p className="font-medium text-slate-800">
                            {WIDGET_LABELS[r.widget] ?? r.widget}
                          </p>
                          {tourTitles.get(r.setId) && (
                            <p className="text-xs text-slate-500">
                              {tourTitles.get(r.setId)}
                            </p>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">
                          {SOURCE_LABELS[r.source]}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {ANALYTICS_NUMBER.format(r.shown)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums font-semibold text-slate-900">
                          {ANALYTICS_NUMBER.format(r.played)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {ANALYTICS_NUMBER.format(r.dismissed)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {ANALYTICS_NUMBER.format(r.ignored)}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {startRate(r)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        </>
      )}
    </div>
  );
};
