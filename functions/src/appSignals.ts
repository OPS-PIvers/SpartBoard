import './functionsInit';
import { createHash, createHmac } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { STUDENT_PSEUDONYM_HMAC_SECRET } from './secrets';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  isAiTeacherCaller,
  isTeacherShapedToken,
  type AiCallerToken,
} from './aiCallerGate';
import { chicagoDateKey } from './adminAnalyticsHistory';
import { BoundedLruMap } from './utils/boundedLruMap';

export const APP_SIGNAL_COLLECTION = 'app_signal_days';
export const HELP_SEARCH_PENDING_COLLECTION = 'help_search_pending';
export const HELP_SEARCH_CALLER_COLLECTION = 'help_search_callers';
export const MAX_HELP_SEARCHES_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_MS = 120 * DAY_MS;
const PENDING_KEEP_MS = 30 * DAY_MS;
const CALLER_KEEP_MS = 2 * DAY_MS;
const MAX_ROWS = 10;
const MAX_COUNT = 50;
const MAX_CALLS_PER_DAY = 40;
const SCOPE_RE = /^[A-Za-z][\w .:/()-]{0,79}$/;
const STUDENT_SCOPE_RE = /^[A-Za-z][\w.:/-]{0,59}$/;
const CODE_RE = /^[\w/.-]{1,60}$/;
const PAGE_RE = /^\/[a-z0-9-]{0,40}$/;

export type SignalAudience = 'teacher' | 'student';

export type AppSignal =
  | {
      kind: 'error';
      scope: string;
      code: string;
      page: string;
      count: number;
    }
  | { kind: 'help-search'; query: string; count: number };

const callsByUid = new BoundedLruMap<string, { day: string; calls: number }>(
  5000
);

const countOf = (raw: unknown): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw > 0
    ? Math.min(raw, MAX_COUNT)
    : 1;

export const maskIds = (scope: string): string =>
  scope.replace(/\b(?=[\w-]*\d)[\w-]{12,}\b/g, 'id');

export function cleanHelpQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const query = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (query.length < 3 || query.length > 60) return null;
  if (/[@]|\d{4,}|https?:/.test(query)) return null;
  return query;
}

