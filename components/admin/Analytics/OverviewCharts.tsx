import React, { useMemo, useState } from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type ActivityPoint,
  type ActivityRange,
  type ActivityUser,
  type CohortRow,
  type MonthCount,
  type Retention,
  type RetentionCell,
  activityStats,
  cohortWeight,
  combineDays,
  filterRange,
  formatDay,
  formatCohortKey,
  formatMonth,
  legacyRetentionRows,
  recencyGroups,
  toWeekly,
} from './overviewMetrics';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { BarRow, Section } from './AnalyticsParts';
import { INK } from './analyticsTheme';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

const SKY = '#0ea5e9';
const GRID = '#e2e8f0';
const AXIS = '#64748b';
const ESTIMATED_FILL = '#f1f5f9';

const NUMBER = new Intl.NumberFormat();

const LegendLine: React.FC<{
  color: string;
  label: string;
  dashed?: boolean;
}> = ({ color, label, dashed }) => (
  <span className="inline-flex items-center gap-1.5">
    <span
      className={`inline-block w-4 border-t-[3px] ${dashed ? 'border-dashed' : ''}`}
      style={{ borderColor: color }}
    />
    {label}
  </span>
);

const LegendSwatch: React.FC<{ color: string; label: string }> = ({
  color,
  label,
}) => (
  <span className="inline-flex items-center gap-1.5">
    <span
      className="inline-block w-3 h-3 rounded-xs"
      style={{ background: color }}
    />
    {label}
  </span>
);

const RANGES: { id: ActivityRange; label: string }[] = [
  { id: '90d', label: '90 days' },
  { id: '1y', label: '1 year' },
  { id: 'all', label: 'All' },
];

type ActivityGroup = 'staff' | 'students';

interface ActivityRow {
  week: string;
  monthly?: number;
  weekly?: number;
  daily?: number;
  estimated: boolean;
}

const ACTIVITY_LINES = [
  { key: 'monthly', label: 'Monthly', color: INK.navy },
  { key: 'weekly', label: 'Weekly', color: INK.mid },
  { key: 'daily', label: 'Daily average', color: SKY },
] as const;

const ActivityTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ActivityRow }>;
}) => {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-200 shadow-lg">
      <p className="mb-1 text-slate-300">
        Week of {formatDay(point.week)}
        {point.estimated ? ' (estimated)' : ''}
      </p>
      {ACTIVITY_LINES.map(({ key, label }) =>
        point[key] === undefined ? null : (
          <p key={key} className="font-semibold">
            {label}: {NUMBER.format(point[key])}
          </p>
        )
      )}
    </div>
  );
};

