import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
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
import { auth } from '@/config/firebase';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  ArrowUp,
  ArrowDown,
  BarChart2,
  Bot,
  Clock,
  Info,
  LayoutGrid,
  Link2,
  School,
  WandSparkles,
} from 'lucide-react';
import { logError } from '@/utils/logError';
import { Modal } from '@/components/common/Modal';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useAuth } from '@/context/useAuth';
import {
  canonicalBuildingId,
  canonicalizeBuildingIds,
  type Building,
} from '@/config/buildings';
import { LinksPanel } from './LinksPanel';
import { ActiveStudentsModal } from './ActiveStudentsModal';
import { type StudentKpiCategory } from './activeStudents';
import { AI_FEATURE_LABELS } from './aiFeatureLabels';
import { AiModelSpendPanel } from './AiModelSpendPanel';
import { ClaudeUsagePanel } from './ClaudeUsagePanel';
import { WIDGET_LABELS } from './widgetLabels';
import {
  foldUsageBuildings,
  usageBuildingColumns,
  type WidgetUsage,
} from './widgetUsage';
import { ChangeLabel, WidgetUsersModal } from './WidgetUsersModal';
import {
  type AnalyticsHistory,
  formatRelativeTime,
  lastActiveOf,
} from './overviewMetrics';
import {
  ActiveUsersPanel,
  BuildingAdoptionPanel,
  CohortPanel,
  DailyHeatmapPanel,
  LastActivePanel,
  NewUsersPanel,
} from './OverviewCharts';
import { SearchField } from '@/components/common/SearchField';

interface EngagementCounts {
  total: number;
  monthly: number;
  weekly: number;
  daily: number;
}

// Snapshots computed before weekly counts existed leave them out.
type RawEngagementCounts = Omit<EngagementCounts, 'weekly'> & {
  weekly?: number;
};

interface KpiUser {
  email: string;
  buildings: string[];
  lastSignInMs: number;
  lastEditMs: number;
  lastActiveMs?: number;
  hasAccount?: boolean;
  hasDashboard: boolean;
  isMonthlyActive: boolean;
  isWeeklyActive: boolean;
  isDailyActive: boolean;
}

type KpiCategory =
  'registered' | 'monthlyActive' | 'weeklyActive' | 'dailyActive';

const KPI_TITLES: Record<KpiCategory, string> = {
  registered: 'Registered Users',
  monthlyActive: 'Monthly Active Users',
  weeklyActive: 'Weekly Active Users',
  dailyActive: 'Daily Active Users',
};

export interface StudentCounts {
  total?: number;
  monthly: number;
  weekly?: number;
  daily: number;
}

export interface ClaudeUsage {
  windowDays: 30;
  connected: number;
  makers: number;
  changes: number;
  byItemType: Record<string, number>;
  byAction: { create: number; update: number; restore: number };
  days: { date: string; changes: number; users: number }[];
  users: {
    email: string;
    changes: number;
    creates: number;
    lastAt: number;
    connected: boolean;
  }[];
}

export interface AnalyticsData {
  users: {
    total: number;
    registered: number;
    registeredIsFallback?: boolean;
    monthly: number;
    weekly: number;
    daily: number;
    withDashboards: number;
    domains: Record<string, EngagementCounts>;
    buildings: Record<string, EngagementCounts>;
    domainBuilding: Record<string, Record<string, EngagementCounts>>;
    userList?: KpiUser[];
  };
  widgets: {
    totalInstances: Record<string, number>;
    activeInstances: Record<string, number>;
    usersByType?: Record<string, { count: number; emails: string[] }>;
    usage?: Record<string, WidgetUsage>;
  };
  dashboards: {
    total: number;
    avgWidgetsPerDashboard: number;
  };
  api: {
    totalCalls: number;
    activeUsers: number;
    topUsers: { uid: string; count: number; email: string }[];
    avgDailyCalls: number;
    avgDailyCallsPerUser: number;
    byFeature: Record<string, number>;
  };
  students?: StudentCounts;
  history?: AnalyticsHistory;
  claude?: ClaudeUsage;
  // Snapshot freshness metadata returned alongside the payload. The server
  // computes the analytics once a day; these timestamps drive the
  // "Last updated · Next update at" badge so the admin understands they're
  // looking at a cached read rather than a live aggregate.
  //
  // `partial` is set when one or more chunks of `auth().getUsers()` failed
  // during compute; the counts that depend on email/uid resolution will be
  // lower than reality. Admins need to see this signal before drawing
  // conclusions from a daily snapshot.
  meta?: {
    computedAt: number;
    nextRecomputeAt: number;
    computeDurationMs: number;
    partial?: boolean;
  };
}

/**
 * Failure shape returned by the `/api/admin-analytics` endpoint. The
 * `cold-start` kind is a benign state (the daily scheduler hasn't run for
 * this org yet) and renders as a calm informational notice; `fatal` is a
 * real error and renders as a red banner.
 */
type AnalyticsErrorState =
  { kind: 'cold-start'; message: string } | { kind: 'fatal'; message: string };

type AnalyticsTab =
  'overview' | 'widgets' | 'ai' | 'claude' | 'users' | 'links';

/**
 * "Updated 4h ago · Next update at 5:00 AM" badge that replaces the previous
 * manual Refresh button. Analytics are now computed once daily by a Cloud
 * Scheduler job; a client-driven recompute would defeat the cache and reopen
 * the unbounded-Firestore-reads cost path. The badge makes the cached nature
 * of the data legible to the admin so they don't wonder why a recent change
 * isn't reflected yet.
 *
 * `meta` is optional because page-load races and the `not-yet-computed` cold
 * start can both arrive at the badge before the server has any snapshot to
 * report on. In those cases the badge stays hidden — the surrounding error
 * banner already carries the "Analytics ready at 5:00 AM Central" copy.
 */
const SnapshotFreshnessBadge: React.FC<{
  meta?: { computedAt: number; nextRecomputeAt: number };
}> = ({ meta }) => {
  if (!meta) return null;
  const updated = formatRelativeTimeAgo(meta.computedAt);
  const nextAt = new Date(meta.nextRecomputeAt).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <div
      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600"
      title={`Computed ${new Date(meta.computedAt).toLocaleString()} · Next refresh ${new Date(meta.nextRecomputeAt).toLocaleString()}`}
    >
      <Clock className="w-3.5 h-3.5 text-slate-400" />
      <span>
        Updated {updated} · Next update at {nextAt}
      </span>
    </div>
  );
};

/**
 * Returns a short relative-time string ("2h ago", "just now", "3d ago").
 * Uses `Intl.RelativeTimeFormat` so the unit choice is locale-correct.
 *
 * Uses `Math.floor` (not `Math.round`) to truncate to the largest unit the
 * elapsed time has actually crossed. Rounding would promote 59 min to "1
 * hour ago" and 23.5 hours to "1 day ago" — those displays misrepresent the
 * freshness of the snapshot in the direction that's worse for the user
 * (claiming staler data than reality). Truncation always under-states the
 * elapsed time by less than one unit, which is the right error direction
 * for a "this data is up to X old" indicator.
 */
function formatRelativeTimeAgo(timestampMs: number): string {
  const diffMs = Date.now() - timestampMs;
  const minutes = Math.floor(diffMs / 60_000);
  const fmt = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 1) return fmt.format(0, 'minute');
  if (minutes < 60) return fmt.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return fmt.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  return fmt.format(-days, 'day');
}

