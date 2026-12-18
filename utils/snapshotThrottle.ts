export const RESPONSES_THROTTLE_MS = 200;

export interface LeadingTrailingThrottle<T> {
  push: (value: T) => void;
  flush: () => void;
  cancel: () => void;
}

export function createLeadingTrailingThrottle<T>(
  apply: (value: T) => void,
  intervalMs: number
): LeadingTrailingThrottle<T> {
  let pending: T;
  let hasPending = false;
  let throttleTimer: ReturnType<typeof setTimeout> | null = null;

  const flush = (): void => {
    if (throttleTimer) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    if (hasPending) {
      const value = pending;
      hasPending = false;
      apply(value);
    }
  };

  const push = (value: T): void => {
    if (throttleTimer) {
      pending = value;
      hasPending = true;
    } else {
      apply(value);
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        if (hasPending) {
          const buffered = pending;
          hasPending = false;
          apply(buffered);
        }
      }, intervalMs);
    }
  };

  const cancel = (): void => {
    if (throttleTimer) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    hasPending = false;
  };

  return { push, flush, cancel };
}
