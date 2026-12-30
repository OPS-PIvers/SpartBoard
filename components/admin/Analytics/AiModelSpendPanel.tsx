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
import { aiModelLabel } from '@/config/aiModels';
import { logError } from '@/utils/logError';
import { fillSpendDays, formatUsd, summarizeModelSpend } from './aiModelSpend';
import { tourFieldAttr } from '@/config/tourAnchors';
import { formatDay } from './overviewMetrics';
import { EmptyNote, MetricRow, Section } from './AnalyticsParts';
import { CustomTooltip, DayRangeToggle } from './AnalyticsCards';
import { ANALYTICS_DAY_RANGES, type AnalyticsDayRange } from './analyticsTheme';

const NAVY = '#2d3f89';
const SKY = '#0284c7';
const GRID = '#e2e8f0';
const AXIS = '#64748b';
const NUMBER = new Intl.NumberFormat();

const isoDay = (msAgo: number) =>
  new Date(Date.now() - msAgo).toISOString().slice(0, 10);

export const AiModelSpendPanel: React.FC = () => {
  const [range, setRange] = useState<AnalyticsDayRange>(30);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (isAuthBypass) {
      const sample = import.meta.env.DEV
        ? import('@/components/dev/analyticsSample').then((m) =>
            m.sampleAiCalls()
          )
        : Promise.resolve([]);
      void sample.then((calls) => {
        if (!cancelled) setRows(calls);
      });
      return () => {
        cancelled = true;
      };
    }
    const since = isoDay(
      (ANALYTICS_DAY_RANGES[ANALYTICS_DAY_RANGES.length - 1].days - 1) *
        86_400_000
    );
    getDocs(query(collection(db, 'ai_call_log'), where('date', '>=', since)))
      .then((snap) => {
        if (!cancelled) setRows(snap.docs.map((d) => d.data()));
      })
      .catch((err: unknown) => {
        logError('analytics.aiCallLog', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const since = isoDay((range - 1) * 86_400_000);
  const today = isoDay(0);
  const summary = useMemo(
    () =>
      summarizeModelSpend(
        (rows ?? []).filter(
          (r) => typeof r.date === 'string' && r.date >= since
        )
      ),
    [rows, since]
  );

  const chartDays = useMemo(
    () =>
      fillSpendDays(summary.days, since, today).map((d) => {
        let claude = 0;
        let gemini = 0;
        for (const [model, cost] of Object.entries(d.byModel)) {
          if (model.startsWith('claude-')) claude += cost;
          else gemini += cost;
        }
        return {
          day: formatDay(d.date).replace(/, \d{4}$/, ''),
          Claude: claude,
          Gemini: gemini,
        };
      }),
    [summary.days, since, today]
  );

  return (
    <div className="space-y-4">
      <Section
        title="Estimated spend"
        note="List prices since October 12, 2026. The Google Cloud and Anthropic bills are exact."
        flush
        className="overflow-hidden"
        actions={
          <DayRangeToggle
            value={range}
            onChange={setRange}
            anchor={(label) =>
              tourFieldAttr('admin.analytics.spend-range', 'admin', label)
            }
          />
        }
      >
        {failed ? (
          <div className="px-4 pb-4 sm:px-5">
            <EmptyNote>
              AI spend did not load. Reload the page to try again.
            </EmptyNote>
          </div>
        ) : (
          <>
            <MetricRow
              metrics={[
                { label: 'Total', value: formatUsd(summary.totalCost) },
                {
                  label: 'Gemini',
                  value: formatUsd(summary.costByProvider.gemini),
                },
                {
                  label: 'Claude',
                  value: formatUsd(summary.costByProvider.claude),
                },
                { label: 'Calls', value: NUMBER.format(summary.totalCalls) },
              ]}
            />
            <div className="border-t border-slate-200 px-4 py-4 sm:px-5">
              {rows === null ? (
                <EmptyNote>Loading AI spend</EmptyNote>
              ) : (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart
                    data={chartDays}
                    margin={{ left: 0, right: 20, top: 8 }}
                  >
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis
                      dataKey="day"
                      tick={{ fill: AXIS, fontSize: 12 }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tick={{ fill: AXIS, fontSize: 12 }}
                      tickFormatter={(v: number) => `$${v.toFixed(2)}`}
                      width={56}
                    />
                    <Tooltip
                      content={
                        <CustomTooltip format={formatUsd} rowsClassName="" />
                      }
                    />
                    <Legend
                      wrapperStyle={{ fontSize: 12 }}
                      formatter={(name: string) => (
                        <span className="text-slate-600">{name}</span>
                      )}
                    />
                    <Bar dataKey="Gemini" stackId="spend" fill={NAVY} />
                    <Bar
                      dataKey="Claude"
                      stackId="spend"
                      fill={SKY}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </>
        )}
      </Section>
      {!failed && (
        <Section title="Spend by model">
          {rows !== null && summary.models.length === 0 ? (
            <EmptyNote>No AI calls in this time.</EmptyNote>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-slate-600 border-b border-slate-200">
                    <th className="py-2 pr-4">Model</th>
                    <th className="py-2 pr-4 text-right">Calls</th>
                    <th className="hidden py-2 pr-4 text-right sm:table-cell">
                      Input tokens
                    </th>
                    <th className="hidden py-2 pr-4 text-right sm:table-cell">
                      Output tokens
                    </th>
                    <th className="py-2 pr-4 text-right">Est. spend</th>
                    <th
                      className="py-2 pr-4 text-right"
                      title="Calls this Gemini model answered after a Claude attempt failed"
                    >
                      Fallbacks
                    </th>
                    <th className="py-2 text-right">Failed</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.models.map((m) => (
                    <tr
                      key={m.model}
                      className="border-b border-slate-100 last:border-0"
                    >
                      <td className="py-2 pr-4 font-medium text-slate-800">
                        {aiModelLabel(m.model)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {NUMBER.format(m.calls)}
                      </td>
                      <td className="hidden sm:table-cell py-2 pr-4 text-right tabular-nums">
                        {NUMBER.format(m.inputTokens)}
                      </td>
                      <td className="hidden sm:table-cell py-2 pr-4 text-right tabular-nums">
                        {NUMBER.format(m.outputTokens)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums font-semibold text-slate-900">
                        {formatUsd(m.cost)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {m.provider === 'gemini'
                          ? NUMBER.format(m.fallbacks)
                          : ''}
                      </td>
                      <td
                        className={`py-2 text-right tabular-nums ${
                          m.errors > 0
                            ? 'font-semibold text-brand-red-primary'
                            : ''
                        }`}
                      >
                        {NUMBER.format(m.errors)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}
    </div>
  );
};
