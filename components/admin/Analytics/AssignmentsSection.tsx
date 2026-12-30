import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  Change,
  EmptyNote,
  MetricRow,
  Section,
  Sparkline,
} from './AnalyticsParts';
import {
  ANALYTICS_NUMBER,
  BODY_CELL,
  chartTheme,
  HEAD_CELL,
  INK,
} from './analyticsTheme';
import {
  ALL_BUILDINGS,
  type AnalyticsData,
  type AssignmentCounts,
} from './analyticsData';
import { assignmentRows, formatHours, sumCounts } from './assignmentRows';
import { useBuildingNames } from './buildingNames';
import { formatDay } from './overviewMetrics';
import { WIDGET_LABELS } from './widgetLabels';

const WeekBars: React.FC<{
  title: string;
  field: keyof AssignmentCounts;
  weeks: { week: string; counts: AssignmentCounts }[];
}> = ({ title, field, weeks }) => {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <Section title={title}>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart
          data={weeks.map((w) => ({ week: w.week, value: w.counts[field] }))}
          margin={{ left: 0, right: 20, top: 8 }}
        >
          <CartesianGrid stroke={chartTheme.grid} vertical={false} />
          <XAxis
            dataKey="week"
            tick={{ fill: chartTheme.axisText, fontSize: 12 }}
            tickFormatter={(w: string) => formatDay(w).replace(/, \d{4}$/, '')}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            allowDecimals={false}
            tickFormatter={(n: number) => ANALYTICS_NUMBER.format(n)}
            tick={{ fill: chartTheme.axisText, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            cursor={{ fill: '#f1f5f9' }}
            labelFormatter={(w) =>
              typeof w === 'string' ? `Week of ${formatDay(w)}` : ''
            }
            formatter={(v) => [ANALYTICS_NUMBER.format(Number(v)), title]}
          />
          <Bar
            dataKey="value"
            fill={INK.navy}
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
            isAnimationActive={!reducedMotion}
            animationDuration={450}
            animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </Section>
  );
};

export const AssignmentsSection: React.FC<{
  data: AnalyticsData;
  building: string;
}> = ({ data, building }) => {
  const { nameOf } = useBuildingNames();
  const a = data.assignments;
  const scope = building === 'all' ? ALL_BUILDINGS : building;
  const rows = useMemo(() => (a ? assignmentRows(a, scope) : []), [a, scope]);
  const weeks = useMemo(
    () =>
      (a?.weeks ?? []).map((w) => ({
        week: w.week,
        counts: sumCounts(w.buildings[scope]),
      })),
    [a, scope]
  );

  if (!a)
    return (
      <Section title="Assignments">
        <EmptyNote>
          Assignment totals show after the next nightly update.
        </EmptyNote>
      </Section>
    );

  const recent = sumCounts(a.recent[scope]);
  const previous = a.previous ? sumCounts(a.previous[scope]) : null;
  const assigning = a.assigningTeachers[scope] ?? 0;
  const members =
    scope === ALL_BUILDINGS
      ? data.users.total
      : (data.users.buildings[scope]?.total ?? 0);
  const buildingRows = Object.keys(a.recent)
    .filter((id) => id !== ALL_BUILDINGS)
    .map((id) => ({
      id,
      counts: sumCounts(a.recent[id]),
      teachers: a.assigningTeachers[id] ?? 0,
      members: data.users.buildings[id]?.total ?? 0,
    }))
    .sort((x, y) => y.counts.created - x.counts.created);

  return (
    <div className="space-y-4">
      <Section
        title={`Last ${a.recentDays} days`}
        note={`Counts began ${formatDay(a.since)}.`}
        flush
        className="overflow-hidden"
      >
        <MetricRow
          metrics={[
            {
              label: 'Assigned',
              value: ANALYTICS_NUMBER.format(recent.created),
              detail: (
                <Change current={recent.created} prev={previous?.created} />
              ),
            },
            {
              label: 'Submitted by students',
              value: ANALYTICS_NUMBER.format(recent.submitted),
              detail: (
                <Change current={recent.submitted} prev={previous?.submitted} />
              ),
            },
            {
              label: 'Staff who assigned',
              value: ANALYTICS_NUMBER.format(assigning),
              detail:
                members > 0
                  ? `${Math.round((assigning / members) * 100)}% of staff`
                  : undefined,
            },
          ]}
        />
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <WeekBars title="Assigned each week" field="created" weeks={weeks} />
        <WeekBars title="Submitted each week" field="submitted" weeks={weeks} />
      </div>

      <Section title="By type" flush>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pl-4 text-left sm:pl-5`}
                >
                  Type
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} hidden text-left md:table-cell`}
                >
                  Assigned each week
                </th>
                <th scope="col" className={`${HEAD_CELL} text-right`}>
                  Assigned
                </th>
                <th scope="col" className={`${HEAD_CELL} text-right`}>
                  Submitted
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pr-4 text-right sm:pr-5`}
                >
                  Time to share scores
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.type}>
                  <th
                    scope="row"
                    className="py-2.5 pr-3 pl-4 text-left text-sm font-medium text-slate-900 sm:pl-5"
                  >
                    {WIDGET_LABELS[r.type] ?? r.type}
                  </th>
                  <td className={`${BODY_CELL} hidden md:table-cell`}>
                    <Sparkline
                      values={r.weekly}
                      label={`${WIDGET_LABELS[r.type] ?? r.type} assigned each week`}
                    />
                  </td>
                  <td className={`${BODY_CELL} text-right`}>
                    <span className="font-semibold text-slate-900">
                      {ANALYTICS_NUMBER.format(r.counts.created)}
                    </span>{' '}
                    <Change current={r.counts.created} prev={r.prevCreated} />
                  </td>
                  <td className={`${BODY_CELL} text-right`}>
                    {r.type === 'projects'
                      ? '—'
                      : ANALYTICS_NUMBER.format(r.counts.submitted)}
                  </td>
                  <td className={`${BODY_CELL} pr-4 text-right sm:pr-5`}>
                    <span className="whitespace-nowrap">
                      {formatHours(a.scoreLag[r.type]?.medianHours)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-5">
          Time to share scores is the middle time for the whole district.
        </p>
      </Section>

      {building === 'all' && buildingRows.length > 1 && (
        <Section
          title="By building"
          note="Staff who assigned something, and what they assigned."
          flush
        >
          <table className="w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pl-4 text-left sm:pl-5`}
                >
                  Building
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} px-2 text-right sm:px-3`}
                >
                  Staff
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} px-2 text-right sm:px-3`}
                >
                  Assigned
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pr-4 text-right sm:pr-5`}
                >
                  Submitted
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {buildingRows.map((r) => (
                <tr key={r.id}>
                  <th
                    scope="row"
                    className="py-2.5 pr-3 pl-4 text-left text-sm font-medium text-slate-900 sm:pl-5"
                  >
                    {nameOf(r.id)}
                  </th>
                  <td
                    className={`${BODY_CELL} px-2 text-right whitespace-nowrap sm:px-3`}
                  >
                    {ANALYTICS_NUMBER.format(r.teachers)}
                    {r.members > 0 && (
                      <span className="hidden text-slate-500 sm:inline">
                        {' '}
                        of {ANALYTICS_NUMBER.format(r.members)}
                      </span>
                    )}
                  </td>
                  <td
                    className={`${BODY_CELL} px-2 text-right font-semibold sm:px-3`}
                  >
                    {ANALYTICS_NUMBER.format(r.counts.created)}
                  </td>
                  <td className={`${BODY_CELL} pr-4 text-right sm:pr-5`}>
                    {ANALYTICS_NUMBER.format(r.counts.submitted)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
};
