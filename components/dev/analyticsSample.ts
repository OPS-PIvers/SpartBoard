import type {
  AssignmentCounts,
  BuildingTypeCounts,
  EngagementCounts,
  RawAnalyticsData,
} from '@/components/admin/Analytics/analyticsData';
import type { PreviewUsageCounts } from '@/components/admin/access/usePreviewUsage';
import type { Retention } from '@/components/admin/Analytics/overviewMetrics';
import { TOOLS } from '@/config/tools';

const DAY = 86_400_000;
const BUILDINGS = ['schumann', 'intermediate', 'middle', 'high'];
const SIZES = [52, 58, 66, 74];
const FIRST = 'abcdefghjklmnprstw';
const LAST = [
  'anderson',
  'berg',
  'carlson',
  'dahl',
  'erickson',
  'fischer',
  'gustafson',
  'hansen',
  'iverson',
  'jensen',
  'kowalski',
  'larson',
  'moua',
  'nguyen',
];
const GRADES = [
  ['K', '1', '2'],
  ['3', '4', '5'],
  ['6', '7', '8'],
  ['9', '10', '11', '12'],
];
const SUBJECTS = ['ela', 'math', 'science', 'social-studies', 'art', 'music'];

const random = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 16_807) % 2_147_483_647;
    return s / 2_147_483_647;
  };
};

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const schoolLevel = (ms: number): number => {
  const month = new Date(ms).getUTCMonth();
  if (month === 5) return 0.35;
  if (month === 6) return 0.12;
  if (month === 7) return 0.45;
  return 1;
};

const buildUsers = (now: number) => {
  const rnd = random(11);
  return BUILDINGS.flatMap((building, b) =>
    Array.from({ length: SIZES[b] }, (_, i) => {
      const n = SIZES.slice(0, b).reduce((x, y) => x + y, 0) + i;
      const roll = rnd();
      const age =
        roll < 0.42
          ? rnd() * 0.9
          : roll < 0.66
            ? 1 + rnd() * 6
            : roll < 0.8
              ? 7 + rnd() * 22
              : roll < 0.93
                ? 31 + rnd() * 140
                : -1;
      const last = age < 0 ? 0 : now - age * DAY;
      return {
        email: `${FIRST[n % FIRST.length]}${LAST[n % LAST.length]}${n > 200 ? 2 : ''}@example.org`,
        buildings: n % 41 === 40 ? [] : [building],
        lastSignInMs: last,
        lastEditMs: last,
        lastActiveMs: last,
        hasAccount: age >= 0,
        hasDashboard: age >= 0,
        isMonthlyActive: age >= 0 && age <= 30,
        isWeeklyActive: age >= 0 && age <= 7,
        isDailyActive: age >= 0 && age <= 1,
        grades: [GRADES[b][i % GRADES[b].length]],
        subjects: b < 2 ? [] : [SUBJECTS[i % SUBJECTS.length]],
      };
    })
  );
};

const buildDays = (now: number, scale: number, start: number) => {
  const rnd = random(Math.round(scale));
  return Array.from({ length: start }, (_, i) => {
    const ms = now - (start - 1 - i) * DAY;
    const weekend = [0, 6].includes(new Date(ms).getUTCDay());
    const size = scale * schoolLevel(ms) * (0.55 + (0.45 * i) / start);
    return {
      date: iso(ms),
      dau: Math.round(size * (weekend ? 0.1 : 0.5 + rnd() * 0.08)),
      wau: Math.round(size * 0.78),
      mau: Math.round(size * (0.96 + rnd() * 0.04)),
      estimated: false,
    };
  });
};

const WIDGETS: [string, number, number, number][] = [
  ['time-tool', 148, 131, 1],
  ['text', 121, 118, 0.9],
  ['clock', 104, 112, 1.1],
  ['schedule', 92, 71, 1.2],
  ['quiz', 88, 63, 0.7],
  ['embed', 84, 80, 0.9],
  ['checklist', 61, 66, 1],
  ['random', 58, 83, 1],
  ['lunchCount', 55, 53, 1.2],
  ['traffic', 37, 52, 1.3],
  ['poll', 34, 29, 0.8],
  ['webcam', 28, 21, 0.9],
  ['activity-wall', 24, 13, 0.8],
  ['weather', 23, 31, 1.2],
  ['scoreboard', 18, 17, 0.9],
  ['drawing', 15, 14, 1],
];
const SPREAD: Record<string, number[]> = {
  quiz: [0.03, 0.12, 0.6, 0.62],
  random: [0.08, 0.42, 0.38, 0.18],
  lunchCount: [0.62, 0.6, 0, 0],
  schedule: [0.7, 0.2, 0.35, 0.3],
  'time-tool': [0.8, 0.75, 0.6, 0.31],
  traffic: [0.48, 0.2, 0.05, 0.02],
};

