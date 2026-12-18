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
import { Info } from 'lucide-react';
import type { ClaudeUsage } from './AnalyticsManager';
import { SectionLabel } from '@/components/common/SectionLabel';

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

const ChangesTooltip = ({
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
      {payload.map((entry, idx) => (
        <p key={`${entry.name ?? 'item'}-${idx}`} className="font-medium">
          {entry.name}: {NUMBER.format(Number(entry.value ?? 0))}
        </p>
      ))}
    </div>
  );
};

const Kpi: React.FC<{ title: string; value: number }> = ({ title, value }) => (
  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
    <SectionLabel
      as="p"
      size="xs"
      weight="semibold"
      tracking="wider"
      space="none"
    >
      {title}
    </SectionLabel>
    <p className="text-3xl font-black text-slate-900 mt-1">
      {NUMBER.format(value)}
    </p>
    <p className="text-sm text-slate-500 mt-1">Last 30 days</p>
  </div>
);

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs min-w-0">
    <SectionLabel as="h3" size="sm" tracking="wider" tone="strong" space="xl">
      {title}
    </SectionLabel>
    {children}
  </div>
);

export const ClaudeUsagePanel: React.FC<{ usage: ClaudeUsage | undefined }> = ({
  usage,
}) => {
  const chartDays = useMemo(
    () =>
      (usage?.days ?? []).map((d) => ({
        day: d.date.slice(5),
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
      <div className="bg-slate-50 border border-slate-200 text-slate-700 p-6 rounded-2xl flex items-start gap-3">
        <Info className="w-6 h-6 shrink-0 mt-0.5 text-slate-400" />
        <div>
          <h3 className="font-bold mb-1 text-slate-900">
            Claude usage not ready yet
          </h3>
          <p className="text-sm">
            Claude usage shows here after the next scheduled update.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <SectionLabel
          as="h3"
          size="sm"
          tracking="wider"
          tone="strong"
          space="none"
        >
          Claude connector usage
        </SectionLabel>
        <p className="text-sm text-slate-500 mt-1">
          Counts include only changes Claude saved. Reading items and answering
          questions are not counted.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Kpi title="Connected" value={usage.connected} />
        <Kpi title="Made or changed items" value={usage.makers} />
        <Kpi title="Changes saved" value={usage.changes} />
      </div>

      <Card title="Changes per day">
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={chartDays} margin={{ left: 0, right: 12 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis
              dataKey="day"
              tick={{ fill: AXIS, fontSize: 12 }}
              minTickGap={16}
            />
            <YAxis
              tick={{ fill: AXIS, fontSize: 12 }}
              allowDecimals={false}
              width={40}
            />
            <Tooltip content={<ChangesTooltip />} />
            <Bar dataKey="Changes" fill={NAVY} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card title="Changes by item type">
        {itemTypes.length === 0 ? (
          <p className="text-sm text-slate-500">
            No changes in the last 30 days.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {itemTypes.map(([type, count]) => (
              <li
                key={type}
                className="flex items-center justify-between py-2 text-sm"
              >
                <span className="font-medium text-slate-800">
                  {ITEM_TYPE_LABELS[type] ?? type}
                </span>
                <span className="tabular-nums text-slate-700">
                  {NUMBER.format(count)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Users">
        {usage.users.length === 0 ? (
          <p className="text-sm text-slate-500">
            No one used Claude in the last 30 days.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4 text-right">Changes</th>
                  <th className="py-2 pr-4 text-right">New items</th>
                  <th className="py-2 pr-4">Last change</th>
                  <th className="py-2">Status</th>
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
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {NUMBER.format(u.changes)}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {NUMBER.format(u.creates)}
                    </td>
                    <td className="py-2 pr-4 tabular-nums">
                      {u.lastAt > 0
                        ? new Date(u.lastAt).toLocaleDateString()
                        : 'None'}
                    </td>
                    <td className="py-2 text-slate-700">
                      {u.connected ? 'Connected' : 'Not connected'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