export function parseAppSignals(
  data: unknown,
  audience: SignalAudience
): AppSignal[] {
  const rows = (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const out: AppSignal[] = [];
  for (const raw of rows.slice(0, MAX_ROWS)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (r.kind === 'help-search' && audience === 'teacher') {
      const query = cleanHelpQuery(r.query);
      if (query) out.push({ kind: 'help-search', query, count: 1 });
      continue;
    }
    if (r.kind !== 'error' || typeof r.scope !== 'string') continue;
    const scope = maskIds(r.scope.trim()).slice(0, 80);
    const allowed = audience === 'student' ? STUDENT_SCOPE_RE : SCOPE_RE;
    if (!allowed.test(scope)) continue;
    out.push({
      kind: 'error',
      scope,
      code:
        typeof r.code === 'string' && CODE_RE.test(r.code) ? r.code : 'unknown',
      page: typeof r.page === 'string' && PAGE_RE.test(r.page) ? r.page : '/',
      count: countOf(r.count),
    });
  }
  return out;
}

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex').slice(0, 16);

export const personKey = (uid: string, secret: string): string =>
  createHmac('sha256', secret)
    .update(`app-signals:${uid}`)
    .digest('hex')
    .slice(0, 16);

export const signalDocId = (
  day: string,
  audience: SignalAudience,
  signal: AppSignal,
  person: string
): string =>
  signal.kind === 'error'
    ? `${day}__error__${audience}__${digest(`${signal.page}|${signal.scope}|${signal.code}`)}__${person[0]}`
    : `${day}__help-search__${digest(signal.query)}`;

export function mergeSignals(
  day: string,
  audience: SignalAudience,
  signals: readonly AppSignal[],
  person: string
): Map<string, AppSignal> {
  const merged = new Map<string, AppSignal>();
  for (const signal of signals) {
    const id = signalDocId(day, audience, signal, person);
    const prev = merged.get(id);
    merged.set(
      id,
      prev ? { ...prev, count: prev.count + signal.count } : signal
    );
  }
  return merged;
}

export const helpSearchKey = (query: string, secret: string): string =>
  createHmac('sha256', secret).update(`help-search:${query}`).digest('hex');

interface PendingSearch {
  person?: string;
  day?: string;
  shared?: boolean;
  expireAt: admin.firestore.Timestamp;
}

export async function recordHelpSearches(
  db: admin.firestore.Firestore,
  input: {
    queries: readonly string[];
    day: string;
    person: string;
    secret: string;
    now: number;
  }
): Promise<void> {
  const { day, person, secret, now } = input;
  const timestamp = (ms: number) => admin.firestore.Timestamp.fromMillis(ms);
  const expireAt = timestamp(now + KEEP_MS);
  const pendingExpireAt = timestamp(now + PENDING_KEEP_MS);
  const callerRef = db
    .collection(HELP_SEARCH_CALLER_COLLECTION)
    .doc(`${day}__${person}`);
  await db.runTransaction(async (tx) => {
    const used = Number((await tx.get(callerRef)).data()?.used ?? 0);
    const queries = input.queries.slice(
      0,
      Math.max(0, MAX_HELP_SEARCHES_PER_DAY - used)
    );
    if (queries.length === 0) return;
    const refs = queries.map((query) =>
      db
        .collection(HELP_SEARCH_PENDING_COLLECTION)
        .doc(helpSearchKey(query, secret))
    );
    const snaps = await tx.getAll(...refs);
    tx.set(callerRef, {
      used: used + queries.length,
      expireAt: timestamp(now + CALLER_KEEP_MS),
    });
    queries.forEach((query, i) => {
      const stored = snaps[i].data() as PendingSearch | undefined;
      const pending =
        stored && stored.expireAt.toMillis() > now ? stored : undefined;
      if (!pending) {
        tx.set(refs[i], { person, day, expireAt: pendingExpireAt });
        return;
      }
      if (!pending.shared && pending.person === person) return;
      const rows = new Map([[day, { people: [person], expireAt }]]);
      if (!pending.shared && pending.person && pending.day) {
        const first = rows.get(pending.day);
        if (first) first.people.push(pending.person);
        else
          rows.set(pending.day, {
            people: [pending.person],
            expireAt: timestamp(
              pending.expireAt.toMillis() - PENDING_KEEP_MS + KEEP_MS
            ),
          });
      }
      for (const [rowDay, row] of rows) {
        const signal: AppSignal = { kind: 'help-search', query, count: 1 };
        tx.set(
          db
            .collection(APP_SIGNAL_COLLECTION)
            .doc(signalDocId(rowDay, 'teacher', signal, person)),
          {
            day: rowDay,
            audience: 'teacher',
            kind: 'help-search',
            query,
            count: admin.firestore.FieldValue.increment(row.people.length),
            people: Object.fromEntries(row.people.map((p) => [p, true])),
            expireAt: row.expireAt,
          },
          { merge: true }
        );
      }
      tx.set(refs[i], { shared: true, expireAt: pendingExpireAt });
    });
  });
}

export async function signalAudience(
  db: admin.firestore.Firestore,
  token: AiCallerToken
): Promise<SignalAudience | null> {
  if (!isTeacherShapedToken(token)) return 'student';
  return (await isAiTeacherCaller(db, token)) ? 'teacher' : null;
}

export function underDailyCap(uid: string, day: string): boolean {
  const entry = callsByUid.get(uid);
  const calls = entry?.day === day ? entry.calls + 1 : 1;
  callsByUid.set(uid, { day, calls });
  return calls <= MAX_CALLS_PER_DAY;
}

export const recordAppSignalsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
  },
  async (request) => {
    if (await assertViewAsAllowed(request, { read: true }))
      return { recorded: 0 };
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    if (request.auth.token.firebase?.sign_in_provider === 'anonymous')
      return { recorded: 0 };
    const day = chicagoDateKey(Date.now());
    if (!underDailyCap(request.auth.uid, day)) return { recorded: 0 };
    const db = admin.firestore();
    const audience = await signalAudience(db, request.auth.token);
    if (!audience) return { recorded: 0 };
    const signals = parseAppSignals(request.data, audience);
    if (signals.length === 0) return { recorded: 0 };
    const secret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!secret) {
      console.error('[recordAppSignalsV1] Missing HMAC secret.');
      return { recorded: 0 };
    }
    const person = personKey(request.auth.uid, secret);
    const now = Date.now();
    const expireAt = admin.firestore.Timestamp.fromMillis(now + KEEP_MS);
    const errors = signals.filter((s) => s.kind === 'error');
    const queries = [
      ...new Set(
        signals.flatMap((s) => (s.kind === 'help-search' ? [s.query] : []))
      ),
    ];
    const merged = mergeSignals(day, audience, errors, person);
    if (merged.size > 0) {
      const batch = db.batch();
      for (const [id, { count, ...fields }] of merged)
        batch.set(
          db.collection(APP_SIGNAL_COLLECTION).doc(id),
          {
            day,
            audience,
            ...fields,
            count: admin.firestore.FieldValue.increment(count),
            people: { [person]: true },
            expireAt,
          },
          { merge: true }
        );
      await batch.commit();
    }
    if (queries.length > 0)
      await recordHelpSearches(db, { queries, day, person, secret, now });
    return { recorded: merged.size + queries.length };
  }
);
