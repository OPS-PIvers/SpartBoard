import { isDriveAuthError } from '@/utils/driveAuthErrors';
import { DriveTimeoutError } from '@/utils/driveRequest';

const TEMPORARY_FIRESTORE_CODES = new Set([
  'unavailable',
  'deadline-exceeded',
  'resource-exhausted',
  'aborted',
  'cancelled',
  'internal',
  'unauthenticated',
]);

const NETWORK_FAILURE = /fetch|network|load failed/i;

export function isTemporaryReadError(err: unknown): boolean {
  if (err instanceof DriveTimeoutError || isDriveAuthError(err)) return true;
  if (err instanceof TypeError) return NETWORK_FAILURE.test(err.message);
  if (typeof err !== 'object' || err === null) return false;
  const { code, status } = err as { code?: unknown; status?: unknown };
  if (typeof code === 'string' && TEMPORARY_FIRESTORE_CODES.has(code))
    return true;
  return (
    typeof status === 'number' &&
    (status === 401 || status === 429 || status >= 500)
  );
}
