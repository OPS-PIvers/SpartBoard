import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  setGlobalPermissionsErrorHandler,
  reportGlobalPermissionsError,
  __resetGlobalPermissionsErrorsForTests,
} from '@/utils/globalPermissionsErrors';

describe('globalPermissionsErrors', () => {
  beforeEach(() => {
    __resetGlobalPermissionsErrorsForTests();
  });

  it('dispatches through the registered handler and returns true', () => {
    const handler = vi.fn();
    setGlobalPermissionsErrorHandler(handler);
    expect(reportGlobalPermissionsError()).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('fires the handler exactly once per session (latch)', () => {
    const handler = vi.fn();
    setGlobalPermissionsErrorHandler(handler);
    expect(reportGlobalPermissionsError()).toBe(true);
    expect(reportGlobalPermissionsError()).toBe(false);
    expect(reportGlobalPermissionsError()).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns false and does not latch when no handler is registered', () => {
    expect(reportGlobalPermissionsError()).toBe(false);

    const handler = vi.fn();
    setGlobalPermissionsErrorHandler(handler);
    expect(reportGlobalPermissionsError()).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('stops firing after the handler is cleared with null', () => {
    const handler = vi.fn();
    setGlobalPermissionsErrorHandler(handler);
    setGlobalPermissionsErrorHandler(null);
    expect(reportGlobalPermissionsError()).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it('__resetForTests clears both the handler and the latch', () => {
    const first = vi.fn();
    setGlobalPermissionsErrorHandler(first);
    reportGlobalPermissionsError();
    expect(first).toHaveBeenCalledTimes(1);

    __resetGlobalPermissionsErrorsForTests();

    expect(reportGlobalPermissionsError()).toBe(false);

    const second = vi.fn();
    setGlobalPermissionsErrorHandler(second);
    expect(reportGlobalPermissionsError()).toBe(true);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
