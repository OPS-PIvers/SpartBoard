import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isTeacherShapedToken, type AiCallerToken } from './aiCallerGate';
import { assertViewAsAllowed } from './viewAsGuard';
import { hasDeactivatedClaim, isLiveAdmin } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { DISTRICT_EMAIL } from './subShareAccess';
import './functionsInit';

export const NO_URL_MESSAGE =
  'No submission URL configured. Contact your administrator.';
export const NO_SHEET_MESSAGE =
  'No Google Sheet ID configured for this school site. Contact your administrator.';

const FETCH_TIMEOUT_MS = 110_000;
export const LUNCH_SENDS_COLLECTION = 'lunch_count_sends';
export const LUNCH_SEND_WINDOW_MS = 60 * 60 * 1000;
export const LUNCH_SENDS_PER_WINDOW = 20;
const SUB_SHARE_SCAN_LIMIT = 50;
const MAX_TEXT = 1_000;
const MAX_NOTES = 10_000;

export interface LunchReportInput {
  schoolSite: string;
  timestamp: string;
  label: string;
  hotLunch: number | null;
  bentoBox: number | null;
  extraPizza: number | null;
  notes: string;
  classKey: string;
}

const text = (v: unknown, field: string, max: number): string => {
  if (typeof v !== 'string' || v.length > max)
    throw new HttpsError('invalid-argument', `${field} must be a string.`);
  return v;
};

const count = (v: unknown, field: string): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 100_000)
    throw new HttpsError('invalid-argument', `${field} must be a number.`);
  return v;
};

export function parseLunchReport(data: unknown): LunchReportInput {
  const d = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  return {
    schoolSite:
      d.schoolSite === null || d.schoolSite === undefined
        ? 'schumann-elementary'
        : text(d.schoolSite, 'schoolSite', 100),
    timestamp: text(d.timestamp, 'timestamp', MAX_TEXT),
    label: text(d.label, 'label', MAX_TEXT),
    hotLunch: count(d.hotLunch, 'hotLunch'),
    bentoBox: count(d.bentoBox, 'bentoBox'),
    extraPizza: count(d.extraPizza, 'extraPizza'),
    notes: text(d.notes, 'notes', MAX_NOTES),
    classKey: text(d.classKey, 'classKey', MAX_TEXT),
  };
}

export function sheetIdFor(
  config: Record<string, unknown>,
  schoolSite: string
): unknown {
  return schoolSite === 'orono-intermediate-school'
    ? config.intermediateSheetId
    : config.schumannSheetId;
}

export interface SubmitDeps {
  readConfig: () => Promise<Record<string, unknown>>;
  post: (
    url: string,
    body: string
  ) => Promise<{ ok: boolean; status: number; text: string }>;
}

export async function submitLunchReport(
  report: LunchReportInput,
  deps: SubmitDeps
): Promise<{ result: string }> {
  const config = await deps.readConfig();
  const url = config.submissionUrl;
  if (typeof url !== 'string' || !url.trim())
    throw new HttpsError('failed-precondition', NO_URL_MESSAGE);
  if (!url.trim().startsWith('https://'))
    throw new HttpsError('failed-precondition', NO_URL_MESSAGE);
  const sheetId = sheetIdFor(config, report.schoolSite);
  if (typeof sheetId !== 'string' || !sheetId)
    throw new HttpsError('failed-precondition', NO_SHEET_MESSAGE);

  const body = JSON.stringify({
    timestamp: report.timestamp,
    label: report.label,
    hotLunch: report.hotLunch,
    bentoBox: report.bentoBox,
    extraPizza: report.extraPizza,
    notes: report.notes,
    spreadsheetId: sheetId,
    classKey: report.classKey,
  });
  let res: { ok: boolean; status: number; text: string };
  try {
    res = await deps.post(url.trim(), body);
  } catch {
    throw new HttpsError(
      'unavailable',
      'Failed to submit report. Check your connection and try again.'
    );
  }
  if (!res.ok)
    throw new HttpsError(
      'unavailable',
      `Submission failed with status ${res.status}`
    );
  if (res.text.startsWith('Error'))
    throw new HttpsError('aborted', res.text.slice(0, 500));
  return { result: res.text.slice(0, 500) };
}

type Firestore = admin.firestore.Firestore;

export async function isNamedOnLiveSubShare(
  db: Firestore,
  emailLower: string,
  now: number
): Promise<boolean> {
  const shares = await db
    .collection('shared_collections')
    .where('subEmails', 'array-contains', emailLower)
    .limit(SUB_SHARE_SCAN_LIMIT)
    .get();
  return shares.docs.some((d) => {
    const s = d.data();
    return (
      s.intendedMode === 'substitute' &&
      typeof s.expiresAt === 'number' &&
      s.expiresAt > now &&
      !(typeof s.availableFrom === 'number' && s.availableFrom > now)
    );
  });
}

export async function isLunchCountSender(
  db: Firestore,
  token: AiCallerToken,
  now: number
): Promise<boolean> {
  if (!isTeacherShapedToken(token) || hasDeactivatedClaim(token)) return false;
  const email = (token.email ?? '').trim().toLowerCase();
  if (!DISTRICT_EMAIL.test(email)) return false;
  return (
    (await isDistrictStaffToken(db, token)) ||
    (await isLiveAdmin(db, email, token)) ||
    (await isNamedOnLiveSubShare(db, email, now))
  );
}

export async function claimLunchSend(
  db: Firestore,
  uid: string,
  now: number
): Promise<boolean> {
  const ref = db.collection(LUNCH_SENDS_COLLECTION).doc(uid);
  return db.runTransaction(async (tx) => {
    const raw: unknown = (await tx.get(ref)).get('at');
    const recent = (Array.isArray(raw) ? raw : []).filter(
      (t): t is number =>
        typeof t === 'number' && t > now - LUNCH_SEND_WINDOW_MS && t <= now
    );
    if (recent.length >= LUNCH_SENDS_PER_WINDOW) return false;
    tx.set(ref, { at: [...recent, now], updatedAt: now });
    return true;
  });
}

const postToAppsScript: SubmitDeps['post'] = async (url, body) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
};

export const submitLunchCountV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    maxInstances: 20,
    cors: ALLOWED_ORIGINS,
  },
  async (request): Promise<{ result: string }> => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth)
      throw new HttpsError(
        'unauthenticated',
        'Sign in to send a lunch report.'
      );
    const db = admin.firestore();
    const now = Date.now();
    if (!(await isLunchCountSender(db, request.auth.token, now)))
      throw new HttpsError(
        'permission-denied',
        'Sign in with your school Google account to send a lunch report.'
      );
    const report = parseLunchReport(request.data);
    if (!(await claimLunchSend(db, request.auth.uid, now)))
      throw new HttpsError(
        'resource-exhausted',
        'Too many lunch reports from this account. Try again later.'
      );
    return submitLunchReport(report, {
      readConfig: async () => {
        const snap = await db.doc('feature_permissions/lunchCount').get();
        const config: unknown = snap.get('config');
        return config && typeof config === 'object'
          ? (config as Record<string, unknown>)
          : {};
      },
      post: postToAppsScript,
    });
  }
);
