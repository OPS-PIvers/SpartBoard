import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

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

export async function submitLunchReport(
  request: LunchReportRequest
): Promise<void> {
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
