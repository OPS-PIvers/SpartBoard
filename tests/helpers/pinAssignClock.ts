import { afterEach, beforeEach, vi } from 'vitest';

const ASSIGN_TEST_NOW = new Date(2026, 10, 18, 12, 0);

export function pinAssignClock(at: Date = ASSIGN_TEST_NOW): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}
