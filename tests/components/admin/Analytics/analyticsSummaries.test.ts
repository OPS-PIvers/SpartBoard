import { describe, expect, it } from 'vitest';
import { summarizeAppSignals } from '@/functions/src/shared/appSignalSummary';
import {
  assignmentRows,
  formatHours,
} from '@/components/admin/Analytics/assignmentRows';
import {
  normalizeAnalyticsResponse,
  type KpiUser,
} from '@/components/admin/Analytics/analyticsData';
import { peerBuildings } from '@/components/admin/Analytics/buildingPeers';
import {
  buildInsights,
  widgetDirection,
  widgetGaps,
} from '@/components/admin/Analytics/insights';
import type { WidgetUsage } from '@/components/admin/Analytics/widgetUsage';
import { BUILDINGS } from '@/config/buildings';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-30T12:00:00Z');

const usage = (
  monthly: number,
  monthlyPrev: number | null,
  buildings: Record<string, number> = {}
): WidgetUsage => ({
  daily: 0,
  monthly,
  dailyPrev: null,
  monthlyPrev,
  buildings,
  users: [],
});

const user = (email: string, daysAgo: number | null): KpiUser => {
  const at = daysAgo === null ? 0 : NOW - daysAgo * DAY;
  return {
    email,
    buildings: ['high'],
    lastSignInMs: at,
    lastEditMs: at,
    hasDashboard: true,
    isMonthlyActive: false,
    isWeeklyActive: false,
    isDailyActive: false,
  };
};

describe('widgetDirection', () => {
  it('needs 10 users a month ago before it calls a change', () => {
    expect(widgetDirection(usage(2, 9))).toBe('steady');
    expect(widgetDirection(usage(8, 10))).toBe('falling');
    expect(widgetDirection(usage(12, 10))).toBe('growing');
    expect(widgetDirection(usage(9, 10))).toBe('steady');
    expect(widgetDirection(usage(50, null))).toBe('steady');
  });
});

describe('buildInsights', () => {
  it('splits quiet staff from staff who never signed in and drops empty rows', () => {
    const data = normalizeAnalyticsResponse({
      widgets: {
        totalInstances: {},
        activeInstances: {},
        usage: { clock: usage(5, 20) },
      },
      meta: { computedAt: NOW, nextRecomputeAt: 0, computeDurationMs: 0 },
    });
    const rows = buildInsights({
      data,
      users: [user('a@x', 31), user('b@x', 3), user('c@x', null)],
      errors: [],
      searches: [],
    });
    expect(rows.map((r) => [r.id, r.value])).toEqual([
      ['quiet', 1],
      ['never', 1],
      ['falling-widgets', 1],
    ]);
    expect(rows[0].target).toMatchObject({
      kind: 'people',
      users: [{ email: 'a@x' }],
    });
  });
});

describe('widgetGaps', () => {
  it('compares a building only with buildings that teach similar grades', () => {
    expect(peerBuildings('high', BUILDINGS)).toEqual(['middle']);
    expect(peerBuildings('schumann', BUILDINGS)).toContain('intermediate');
    expect(peerBuildings('schumann', BUILDINGS)).not.toContain('middle');
  });

  it('lists widgets used at half the rate of similar buildings or less', () => {
    const gaps = widgetGaps({
      usage: {
        random: usage(0, null, { high: 10, middle: 50 }),
        clock: usage(0, null, { high: 45, middle: 50 }),
        poll: usage(0, null, { high: 0, middle: 5 }),
      },
      members: { high: 100, middle: 100 },
      building: 'high',
      peers: ['middle'],
    });
    expect(gaps).toEqual([{ type: 'random', here: 0.1, peers: 0.5 }]);
  });
});

describe('summarizeAppSignals', () => {
  it('counts a person once across days and shards, and skips old days', () => {
    const error = {
      kind: 'error',
      audience: 'student',
      scope: 'quiz.save',
      code: 'unavailable',
      page: '/quiz',
    };
    const { errors, searches } = summarizeAppSignals(
      [
        { ...error, day: '2026-12-20', count: 2, people: { a: true } },
        {
          ...error,
          day: '2026-12-21',
          count: 3,
          people: { a: true, b: true },
        },
        { ...error, day: '2026-11-01', count: 9, people: { c: true } },
        {
          kind: 'help-search',
          day: '2026-12-21',
          query: 'late work',
          count: 1,
          people: { a: true },
        },
      ],
      '2026-12-01'
    );
    expect(errors).toMatchObject([
      {
        times: 5,
        people: 2,
        firstDay: '2026-12-20',
        lastDay: '2026-12-21',
        timesByDay: { '2026-12-20': 2, '2026-12-21': 3 },
      },
    ]);
    expect(searches).toMatchObject([{ query: 'late work', people: 1 }]);
  });
});

describe('assignmentRows', () => {
  it('lists every type a building used and leaves the change blank with no earlier month', () => {
    const counts = { created: 4, started: 9, submitted: 8 };
    const rows = assignmentRows(
      {
        since: '2026-12-01',
        weeks: [
          { week: '2026-12-06', buildings: { high: { writing: counts } } },
          { week: '2026-12-13', buildings: { high: { quiz: counts } } },
        ],
        recentDays: 28,
        recent: { high: { quiz: counts } },
        previous: null,
        assigningTeachers: {},
        scoreLag: {},
      },
      'high'
    );
    expect(rows).toEqual([
      { type: 'quiz', counts, prevCreated: null, weekly: [0, 4] },
      {
        type: 'writing',
        counts: { created: 0, started: 0, submitted: 0 },
        prevCreated: null,
        weekly: [4, 0],
      },
    ]);
  });

  it('writes hours in plain words', () => {
    expect(formatHours(undefined)).toBe('—');
    expect(formatHours(0.4)).toBe('Under 1 hour');
    expect(formatHours(1)).toBe('1 hour');
    expect(formatHours(72)).toBe('3 days');
  });
});
