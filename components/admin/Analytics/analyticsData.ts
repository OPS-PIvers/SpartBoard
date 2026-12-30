import {
  canonicalBuildingId,
  canonicalizeBuildingIds,
} from '@/config/buildings';
import { type AnalyticsHistory, lastActiveOf } from './overviewMetrics';
import { foldUsageBuildings, type WidgetUsage } from './widgetUsage';

export const ALL_BUILDINGS = '_all';

export interface WidgetTrend {
  dates: string[];
  monthly: Record<string, (number | null)[]>;
}

export interface BuildingTrend {
  weeks: string[];
  active: Record<string, number[]>;
}

export interface AiLimitRow {
  limit: number;
  teachers: number;
  times: number;
}

export interface ReturnRate {
  teachers: number;
  returned: number;
}

export interface OnboardingSummary {
  newTeachers: number;
  finishedFirstWeek: number;
  finishedEver: number;
  finishers: ReturnRate;
  others: ReturnRate;
}

export interface AssignmentCounts {
  created: number;
  started: number;
  submitted: number;
}

export type BuildingTypeCounts = Record<
  string,
  Record<string, AssignmentCounts>
>;

export interface AssignmentTotals {
  since: string;
  weeks: { week: string; buildings: BuildingTypeCounts }[];
  recentDays: number;
  recent: BuildingTypeCounts;
  previous: BuildingTypeCounts | null;
  assigningTeachers: Record<string, number>;
  scoreLag: Record<string, { medianHours: number; assignments: number }>;
}

export interface EngagementCounts {
  total: number;
  monthly: number;
  weekly: number;
  daily: number;
}

type RawEngagementCounts = Omit<EngagementCounts, 'weekly'> & {
  weekly?: number;
};

export interface KpiUser {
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
  grades?: string[];
  subjects?: string[];
}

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
    trend?: WidgetTrend;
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
    recentByFeature?: Record<string, number>;
    limitsReached?: Record<string, AiLimitRow>;
  };
  students?: StudentCounts;
  history?: AnalyticsHistory;
  claude?: ClaudeUsage;
  assignments?: AssignmentTotals;
  onboarding?: OnboardingSummary;
  buildingTrend?: BuildingTrend;
  meta?: {
    computedAt: number;
    nextRecomputeAt: number;
    computeDurationMs: number;
    partial?: boolean;
  };
}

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

function foldDomainBuildingsByCanonical(
  buckets: Record<string, Record<string, EngagementCounts>>
): Record<string, Record<string, EngagementCounts>> {
  const out: Record<string, Record<string, EngagementCounts>> = {};
  for (const [domain, inner] of Object.entries(buckets)) {
    out[domain] = foldBuildingsByCanonical(inner);
  }
  return out;
}
type RawKpiUser = Omit<KpiUser, 'isWeeklyActive'> & {
  isWeeklyActive?: boolean;
};

export type RawAnalyticsData = Omit<Partial<AnalyticsData>, 'users'> & {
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
const canonicalOrSpecial = (id: string): string =>
  id === 'none' || id === ALL_BUILDINGS ? id : canonicalBuildingId(id);

function foldKeys<T>(
  record: Record<string, T>,
  add: (a: T, b: T) => T
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [raw, value] of Object.entries(record)) {
    const id = canonicalOrSpecial(raw);
    out[id] = id in out ? add(out[id], value) : value;
  }
  return out;
}

const addCounts = (
  a: AssignmentCounts,
  b: AssignmentCounts
): AssignmentCounts => ({
  created: a.created + b.created,
  started: a.started + b.started,
  submitted: a.submitted + b.submitted,
});

const foldTypeCounts = (counts: BuildingTypeCounts): BuildingTypeCounts =>
  foldKeys(counts, (a, b) => {
    const out = { ...a };
    for (const [type, c] of Object.entries(b))
      out[type] = type in out ? addCounts(out[type], c) : c;
    return out;
  });

const foldAssignments = (a: AssignmentTotals): AssignmentTotals => ({
  ...a,
  weeks: a.weeks.map((w) => ({ ...w, buildings: foldTypeCounts(w.buildings) })),
  recent: foldTypeCounts(a.recent),
  previous: a.previous ? foldTypeCounts(a.previous) : null,
  assigningTeachers: foldKeys(a.assigningTeachers, (x, y) => x + y),
});

const foldTrend = (t: BuildingTrend): BuildingTrend => ({
  ...t,
  active: foldKeys(t.active, (x, y) => x.map((n, i) => n + (y[i] ?? 0))),
});

export function normalizeAnalyticsResponse(
  raw: RawAnalyticsData
): AnalyticsData {
  const userList = raw.users?.userList?.map((u) =>
    withWeeklyFlag(
      { ...u, buildings: canonicalizeBuildingIds(u.buildings) },
      raw.meta?.computedAt ?? 0
    )
  );
  const weeklyFallback =
    raw.users?.weekly === undefined
      ? weeklyCountsFrom(userList ?? [])
      : undefined;
  return {
    users: {
      total: raw.users?.total ?? 0,
      registered: raw.users?.registered ?? raw.users?.total ?? 0,
      registeredIsFallback:
        raw.users?.registeredIsFallback ?? raw.users?.registered === undefined,
      monthly: raw.users?.monthly ?? 0,
      weekly: raw.users?.weekly ?? weeklyFallback?.total ?? 0,
      daily: raw.users?.daily ?? 0,
      withDashboards: raw.users?.withDashboards ?? 0,
      domains: withWeekly(raw.users?.domains ?? {}, weeklyFallback?.domains),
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
      trend: raw.widgets?.trend,
    },
    dashboards: raw.dashboards ?? { total: 0, avgWidgetsPerDashboard: 0 },
    api: {
      totalCalls: raw.api?.totalCalls ?? 0,
      activeUsers: raw.api?.activeUsers ?? 0,
      topUsers: raw.api?.topUsers ?? [],
      avgDailyCalls: raw.api?.avgDailyCalls ?? 0,
      avgDailyCallsPerUser: raw.api?.avgDailyCallsPerUser ?? 0,
      byFeature: raw.api?.byFeature ?? {},
      recentByFeature: raw.api?.recentByFeature,
      limitsReached: raw.api?.limitsReached,
    },
    students: raw.students,
    history: raw.history,
    claude: raw.claude,
    assignments: raw.assignments ? foldAssignments(raw.assignments) : undefined,
    onboarding: raw.onboarding,
    buildingTrend: raw.buildingTrend ? foldTrend(raw.buildingTrend) : undefined,
    meta: raw.meta,
  };
}
