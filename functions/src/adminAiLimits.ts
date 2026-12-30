import type * as admin from './firebaseAdmin';
import type { GlobalPermConfig } from './shared';

const DAY_MS = 24 * 60 * 60 * 1000;
export const AI_LIMIT_WINDOW_DAYS = 30;
const DEFAULT_LIMIT = 20;
const OVERALL_FEATURE = 'gemini-functions';

export interface AiLimitRow {
  limit: number;
  teachers: number;
  times: number;
}

export type AiLimitsReached = Record<string, AiLimitRow>;

export class AiLimitTracker {
  private hits = new Map<string, { teachers: Set<string>; times: number }>();
  private readonly since: string;

  constructor(
    private readonly limits: ReadonlyMap<string, number>,
    now: number
  ) {
    this.since = new Date(now - (AI_LIMIT_WINDOW_DAYS - 1) * DAY_MS)
      .toISOString()
      .slice(0, 10);
  }

  add(feature: string | null, uid: string, date: string, count: number): void {
    const id = feature ?? OVERALL_FEATURE;
    const limit = this.limits.get(id);
    if (limit === undefined || date < this.since || count < limit) return;
    const row = this.hits.get(id) ?? { teachers: new Set<string>(), times: 0 };
    row.teachers.add(uid);
    row.times += 1;
    this.hits.set(id, row);
  }

  build(): AiLimitsReached {
    return Object.fromEntries(
      [...this.hits].map(([id, row]) => [
        id,
        {
          limit: this.limits.get(id) ?? 0,
          teachers: row.teachers.size,
          times: row.times,
        },
      ])
    );
  }
}

export async function readAiLimits(
  db: admin.firestore.Firestore,
  features: readonly string[]
): Promise<Map<string, number>> {
  const ids = [...new Set([OVERALL_FEATURE, ...features])];
  const snaps = await db.getAll(
    ...ids.map((id) => db.collection('global_permissions').doc(id))
  );
  const out = new Map<string, number>();
  snaps.forEach((snap, i) => {
    const config = snap.data()?.config as GlobalPermConfig | undefined;
    if (!snap.exists && ids[i] !== OVERALL_FEATURE) return;
    if (config?.dailyLimitEnabled === false) return;
    const limit = config?.dailyLimit ?? DEFAULT_LIMIT;
    if (limit > 0) out.set(ids[i], limit);
  });
  return out;
}
