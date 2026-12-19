import { logError } from '@/utils/logError';

export type DriveAuthErrorReason =
  '401' | '403' | 'expired' | 'revoked' | 'insufficient-scope' | 'unknown';

export class DriveAuthError extends Error {
  readonly reason: DriveAuthErrorReason;
  constructor(message: string, reason: DriveAuthErrorReason = 'unknown') {
    super(message);
    this.name = 'DriveAuthError';
    this.reason = reason;
    Object.setPrototypeOf(this, DriveAuthError.prototype);
  }
}

export function isDriveAuthError(err: unknown): boolean {
  if (err instanceof DriveAuthError) return true;
  if (!(err instanceof Error)) return false;
  const message = err.message;
  if (!message) return false;
  if (message.includes('Google Drive access expired')) return true;
  if (message.includes('Google Sheets access is not granted')) return true;
  if (/\b(401|403)\b/.test(message)) return true;
  return false;
}

type DriveAuthErrorHandler = () => void;

let driveAuthErrorHandler: DriveAuthErrorHandler | null = null;
let driveAuthErrorLatched = false;
let lastSeenToken: string | null = null;

export const setDriveAuthErrorHandler = (
  handler: DriveAuthErrorHandler | null
): void => {
  driveAuthErrorHandler = handler;
};

export const reportDriveAuthError = (err: unknown): boolean => {
  if (!isDriveAuthError(err)) return false;
  if (driveAuthErrorLatched) return true;
  if (!driveAuthErrorHandler) return true;
  driveAuthErrorHandler();
  driveAuthErrorLatched = true;
  return true;
};

const RECONNECT_PROMPT_GAP_MS = 10_000;
let lastReconnectPromptAt = -Infinity;

export const promptDriveReconnect = (now = Date.now()): void => {
  if (!driveAuthErrorHandler) return;
  if (now - lastReconnectPromptAt < RECONNECT_PROMPT_GAP_MS) return;
  lastReconnectPromptAt = now;
  driveAuthErrorHandler();
};

export const authError = (
  message: string,
  reason: DriveAuthErrorReason = 'unknown'
): DriveAuthError => {
  const err = new DriveAuthError(message, reason);
  reportDriveAuthError(err);
  return err;
};

export const onDriveTokenChange = (token: string | null): void => {
  if (token && token !== lastSeenToken) {
    lastSeenToken = token;
    driveAuthErrorLatched = false;
    notifyDriveReconnected();
  } else if (!token && lastSeenToken !== null) {
    lastSeenToken = null;
    driveAuthErrorLatched = false;
  }
};

type DriveReconnectedHandler = () => void;

const driveReconnectedHandlers = new Set<DriveReconnectedHandler>();

export const subscribeDriveReconnected = (
  handler: DriveReconnectedHandler
): (() => void) => {
  driveReconnectedHandlers.add(handler);
  return () => {
    driveReconnectedHandlers.delete(handler);
  };
};

export const notifyDriveReconnected = (): void => {
  const snapshot = Array.from(driveReconnectedHandlers);
  for (const handler of snapshot) {
    try {
      handler();
    } catch (err) {
      logError('driveAuthErrors.reconnectHandler', err);
    }
  }
};

export const __resetDriveAuthErrorsForTests = (): void => {
  driveAuthErrorHandler = null;
  driveAuthErrorLatched = false;
  lastSeenToken = null;
  lastReconnectPromptAt = -Infinity;
  driveReconnectedHandlers.clear();
};
