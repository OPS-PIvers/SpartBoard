import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { LunchCountGlobalConfig } from '@/types';

/** Preview flag: reports go through the server instead of straight to the Apps Script. */
export const LUNCH_COUNT_SERVER_SEND = 'lunch-count-server-send';

/** A direct-send failure whose message is meant for the teacher. */
export class LunchSendError extends Error {}

/** What the widget sends; the server adds the Sheet id and posts it to the district endpoint. */
export interface LunchReportRequest {
  schoolSite: string;
  timestamp: string;
  label: string;
  hotLunch: number | null;
  bentoBox: number | null;
  extraPizza: number | null;
  notes: string;
  classKey: string;
}

export const SUBMIT_FALLBACK_MESSAGE =
  'Failed to submit report. Check your connection and try again.';

// Codes the server throws on purpose carry a message meant for the teacher.
const SHOWN_CODES = new Set([
  'functions/failed-precondition',
  'functions/unavailable',
  'functions/aborted',
  'functions/permission-denied',
  'functions/invalid-argument',
  'functions/unauthenticated',
]);

/** The toast text for a failed submit. */
export function submitErrorMessage(err: unknown): string {
  if (err instanceof LunchSendError) return err.message;
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    typeof err.code === 'string' &&
    SHOWN_CODES.has(err.code) &&
    'message' in err &&
    typeof err.message === 'string' &&
    err.message
  )
    // The Functions SDK appends the HTTP status, as in "... [400]".
    return err.message.replace(/ \[\d{3}\]$/, '');
  return SUBMIT_FALLBACK_MESSAGE;
}

// The SDK can't send NaN; the old JSON body sent null for it.
const finiteOrNull = (n: number | null): number | null =>
  n !== null && Number.isFinite(n) ? n : null;

/** The send teachers have today: the browser posts to the Apps Script from the public config. */
async function submitDirect(
  { schoolSite, ...report }: LunchReportRequest,
  submissionUrl: string,
  { schumannSheetId, intermediateSheetId }: LunchCountGlobalConfig
): Promise<void> {
  const sheetId =
    schoolSite === 'orono-intermediate-school'
      ? intermediateSheetId
      : schumannSheetId;
  if (!sheetId)
    throw new LunchSendError(
      'No Google Sheet ID configured for this school site. Contact your administrator.'
    );
  const response = await fetch(submissionUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...report, spreadsheetId: sheetId }),
  });
  if (!response.ok)
    throw new LunchSendError(
      `Submission failed with status ${response.status}`
    );
  const result = await response.text();
  if (result.startsWith('Error')) throw new LunchSendError(result);
}

export async function submitLunchReport(
  request: LunchReportRequest,
  via: { serverSend: boolean; globalConfig: LunchCountGlobalConfig }
): Promise<void> {
  // A config without the URL (the public mirror strips it) sends through the server.
  const { submissionUrl } = via.globalConfig;
  if (!via.serverSend && submissionUrl)
    return submitDirect(request, submissionUrl, via.globalConfig);
  // Waits past the server's 120 s limit so a slow sheet never reads as a failure.
  await httpsCallable<LunchReportRequest, { result: string }>(
    functions,
    'submitLunchCountV1',
    { timeout: 125_000 }
  )({
    ...request,
    hotLunch: finiteOrNull(request.hotLunch),
    bentoBox: finiteOrNull(request.bentoBox),
    extraPizza: finiteOrNull(request.extraPizza),
  });
}