/**
 * Folds a record keyed by raw building IDs into a record keyed by canonical
 * IDs, summing {@link EngagementCounts} when legacy + canonical entries
 * collide (e.g. `orono-high-school` and `high` both pointed at the same
 * building). Preserves the special `none` bucket verbatim.
 *
 * Done once at the analytics load step so every downstream
 * chart/table/dropdown sees a single bucket per building rather than a
 * legacy/canonical pair that would render as two rows or a duplicate
 * dropdown option.
 */
function foldBuildingsByCanonical(
  buckets: Record<string, EngagementCounts>
): Record<string, EngagementCounts> {
  const out: Record<string, EngagementCounts> = {};
  for (const [rawId, counts] of Object.entries(buckets)) {
    const id = rawId === 'none' ? 'none' : canonicalBuildingId(rawId);
    const existing = out[id];
    if (existing) {
      out[id] = {
        total: existing.total + counts.total,
        monthly: existing.monthly + counts.monthly,
        weekly: existing.weekly + counts.weekly,
        daily: existing.daily + counts.daily,
      };
    } else {
      out[id] = { ...counts };
    }
  }
  return out;
}

/**
 * Same fold applied to the `domainBuilding` two-level record so per-domain
 * building breakdowns also collapse legacy + canonical IDs.
 */
function foldDomainBuildingsByCanonical(
  buckets: Record<string, Record<string, EngagementCounts>>
): Record<string, Record<string, EngagementCounts>> {
  const out: Record<string, Record<string, EngagementCounts>> = {};
  for (const [domain, inner] of Object.entries(buckets)) {
    out[domain] = foldBuildingsByCanonical(inner);
  }
  return out;
}

// `KNOWN_BUILDINGS` is re-derived per component from `useAdminBuildings()`
// below so analytics labels reflect the org's live building list. The
// returned map exposes a `lookup` helper that normalizes legacy long-form
// IDs (e.g. `orono-high-school`) to their canonical short forms (`high`)
// before lookup, so user data written before the Organization buildings
// panel shipped still resolves to the correct building name instead of
// rendering as `Unknown (orono-high-school)`.
interface KnownBuildingLookup {
  /** Resolve an ID (legacy or canonical) to its `Building`, or undefined. */
  lookup(id: string): Building | undefined;
}
const useKnownBuildings = (): KnownBuildingLookup => {
  const buildings = useAdminBuildings();
  return React.useMemo<KnownBuildingLookup>(() => {
    const byId = new Map(buildings.map((b) => [b.id, b]));
    return {
      lookup: (id: string) => byId.get(canonicalBuildingId(id)),
    };
  }, [buildings]);
};
const _CHART_COLORS = [
  '#2d3f89',
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#64748b',
];

const NUMBER_FORMATTER = new Intl.NumberFormat();
const formatNumber = (value: number) => NUMBER_FORMATTER.format(value);
const formatRate = (value: number) =>
  Number.isFinite(value) ? `${value.toFixed(1)}%` : '0.0%';

const chartTheme = {
  grid: '#e2e8f0',
  axisText: '#64748b',
};

const CustomTooltip = ({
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
            {entry.name}: {formatNumber(Number(entry.value ?? 0))}
          </p>
        ))}
      </div>
    </div>
  );
};

type RawKpiUser = Omit<KpiUser, 'isWeeklyActive'> & {
  isWeeklyActive?: boolean;
};

