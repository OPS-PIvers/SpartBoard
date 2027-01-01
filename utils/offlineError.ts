const OFFLINE_ERROR_CODES = new Set(['unavailable', 'deadline-exceeded']);

export const isOfflineError = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && OFFLINE_ERROR_CODES.has(code);
};
