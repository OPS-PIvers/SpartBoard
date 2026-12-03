// Per-preview weekly counts: teachers who had a preview on, and teachers who used it.
import './functionsInit';
import { createHash } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isAiTeacherCaller, isTeacherShapedToken } from './aiCallerGate';
import { isLiveAdmin } from './authz';
import { chicagoDateKey } from './adminAnalyticsHistory';
import { isGlobalFeatureGranted } from './featureGrant';

const FEATURE_ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const MAX_IDS = 150;
const DAY_MS = 24 * 60 * 60 * 1000;
export const USAGE_COLLECTION = 'preview_usage_days';
export const WINDOW_DAYS = 7;

export interface UsageReport {
  reach: string[];
  used: string[];
}

const ids = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [
        ...new Set(
          raw.filter(
            (id): id is string =>
              typeof id === 'string' && FEATURE_ID_RE.test(id)
          )
        ),
      ].slice(0, MAX_IDS)
    : [];

/** The request body with unknown shapes dropped; a used preview also counts as reached. */
export function parseUsageReport(data: unknown): UsageReport {
  const d = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  const used = ids(d.used);
  return { reach: ids([...ids(d.reach), ...used]), used };
}

/** A short one-way key so the counts never hold an email. */
export function teacherKey(emailLower: string): string {
  return createHash('sha256').update(emailLower).digest('hex').slice(0, 16);
}

export const usageDocId = (featureId: string, day: string) =>
  `${featureId}__${day}`;

/** Only flags with a saved doc that is on and still in preview are counted. */
export function countable(perm: Record<string, unknown> | undefined): boolean {
  return !!perm && perm.enabled === true && perm.graduated !== true;
}

export interface PreviewUsageCounts {
  reach: number;
  used: number;
}

/** Distinct teachers per preview across the given day docs. */
export function summarizeUsage(
  docs: readonly Record<string, unknown>[]
): Record<string, PreviewUsageCounts> {
  const sets = new Map<string, { reach: Set<string>; used: Set<string> }>();
  for (const d of docs) {
    if (typeof d.featureId !== 'string') continue;
    const s = sets.get(d.featureId) ?? { reach: new Set(), used: new Set() };
    for (const k of Object.keys((d.reach as object | undefined) ?? {}))
      s.reach.add(k);
    for (const k of Object.keys((d.used as object | undefined) ?? {}))
      s.used.add(k);
    sets.set(d.featureId, s);
  }
  return Object.fromEntries(
    [...sets].map(([id, s]) => [id, { reach: s.reach.size, used: s.used.size }])
  );
}

/** A teacher's once-a-day report of the previews they have on and the ones they used. */
export const recordPreviewUseV1 = onCall(
  { memory: '256MiB', timeoutSeconds: 30, cors: ALLOWED_ORIGINS },
  async (request) => {
    // An admin viewing as a teacher isn't that teacher using the app.
    if (await assertViewAsAllowed(request, { read: true }))
      return { recorded: 0 };
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const db = admin.firestore();
    const token = request.auth.token;
    const report = parseUsageReport(request.data);
    if (report.reach.length === 0) return { recorded: 0 };
    if (!(await isAiTeacherCaller(db, token))) return { recorded: 0 };
    const emailLower = (token.email ?? '').trim().toLowerCase();
    // Admins pass every gate, so they'd blur who the preview reached.
    if (await isLiveAdmin(db, emailLower, token)) return { recorded: 0 };
    const snaps = await db.getAll(
      ...report.reach.map((id) => db.collection('global_permissions').doc(id))
    );
    // Count only previews this teacher really has, so a report can't claim others.
    const candidates = snaps
      .filter((s) => countable(s.data()))
      .map((s) => s.id);
    const granted = await Promise.all(
      candidates.map((id) =>
        isGlobalFeatureGranted(db, id, emailLower, request.auth?.uid ?? '')
      )
    );
    const live = new Set(candidates.filter((_, i) => granted[i]));
    const day = chicagoDateKey(Date.now());
    const key = teacherKey(emailLower);
    const used = new Set(report.used);
    const batch = db.batch();
    for (const id of live) {
      batch.set(
        db.collection(USAGE_COLLECTION).doc(usageDocId(id, day)),
        {
          featureId: id,
          day,
          reach: { [key]: true },
          ...(used.has(id) ? { used: { [key]: true } } : {}),
        },
        { merge: true }
      );
    }
    if (live.size > 0) await batch.commit();
    return { recorded: live.size };
  }
);

/** Admins: distinct teachers per preview over the last seven days. */
export const getPreviewUsageV1 = onCall(
  { memory: '256MiB', timeoutSeconds: 60, cors: ALLOWED_ORIGINS },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const token = request.auth.token;
    // A verified, non-student, non-PIN email first, as the rules' isAdmin() requires.
    if (!isTeacherShapedToken(token))
      throw new HttpsError('permission-denied', 'Admins only.');
    const db = admin.firestore();
    const emailLower = (token.email ?? '').trim().toLowerCase();
    if (!emailLower || !(await isLiveAdmin(db, emailLower, token)))
      throw new HttpsError('permission-denied', 'Admins only.');
    const from = chicagoDateKey(Date.now() - (WINDOW_DAYS - 1) * DAY_MS);
    const snap = await db
      .collection(USAGE_COLLECTION)
      .where('day', '>=', from)
      .get();
    return {
      days: WINDOW_DAYS,
      counts: summarizeUsage(snap.docs.map((d) => d.data())),
    };
  }
);
