import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useForceReload, readReloadMoment } from './useForceReload';
import {
  __resetReloadBlockersForTests,
  registerReloadBlocker,
} from '@/utils/reloadBlockers';
import { HIDDEN_RELOAD_AFTER_MS } from '@/utils/reloadSafety';

const reload = vi.fn();
let visibility: DocumentVisibilityState = 'visible';

const hideTab = () => {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('useForceReload', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reload.mockReset();
    sessionStorage.clear();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(
      () => visibility
    );
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });
  });
  afterEach(() => {
    __resetReloadBlockersForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const run = (enabled = true, mustReload = true) =>
    renderHook(() =>
      useForceReload({ enabled, mustReload, servedMinBuild: 1 })
    );

  it('reloads once the tab has been hidden long enough', () => {
    run();
    hideTab();
    vi.advanceTimersByTime(HIDDEN_RELOAD_AFTER_MS + 15_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the flag is off or the release is ordinary', () => {
    run(false, true);
    run(true, false);
    hideTab();
    vi.advanceTimersByTime(HIDDEN_RELOAD_AFTER_MS * 3);
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits while a blocker is registered, then reloads when it clears', () => {
    const off = registerReloadBlocker(() => 'unsaved-board');
    run();
    hideTab();
    vi.advanceTimersByTime(HIDDEN_RELOAD_AFTER_MS * 3);
    expect(reload).not.toHaveBeenCalled();
    off();
    vi.advanceTimersByTime(15_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps a visible tab that is in use', () => {
    run();
    for (let i = 0; i < 80; i++) {
      window.dispatchEvent(new Event('pointerdown'));
      vi.advanceTimersByTime(15_000);
    }
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads while a dialog is open', () => {
    document.body.innerHTML = '<div aria-modal="true" data-main-menu></div>';
    expect(readReloadMoment(1000, 0, 0).dialogOpen).toBe(false);
    document.body.innerHTML = '<div aria-modal="true"></div>';
    run();
    hideTab();
    vi.advanceTimersByTime(HIDDEN_RELOAD_AFTER_MS * 3);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload again for the same minimum build right after a reload', () => {
    sessionStorage.setItem(
      'force-reload-attempt',
      JSON.stringify({ minBuild: 1, at: Date.now() })
    );
    run();
    hideTab();
    vi.advanceTimersByTime(HIDDEN_RELOAD_AFTER_MS * 3);
    expect(reload).not.toHaveBeenCalled();
  });
});
