// Anonymous daily counts of the live tour prompts: how often each was shown, started and dismissed.
import './functionsInit';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isTeacherShapedToken } from './aiCallerGate';
import { chicagoDateKey } from './adminAnalyticsHistory';
import { GL_TOURS_COLLECTION } from './glTours';
import { WIDGET_TYPE_LIST } from './mcp/widgetTypeList';

export const TOUR_PROMPT_COLLECTION = 'tour_prompt_days';
export const TOUR_PROMPT_SOURCES = ['first-use', 'widget-update'] as const;
export type TourPromptSource = (typeof TOUR_PROMPT_SOURCES)[number];

// No doubled underscore, so the parts of a doc id can't run together.
const SET_ID_RE = /^(?!.*__)[A-Za-z0-9_-]{1,128}$/;
const WIDGET_TYPES = new Set(WIDGET_TYPE_LIST);
// Calls one signed-in user may make per instance per day; a page sends at most one every few seconds.
const MAX_CALLS_PER_DAY = 300;
const callsByUid = new Map<string, { day: string; calls: number }>();
const MAX_ROWS = 20;
// One page can't plausibly show the same prompt more often than this between flushes.
const MAX_PER_ROW = 20;

export interface TourPromptRow {
  source: TourPromptSource;
  setId: string;
  widget: string;
  shown: number;
  played: number;
  dismissed: number;
}

const count = (raw: unknown): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw > 0
    ? Math.min(raw, MAX_PER_ROW)
    : 0;

/** The request's rows with unknown shapes dropped and same-key rows merged. */
export function parseTourPromptReport(data: unknown): TourPromptRow[] {
  const rows = (data as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  const merged = new Map<string, TourPromptRow>();
  for (const raw of rows.slice(0, MAX_ROWS)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (!TOUR_PROMPT_SOURCES.includes(r.source as TourPromptSource)) continue;
    if (typeof r.setId !== 'string' || !SET_ID_RE.test(r.setId)) continue;
    if (typeof r.widget !== 'string' || !WIDGET_TYPES.has(r.widget)) continue;
    const row: TourPromptRow = {
      source: r.source as TourPromptSource,
      setId: r.setId,
      widget: r.widget,
      shown: count(r.shown),
      played: count(r.played),
      dismissed: count(r.dismissed),
    };
    if (!row.shown && !row.played && !row.dismissed) continue;
    const key = tourPromptDocId('', row.source, row.widget, row.setId);
    const prev = merged.get(key);
    merged.set(
      key,
      prev
        ? {
            ...prev,
            shown: Math.min(prev.shown + row.shown, MAX_PER_ROW),
            played: Math.min(prev.played + row.played, MAX_PER_ROW),
            dismissed: Math.min(prev.dismissed + row.dismissed, MAX_PER_ROW),
          }
        : row
    );
  }
  return [...merged.values()];
}

export const tourPromptDocId = (
  day: string,
  source: TourPromptSource,
  widget: string,
  setId: string
) => `${day}__${source}__${widget}__${setId}`;

/** Counts this call against the caller's daily cap; false once it is reached. */
export function withinDailyCap(uid: string, day: string): boolean {
  const entry = callsByUid.get(uid);
  const calls = entry?.day === day ? entry.calls + 1 : 1;
  if (callsByUid.size > 5000 && !entry) callsByUid.clear();
  callsByUid.set(uid, { day, calls });
  return calls <= MAX_CALLS_PER_DAY;
}

const inc = (n: number) => admin.firestore.FieldValue.increment(n);

/** Adds a page's tour prompt counts to today's totals; no user is recorded. */
export const recordTourPromptsV1 = onCall(
  { memory: '256MiB', timeoutSeconds: 30, cors: ALLOWED_ORIGINS },
  async (request) => {
    // An admin viewing as a teacher isn't that teacher answering a prompt.
    if (await assertViewAsAllowed(request, { read: true }))
      return { recorded: 0 };
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    if (!isTeacherShapedToken(request.auth.token)) return { recorded: 0 };
    const rows = parseTourPromptReport(request.data);
    if (rows.length === 0) return { recorded: 0 };
    const day = chicagoDateKey(Date.now());
    if (!withinDailyCap(request.auth.uid, day)) return { recorded: 0 };
    const db = admin.firestore();
    const setIds = [...new Set(rows.map((r) => r.setId))];
    const snaps = await db.getAll(
      ...setIds.map((id) => db.collection(GL_TOURS_COLLECTION).doc(id))
    );
    // Only real tours, so a report can't fill the collection with made-up ids.
    const real = new Set(snaps.filter((s) => s.exists).map((s) => s.id));
    const batch = db.batch();
    let recorded = 0;
    for (const r of rows) {
      if (!real.has(r.setId)) continue;
      recorded++;
      batch.set(
        db
          .collection(TOUR_PROMPT_COLLECTION)
          .doc(tourPromptDocId(day, r.source, r.widget, r.setId)),
        {
          day,
          source: r.source,
          widget: r.widget,
          setId: r.setId,
          ...(r.shown ? { shown: inc(r.shown) } : {}),
          ...(r.played ? { played: inc(r.played) } : {}),
          ...(r.dismissed ? { dismissed: inc(r.dismissed) } : {}),
        },
        { merge: true }
      );
    }
    if (recorded > 0) await batch.commit();
    return { recorded };
  }
);