export const ActiveUsersPanel: React.FC<{
  days: ActivityPoint[];
  studentDays?: ActivityPoint[];
}> = ({ days, studentDays }) => {
  const [range, setRange] = useState<ActivityRange>('1y');
  const [group, setGroup] = useState<ActivityGroup>('staff');
  const reducedMotion = usePrefersReducedMotion();
  const hasStudents = (studentDays?.length ?? 0) > 0;
  const source = group === 'students' && studentDays ? studentDays : days;
  const rows = useMemo(
    () =>
      toWeekly(filterRange(source, range)).map((w): ActivityRow => ({
        week: w.week,
        monthly: w.mau,
        weekly: w.wau,
        daily: w.dau,
        estimated: w.estimated,
      })),
    [source, range]
  );
  const stats = useMemo(() => activityStats(source), [source]);
  const monthTicks = rows
    .filter(
      (r, i) => i > 0 && r.week.slice(0, 7) !== rows[i - 1].week.slice(0, 7)
    )
    .map((r) => r.week);
  const lines = ACTIVITY_LINES.filter(({ key }) =>
    rows.some((r) => r[key] !== undefined)
  );
  const estimated = rows.filter((r) => r.estimated);

  return (
    <Section
      title="Active users"
      actions={
        <div className="flex flex-wrap gap-2">
          {hasStudents && (
            <SegmentedControl
              size="sm"
              role="radiogroup"
              ariaLabel="Staff or students"
              value={group}
              onChange={setGroup}
              options={[
                {
                  value: 'staff',
                  label: 'Staff',
                  anchor: tourFieldAttr(
                    'admin.analytics.active-group',
                    'admin',
                    'staff'
                  ),
                },
                {
                  value: 'students',
                  label: 'Students',
                  anchor: tourFieldAttr(
                    'admin.analytics.active-group',
                    'admin',
                    'students'
                  ),
                },
              ]}
            />
          )}
          <SegmentedControl
            size="sm"
            role="radiogroup"
            ariaLabel="Time range"
            value={range}
            onChange={setRange}
            options={RANGES.map((r) => ({
              value: r.id,
              label: r.label,
              anchor: tourFieldAttr('admin.analytics.range', 'admin', r.id),
            }))}
          />
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-600">
        {lines.map((l) => (
          <span key={l.key} className="text-xs">
            <LegendLine color={l.color} label={l.label} />
          </span>
        ))}
        {estimated.length > 0 && (
          <span className="text-xs">
            <LegendSwatch color={GRID} label="Estimated" />
          </span>
        )}
        {stats.stickiness !== null && (
          <span className="sm:ml-auto">
            <b className="text-slate-900 tabular-nums">{stats.stickiness}%</b>{' '}
            of monthly users come back on an average school day
          </span>
        )}
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <LineChart data={rows} margin={{ left: 0, right: 12, top: 8 }}>
          {estimated.length > 0 && (
            <ReferenceArea
              x1={estimated[0].week}
              x2={estimated[estimated.length - 1].week}
              fill={ESTIMATED_FILL}
              fillOpacity={1}
              ifOverflow="hidden"
            />
          )}
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="week"
            tick={{ fill: AXIS, fontSize: 12 }}
            tickFormatter={(w: string) =>
              formatMonth(w.slice(0, 7), w.slice(5, 7) === '01')
            }
            ticks={monthTicks}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: AXIS, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip content={<ActivityTooltip />} />
          {lines.map((l) => (
            <Line
              key={l.key}
              type="monotone"
              dataKey={l.key}
              name={l.label}
              stroke={l.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={!reducedMotion}
              animationDuration={450}
              animationEasing="ease-out"
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </Section>
  );
};

const HEAT_LOW = [224, 242, 254];
const HEAT_HIGH = [30, 58, 138];
const heatColor = (t: number) => {
  const c = HEAT_LOW.map((lo, i) => Math.round(lo + (HEAT_HIGH[i] - lo) * t));
  return `rgb(${c.join(',')})`;
};

type HeatmapGroup = 'all' | 'staff' | 'students';

const HEATMAP_GROUPS: { id: HeatmapGroup; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'staff', label: 'Staff' },
  { id: 'students', label: 'Students' },
];

const showNewest = (el: HTMLDivElement | null) => {
  if (el) el.scrollLeft = el.scrollWidth;
};

export const DailyHeatmapPanel: React.FC<{
  days: ActivityPoint[];
  studentDays?: ActivityPoint[];
}> = ({ days: staffDays, studentDays }) => {
  const hasStudents = (studentDays?.length ?? 0) > 0;
  const [group, setGroup] = useState<HeatmapGroup>('all');
  const days = useMemo(() => {
    if (!hasStudents) return staffDays;
    const all = combineDays(staffDays, studentDays ?? []);
    if (group === 'all') return all;
    const pick = new Map(
      (group === 'staff' ? staffDays : (studentDays ?? [])).map((d) => [
        d.date,
        d,
      ])
    );
    return all.map(
      (d) => pick.get(d.date) ?? { ...d, dau: 0, mau: 0, estimated: false }
    );
  }, [hasStudents, group, staffDays, studentDays]);
  const cells = useMemo(() => {
    const recent = days.slice(-371);
    if (recent.length === 0) return [];
    const first = new Date(`${recent[0].date}T12:00:00Z`);
    const offset = first.getUTCDay();
    return recent.map((d, i) => ({
      ...d,
      col: Math.floor((i + offset) / 7),
      row: (i + offset) % 7,
    }));
  }, [days]);
  const max = Math.max(1, ...cells.map((c) => c.dau));
  const cols = cells.length > 0 ? cells[cells.length - 1].col + 1 : 0;
  const size = 14;
  const gap = 3;
  const left = 30;
  const top = 16;
  const width = left + cols * (size + gap);
  const height = top + 7 * (size + gap);
  const monthStarts = cells.filter((c) => c.date.slice(8) === '01');
  const monthLabels =
    cells.length > 0 &&
    cells[0].date.slice(8) !== '01' &&
    (monthStarts[0]?.col ?? Infinity) - cells[0].col >= 3
      ? [cells[0], ...monthStarts]
      : monthStarts;

  return (
    <Section
      title="Daily active users by day"
      actions={
        <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500">
          {hasStudents && (
            <SegmentedControl
              size="sm"
              role="radiogroup"
              ariaLabel="Staff or students"
              value={group}
              onChange={setGroup}
              options={HEATMAP_GROUPS.map((g) => ({
                value: g.id,
                label: g.label,
                anchor: tourFieldAttr('admin.analytics.group', 'admin', g.id),
              }))}
            />
          )}
          <div className="flex items-center gap-1">
            0
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <span
                key={t}
                className="inline-block w-3 h-3 rounded-xs"
                style={{ background: t === 0 ? ESTIMATED_FILL : heatColor(t) }}
              />
            ))}
            {NUMBER.format(max)}
          </div>
        </div>
      }
    >
      <div ref={showNewest} className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          style={{ minWidth: Math.min(width, 640) }}
          role="img"
          aria-label="Daily active users by day"
        >
          {['Mon', 'Wed', 'Fri'].map((label, i) => (
            <text
              key={label}
              x={0}
              y={top + (1 + 2 * i) * (size + gap) + size - 3}
              fontSize={9}
              fill={AXIS}
            >
              {label}
            </text>
          ))}
          {monthLabels.map((c) => (
            <text
              key={c.date}
              x={left + c.col * (size + gap)}
              y={10}
              fontSize={9}
              fill={AXIS}
            >
              {formatMonth(c.date.slice(0, 7), false)}
            </text>
          ))}
          {cells.map((c) => (
            <rect
              key={c.date}
              x={left + c.col * (size + gap)}
              y={top + c.row * (size + gap)}
              width={size}
              height={size}
              rx={3}
              fill={c.dau === 0 ? ESTIMATED_FILL : heatColor(c.dau / max)}
            >
              <title>{`${formatDay(c.date)}: ${NUMBER.format(c.dau)}${c.estimated ? ' (estimated)' : ''}`}</title>
            </rect>
          ))}
        </svg>
      </div>
    </Section>
  );
};

export const LastActivePanel = <T extends ActivityUser>({
  users,
  asOfMs,
  actions,
  onOpen,
}: {
  users: T[];
  asOfMs: number;
  actions?: React.ReactNode;
  onOpen: (title: string, users: T[]) => void;
}): React.ReactElement => {
  const rows = useMemo(() => recencyGroups(users, asOfMs), [users, asOfMs]);
  const max = Math.max(1, ...rows.map((r) => r.users.length));
  return (
    <Section
      title="Last active"
      note="Select a group to see the names."
      actions={actions}
    >
      <div className="divide-y divide-slate-100">
        {rows.map((r, i) => (
          <BarRow
            key={r.name}
            label={r.name}
            value={r.users.length}
            max={max}
            index={i}
            color={i < 3 ? INK.navy : INK.muted}
            anchor={tourFieldAttr('admin.analytics.recency', 'admin', r.name)}
            onClick={
              r.users.length > 0 ? () => onOpen(r.name, r.users) : undefined
            }
          />
        ))}
      </div>
    </Section>
  );
};

export const NewUsersPanel: React.FC<{ months: MonthCount[] }> = ({
  months,
}) => {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <Section title="New users by month">
      <ResponsiveContainer width="100%" height={230}>
        <BarChart data={months} margin={{ left: 0, right: 0, top: 8 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fill: AXIS, fontSize: 12 }}
            tickFormatter={(m: string) => formatMonth(m, false)}
            tickLine={false}
            minTickGap={4}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: AXIS, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={36}
          />
          <Tooltip
            cursor={{ fill: ESTIMATED_FILL }}
            labelFormatter={(m) =>
              typeof m === 'string' ? formatMonth(m) : ''
            }
            formatter={(v) => NUMBER.format(Number(v))}
          />
          <Bar
            dataKey="count"
            name="New users"
            fill={INK.navy}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={!reducedMotion}
            animationDuration={450}
            animationEasing="ease-out"
          />
        </BarChart>
      </ResponsiveContainer>
    </Section>
  );
};

