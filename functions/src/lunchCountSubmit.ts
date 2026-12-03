// Lunch Count reports go through the server so the Apps Script URL and Sheet ids stay off every client.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isTeacherShapedToken } from './aiCallerGate';
import { assertViewAsAllowed } from './viewAsGuard';
import { hasDeactivatedClaim } from './authz';
import './functionsInit';

// Same messages the widget showed before submit moved to the server.
export const NO_URL_MESSAGE =
  'No submission URL configured. Contact your administrator.';
export const NO_SHEET_MESSAGE =
  'No Google Sheet ID configured for this school site. Contact your administrator.';

// A slow Apps Script still lands inside the 120 s function timeout.
const DISTRICT_EMAIL = /^[^@]+@orono\.k12\.mn\.us$/;
const FETCH_TIMEOUT_MS = 110_000;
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

// The widget's JSON body turned NaN into null, so null still passes through.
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
    // A widget saved without a site has always reported to Schumann.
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

/** The sheet for a school site, chosen exactly as the widget chose it. */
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

/** Builds the Apps Script body from the private config and posts it. */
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
    const token = request.auth.token;
    // District Google accounts only: teachers and substitutes, never students or PIN sessions.
    const allowed =
      isTeacherShapedToken(token) &&
      !hasDeactivatedClaim(token) &&
      DISTRICT_EMAIL.test((token.email ?? '').trim().toLowerCase());
    if (!allowed)
      throw new HttpsError(
        'permission-denied',
        'Sign in with your school Google account to send a lunch report.'
      );
    const report = parseLunchReport(request.data);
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