const TYPES: [string, number, number][] = [
  ['quiz', 34, 21],
  ['miniApp', 13, 17],
  ['video-activity', 9, 19],
  ['flashcards', 8, 18],
  ['guided-learning', 5, 20],
  ['writing', 4, 22],
  ['activity-wall', 4, 16],
  ['projects', 1, 0],
];
const BUILDING_SHARE = [0.05, 0.2, 0.4, 0.35];

const assignmentWeek = (
  level: number,
  rnd: () => number
): BuildingTypeCounts => {
  const out: BuildingTypeCounts = { _all: {} };
  BUILDINGS.forEach((b, i) => {
    out[b] = {};
    for (const [type, weekly, perAssignment] of TYPES) {
      const created = Math.round(
        weekly * level * BUILDING_SHARE[i] * (0.8 + rnd() * 0.5)
      );
      const started = Math.round(created * perAssignment * 1.1);
      const submitted = Math.round(created * perAssignment);
      out[b][type] = { created, started, submitted };
      const all = (out._all[type] ??= { created: 0, started: 0, submitted: 0 });
      all.created += created;
      all.started += started;
      all.submitted += submitted;
    }
  });
  return out;
};

const addWeeks = (weeks: BuildingTypeCounts[]): BuildingTypeCounts => {
  const out: BuildingTypeCounts = {};
  for (const week of weeks)
    for (const [building, types] of Object.entries(week))
      for (const [type, c] of Object.entries(types)) {
        const row: AssignmentCounts = ((out[building] ??= {})[type] ??= {
          created: 0,
          started: 0,
          submitted: 0,
        });
        row.created += c.created;
        row.started += c.started;
        row.submitted += c.submitted;
      }
  return out;
};

const tally = (
  users: ReturnType<typeof buildUsers>,
  keysOf: (u: ReturnType<typeof buildUsers>[number]) => string[]
) => {
  const out: Record<string, EngagementCounts> = {};
  for (const u of users)
    for (const key of keysOf(u)) {
      const row = (out[key] ??= { total: 0, monthly: 0, weekly: 0, daily: 0 });
      row.total += 1;
      row.monthly += Number(u.isMonthlyActive);
      row.weekly += Number(u.isWeeklyActive);
      row.daily += Number(u.isDailyActive);
    }
  return out;
};

const sampleRetention = (months: string[]): Retention => {
  const rnd = random(17);
  const cells = (n: number, users: number) =>
    Array.from({ length: n }, (_, i) => {
      const pct = Math.round(100 - i * (3 + rnd() * 2));
      return {
        pct,
        active: Math.round((users * pct) / 100),
        n: users,
        partial: i === n - 1,
      };
    });
  const year = Number(months.at(-1)?.slice(0, 4));
  return {
    currentMonth: months.at(-1) ?? '',
    byMonth: months.slice(4).map((key, i) => ({
      key,
      users: 6 + ((i * 7) % 19),
      cells: cells(Math.max(1, 10 - i), 6 + ((i * 7) % 19)),
      fallReturn: null,
    })),
    bySeason: [
      ['fall', year - 1, 88, 10],
      ['spring', year, 27, 7],
      ['fall', year, 79, 4],
    ].map(([season, y, users, n]) => ({
      key: `${y}-${season}`,
      users: Number(users),
      cells: cells(Number(n), Number(users)),
      fallReturn: null,
    })),
    fallReturn: { year, spring: 104, returned: 91, partial: false },
  };
};