const cohortCellStyle = (cell: RetentionCell): React.CSSProperties => {
  const w = cohortWeight(cell.n);
  const t = cell.pct / 100;
  const rgb = HEAT_LOW.map((lo, i) => {
    const heat = lo + (HEAT_HIGH[i] - lo) * t;
    return Math.round(255 + (heat - 255) * w);
  });
  const lin = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  const dark = 1.05 / (lum + 0.05) > (lum + 0.05) / 0.0589;
  const stripe = dark ? 'rgba(255,255,255,0.35)' : 'rgba(15,23,42,0.14)';
  return {
    backgroundColor: `rgb(${rgb.join(',')})`,
    color: dark ? '#fff' : '#0f172a',
    ...(cell.partial
      ? {
          backgroundImage: `repeating-linear-gradient(135deg, ${stripe} 0 2px, transparent 2px 6px)`,
        }
      : {}),
  };
};

type CohortGroup = 'season' | 'month';

const COHORT_GROUPS: { id: CohortGroup; label: string }[] = [
  { id: 'season', label: 'By season' },
  { id: 'month', label: 'By month' },
];

const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString(undefined, {
    month: 'long',
    timeZone: 'UTC',
  });

const percentOf = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

export const CohortPanel: React.FC<{
  cohorts: CohortRow[];
  retention?: Retention;
}> = ({ cohorts, retention }) => {
  const [group, setGroup] = useState<CohortGroup>('season');
  const rows = retention
    ? group === 'season'
      ? retention.bySeason
      : retention.byMonth
    : legacyRetentionRows(cohorts);
  const span = Math.max(0, ...rows.map((r) => r.cells.length));
  const hasPartial = rows.some((r) => r.cells.some((c) => c?.partial));
  const returnYear = rows.find((r) => r.fallReturn)?.fallReturn?.year;
  const hasReturn = returnYear !== undefined;
  const overall = retention?.fallReturn;
  return (
    <Section
      title={
        retention
          ? 'Still active by school month'
          : 'Still active by sign-up month'
      }
      actions={
        retention && (
          <SegmentedControl
            size="sm"
            role="radiogroup"
            ariaLabel="Group by"
            value={group}
            onChange={setGroup}
            options={COHORT_GROUPS.map((g) => ({
              value: g.id,
              label: g.label,
              anchor: tourFieldAttr(
                'admin.analytics.cohort-group',
                'admin',
                g.id
              ),
            }))}
          />
        )
      }
    >
      {overall && (
        <p className="mb-3 text-sm text-slate-600">
          <b className="text-2xl font-bold text-slate-900 tabular-nums mr-1.5">
            {percentOf(overall.returned, overall.spring)}%
          </b>
          of teachers active in spring {overall.year} came back in September
          {overall.partial ? ' so far' : ''} ({NUMBER.format(overall.returned)}{' '}
          of {NUMBER.format(overall.spring)})
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-[3px] text-xs">
          <thead>
            <tr className="text-slate-500">
              <th className="text-left font-semibold pr-2">Cohort</th>
              <th className="text-right font-semibold pr-2">Users</th>
              {Array.from({ length: span }, (_, i) => (
                <th key={i} className="font-semibold text-center">
                  M{i}
                </th>
              ))}
              {hasReturn && (
                <th className="text-right font-semibold pl-2 whitespace-nowrap">
                  Back in Sep {returnYear}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="text-slate-700 whitespace-nowrap pr-2">
                  {formatCohortKey(r.key)}
                </td>
                <td className="text-right text-slate-500 pr-2 tabular-nums">
                  {r.users}
                </td>
                {Array.from({ length: span }, (_, i) => {
                  const cell = r.cells[i];
                  if (cell === undefined) return <td key={i} />;
                  if (cell === null)
                    return (
                      <td
                        key={i}
                        className="text-center text-slate-400 rounded-sm"
                        style={{ background: ESTIMATED_FILL }}
                      >
                        –
                      </td>
                    );
                  return (
                    <td
                      key={i}
                      className="text-center h-6 min-w-10 rounded-sm tabular-nums"
                      style={cohortCellStyle(cell)}
                      title={`${cell.active} of ${cell.n} teachers`}
                    >
                      {cell.pct}%
                    </td>
                  );
                })}
                {hasReturn && (
                  <td
                    className="text-right pl-2 tabular-nums text-slate-700"
                    title={
                      r.fallReturn
                        ? `${r.fallReturn.returned} of ${r.fallReturn.spring} teachers active in spring`
                        : undefined
                    }
                  >
                    {r.fallReturn
                      ? `${percentOf(r.fallReturn.returned, r.fallReturn.spring)}%`
                      : '–'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
        {retention && <span>June and July are skipped.</span>}
        <span>Paler cells are based on fewer teachers.</span>
        {retention && hasPartial && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-3 rounded-xs"
              style={cohortCellStyle({
                pct: 60,
                active: 18,
                n: 30,
                partial: true,
              })}
            />
            Striped cells include {monthName(retention.currentMonth)}, which is
            not over yet.
          </span>
        )}
      </div>
    </Section>
  );
};
