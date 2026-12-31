import type { AnalyticsData, KpiUser } from './analyticsData';
import type {
  AppErrorRow,
  HelpSearchRow,
} from '@/functions/src/shared/appSignalSummary';
import { lastActiveOf } from './overviewMetrics';
import { percentChange, type WidgetUsage } from './widgetUsage';

const DAY_MS = 24 * 60 * 60 * 1000;
export const FALLING_PERCENT = -20;
export const GROWING_PERCENT = 20;
const MIN_USERS_FOR_CHANGE = 10;
const WIDE_ERROR_PEOPLE = 3;

export type InsightTarget =
  | { kind: 'people'; title: string; users: KpiUser[] }
  | {
      kind: 'section';
      section: 'widgets' | 'ai' | 'problems' | 'buildings';
    };

export interface Insight {
  id: string;
  value: number;
  text: string;
  action: string;
  target: InsightTarget;
}

export type WidgetDirection = 'growing' | 'falling' | 'steady';

export function widgetDirection(usage?: WidgetUsage): WidgetDirection {
  if (!usage || (usage.monthlyPrev ?? 0) < MIN_USERS_FOR_CHANGE)
    return 'steady';
  const pct = percentChange(usage.monthly, usage.monthlyPrev);
  if (pct === null) return 'steady';
  if (pct <= FALLING_PERCENT) return 'falling';
  return pct >= GROWING_PERCENT ? 'growing' : 'steady';
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function buildInsights(input: {
  data: AnalyticsData;
  users: KpiUser[];
  errors: readonly AppErrorRow[];
  searches: readonly HelpSearchRow[];
}): Insight[] {
  const { data, users, errors, searches } = input;
  const asOf = data.meta?.computedAt ?? 0;
  const out: Insight[] = [];
  const add = (insight: Insight) => {
    if (insight.value > 0) out.push(insight);
  };
  const never = users.filter((u) => lastActiveOf(u) <= 0);
  const quiet = users.filter((u) => {
    const last = lastActiveOf(u);
    return last > 0 && asOf - last > 30 * DAY_MS;
  });
  add({
    id: 'quiet',
    value: quiet.length,
    text: count(
      quiet.length,
      'staff member has not used Spartboard in over 30 days',
      'staff have not used Spartboard in over 30 days'
    ),
    action: 'See names',
    target: { kind: 'people', title: 'Not active in 30 days', users: quiet },
  });
  add({
    id: 'never',
    value: never.length,
    text: count(
      never.length,
      'staff member has never signed in',
      'staff have never signed in'
    ),
    action: 'See names',
    target: { kind: 'people', title: 'Never signed in', users: never },
  });
  const falling = Object.values(data.widgets.usage ?? {}).filter(
    (u) => widgetDirection(u) === 'falling'
  ).length;
  add({
    id: 'falling-widgets',
    value: falling,
    text: count(
      falling,
      'widget lost at least 20% of its monthly users',
      'widgets lost at least 20% of their monthly users'
    ),
    action: 'See widgets',
    target: { kind: 'section', section: 'widgets' },
  });
  const wide = errors.filter((e) => e.people >= WIDE_ERROR_PEOPLE).length;
  add({
    id: 'errors',
    value: wide,
    text: count(
      wide,
      'error affected 3 or more people in the last 30 days',
      'errors affected 3 or more people in the last 30 days'
    ),
    action: 'See errors',
    target: { kind: 'section', section: 'problems' },
  });
  const limited = Math.max(
    0,
    ...Object.values(data.api.limitsReached ?? {}).map((l) => l.teachers)
  );
  add({
    id: 'ai-limits',
    value: limited,
    text: count(
      limited,
      'staff member reached the same daily AI limit in the last 30 days',
      'staff reached the same daily AI limit in the last 30 days'
    ),
    action: 'See limits',
    target: { kind: 'section', section: 'ai' },
  });
  add({
    id: 'help-searches',
    value: searches.length,
    text: count(
      searches.length,
      'Help Center search found nothing in the last 30 days. Only searches made by two or more people are listed.',
      'Help Center searches found nothing in the last 30 days. Only searches made by two or more people are listed.'
    ),
    action: 'See searches',
    target: { kind: 'section', section: 'problems' },
  });
  return out;
}

export interface WidgetGap {
  type: string;
  here: number;
  peers: number;
}

const GAP_MIN_PEERS = 0.15;
const GAP_POINTS = 0.1;

export function widgetGaps(input: {
  usage: Record<string, WidgetUsage>;
  members: Record<string, number>;
  building: string;
  peers: readonly string[];
  limit?: number;
}): WidgetGap[] {
  const { usage, members, building, peers, limit = 3 } = input;
  const total = members[building] ?? 0;
  const peerTotal = peers.reduce((n, id) => n + (members[id] ?? 0), 0);
  if (total === 0 || peerTotal === 0) return [];
  return Object.entries(usage)
    .map(([type, u]) => ({
      type,
      here: (u.buildings[building] ?? 0) / total,
      peers: peers.reduce((n, id) => n + (u.buildings[id] ?? 0), 0) / peerTotal,
    }))
    .filter(
      (g) =>
        g.peers >= GAP_MIN_PEERS &&
        g.here <= g.peers / 2 &&
        g.peers - g.here >= GAP_POINTS
    )
    .sort((a, b) => b.peers - b.here - (a.peers - a.here))
    .slice(0, limit);
}
