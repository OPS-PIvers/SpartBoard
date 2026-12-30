import React, { useMemo, useState } from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { AiModelSpendPanel } from './AiModelSpendPanel';
import { AI_FEATURE_LABELS } from './aiFeatureLabels';
import { BarRow, EmptyNote, MetricRow, Section } from './AnalyticsParts';
import { ANALYTICS_NUMBER, BODY_CELL, HEAD_CELL } from './analyticsTheme';
import type { AnalyticsData } from './analyticsData';
import { ClaudeUsagePanel } from './ClaudeUsagePanel';

type Range = 'recent' | 'all';

const ALL_AI = 'gemini-functions';
const labelOf = (id: string) =>
  id === ALL_AI ? 'All AI together' : (AI_FEATURE_LABELS[id] ?? id);

const byLabel = (counts: Record<string, number>) => {
  const out = new Map<string, number>();
  for (const [id, n] of Object.entries(counts))
    out.set(labelOf(id), (out.get(labelOf(id)) ?? 0) + n);
  return [...out].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
};

const LimitsPanel: React.FC<{
  limits: AnalyticsData['api']['limitsReached'];
}> = ({ limits }) => {
  const rows = Object.entries(limits ?? {}).sort(
    ([, a], [, b]) => b.teachers - a.teachers || b.times - a.times
  );
  return (
    <Section
      title="Daily limits reached"
      note="Last 30 days. Raise a limit in the feature's own settings."
      flush
    >
      {rows.length === 0 ? (
        <div className="px-4 pb-4 sm:px-5">
          <EmptyNote>
            {limits
              ? 'No staff reached a limit.'
              : 'Limits show after the next update.'}
          </EmptyNote>
        </div>
      ) : (
        <table className="w-full">
          <thead className="border-y border-slate-200 bg-slate-50">
            <tr>
              <th scope="col" className={`${HEAD_CELL} pl-4 text-left sm:pl-5`}>
                Feature
              </th>
              <th scope="col" className={`${HEAD_CELL} text-right`}>
                Daily limit
              </th>
              <th scope="col" className={`${HEAD_CELL} text-right`}>
                Staff
              </th>
              <th
                scope="col"
                className={`${HEAD_CELL} pr-4 text-right sm:pr-5`}
              >
                Times
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(([id, r]) => (
              <tr key={id}>
                <th
                  scope="row"
                  className="py-2.5 pr-3 pl-4 text-left text-sm font-medium text-slate-900 sm:pl-5"
                >
                  {labelOf(id)}
                </th>
                <td className={`${BODY_CELL} text-right`}>
                  {ANALYTICS_NUMBER.format(r.limit)}
                </td>
                <td
                  className={`${BODY_CELL} text-right font-semibold text-slate-900`}
                >
                  {ANALYTICS_NUMBER.format(r.teachers)}
                </td>
                <td className={`${BODY_CELL} pr-4 text-right sm:pr-5`}>
                  {ANALYTICS_NUMBER.format(r.times)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
};

export const AiSection: React.FC<{ data: AnalyticsData }> = ({ data }) => {
  const { api } = data;
  const [range, setRange] = useState<Range>(
    api.recentByFeature ? 'recent' : 'all'
  );
  const features = useMemo(
    () =>
      byLabel(range === 'recent' ? (api.recentByFeature ?? {}) : api.byFeature),
    [range, api.recentByFeature, api.byFeature]
  );
  const maxFeature = features[0]?.[1] ?? 0;
  const top = api.topUsers.slice(0, 10);
  const maxUser = top[0]?.count ?? 0;

  return (
    <div className="space-y-4">
      <Section title="AI use since the start" flush className="overflow-hidden">
        <MetricRow
          metrics={[
            {
              label: 'AI requests',
              value: ANALYTICS_NUMBER.format(api.totalCalls),
            },
            {
              label: 'Staff who used AI',
              value: ANALYTICS_NUMBER.format(api.activeUsers),
            },
            {
              label: 'Requests a day',
              value: ANALYTICS_NUMBER.format(api.avgDailyCalls),
              detail: 'Average',
            },
            {
              label: 'Requests per person',
              value: api.avgDailyCallsPerUser.toFixed(1),
              detail: 'Average day',
            },
          ]}
        />
      </Section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Section
            title="Requests by feature"
            actions={
              api.recentByFeature && (
                <SegmentedControl
                  size="sm"
                  role="radiogroup"
                  ariaLabel="Time range"
                  value={range}
                  onChange={setRange}
                  options={[
                    {
                      value: 'recent',
                      label: '30 days',
                      anchor: tourFieldAttr(
                        'admin.analytics.ai-range',
                        'admin',
                        'recent'
                      ),
                    },
                    {
                      value: 'all',
                      label: 'All time',
                      anchor: tourFieldAttr(
                        'admin.analytics.ai-range',
                        'admin',
                        'all'
                      ),
                    },
                  ]}
                />
              )
            }
          >
            {features.length === 0 ? (
              <EmptyNote>No AI requests in this time.</EmptyNote>
            ) : (
              <div className="divide-y divide-slate-100">
                {features.map(([label, n], i) => (
                  <BarRow
                    key={label}
                    label={label}
                    value={n}
                    max={maxFeature}
                    index={i}
                  />
                ))}
              </div>
            )}
          </Section>
          <LimitsPanel limits={api.limitsReached} />
        </div>
        <Section title="Most AI requests" note="All time.">
          {top.length === 0 ? (
            <EmptyNote>No one has used AI yet.</EmptyNote>
          ) : (
            <div className="divide-y divide-slate-100">
              {top.map((u, i) => (
                <BarRow
                  key={u.uid}
                  label={u.email}
                  value={u.count}
                  max={maxUser}
                  index={i}
                />
              ))}
            </div>
          )}
        </Section>
      </div>

      <AiModelSpendPanel />
      <ClaudeUsagePanel usage={data.claude} />
    </div>
  );
};
