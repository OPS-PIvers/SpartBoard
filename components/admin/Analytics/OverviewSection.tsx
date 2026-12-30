import React from 'react';
import { ChevronRight } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { EmptyNote, MetricRow, Section, type Metric } from './AnalyticsParts';
import { ANALYTICS_NUMBER } from './analyticsTheme';
import type { AnalyticsData, EngagementCounts } from './analyticsData';
import type { StudentKpiCategory } from './activeStudents';
import type { Insight, InsightTarget } from './insights';
import { ActiveUsersPanel } from './OverviewCharts';

export type StaffMetric = 'registered' | 'monthly' | 'weekly' | 'daily';

const share = (part: number | undefined, whole: number | undefined) =>
  part !== undefined && whole
    ? `${Math.round((part / whole) * 100)}%`
    : undefined;

const show = (n: number | undefined) =>
  n === undefined ? '—' : ANALYTICS_NUMBER.format(n);

const kpiAnchor = (title: string) =>
  tourFieldAttr('admin.analytics.kpi-card', 'admin', title);

const InsightRow: React.FC<{
  insight: Insight;
  index: number;
  onOpen: (target: InsightTarget) => void;
}> = ({ insight, index, onOpen }) => (
  <li
    className="transition-[opacity,translate] duration-300 ease-out-strong starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
    style={{ transitionDelay: `${index * 35}ms` }}
  >
    <button
      {...tourFieldAttr('admin.analytics.insight', 'admin', insight.id)}
      type="button"
      onClick={() => onOpen(insight.target)}
      className="group grid w-full grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue-primary sm:px-5"
    >
      <span className="text-xl font-bold text-slate-900 tabular-nums">
        {ANALYTICS_NUMBER.format(insight.value)}
      </span>
      <span className="text-sm text-slate-700 sm:text-base">
        {insight.text}
      </span>
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-blue-primary">
        <span className="hidden sm:inline xl:hidden 2xl:inline">
          {insight.action}
        </span>
        <ChevronRight
          aria-hidden
          className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
        />
      </span>
    </button>
  </li>
);

export const OverviewSection: React.FC<{
  data: AnalyticsData;
  counts: EngagementCounts;
  registered: number;
  insights: Insight[];
  onInsight: (target: InsightTarget) => void;
  onStaffMetric?: (metric: StaffMetric) => void;
  onStudentMetric?: (metric: StudentKpiCategory) => void;
}> = ({
  data,
  counts,
  registered,
  insights,
  onInsight,
  onStaffMetric,
  onStudentMetric,
}) => {
  const { students, history } = data;
  const staff = (
    key: StaffMetric,
    label: string,
    title: string,
    value: number,
    detail?: string
  ): Metric => ({
    label,
    value: show(value),
    detail,
    anchor: kpiAnchor(title),
    onClick: onStaffMetric ? () => onStaffMetric(key) : undefined,
  });
  const student = (
    key: StudentKpiCategory,
    label: string,
    title: string,
    value: number | undefined
  ): Metric => ({
    label,
    value: show(value),
    detail: share(value, students?.total),
    anchor: kpiAnchor(title),
    onClick:
      onStudentMetric && value !== undefined
        ? () => onStudentMetric(key)
        : undefined,
  });

  const attention = (
    <Section title="Needs a look" flush>
      {insights.length === 0 ? (
        <div className="px-4 pb-4 sm:px-5">
          <EmptyNote>Nothing stands out right now.</EmptyNote>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 pb-1">
          {insights.map((insight, i) => (
            <InsightRow
              key={insight.id}
              insight={insight}
              index={i}
              onOpen={onInsight}
            />
          ))}
        </ul>
      )}
    </Section>
  );
  const numbers = (
    <div className="grid gap-4 xl:grid-cols-2">
      <Section title="Staff" flush className="overflow-hidden">
        <MetricRow
          metrics={[
            staff(
              'registered',
              'Signed up',
              'Registered Users',
              registered,
              `of ${show(counts.total)} staff`
            ),
            staff(
              'monthly',
              'This month',
              'Monthly Active',
              counts.monthly,
              share(counts.monthly, counts.total)
            ),
            staff(
              'weekly',
              'This week',
              'Weekly Active',
              counts.weekly,
              share(counts.weekly, counts.total)
            ),
            staff(
              'daily',
              'Today',
              'Daily Active',
              counts.daily,
              share(counts.daily, counts.total)
            ),
          ]}
        />
      </Section>
      <Section title="Students" flush className="overflow-hidden">
        <MetricRow
          metrics={[
            {
              label: 'Signed in',
              detail: 'All time',
              value: show(students?.total),
            },
            student(
              'monthlyStudents',
              'This month',
              'Monthly Active Students',
              students?.monthly
            ),
            student(
              'weeklyStudents',
              'This week',
              'Weekly Active Students',
              students?.weekly
            ),
            student(
              'dailyStudents',
              'Today',
              'Daily Active Students',
              students?.daily
            ),
          ]}
        />
      </Section>
    </div>
  );
  const chart = history && history.days.length > 0 && (
    <ActiveUsersPanel days={history.days} studentDays={history.studentDays} />
  );

  return (
    <div className="space-y-4">
      {numbers}
      {chart ? (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="xl:order-last">{attention}</div>
          {chart}
        </div>
      ) : (
        attention
      )}
    </div>
  );
};
