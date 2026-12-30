import { CustomTooltip } from './AnalyticsCards';
import { formatDay } from './overviewMetrics';
import { BarRow, EmptyNote, MetricRow, Section } from './AnalyticsParts';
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
import type { ClaudeUsage } from './analyticsData';

const NAVY = '#2d3f89';
const GRID = '#e2e8f0';
const AXIS = '#64748b';
const NUMBER = new Intl.NumberFormat();

const ITEM_TYPE_LABELS: Record<string, string> = {
  flashcard_set: 'Flashcard sets',
  quiz: 'Quizzes',
  question_bank: 'Question banks',
  video_activity: 'Video activities',
  rubric: 'Rubrics',
  activity_wall: 'Activity Walls',
  mini_app: 'Mini-apps',
  guided_learning: 'Guided Learning',
  meeting_notes: 'Meeting notes',
  board: 'Boards',
  folder: 'Folders',
  writing_assignment: 'Writing assignments',
  learning_module: 'Learning modules',
  learning_path: 'Learning paths',
};

export const ClaudeUsagePanel: React.FC<{ usage: ClaudeUsage | undefined }> = ({
  usage,
}) => {
  const chartDays = useMemo(
    () =>
      (usage?.days ?? []).map((d) => ({
        day: formatDay(d.date).replace(/, \d{4}$/, ''),
        Changes: d.changes,
      })),
    [usage]
  );
  const itemTypes = useMemo(
    () =>
      Object.entries(usage?.byItemType ?? {}).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
      ),
    [usage]
  );

  if (!usage) {
    return (
      <Section title="Claude connector">
        <EmptyNote>
          Claude usage shows here after the next scheduled update.
        </EmptyNote>
      </Section>
    );
  }

  return (
    <div className="space-y-4">
      <Section
        title="Claude connector"
        note="Last 30 days. Only changes Claude saved are counted."
        flush
        className="overflow-hidden"
      >
        <MetricRow
          metrics={[
            { label: 'Connected', value: NUMBER.format(usage.connected) },
            { label: 'Saved a change', value: NUMBER.format(usage.makers) },
            { label: 'Changes saved', value: NUMBER.format(usage.changes) },
          ]}
        />
      </Section>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Section title="Claude changes each day">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartDays} margin={{ left: 0, right: 20, top: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fill: AXIS, fontSize: 12 }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                tick={{ fill: AXIS, fontSize: 12 }}
                allowDecimals={false}
                width={40}
              />
              <Tooltip content={<CustomTooltip rowsClassName="" />} />
              <Bar dataKey="Changes" fill={NAVY} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Section>

        <Section title="Claude changes by item">
          {itemTypes.length === 0 ? (
            <p className="text-sm text-slate-500">
              No changes in the last 30 days.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {itemTypes.map(([type, count], i) => (
                <BarRow
                  key={type}
                  label={ITEM_TYPE_LABELS[type] ?? type}
                  value={count}
                  max={itemTypes[0][1]}
                  index={i}
                />
              ))}
            </div>
          )}
        </Section>
      </div>

      <Section title="Who uses Claude">
        {usage.users.length === 0 ? (
          <p className="text-sm text-slate-500">
            No one used Claude in the last 30 days.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-600 border-b border-slate-200">
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4 text-right">Changes</th>
                  <th className="hidden py-2 pr-4 text-right sm:table-cell">
                    New items
                  </th>
                  <th className="py-2 pr-4 pl-4">Last change</th>
                  <th className="hidden py-2 sm:table-cell">Status</th>
                </tr>
              </thead>
              <tbody>
                {usage.users.map((u) => (
                  <tr
                    key={u.email}
                    className="border-b border-slate-100 last:border-0"
                  >
                    <td className="py-2 pr-4 font-medium text-slate-800 break-all">
                      {u.email}
                      {!u.connected && (
                        <span className="block text-xs font-normal text-slate-500 sm:hidden">
                          Not connected
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {NUMBER.format(u.changes)}
                    </td>
                    <td className="hidden sm:table-cell py-2 pr-4 text-right tabular-nums">
                      {NUMBER.format(u.creates)}
                    </td>
                    <td className="py-2 pr-4 pl-4 tabular-nums">
                      {u.lastAt > 0
                        ? new Date(u.lastAt).toLocaleDateString()
                        : 'None'}
                    </td>
                    <td className="hidden py-2 text-slate-700 sm:table-cell">
                      {u.connected ? 'Connected' : 'Not connected'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
};