export function sampleAnalytics(): RawAnalyticsData {
  const now = Date.now();
  const rnd = random(29);
  const userList = buildUsers(now);
  const places = (u: (typeof userList)[number]) =>
    u.buildings.length > 0 ? u.buildings : ['none'];
  const buildings = tally(userList, places);
  const totals = tally(userList, () => ['all']).all;
  const weekStarts = Array.from({ length: 26 }, (_, i) =>
    iso(now - (25 - i) * 7 * DAY)
  );
  const assignmentWeeks = Array.from({ length: 16 }, (_, i) =>
    assignmentWeek(0.5 + i * 0.045, rnd)
  );
  const months = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now);
    d.setUTCDate(15);
    d.setUTCMonth(d.getUTCMonth() - (13 - i));
    return d.toISOString().slice(0, 7);
  });
  const known = new Set<string>(TOOLS.map((t) => t.type));
  const widgets = WIDGETS.filter(([type]) => known.has(type));
  return {
    users: {
      total: userList.length,
      registered: userList.filter((u) => u.hasAccount).length,
      monthly: totals.monthly,
      weekly: totals.weekly,
      daily: totals.daily,
      withDashboards: userList.filter((u) => u.hasDashboard).length,
      domains: tally(userList, () => ['example.org']),
      buildings,
      domainBuilding: { 'example.org': buildings },
      userList,
    },
    widgets: {
      totalInstances: Object.fromEntries(
        widgets.map(([t, m]) => [t, Math.round(m * 2.4)])
      ),
      activeInstances: Object.fromEntries(
        widgets.map(([t, m]) => [t, Math.round(m * 1.7)])
      ),
      usersByType: Object.fromEntries(
        widgets.map(([t, m]) => [
          t,
          { count: Math.round(m * 1.25), emails: [] },
        ])
      ),
      usage: Object.fromEntries(
        widgets.map(([type, monthly, prev, lean]) => [
          type,
          {
            monthly,
            monthlyPrev: prev,
            daily: Math.round(monthly * 0.38),
            dailyPrev: Math.round(prev * 0.36),
            buildings: Object.fromEntries(
              BUILDINGS.map((b, i) => [
                b,
                Math.round(
                  SIZES[i] *
                    (SPREAD[type]?.[i] ??
                      (monthly / 250) * (i < 2 ? lean : 2 - lean))
                ),
              ])
            ),
            users: userList
              .slice(0, Math.round(monthly * 1.1))
              .map((u) => ({ email: u.email, lastUsedMs: u.lastActiveMs })),
          },
        ])
      ),
      trend: {
        dates: weekStarts,
        monthly: Object.fromEntries(
          widgets.map(([type, monthly, prev]) => [
            type,
            weekStarts.map((_, i) => {
              const base =
                i < 21
                  ? prev * (0.55 + (0.45 * i) / 21)
                  : prev + ((monthly - prev) * (i - 21)) / 4;
              return Math.round(base * (0.95 + rnd() * 0.1));
            }),
          ])
        ),
      },
    },
    dashboards: { total: 812, avgWidgetsPerDashboard: 6.2 },
    api: {
      totalCalls: 18_442,
      activeUsers: 143,
      topUsers: userList.slice(60, 70).map((u, i) => ({
        uid: `sample-${i}`,
        email: u.email,
        count: 940 - i * 74,
      })),
      avgDailyCalls: 96,
      avgDailyCallsPerUser: 3.4,
      byFeature: {
        quiz: 6120,
        'mini-app-ai': 3480,
        ocr: 2210,
        'flashcards-ai': 1890,
        'video-activity-ai': 1640,
        'guided-learning-ai': 1205,
        translation: 980,
        'dashboard-layout': 517,
      },
      recentByFeature: {
        quiz: 1180,
        translation: 640,
        'mini-app-ai': 410,
        'flashcards-ai': 388,
        ocr: 205,
        'video-activity-ai': 190,
        'guided-learning-ai': 122,
      },
      limitsReached: {
        translation: { limit: 40, teachers: 9, times: 31 },
        'video-activity-audio-transcription': {
          limit: 5,
          teachers: 4,
          times: 7,
        },
        quiz: { limit: 20, teachers: 2, times: 3 },
      },
    },
    students: { total: 2480, monthly: 1906, weekly: 1522, daily: 804 },
    history: {
      days: buildDays(now, 196, 420),
      studentDays: buildDays(now, 1900, 260),
      newUsersByMonth: months.map((month, i) => ({
        month,
        count: [31, 9, 12, 7, 5, 4, 6, 3, 2, 1, 38, 24, 11, 6][i],
      })),
      cohorts: [],
      retention: sampleRetention(months),
    },
    claude: {
      windowDays: 30,
      connected: 17,
      makers: 11,
      changes: 126,
      byItemType: { quiz: 54, mini_app: 31, board: 22, flashcard_set: 19 },
      byAction: { create: 78, update: 45, restore: 3 },
      days: Array.from({ length: 30 }, (_, i) => ({
        date: iso(now - (29 - i) * DAY),
        changes: Math.round(rnd() * 9),
        users: Math.round(rnd() * 4),
      })),
      users: userList.slice(120, 128).map((u, i) => ({
        email: u.email,
        changes: 34 - i * 4,
        creates: 20 - i * 2,
        lastAt: now - i * DAY,
        connected: i !== 5,
      })),
    },
    assignments: {
      since: iso(now - 16 * 7 * DAY),
      weeks: assignmentWeeks.map((b, i) => ({
        week: weekStarts[10 + i],
        buildings: b,
      })),
      recentDays: 28,
      recent: addWeeks(assignmentWeeks.slice(12)),
      previous: addWeeks(assignmentWeeks.slice(8, 12)),
      assigningTeachers: {
        _all: 97,
        schumann: 6,
        intermediate: 21,
        middle: 38,
        high: 32,
      },
      scoreLag: {
        quiz: { medianHours: 21, assignments: 118 },
        writing: { medianHours: 122, assignments: 14 },
        'video-activity': { medianHours: 5, assignments: 30 },
      },
    },
    onboarding: {
      newTeachers: 73,
      finishedFirstWeek: 41,
      finishedEver: 49,
      finishers: { teachers: 38, returned: 33 },
      others: { teachers: 26, returned: 12 },
    },
    buildingTrend: {
      weeks: weekStarts,
      active: Object.fromEntries(
        BUILDINGS.map((b, i) => [
          b,
          weekStarts.map((_, w) =>
            Math.round(
              SIZES[i] *
                ([0.5, 0.42, 0.55, 0.66][i] +
                  (w / 26) * [0.22, 0.1, 0.2, -0.16][i] +
                  rnd() * 0.05)
            )
          ),
        ])
      ),
    },
    meta: {
      computedAt: now - 2 * 3_600_000,
      nextRecomputeAt: now + 22 * 3_600_000,
      computeDurationMs: 21_000,
    },
  };
}

