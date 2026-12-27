import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { LunchCountGlobalConfig } from '@/types';

export const LUNCH_COUNT_SERVER_SEND = 'lunch-count-server-send';

export class LunchSendError extends Error {}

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

const SHOWN_CODES = new Set([
  'functions/failed-precondition',
  'functions/unavailable',
  'functions/aborted',
  'functions/permission-denied',
  'functions/invalid-argument',
  'functions/unauthenticated',
  'functions/resource-exhausted',
]);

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
    return err.message;
  return SUBMIT_FALLBACK_MESSAGE;
}

const finiteOrNull = (n: number | null): number | null =>
  n !== null && Number.isFinite(n) ? n : null;

async function submitDirect(
  { schoolSite, ...report }: LunchReportRequest,
  globalConfig: LunchCountGlobalConfig
): Promise<void> {
  const { submissionUrl, schumannSheetId, intermediateSheetId } = globalConfig;
  if (!submissionUrl)
    throw new LunchSendError(
      'No submission URL configured. Contact your administrator.'
    );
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
  if (!via.serverSend) return submitDirect(request, via.globalConfig);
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
