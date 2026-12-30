import type * as admin from './firebaseAdmin';
import type { GlobalPermConfig } from './shared';

const DAY_MS = 24 * 60 * 60 * 1000;
export const AI_LIMIT_WINDOW_DAYS = 30;
const DEFAULT_LIMIT = 20;
const DEFAULT_LIMITS: Readonly<Record<string, number>> = {
  'paper-handwritten-responses': 300,
  'quiz-document-ai-reader': 20,
  translation: 40,
  'video-activity-audio-transcription': 5,
};
const PERMISSION_IDS: Readonly<Record<string, string>> = {
  translation: 'quiz-translation',
};
const OVERALL_FEATURE = 'gemini-functions';
const LIMITED_WITHOUT_RECORD: ReadonlySet<string> = new Set([
  OVERALL_FEATURE,
  'paper-handwritten-responses',
  'quiz-document-ai-reader',
]);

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
    private readonly adminUids: ReadonlySet<string>,
    now: number
  ) {
    this.since = new Date(now - (AI_LIMIT_WINDOW_DAYS - 1) * DAY_MS)
      .toISOString()
      .slice(0, 10);
  }

  add(feature: string | null, uid: string, date: string, count: number): void {
    if (this.adminUids.has(uid)) return;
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
    ...ids.map((id) =>
      db.collection('global_permissions').doc(PERMISSION_IDS[id] ?? id)
    )
  );
  const out = new Map<string, number>();
  snaps.forEach((snap, i) => {
    const config = snap.data()?.config as GlobalPermConfig | undefined;
    if (!snap.exists && !LIMITED_WITHOUT_RECORD.has(ids[i])) return;
    if (config?.dailyLimitEnabled === false) return;
    const limit = config?.dailyLimit ?? DEFAULT_LIMITS[ids[i]] ?? DEFAULT_LIMIT;
    if (limit > 0) out.set(ids[i], limit);
  });
  return out;
}

export async function readAdminUids(
  db: admin.firestore.Firestore,
  emailByUid: Iterable<readonly [string, string]>
): Promise<Set<string>> {
  const snap = await db.collection('admins').select().get();
  const emails = new Set(snap.docs.map((d) => d.id.toLowerCase()));
  return new Set(
    [...emailByUid].filter(([, email]) => emails.has(email)).map(([uid]) => uid)
  );
}