const people = (n: number, from = 0) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${from + i}`, 1]));

export function sampleSignalDocs(): Record<string, unknown>[] {
  const today = Date.now() - DAY;
  const errors: [string, string, string, string, number, number, number][] = [
    ['teacher', 'quiz.saveToDrive', 'unavailable', '/', 24, 14, 1],
    ['student', 'quizSession.submit', 'permission-denied', '/quiz', 17, 11, 2],
    ['teacher', 'widget-stopped-working', 'embed', '/', 9, 6, 4],
    ['student', 'Uncaught.network', '', '/activity', 8, 7, 3],
    ['teacher', 'ai.generate', 'resource-exhausted', '/library', 4, 2, 9],
  ];
  const searches: [string, number, number, number][] = [
    ['print seating chart', 9, 7, 1],
    ['late work', 7, 6, 2],
    ['copy board to another teacher', 5, 5, 5],
    ['calculator', 4, 3, 3],
    ['google classroom', 3, 3, 12],
  ];
  return [
    ...errors.map(([audience, scope, code, page, count, n, ago]) => ({
      kind: 'error',
      day: iso(today - ago * DAY),
      audience,
      scope,
      code,
      page,
      count,
      people: people(n),
    })),
    ...searches.map(([query, count, n, ago]) => ({
      kind: 'help-search',
      day: iso(today - ago * DAY),
      query,
      count,
      people: people(n),
    })),
  ];
}

export const samplePreviewUsage = (): Partial<
  Record<string, PreviewUsageCounts>
> => ({
  'quiz-live-view': { reach: 118, used: 71 },
  gradebook: { reach: 60, used: 38 },
  'quiz-read-aloud': { reach: 118, used: 22 },
  'student-discourse': { reach: 60, used: 9 },
  'plc-docs-toolbar': { reach: 118, used: 14 },
  'embed-reload': { reach: 118, used: 3 },
});

export function sampleAiCalls(): Record<string, unknown>[] {
  const rnd = random(5);
  const models = [
    'gemini-3.7-flash',
    'gemini-3.5-flash-lite',
    'claude-sonnet-5-6',
  ];
  return Array.from({ length: 90 }, (_, i) =>
    models.map((model, m) => {
      const calls = Math.round((30 - m * 9) * (0.5 + rnd()));
      return {
        model,
        date: iso(Date.now() - i * DAY),
        calls,
        inputTokens: calls * 4200,
        outputTokens: calls * 1300,
        fallbacks: 0,
        errors: m === 1 ? 1 : 0,
      };
    })
  ).flat();
}