type RawAnalyticsData = Omit<Partial<AnalyticsData>, 'users'> & {
  users?: Partial<
    Omit<
      AnalyticsData['users'],
      'domains' | 'buildings' | 'domainBuilding' | 'userList'
    >
  > & {
    domains?: Record<string, RawEngagementCounts>;
    buildings?: Record<string, RawEngagementCounts>;
    domainBuilding?: Record<string, Record<string, RawEngagementCounts>>;
    userList?: RawKpiUser[];
  };
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function withWeeklyFlag(user: RawKpiUser, asOfMs: number): KpiUser {
  if (user.isWeeklyActive !== undefined) {
    return { ...user, isWeeklyActive: user.isWeeklyActive };
  }
  const last = lastActiveOf(user);
  return {
    ...user,
    isWeeklyActive: asOfMs > 0 && last > 0 && asOfMs - last <= WEEK_MS,
  };
}

interface WeeklyCounts {
  total: number;
  domains: Record<string, number>;
  buildings: Record<string, number>;
  domainBuilding: Record<string, Record<string, number>>;
}

/** Weekly counts rebuilt from the user list, for snapshots computed before the server counted them. */
function weeklyCountsFrom(users: readonly KpiUser[]): WeeklyCounts {
  const out: WeeklyCounts = {
    total: 0,
    domains: {},
    buildings: {},
    domainBuilding: {},
  };
  for (const u of users) {
    if (!u.isWeeklyActive) continue;
    const domain = u.email.includes('@') ? u.email.split('@')[1] : 'unknown';
    out.total += 1;
    out.domains[domain] = (out.domains[domain] ?? 0) + 1;
    const inner = (out.domainBuilding[domain] ??= {});
    const ids = u.buildings.length > 0 ? new Set(u.buildings) : ['none'];
    for (const id of ids) {
      out.buildings[id] = (out.buildings[id] ?? 0) + 1;
      inner[id] = (inner[id] ?? 0) + 1;
    }
  }
  return out;
}

function withWeekly(
  buckets: Record<string, RawEngagementCounts>,
  fallback?: Record<string, number>
): Record<string, EngagementCounts> {
  return Object.fromEntries(
    Object.entries(buckets).map(([key, counts]) => [
      key,
      {
        ...counts,
        weekly: fallback ? (fallback[key] ?? 0) : (counts.weekly ?? 0),
      },
    ])
  );
}

const KpiCard: React.FC<{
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
    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
      {title}
    </p>
    <p className="text-3xl font-black text-slate-900 mt-1">{value}</p>
    {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
  </div>
);

const PanelCard: React.FC<React.PropsWithChildren<{ title: string }>> = ({
  title,
  children,
}) => (
  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
    <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-4">
      {title}
    </h3>
    {children}
  </div>
);

const OverviewPanel: React.FC<{
  data: AnalyticsData;
  filteredTotalUsers: number;
  filteredMonthly: number;
  filteredWeekly: number;
  filteredDaily: number;
  registeredUsers: number;
  registeredIsFallback: boolean;
  users: KpiUser[];
  buildingBuckets: Record<string, EngagementCounts>;
  onKpiClick?: (category: KpiCategory) => void;
  onStudentKpiClick?: (category: StudentKpiCategory) => void;
}> = ({
  data,
  users,
  buildingBuckets,
  filteredTotalUsers,
  filteredMonthly,
  filteredWeekly,
  filteredDaily,
  registeredUsers,
  registeredIsFallback,
  onKpiClick,
  onStudentKpiClick,
}) => {
  const KNOWN_BUILDINGS = useKnownBuildings();
  const history = data.history;
  const asOfMs = data.meta?.computedAt ?? 0;
  const students = data.students;
  const percentOfVisible = (count: number) =>
    `${formatRate(filteredTotalUsers > 0 ? (count / filteredTotalUsers) * 100 : 0)} of visible users`;
  const percentOfStudents = (count: number | undefined) =>
    count !== undefined && students?.total
      ? `${formatRate((count / students.total) * 100)} of students`
      : undefined;
  const buildingRows = useMemo(
    () =>
      Object.entries(buildingBuckets)
        .filter(([id]) => id !== 'none')
        .map(([id, counts]) => ({
          name: KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`,
          total: counts.total,
          monthly: counts.monthly,
          weekly: counts.weekly,
          daily: counts.daily,
        }))
        .sort((a, b) => b.total - a.total),
    [buildingBuckets, KNOWN_BUILDINGS]
  );

  const domainRows = useMemo(
    () =>
      Object.entries(data.users.domains)
        .map(([domain, counts]) => ({
          domain,
          total: counts.total,
          monthly: counts.monthly,
        }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 10),
    [data.users.domains]
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title={registeredIsFallback ? 'Known User Docs' : 'Registered Users'}
          value={formatNumber(registeredUsers)}
          subtitle={
            registeredIsFallback
              ? 'Fallback: Firestore user profiles'
              : 'Firebase Auth'
          }
          onClick={onKpiClick ? () => onKpiClick('registered') : undefined}
        />
        <KpiCard
          title="Monthly Active"
          value={formatNumber(filteredMonthly)}
          subtitle={percentOfVisible(filteredMonthly)}
          onClick={onKpiClick ? () => onKpiClick('monthlyActive') : undefined}
        />
        <KpiCard
          title="Weekly Active"
          value={formatNumber(filteredWeekly)}
          subtitle={percentOfVisible(filteredWeekly)}
          onClick={onKpiClick ? () => onKpiClick('weeklyActive') : undefined}
        />
        <KpiCard
          title="Daily Active"
          value={formatNumber(filteredDaily)}
          subtitle={percentOfVisible(filteredDaily)}
          onClick={onKpiClick ? () => onKpiClick('dailyActive') : undefined}
        />
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Students"
          value={
            students?.total !== undefined ? formatNumber(students.total) : '—'
          }
          subtitle="Signed in at least once"
        />
        <KpiCard
          title="Monthly Active Students"
          value={students ? formatNumber(students.monthly) : '—'}
          subtitle={percentOfStudents(students?.monthly)}
          onClick={
            onStudentKpiClick
              ? () => onStudentKpiClick('monthlyStudents')
              : undefined
          }
        />
        <KpiCard
          title="Weekly Active Students"
          value={
            students?.weekly !== undefined ? formatNumber(students.weekly) : '—'
          }
          subtitle={percentOfStudents(students?.weekly)}
          onClick={
            onStudentKpiClick && students?.weekly !== undefined
              ? () => onStudentKpiClick('weeklyStudents')
              : undefined
          }
        />
        <KpiCard
          title="Daily Active Students"
          value={students ? formatNumber(students.daily) : '—'}
          subtitle={percentOfStudents(students?.daily)}
          onClick={
            onStudentKpiClick
              ? () => onStudentKpiClick('dailyStudents')
              : undefined
          }
        />
      </div>

      {history && history.days.length > 0 && (
        <>
          <ActiveUsersPanel
            days={history.days}
            studentDays={history.studentDays}
          />
          <DailyHeatmapPanel
            days={history.days}
            studentDays={history.studentDays}
          />
        </>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {users.length > 0 && asOfMs > 0 && (
          <LastActivePanel users={users} asOfMs={asOfMs} />
        )}
        {history && history.newUsersByMonth.length > 0 && (
          <NewUsersPanel months={history.newUsersByMonth} />
        )}
        {history && (history.cohorts.length > 0 || history.retention) && (
          <CohortPanel
            cohorts={history.cohorts}
            retention={history.retention}
          />
        )}
        {buildingRows.length > 0 && (
          <BuildingAdoptionPanel rows={buildingRows} />
        )}
      </div>

      {domainRows.length > 1 && (
        <PanelCard title="Top Domains (Total vs Monthly Active)">
          <ResponsiveContainer
            width="100%"
            height={Math.max(280, domainRows.length * 34)}
          >
            <BarChart
              data={domainRows}
              layout="vertical"
              margin={{ left: 10, right: 24 }}
            >
              <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <YAxis
                type="category"
                dataKey="domain"
                width={130}
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ color: chartTheme.axisText }} />
              <Bar
                dataKey="total"
                fill="#2d3f89"
                name="Total"
                radius={[0, 8, 8, 0]}
                barSize={16}
              />
              <Bar
                dataKey="monthly"
                fill="#3b82f6"
                name="Monthly Active"
                radius={[0, 8, 8, 0]}
                barSize={16}
              />
            </BarChart>
          </ResponsiveContainer>
        </PanelCard>
      )}
    </div>
  );
};

type WidgetSortKey =
  'name' | 'total' | 'daily' | 'monthly' | 'users' | `b:${string}`;

interface WidgetTableRow {
  name: string;
  total: number;
  daily: number;
  monthly: number;
  users: number;
  usage?: WidgetUsage;
}

const widgetSortValue = (
  row: WidgetTableRow,
  key: WidgetSortKey
): string | number => {
  switch (key) {
    case 'name':
      return row.name;
    case 'total':
      return row.total;
    case 'daily':
      return row.daily;
    case 'monthly':
      return row.monthly;
    case 'users':
      return row.users;
    default:
      return row.usage?.buildings[key.slice(2)] ?? 0;
  }
};

export const WidgetsPanel: React.FC<{ data: AnalyticsData }> = ({ data }) => {
  const KNOWN_BUILDINGS = useKnownBuildings();
  const orgBuildings = useAdminBuildings();
  const [openWidget, setOpenWidget] = useState<string | null>(null);
  const [widgetSearch, setWidgetSearch] = useState('');
  const [widgetSort, setWidgetSort] = useState<{
    key: WidgetSortKey;
    dir: 'asc' | 'desc';
  }>({ key: 'total', dir: 'desc' });

  const usage = data.widgets.usage;
  const rows = useMemo(() => {
    const usersByType = data.widgets.usersByType;
    return Object.entries(data.widgets.totalInstances)
      .map(([type, total]) => {
        const u = usage?.[type];
        return {
          type,
          name: WIDGET_LABELS[type] ?? type,
          total,
          active: data.widgets.activeInstances[type] ?? 0,
          users: usersByType?.[type]?.count ?? 0,
          usage: u,
          daily: u?.daily ?? -1,
          monthly: u?.monthly ?? -1,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [data.widgets, usage]);

  const buildingColumns = useMemo(
    () =>
      usageBuildingColumns(
        usage,
        orgBuildings.map((b) => b.id)
      ),
    [usage, orgBuildings]
  );

  const buildingsByEmail = useMemo(
    () =>
      new Map(
        (data.users.userList ?? []).map((u) => [
          u.email.toLowerCase(),
          u.buildings,
        ])
      ),
    [data.users.userList]
  );

  const filteredRows = useMemo(() => {
    let result = rows;
    if (widgetSearch) {
      const q = widgetSearch.toLowerCase();
      result = result.filter((r) => r.name.toLowerCase().includes(q));
    }
    const { key, dir } = widgetSort;
    return [...result].sort((a, b) => {
      const av = widgetSortValue(a, key);
      const bv = widgetSortValue(b, key);
      if (typeof av === 'string' && typeof bv === 'string') {
        return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
  }, [rows, widgetSearch, widgetSort]);

  const chartRows = useMemo(
    () =>
      rows.slice(0, 12).map((r) => ({
        name: r.name,
        total: r.total,
        active: r.active,
        users: r.users,
      })),
    [rows]
  );

  const toggleWidgetSort = (key: WidgetSortKey) => {
    setWidgetSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'name' ? 'asc' : 'desc' }
    );
  };

  const buildingLabel = (id: string) =>
    id === 'none'
      ? 'No building'
      : (KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`);

  const hasBuildingRow = buildingColumns.length > 0;

  const widgetHeader = (
    label: string,
    key: WidgetSortKey,
    align = 'text-right',
    extra = ''
  ) => {
    const ariaSort =
      widgetSort.key === key
        ? widgetSort.dir === 'desc'
          ? 'descending'
          : 'ascending'
        : 'none';
    return (
      <th
        key={key}
        scope="col"
        rowSpan={hasBuildingRow && !key.startsWith('b:') ? 2 : undefined}
        aria-sort={ariaSort}
        className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 align-bottom ${align} ${extra}`}
      >
        <button
          {...tourFieldAttr('admin.analytics.widget-sort', 'admin', key)}
          type="button"
          onClick={() => toggleWidgetSort(key)}
          className="hover:text-slate-900 transition-colors uppercase"
        >
          {label}
          {widgetSort.key === key
            ? widgetSort.dir === 'desc'
              ? ' ↓'
              : ' ↑'
            : ' ↕'}
        </button>
      </th>
    );
  };

  const openRow = rows.find((r) => r.type === openWidget);
  const colCount = 6 + buildingColumns.length;

  return (
    <div className="space-y-5">
      <PanelCard title="Top Widgets (Total / Active / Users)">
        <ResponsiveContainer
          width="100%"
          height={Math.max(300, chartRows.length * 38)}
        >
          <BarChart
            data={chartRows}
            layout="vertical"
            margin={{ left: 120, right: 30 }}
          >
            <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: chartTheme.axisText, fontSize: 12 }}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={120}
              tick={{ fill: chartTheme.axisText, fontSize: 11 }}
            />
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ color: chartTheme.axisText }} />
            <Bar
              dataKey="total"
              name="Total"
              fill="#2d3f89"
              barSize={20}
              radius={[0, 8, 8, 0]}
            />
            <Bar
              dataKey="active"
              name="Active (30d)"
              fill="#3b82f6"
              barSize={20}
              radius={[0, 8, 8, 0]}
            />
            <Bar
              dataKey="users"
              name="Users"
              fill="#10b981"
              barSize={20}
              radius={[0, 8, 8, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </PanelCard>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">
            All Widgets
          </h3>
          <input
            {...tourAttr('admin.analytics.widget-search')}
            type="text"
            placeholder="Search widgets..."
            value={widgetSearch}
            onChange={(e) => setWidgetSearch(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white outline-hidden focus:ring-2 focus:ring-blue-500 w-48"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th
                  scope="col"
                  rowSpan={hasBuildingRow ? 2 : undefined}
                  className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 text-right w-12 align-bottom"
                >
                  #
                </th>
                {widgetHeader('Widget Name', 'name', 'text-left')}
                {widgetHeader('Total Open', 'total')}
                {widgetHeader('Daily Users', 'daily')}
                {widgetHeader('Monthly Users', 'monthly')}
                {widgetHeader('Users', 'users')}
                {hasBuildingRow && (
                  <th
                    scope="colgroup"
                    colSpan={buildingColumns.length}
                    className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-500 text-center border-l border-slate-200"
                  >
                    Users by Building
                  </th>
                )}
              </tr>
              {hasBuildingRow && (
                <tr>
                  {buildingColumns.map((id, i) =>
                    widgetHeader(
                      buildingLabel(id),
                      `b:${id}`,
                      'text-right',
                      `pt-1 normal-case tracking-normal max-w-32 whitespace-normal leading-tight ${i === 0 ? 'border-l border-slate-200' : ''}`
                    )
                  )}
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((row, index) => (
                <tr
                  key={row.type}
                  onClick={() => setOpenWidget(row.type)}
                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <td className="px-4 py-3 text-sm text-slate-400 text-right">
                    {index + 1}
                  </td>
                  <td className="px-4 py-3 text-sm font-medium text-slate-900">
                    <button
                      {...tourFieldAttr(
                        'admin.analytics.widget-users-toggle',
                        'admin',
                        row.type
                      )}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenWidget(row.type);
                      }}
                      className="text-left hover:text-blue-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
                    >
                      {row.name}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-700 text-right font-semibold">
                    {formatNumber(row.total)}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-700 text-right whitespace-nowrap">
                    {row.usage ? (
                      <>
                        {formatNumber(row.usage.daily)}
                        <ChangeLabel
                          current={row.usage.daily}
                          prev={row.usage.dailyPrev}
                        />
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-700 text-right whitespace-nowrap">
                    {row.usage ? (
                      <>
                        {formatNumber(row.usage.monthly)}
                        <ChangeLabel
                          current={row.usage.monthly}
                          prev={row.usage.monthlyPrev}
                        />
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-700 text-right">
                    {formatNumber(row.users)}
                  </td>
                  {buildingColumns.map((id, i) => (
                    <td
                      key={id}
                      className={`px-4 py-3 text-sm text-slate-600 text-right ${i === 0 ? 'border-l border-slate-200' : ''}`}
                    >
                      {formatNumber(row.usage?.buildings[id] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td
                    colSpan={colCount}
                    className="px-4 py-8 text-center text-slate-400 text-sm"
                  >
                    No widgets found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {openRow && (
        <WidgetUsersModal
          row={openRow}
          buildingsByEmail={buildingsByEmail}
          onClose={() => setOpenWidget(null)}
        />
      )}
    </div>
  );
};

const AiPanel: React.FC<{ data: AnalyticsData }> = ({ data }) => {
  const featureRows = useMemo(() => {
    // Counters that share a settings row share a label and one line.
    const byLabel = new Map<string, number>();
    for (const [feature, count] of Object.entries(data.api.byFeature ?? {})) {
      const label = AI_FEATURE_LABELS[feature] ?? feature;
      byLabel.set(label, (byLabel.get(label) ?? 0) + count);
    }
    return [...byLabel]
      .map(([feature, count]) => ({ feature, count }))
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [data.api.byFeature]);

  const userRows = useMemo(
    () =>
      data.api.topUsers.slice(0, 10).map((u) => ({
        email: u.email,
        calls: u.count,
      })),
    [data.api.topUsers]
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Total API Calls"
          value={formatNumber(data.api.totalCalls)}
        />
        <KpiCard
          title="Active AI Users"
          value={formatNumber(data.api.activeUsers)}
        />
        <KpiCard
          title="Avg Daily Calls"
          value={formatNumber(data.api.avgDailyCalls)}
        />
        <KpiCard
          title="Avg Per User/Day"
          value={data.api.avgDailyCallsPerUser.toFixed(1)}
        />
      </div>

      <AiModelSpendPanel />

      <PanelCard title="AI Feature Breakdown">
        {featureRows.length === 0 ? (
          <p className="text-sm text-slate-500">
            No feature-level usage data available yet.
          </p>
        ) : (
          <ResponsiveContainer
            width="100%"
            height={Math.max(260, featureRows.length * 36)}
          >
            <BarChart
              data={featureRows}
              layout="vertical"
              margin={{ left: 120, right: 20 }}
            >
              <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <YAxis
                type="category"
                dataKey="feature"
                width={120}
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Bar
                dataKey="count"
                fill="#ad2122"
                radius={[0, 8, 8, 0]}
                barSize={20}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </PanelCard>

      <PanelCard title="Top AI Users">
        {userRows.length === 0 ? (
          <p className="text-sm text-slate-500">No AI users found.</p>
        ) : (
          <ResponsiveContainer
            width="100%"
            height={Math.max(260, userRows.length * 36)}
          >
            <BarChart
              data={userRows}
              layout="vertical"
              margin={{ left: 90, right: 20 }}
            >
              <defs>
                <linearGradient
                  id="aiUsersGradient"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#ad2122" />
                  <stop offset="100%" stopColor="#c13435" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <YAxis
                type="category"
                dataKey="email"
                width={180}
                tick={{ fill: chartTheme.axisText, fontSize: 12 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Bar
                dataKey="calls"
                fill="url(#aiUsersGradient)"
                radius={[0, 8, 8, 0]}
                barSize={20}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </PanelCard>
    </div>
  );
};

type SortKey =
  'name' | 'total' | 'monthly' | 'weekly' | 'daily' | 'monthlyRate';
type SortState = { key: SortKey; dir: 'asc' | 'desc' };

type SortableRow = {
  name: string;
  total: number;
  monthly: number;
  weekly: number;
  daily: number;
  monthlyRate: number;
};

function sortRows<T extends SortableRow>(rows: T[], sort: SortState): T[] {
  const { key, dir } = sort;
  return [...rows].sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (typeof av === 'string' && typeof bv === 'string') {
      return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    }
    return dir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
  });
}

const UsersPanel: React.FC<{ data: AnalyticsData }> = ({ data }) => {
  const KNOWN_BUILDINGS = useKnownBuildings();
  const [domainSort, setDomainSort] = useState<SortState>({
    key: 'total',
    dir: 'desc',
  });
  const [buildingSort, setBuildingSort] = useState<SortState>({
    key: 'total',
    dir: 'desc',
  });

  const domainRows = useMemo(
    () =>
      sortRows(
        Object.entries(data.users.domains).map(([domain, counts]) => ({
          name: domain,
          ...counts,
          monthlyRate:
            counts.total > 0 ? (counts.monthly / counts.total) * 100 : 0,
        })),
        domainSort
      ),
    [data.users.domains, domainSort]
  );

  const buildingRows = useMemo(
    () =>
      sortRows(
        Object.entries(data.users.buildings).map(([id, counts]) => ({
          name:
            id === 'none'
              ? 'No Building Assigned'
              : (KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`),
          ...counts,
          monthlyRate:
            counts.total > 0 ? (counts.monthly / counts.total) * 100 : 0,
        })),
        buildingSort
      ),
    [data.users.buildings, buildingSort, KNOWN_BUILDINGS]
  );

  const buildingChartRows = useMemo(
    () =>
      Object.entries(data.users.buildings)
        .map(([id, counts]) => ({
          name:
            id === 'none'
              ? 'No Building Assigned'
              : (KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`),
          total: counts.total,
        }))
        .sort((a, b) => b.total - a.total),
    [data.users.buildings, KNOWN_BUILDINGS]
  );

  const toggleSort = (
    setter: React.Dispatch<React.SetStateAction<SortState>>,
    key: SortKey
  ) => {
    setter((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: 'desc' }
    );
  };

  return (
    <div className="space-y-5">
      <PanelCard title="Users by Building (Distribution)">
        <ResponsiveContainer
          width="100%"
          height={Math.max(260, buildingChartRows.length * 36)}
        >
          <BarChart
            data={buildingChartRows}
            layout="vertical"
            margin={{ left: 120, right: 20 }}
          >
            <CartesianGrid stroke={chartTheme.grid} horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: chartTheme.axisText, fontSize: 12 }}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={120}
              tick={{ fill: chartTheme.axisText, fontSize: 12 }}
            />
            <Tooltip content={<CustomTooltip />} />
            <Bar
              dataKey="total"
              fill="#2d3f89"
              radius={[0, 8, 8, 0]}
              barSize={20}
            />
          </BarChart>
        </ResponsiveContainer>
      </PanelCard>

      <DataTable
        title="Users by Domain"
        rows={domainRows}
        sort={domainSort}
        onSort={(key) => toggleSort(setDomainSort, key)}
      />
      <DataTable
        title="Users by Building"
        rows={buildingRows}
        sort={buildingSort}
        onSort={(key) => toggleSort(setBuildingSort, key)}
      />
    </div>
  );
};

type KpiSortKey = 'email' | 'building' | 'lastActive';

const KpiUserModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  category: KpiCategory;
  users: KpiUser[];
}> = ({ isOpen, onClose, category, users }) => {
  const KNOWN_BUILDINGS = useKnownBuildings();
  const [emailSearch, setEmailSearch] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('all');
  const [sortKey, setSortKey] = useState<KpiSortKey>('email');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: KpiSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (column: KpiSortKey) => {
    if (sortKey !== column)
      return <ArrowDownUp className="w-3.5 h-3.5 text-slate-400" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-slate-700" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-slate-700" />
    );
  };

  // Filter by KPI category
  const categoryUsers = useMemo(() => {
    switch (category) {
      case 'registered':
        return users.filter((u) => u.hasAccount ?? true);
      case 'monthlyActive':
        return users.filter((u) => u.isMonthlyActive);
      case 'weeklyActive':
        return users.filter((u) => u.isWeeklyActive);
      case 'dailyActive':
        return users.filter((u) => u.isDailyActive);
    }
  }, [users, category]);

  // Collect unique buildings for the dropdown
  const availableBuildings = useMemo(() => {
    const ids = new Set<string>();
    categoryUsers.forEach((u) =>
      u.buildings.length > 0
        ? u.buildings.forEach((b) => ids.add(b))
        : ids.add('none')
    );
    return Array.from(ids).sort();
  }, [categoryUsers]);

  // Apply search + building filter + sort
  const displayUsers = useMemo(() => {
    let list = categoryUsers;

    if (emailSearch) {
      const q = emailSearch.toLowerCase();
      list = list.filter((u) => u.email.toLowerCase().includes(q));
    }

    if (buildingFilter !== 'all') {
      list = list.filter((u) =>
        buildingFilter === 'none'
          ? u.buildings.length === 0
          : u.buildings.some((b) => canonicalBuildingId(b) === buildingFilter)
      );
    }

    const sorted = [...list];
    sorted.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'email':
          cmp = a.email.localeCompare(b.email);
          break;
        case 'building': {
          const aName = a.buildings[0]
            ? (KNOWN_BUILDINGS.lookup(a.buildings[0])?.name ?? a.buildings[0])
            : '';
          const bName = b.buildings[0]
            ? (KNOWN_BUILDINGS.lookup(b.buildings[0])?.name ?? b.buildings[0])
            : '';
          cmp = aName.localeCompare(bName);
          break;
        }
        case 'lastActive':
          cmp = lastActiveOf(a) - lastActiveOf(b);
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [
    categoryUsers,
    emailSearch,
    buildingFilter,
    sortKey,
    sortDir,
    KNOWN_BUILDINGS,
  ]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={KPI_TITLES[category]}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4 pb-4">
        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <SearchField
            value={emailSearch}
            onChange={setEmailSearch}
            placeholder="Search by email…"
            anchor={tourAttr('admin.analytics.user-search')}
            className="flex-1"
          />
          <select
            {...tourAttr('admin.analytics.user-building-filter')}
            value={buildingFilter}
            onChange={(e) => setBuildingFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Buildings</option>
            {availableBuildings.map((id) => (
              <option key={id} value={id}>
                {id === 'none'
                  ? 'No Building Assigned'
                  : (KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`)}
              </option>
            ))}
          </select>
        </div>

        {/* Count */}
        <p className="text-xs text-slate-500">
          Showing {formatNumber(displayUsers.length)} of{' '}
          {formatNumber(categoryUsers.length)} users
        </p>

        {/* Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th
                  {...tourFieldAttr(
                    'admin.analytics.user-sort',
                    'admin',
                    'email'
                  )}
                  className="text-left px-4 py-2.5 font-semibold text-slate-600 cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => handleSort('email')}
                >
                  <span className="inline-flex items-center gap-1">
                    Email {renderSortIcon('email')}
                  </span>
                </th>
                <th
                  {...tourFieldAttr(
                    'admin.analytics.user-sort',
                    'admin',
                    'building'
                  )}
                  className="text-left px-4 py-2.5 font-semibold text-slate-600 cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => handleSort('building')}
                >
                  <span className="inline-flex items-center gap-1">
                    Building {renderSortIcon('building')}
                  </span>
                </th>
                <th
                  {...tourFieldAttr(
                    'admin.analytics.user-sort',
                    'admin',
                    'lastActive'
                  )}
                  className="text-left px-4 py-2.5 font-semibold text-slate-600 cursor-pointer select-none hover:bg-slate-100 transition-colors"
                  onClick={() => handleSort('lastActive')}
                >
                  <span className="inline-flex items-center gap-1">
                    Last Active {renderSortIcon('lastActive')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {displayUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="text-center py-8 text-slate-400 text-sm"
                  >
                    No users match the current filters.
                  </td>
                </tr>
              ) : (
                displayUsers.map((u) => (
                  <tr
                    key={u.email}
                    className="border-b border-slate-100 hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-2.5 text-slate-800 font-medium">
                      {u.email}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {u.buildings.length > 0
                        ? u.buildings
                            .map(
                              (b) =>
                                KNOWN_BUILDINGS.lookup(b)?.name ??
                                `Unknown (${b})`
                            )
                            .join(', ')
                        : '—'}
                    </td>
                    <td
                      className="px-4 py-2.5 text-slate-600"
                      title={
                        lastActiveOf(u) > 0
                          ? new Date(lastActiveOf(u)).toLocaleString()
                          : undefined
                      }
                    >
                      {formatRelativeTime(lastActiveOf(u))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

const DataTable: React.FC<{
  title: string;
  rows: SortableRow[];
  sort: SortState;
  onSort: (key: SortKey) => void;
}> = ({ title, rows, sort, onSort }) => {
  const header = (label: string, key: SortKey, align = 'text-right') => {
    const ariaSort =
      sort.key === key
        ? sort.dir === 'desc'
          ? 'descending'
          : 'ascending'
        : 'none';
    return (
      <th
        scope="col"
        aria-sort={ariaSort}
        className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 ${align}`}
      >
        <button
          {...tourFieldAttr('admin.analytics.table-sort', 'admin', key)}
          type="button"
          onClick={() => onSort(key)}
          className="hover:text-slate-900 transition-colors"
        >
          {label}
          {sort.key === key ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : ' ↕'}
        </button>
      </th>
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200">
        <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">
          {title}
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              {header('Name', 'name', 'text-left')}
              {header('Total', 'total')}
              {header('Monthly', 'monthly')}
              {header('MAU %', 'monthlyRate')}
              {header('Weekly', 'weekly')}
              {header('Daily', 'daily')}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr
                key={row.name}
                className="hover:bg-slate-50 transition-colors"
              >
                <td className="px-4 py-3 text-sm font-medium text-slate-900">
                  {row.name}
                </td>
                <td className="px-4 py-3 text-sm text-slate-700 text-right">
                  {formatNumber(row.total)}
                </td>
                <td className="px-4 py-3 text-sm text-slate-700 text-right">
                  {formatNumber(row.monthly)}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2 w-32 justify-end">
                    <span className="text-sm text-blue-600">
                      {formatRate(row.monthlyRate)}
                    </span>
                    <span className="relative h-1.5 w-12 rounded-full bg-slate-200 overflow-hidden">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full bg-blue-500"
                        style={{ width: `${Math.min(100, row.monthlyRate)}%` }}
                      />
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 text-sm text-slate-700 text-right">
                  {formatNumber(row.weekly)}
                </td>
                <td className="px-4 py-3 text-sm text-slate-700 text-right">
                  {formatNumber(row.daily)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-slate-400 text-sm"
                >
                  No data available.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AnalyticsManager: React.FC = () => {
  const KNOWN_BUILDINGS = useKnownBuildings();
  const { orgId, roleId } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<AnalyticsErrorState | null>(null);
  const [selectedTab, setSelectedTab] = useState<AnalyticsTab>('overview');
  const [selectedDomain, setSelectedDomain] = useState('all');
  const [selectedBuilding, setSelectedBuilding] = useState('all');
  const [kpiModal, setKpiModal] = useState<KpiCategory | null>(null);
  const [studentModal, setStudentModal] = useState<StudentKpiCategory | null>(
    null
  );

  const requestSequenceRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSequenceRef.current += 1;
    };
  }, []);

  const fetchAnalytics = useCallback(async () => {
    if (!orgId) {
      // No active org: clear any stale data from a previous org and surface an
      // explicit message rather than a permanent spinner or a blank page. This
      // also handles the case where `orgId` flips back to null after a prior
      // successful load (e.g., the user is removed from the org).
      //
      // Bump the request sequence before clearing state so any in-flight
      // response from a prior org fails its `requestId === requestSequenceRef`
      // guard and cannot overwrite the cleared state with stale analytics.
      requestSequenceRef.current += 1;
      if (isMountedRef.current) {
        setLoading(false);
        setData(null);
        setError({
          kind: 'fatal',
          message:
            'No organization selected. Analytics require an active organization.',
        });
      }
      return;
    }
    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;

    try {
      setLoading(true);
      setError(null);

      const user = auth.currentUser;
      if (!user) throw new Error('Not authenticated');

      const token = await user.getIdToken();
      const response = await fetch('/api/admin-analytics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orgId }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
        };
        // 503 is the server's signal for "this org has no snapshot yet —
        // wait for the next scheduled refresh." This is a benign state for
        // a freshly-onboarded org; render a calm "scheduled refresh is on
        // its way" notice instead of the red error banner. We accept the
        // status alone because the body parse can fail (intermediary
        // truncation, gzip error) and we'd rather misclassify a malformed
        // 503 as cold-start than as a fatal error — the recompute
        // scheduler will resolve either way and the UI is non-destructive.
        const msg = body.message ?? body.error ?? `HTTP ${response.status}`;
        if (response.status === 503) {
          if (
            isMountedRef.current &&
            requestId === requestSequenceRef.current
          ) {
            setData(null);
            setError({ kind: 'cold-start', message: msg });
          }
          return;
        }
        throw new Error(msg);
      }

      const raw = (await response.json()) as RawAnalyticsData;
      const userList = raw.users?.userList?.map((u) =>
        withWeeklyFlag(
          { ...u, buildings: canonicalizeBuildingIds(u.buildings) },
          raw.meta?.computedAt ?? 0
        )
      );
      // Older snapshots carry no weekly counts; rebuild them from the user list.
      const weeklyFallback =
        raw.users?.weekly === undefined
          ? weeklyCountsFrom(userList ?? [])
          : undefined;
      const normalized: AnalyticsData = {
        users: {
          total: raw.users?.total ?? 0,
          registered: raw.users?.registered ?? raw.users?.total ?? 0,
          registeredIsFallback:
            raw.users?.registeredIsFallback ??
            raw.users?.registered === undefined,
          monthly: raw.users?.monthly ?? 0,
          weekly: raw.users?.weekly ?? weeklyFallback?.total ?? 0,
          daily: raw.users?.daily ?? 0,
          withDashboards: raw.users?.withDashboards ?? 0,
          domains: withWeekly(
            raw.users?.domains ?? {},
            weeklyFallback?.domains
          ),
          buildings: withWeekly(
            foldBuildingsByCanonical(withWeekly(raw.users?.buildings ?? {})),
            weeklyFallback?.buildings
          ),
          domainBuilding: Object.fromEntries(
            Object.entries(
              foldDomainBuildingsByCanonical(
                Object.fromEntries(
                  Object.entries(raw.users?.domainBuilding ?? {}).map(
                    ([domain, inner]) => [domain, withWeekly(inner)]
                  )
                )
              )
            ).map(([domain, inner]) => [
              domain,
              withWeekly(
                inner,
                weeklyFallback?.domainBuilding[domain] ??
                  (weeklyFallback ? {} : undefined)
              ),
            ])
          ),
          userList,
        },
        widgets: {
          totalInstances: raw.widgets?.totalInstances ?? {},
          activeInstances: raw.widgets?.activeInstances ?? {},
          usersByType: raw.widgets?.usersByType,
          usage: raw.widgets?.usage
            ? Object.fromEntries(
                Object.entries(raw.widgets.usage).map(([type, u]) => [
                  type,
                  { ...u, buildings: foldUsageBuildings(u.buildings ?? {}) },
                ])
              )
            : undefined,
        },
        dashboards: raw.dashboards ?? { total: 0, avgWidgetsPerDashboard: 0 },
        api: {
          totalCalls: raw.api?.totalCalls ?? 0,
          activeUsers: raw.api?.activeUsers ?? 0,
          topUsers: raw.api?.topUsers ?? [],
          avgDailyCalls: raw.api?.avgDailyCalls ?? 0,
          avgDailyCallsPerUser: raw.api?.avgDailyCallsPerUser ?? 0,
          byFeature: raw.api?.byFeature ?? {},
        },
        students: raw.students,
        history: raw.history,
        meta: raw.meta,
      };

      if (!isMountedRef.current || requestId !== requestSequenceRef.current) {
        return;
      }
      setData(normalized);
    } catch (err: unknown) {
      logError('AnalyticsManager.fetch', err, { orgId });
      if (!isMountedRef.current || requestId !== requestSequenceRef.current) {
        return;
      }
      setError({
        kind: 'fatal',
        message:
          err instanceof Error
            ? err.message
            : 'An error occurred loading analytics data',
      });
    } finally {
      if (isMountedRef.current && requestId === requestSequenceRef.current) {
        setLoading(false);
      }
    }
  }, [orgId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/org change; loading state follows the request
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const { filteredTotalUsers, filteredMonthly, filteredWeekly, filteredDaily } =
    useMemo(() => {
      if (!data)
        return {
          filteredTotalUsers: 0,
          filteredMonthly: 0,
          filteredWeekly: 0,
          filteredDaily: 0,
        };

      if (selectedDomain === 'all' && selectedBuilding === 'all') {
        return {
          filteredTotalUsers: data.users.total,
          filteredMonthly: data.users.monthly,
          filteredWeekly: data.users.weekly,
          filteredDaily: data.users.daily,
        };
      }

      if (selectedDomain === 'all') {
        const bucket = data.users.buildings[selectedBuilding];
        return {
          filteredTotalUsers: bucket?.total ?? 0,
          filteredMonthly: bucket?.monthly ?? 0,
          filteredWeekly: bucket?.weekly ?? 0,
          filteredDaily: bucket?.daily ?? 0,
        };
      }

      if (selectedBuilding === 'all') {
        const bucket = data.users.domains[selectedDomain];
        return {
          filteredTotalUsers: bucket?.total ?? 0,
          filteredMonthly: bucket?.monthly ?? 0,
          filteredWeekly: bucket?.weekly ?? 0,
          filteredDaily: bucket?.daily ?? 0,
        };
      }

      const bucket =
        data.users.domainBuilding[selectedDomain]?.[selectedBuilding];
      return {
        filteredTotalUsers: bucket?.total ?? 0,
        filteredMonthly: bucket?.monthly ?? 0,
        filteredWeekly: bucket?.weekly ?? 0,
        filteredDaily: bucket?.daily ?? 0,
      };
    }, [data, selectedBuilding, selectedDomain]);

  // Domain/building filters must apply to every KPI, not only the active counts.
  const isFiltered =
    (selectedDomain !== 'all' || selectedBuilding !== 'all') &&
    (data?.users.userList?.length ?? 0) > 0;
  const filteredUserList = useMemo(() => {
    const list = data?.users.userList ?? [];
    if (selectedDomain === 'all' && selectedBuilding === 'all') return list;
    return list.filter((u) => {
      if (selectedDomain !== 'all') {
        const domain = u.email.includes('@')
          ? u.email.split('@')[1]
          : 'unknown';
        if (domain !== selectedDomain) return false;
      }
      if (selectedBuilding !== 'all') {
        if (selectedBuilding === 'none') {
          if (u.buildings.length > 0) return false;
        } else {
          if (
            !u.buildings.some(
              (b) => canonicalBuildingId(b) === selectedBuilding
            )
          )
            return false;
        }
      }
      return true;
    });
  }, [data, selectedDomain, selectedBuilding]);

  const uniqueDomains = useMemo(
    () => (data ? Object.keys(data.users.domains).filter(Boolean).sort() : []),
    [data]
  );

  const buildingOptions = useMemo(() => {
    if (!data) return [];
    // Aggregate raw stored building IDs by their canonical form so legacy
    // long-form IDs (e.g. `orono-high-school`) collapse onto the same
    // dropdown entry as their canonical short form (`high`). The dropdown
    // value is the canonical ID, which is what the filter comparisons above
    // expect after they normalize each user's `buildings` entry.
    const seen = new Set<string>();
    const options: { id: string; name: string }[] = [];
    for (const rawId of Object.keys(data.users.buildings)) {
      if (rawId === 'none') continue;
      const id = canonicalBuildingId(rawId);
      if (seen.has(id)) continue;
      seen.add(id);
      options.push({
        id,
        name: KNOWN_BUILDINGS.lookup(id)?.name ?? `Unknown (${id})`,
      });
    }
    options.sort((a, b) => a.name.localeCompare(b.name));
    return options;
  }, [data, KNOWN_BUILDINGS]);

  const hasNoBuildingUsers = Boolean(data?.users.buildings.none);

  const tabs: { id: AnalyticsTab; label: string; icon: React.ReactNode }[] = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutGrid className="w-4 h-4" />,
    },
    {
      id: 'widgets',
      label: 'Widgets',
      icon: <BarChart2 className="w-4 h-4" />,
    },
    { id: 'ai', label: 'AI Usage', icon: <WandSparkles className="w-4 h-4" /> },
    { id: 'claude', label: 'Claude', icon: <Bot className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <School className="w-4 h-4" /> },
    { id: 'links', label: 'Links', icon: <Link2 className="w-4 h-4" /> },
  ];

  // The tab bar is rendered both inside the data-backed view and in the
  // links-only early return below, so it lives here as a single source of
  // truth. It depends only on `tabs`/`selectedTab`/`setSelectedTab` — never on
  // the analytics snapshot.
  const tabBar = (
    <div
      className="sticky top-0 z-10 bg-slate-100 rounded-xl border border-slate-200 p-1.5"
      role="tablist"
    >
      <div className="flex gap-1">
        {tabs.map((tab) => (
          <button
            {...tourFieldAttr('admin.analytics.tab', 'admin', tab.id)}
            key={tab.id}
            role="tab"
            type="button"
            aria-label={tab.label}
            aria-selected={selectedTab === tab.id}
            id={`tab-${tab.id}`}
            aria-controls={`panel-${tab.id}`}
            tabIndex={selectedTab === tab.id ? 0 : -1}
            onClick={() => setSelectedTab(tab.id)}
            className={`flex-1 flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold border transition-colors ${
              selectedTab === tab.id
                ? 'bg-white border-slate-300 text-slate-900 shadow-xs'
                : 'bg-transparent border-transparent text-slate-500 hover:text-slate-700 hover:bg-white/60'
            }`}
          >
            {tab.icon}
            <span className="sr-only sm:not-sr-only sm:inline">
              {tab.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  // The Links tab reads Firestore independently via `useShortLinks` (inside
  // LinksPanel) and does NOT depend on the analytics HTTP snapshot. Render it
  // regardless of the analytics loading/error/cold-start state below, so it is
  // always reachable. All other tabs remain gated on a loaded snapshot.
  if (selectedTab === 'links') {
    return (
      <div className="space-y-5 pb-12">
        {tabBar}
        <div role="tabpanel" id="panel-links" aria-labelledby="tab-links">
          <LinksPanel />
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        {tabBar}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs animate-pulse"
            >
              <div className="h-3 w-20 bg-slate-200 rounded-sm mb-3" />
              <div className="h-8 w-16 bg-slate-200 rounded-sm" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    if (error.kind === 'cold-start') {
      // Benign state — the daily scheduler hasn't computed a snapshot for
      // this org yet. The server's message already contains the user-facing
      // copy ("ready at 5:00 AM Central daily"); render it in a calm slate
      // surface, not red.
      return (
        <div className="space-y-4">
          {tabBar}
          <div className="bg-slate-50 border border-slate-200 text-slate-700 p-6 rounded-2xl flex items-start gap-3">
            <Info className="w-6 h-6 shrink-0 mt-0.5 text-slate-400" />
            <div>
              <h3 className="font-bold mb-1 text-slate-900">
                Analytics not ready yet
              </h3>
              <p className="text-sm">{error.message}</p>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {tabBar}
        <div className="bg-red-50 border border-red-200 text-red-800 p-6 rounded-2xl flex items-start gap-3">
          <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-bold mb-1">Failed to Load Analytics</h3>
            <p className="text-sm">{error.message}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-5 pb-12">
      {data.meta?.partial && (
        // Amber banner — counts are real but the compute hit one or more
        // chunks where `auth().getUsers()` failed, so engagement totals
        // are under-counted. Admins need to know this before drawing
        // conclusions from the snapshot. The next scheduled refresh will
        // re-run the auth lookups and (hopefully) clear the flag.
        <div
          role="status"
          className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-2xl flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <h3 className="font-semibold mb-0.5">Partial data</h3>
            <p className="text-sm">
              Some user data didn&apos;t load. Counts may be low.
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select
            {...tourAttr('admin.analytics.domain-filter')}
            value={selectedDomain}
            onChange={(e) => setSelectedDomain(e.target.value)}
            aria-label="Filter by domain"
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Domains</option>
            {uniqueDomains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            {...tourAttr('admin.analytics.building-filter')}
            value={selectedBuilding}
            onChange={(e) => setSelectedBuilding(e.target.value)}
            aria-label="Filter by building"
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white outline-hidden focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Buildings</option>
            {hasNoBuildingUsers && (
              <option value="none">No Building Assigned</option>
            )}
            {buildingOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <SnapshotFreshnessBadge meta={data?.meta} />
      </div>

      {tabBar}

      {selectedTab === 'overview' && (
        <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
          <OverviewPanel
            data={data}
            filteredTotalUsers={filteredTotalUsers}
            filteredMonthly={filteredMonthly}
            filteredWeekly={filteredWeekly}
            filteredDaily={filteredDaily}
            registeredUsers={
              isFiltered
                ? filteredUserList.filter((u) => u.hasAccount ?? true).length
                : (data.users.registered ?? data.users.total)
            }
            registeredIsFallback={data.users.registeredIsFallback ?? false}
            users={filteredUserList}
            buildingBuckets={
              selectedDomain === 'all'
                ? data.users.buildings
                : (data.users.domainBuilding[selectedDomain] ?? {})
            }
            onKpiClick={filteredUserList.length > 0 ? setKpiModal : undefined}
            onStudentKpiClick={
              data.students && roleId !== 'building_admin'
                ? setStudentModal
                : undefined
            }
          />
        </div>
      )}
      {selectedTab === 'widgets' && (
        <div role="tabpanel" id="panel-widgets" aria-labelledby="tab-widgets">
          <WidgetsPanel data={data} />
        </div>
      )}
      {selectedTab === 'ai' && (
        <div role="tabpanel" id="panel-ai" aria-labelledby="tab-ai">
          <AiPanel data={data} />
        </div>
      )}
      {selectedTab === 'claude' && (
        <div role="tabpanel" id="panel-claude" aria-labelledby="tab-claude">
          <ClaudeUsagePanel usage={data.claude} />
        </div>
      )}
      {selectedTab === 'users' && (
        <div role="tabpanel" id="panel-users" aria-labelledby="tab-users">
          <UsersPanel data={data} />
        </div>
      )}

      {kpiModal && (
        <KpiUserModal
          isOpen={!!kpiModal}
          onClose={() => setKpiModal(null)}
          category={kpiModal}
          users={filteredUserList}
        />
      )}
      {studentModal && orgId && (
        <ActiveStudentsModal
          orgId={orgId}
          category={studentModal}
          onClose={() => setStudentModal(null)}
        />
      )}
    </div>
  );
};
