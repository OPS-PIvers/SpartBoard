import type * as admin from './firebaseAdmin';
import { type DayActivityDoc, addDays } from './adminAnalyticsHistory';
import { chunk } from './utils/chunk';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;
const TREND_WEEKS = 26;
const RETURN_FROM_DAYS = 14;
const RETURN_TO_DAYS = 44;
const MAX_TAGS = 20;

export interface TeacherProfile {
  grades: string[];
  subjects: string[];
  firstSignInAt: number;
  essentialsDoneAt: number;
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

export interface BuildingTrend {
  weeks: string[];
  active: Record<string, number[]>;
}

export interface WidgetTrend {
  dates: string[];
  monthly: Record<string, (number | null)[]>;
}

const tags = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw
        .filter((v): v is string => typeof v === 'string' && v.length <= 60)
        .slice(0, MAX_TAGS)
    : [];

const ms = (raw: unknown): number =>
  typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;

export async function readTeacherProfiles(
  db: admin.firestore.Firestore,
  uids: Iterable<string>
): Promise<Map<string, TeacherProfile>> {
  const out = new Map<string, TeacherProfile>();
  for (const batch of chunk([...uids], 150)) {
    const refs = batch.flatMap((uid) => [
      db.doc(`users/${uid}/userProfile/profile`),
      db.doc(`users/${uid}/userProfile/gettingStarted`),
    ]);
    const snaps = await db.getAll(...refs, {
      fieldMask: [
        'gradesTaught',
        'subjectsTaught',
        'firstSignInAt',
        'essentialsDoneAt',
      ],
    });
    batch.forEach((uid, i) => {
      const profile = snaps[i * 2].data();
      const started = snaps[i * 2 + 1].data();
      out.set(uid, {
        grades: tags(profile?.gradesTaught),
        subjects: tags(profile?.subjectsTaught),
        firstSignInAt: ms(started?.firstSignInAt),
        essentialsDoneAt: ms(started?.essentialsDoneAt),
      });
    });
  }
  return out;
}

export function summarizeOnboarding(
  profiles: ReadonlyMap<string, TeacherProfile>,
  days: readonly DayActivityDoc[],
  today: string,
  dateKey: (at: number) => string
): OnboardingSummary {
  const activeDates = new Map<string, string[]>();
  for (const day of days)
    for (const uid of day.activeUids) {
      const list = activeDates.get(uid);
      if (list) list.push(day.date);
      else activeDates.set(uid, [day.date]);
    }
  const out: OnboardingSummary = {
    newTeachers: 0,
    finishedFirstWeek: 0,
    finishedEver: 0,
    finishers: { teachers: 0, returned: 0 },
    others: { teachers: 0, returned: 0 },
  };
  for (const [uid, p] of profiles) {
    if (!p.firstSignInAt) continue;
    out.newTeachers += 1;
    const inFirstWeek =
      p.essentialsDoneAt > 0 &&
      p.essentialsDoneAt - p.firstSignInAt <= WEEK_DAYS * DAY_MS;
    if (p.essentialsDoneAt > 0) out.finishedEver += 1;
    if (inFirstWeek) out.finishedFirstWeek += 1;
    const start = dateKey(p.firstSignInAt);
    const to = addDays(start, RETURN_TO_DAYS);
    if (to > today) continue;
    const from = addDays(start, RETURN_FROM_DAYS);
    const group = inFirstWeek ? out.finishers : out.others;
    group.teachers += 1;
    if ((activeDates.get(uid) ?? []).some((d) => d >= from && d <= to))
      group.returned += 1;
  }
  return out;
}

export function buildBuildingTrend(
  days: readonly DayActivityDoc[],
  buildingsByUid: ReadonlyMap<string, readonly string[]>,
  today: string
): BuildingTrend {
  const byDate = new Map(days.map((d) => [d.date, d.activeUids]));
  const weeks: string[] = [];
  const active: Record<string, number[]> = {};
  for (let i = TREND_WEEKS - 1; i >= 0; i--)
    weeks.push(addDays(today, -WEEK_DAYS * i));
  weeks.forEach((end, i) => {
    const uids = new Set<string>();
    for (let d = 0; d < WEEK_DAYS; d++)
      for (const uid of byDate.get(addDays(end, -d)) ?? []) uids.add(uid);
    for (const uid of uids) {
      const ids = buildingsByUid.get(uid);
      if (!ids) continue;
      for (const id of ids.length > 0 ? new Set(ids) : ['none'])
        (active[id] ??= weeks.map(() => 0))[i] += 1;
    }
  });
  return { weeks, active };
}

export const widgetTrendDates = (today: string): string[] =>
  Array.from({ length: TREND_WEEKS }, (_, i) =>
    addDays(today, -WEEK_DAYS * (TREND_WEEKS - 1 - i))
  );

export function buildWidgetTrend(
  dates: readonly string[],
  days: readonly (Record<string, { monthly: number }> | null)[]
): WidgetTrend {
  const first = days.findIndex((d) => d !== null);
  if (first < 0) return { dates: [], monthly: {} };
  const kept = days.slice(first);
  const types = new Set(kept.flatMap((d) => Object.keys(d ?? {})));
  const monthly: WidgetTrend['monthly'] = {};
  for (const type of types)
    monthly[type] = kept.map((d) => (d ? (d[type]?.monthly ?? 0) : null));
  return { dates: dates.slice(first), monthly };
}
