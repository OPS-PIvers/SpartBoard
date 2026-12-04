import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useTabAwayTracker,
  type UseTabAwayTrackerArgs,
} from '@/hooks/useTabAwayTracker';
import { TAB_EXITS_MAX, type TabExit } from '@/types';
import {
  isHandedOff,
  markHandedOff,
  markPopOutPending,
  resetHandOffForTests,
} from '@/utils/attemptHandOff';
import {
  PERMISSION_PROMPT_MAX_MS,
  beginPermissionPrompt,
  resetPermissionPromptForTests,
} from '@/utils/permissionPrompt';

let hasFocus = true;
let visibility: DocumentVisibilityState = 'visible';

function leave() {
  hasFocus = false;
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
}

function comeBack() {
  hasFocus = true;
  visibility = 'visible';
  act(() => {
    vi.advanceTimersByTime(250);
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function setup(overrides: Partial<UseTabAwayTrackerArgs> = {}) {
  const saveExits = vi.fn<(exits: TabExit[]) => Promise<void>>(() =>
    Promise.resolve()
  );
  const onLeave = vi.fn(() => Promise.resolve(false));
  const onAwayTooLong = vi.fn();
  const base: UseTabAwayTrackerArgs = {
    enabled: true,
    sessionActive: true,
    ready: true,
    serverExits: [],
    attempt: 0,
    getPosition: () => ({ questionIndex: 2 }),
    onLeave,
    saveExits,
    limitMs: null,
    autoSubmit: false,
    onAwayTooLong,
    ...overrides,
  };
  const hook = renderHook(
    (props: UseTabAwayTrackerArgs) => useTabAwayTracker(props),
    { initialProps: base }
  );
  const lastSaved = () => saveExits.mock.calls.at(-1)?.[0] ?? [];
  return { hook, base, saveExits, onLeave, onAwayTooLong, lastSaved };
}

describe('useTabAwayTracker', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'Date',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
    });
    vi.setSystemTime(1_000_000);
    hasFocus = true;
    visibility = 'visible';
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });
  afterEach(() => {
    resetHandOffForTests();
    resetPermissionPromptForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('logs an open exit on leave and closes it on return', async () => {
    const { hook, onLeave, lastSaved } = setup();
    leave();
    await flush();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(lastSaved()).toEqual([
      { leftAt: 1_000_000, attempt: 0, questionIndex: 2 },
    ]);
    expect(hook.result.current.away?.outcome).toBeNull();

    act(() => {
      vi.advanceTimersByTime(4_000);
    });
    comeBack();
    const [exit] = lastSaved();
    expect(exit.outcome).toBe('returned');
    expect(exit.durationMs).toBeGreaterThanOrEqual(4_000);
    expect(exit.durationMs).toBeLessThan(4_600);
    expect(exit.returnedAt).toBeGreaterThan(exit.leftAt);
    expect(hook.result.current.away?.outcome).toBe('returned');
  });

  it('starts the log over from the server copy after a reset', async () => {
    const { hook, base, lastSaved } = setup({ resetKey: 0 });
    leave();
    await flush();
    comeBack();
    act(() => {
      hook.result.current.release();
      vi.advanceTimersByTime(2_000);
    });
    hook.rerender({ ...base, resetKey: 1, serverExits: [] });
    leave();
    await flush();
    expect(lastSaved()).toHaveLength(1);
  });

  it('keeps an exit logged on a hidden mount', async () => {
    hasFocus = false;
    visibility = 'hidden';
    const { lastSaved } = setup({ resetKey: 0 });
    await flush();
    comeBack();
    expect(lastSaved()).toHaveLength(1);
    expect(lastSaved()[0].outcome).toBe('returned');
  });

  it('closes the exit as auto-submitted when the leave ends the attempt', async () => {
    const { onLeave, lastSaved } = setup();
    onLeave.mockResolvedValueOnce(true);
    leave();
    await flush();
    const [exit] = lastSaved();
    expect(exit.outcome).toBe('auto-submitted');
    expect(exit.returnedAt).toBeUndefined();
  });

  it('submits at the away limit when auto-submit is on', async () => {
    const { onAwayTooLong, lastSaved } = setup({
      limitMs: 10_000,
      autoSubmit: true,
    });
    leave();
    await flush();
    act(() => {
      vi.advanceTimersByTime(9_500);
    });
    expect(onAwayTooLong).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(onAwayTooLong).toHaveBeenCalledTimes(1);
    expect(lastSaved()[0]).toMatchObject({
      durationMs: 10_000,
      outcome: 'auto-submitted',
    });
  });

  it('logs over-limit when the limit passes with auto-submit off', async () => {
    const { onAwayTooLong, lastSaved } = setup({ limitMs: 10_000 });
    leave();
    await flush();
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    comeBack();
    expect(onAwayTooLong).not.toHaveBeenCalled();
    expect(lastSaved()[0].outcome).toBe('over-limit');
  });

  it('closes an open exit as session-ended when the session stops', async () => {
    const { hook, base, lastSaved } = setup();
    leave();
    await flush();
    hook.rerender({ ...base, enabled: false, sessionActive: false });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(lastSaved()[0].outcome).toBe('session-ended');
  });

  it('does not count a second exit until the warning is released', async () => {
    const { hook, onLeave } = setup();
    leave();
    await flush();
    comeBack();
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    leave();
    await flush();
    expect(onLeave).toHaveBeenCalledTimes(1);

    comeBack();
    act(() => hook.result.current.release());
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    leave();
    await flush();
    expect(onLeave).toHaveBeenCalledTimes(2);
  });

  it('stops appending at the cap but still counts the warning', async () => {
    const full = Array.from({ length: TAB_EXITS_MAX }, (_, i) => ({
      leftAt: i,
      attempt: 0,
      durationMs: 1,
      outcome: 'returned' as const,
    }));
    const { onLeave, saveExits } = setup({ serverExits: full });
    leave();
    await flush();
    comeBack();
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(saveExits).not.toHaveBeenCalled();
  });

  it('reports every closed exit, past the cap too, for time away counts', async () => {
    const full = Array.from({ length: TAB_EXITS_MAX }, (_, i) => ({
      leftAt: i,
      attempt: 0,
      durationMs: 1,
      outcome: 'returned' as const,
    }));
    const onExitClosed = vi.fn();
    const { saveExits } = setup({ serverExits: full, onExitClosed });
    leave();
    await flush();
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    comeBack();
    expect(saveExits).not.toHaveBeenCalled();
    expect(onExitClosed).toHaveBeenCalledTimes(1);
    expect(onExitClosed.mock.calls[0][0]).toBe('returned');
    expect(onExitClosed.mock.calls[0][1]).toBeGreaterThanOrEqual(3_000);
  });

  describe('reopen check', () => {
    const stale: TabExit = { leftAt: 1_000_000 - 60_000, attempt: 0 };

    it('submits when an unfinished exit is past the limit', () => {
      const { onAwayTooLong, lastSaved } = setup({
        serverExits: [stale],
        limitMs: 30_000,
        autoSubmit: true,
      });
      expect(onAwayTooLong).toHaveBeenCalledTimes(1);
      expect(lastSaved()[0]).toMatchObject({
        durationMs: 30_000,
        outcome: 'auto-submitted',
      });
    });

    it('closes an unfinished exit as returned when there is no limit', () => {
      const { onAwayTooLong, lastSaved } = setup({ serverExits: [stale] });
      expect(onAwayTooLong).not.toHaveBeenCalled();
      expect(lastSaved()[0]).toMatchObject({
        durationMs: 60_000,
        returnedAt: 1_000_000,
        outcome: 'returned',
      });
    });

    it('never submits a new attempt for an exit from an earlier one', () => {
      const { onAwayTooLong, lastSaved } = setup({
        serverExits: [stale],
        attempt: 1,
        limitMs: 30_000,
        autoSubmit: true,
      });
      expect(onAwayTooLong).not.toHaveBeenCalled();
      expect(lastSaved()[0].outcome).toBe('over-limit');
    });
  });

  describe('fullscreen required', () => {
    let fullscreenElement: Element | null = null;
    let requestFullscreen: ReturnType<typeof vi.fn<() => Promise<void>>>;
    const setFullscreen = (on: boolean) =>
      act(() => {
        fullscreenElement = on ? document.documentElement : null;
        document.dispatchEvent(new Event('fullscreenchange'));
      });
    beforeEach(() => {
      fullscreenElement = document.documentElement;
      Object.defineProperty(document, 'fullscreenEnabled', {
        configurable: true,
        get: () => true,
      });
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => fullscreenElement,
      });
      requestFullscreen = vi.fn(() => {
        setFullscreen(true);
        return Promise.resolve();
      });
      document.documentElement.requestFullscreen = requestFullscreen;
    });

    it('counts leaving fullscreen as an exit', async () => {
      const { onLeave, lastSaved } = setup({ fullscreenRequired: true });
      setFullscreen(false);
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(lastSaved()).toEqual([
        { leftAt: 1_000_000, attempt: 0, questionIndex: 2 },
      ]);
    });

    it('ignores leaving fullscreen on an iPad, where focusing an answer box drops it', async () => {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
        'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15'
      );
      Object.defineProperty(navigator, 'maxTouchPoints', {
        configurable: true,
        get: () => 5,
      });
      const { onLeave } = setup({ fullscreenRequired: true });
      Reflect.deleteProperty(navigator, 'maxTouchPoints');
      setFullscreen(false);
      await flush();
      expect(onLeave).not.toHaveBeenCalled();
    });

    it('ignores leaving fullscreen when the page does not require it', async () => {
      const { onLeave } = setup();
      setFullscreen(false);
      await flush();
      expect(onLeave).not.toHaveBeenCalled();
    });

    it('keeps the exit open until fullscreen is back, then resume reopens it', async () => {
      const { hook, lastSaved } = setup({
        fullscreenRequired: true,
        limitMs: 30_000,
        autoSubmit: true,
      });
      leave();
      setFullscreen(false);
      await flush();
      act(() => {
        vi.advanceTimersByTime(3_000);
      });
      comeBack();
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      expect(hook.result.current.away?.outcome).toBeNull();
      expect(lastSaved()).toHaveLength(1);

      act(() => hook.result.current.resume());
      await flush();
      expect(requestFullscreen).toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(500);
      });
      const [exit] = lastSaved();
      expect(exit.outcome).toBe('returned');
      expect(exit.durationMs).toBeGreaterThanOrEqual(5_000);
    });

    it('keeps the exit open when the fullscreen exit arrives just after the tab is visible again', async () => {
      const { hook, onLeave } = setup({ fullscreenRequired: true });
      leave();
      await flush();
      hasFocus = true;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        vi.advanceTimersByTime(5);
      });
      setFullscreen(false);
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      expect(hook.result.current.away?.outcome).toBeNull();
      expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('submits at the away limit while the student stays out of fullscreen', async () => {
      const { onAwayTooLong } = setup({
        fullscreenRequired: true,
        limitMs: 10_000,
        autoSubmit: true,
      });
      setFullscreen(false);
      await flush();
      act(() => {
        vi.advanceTimersByTime(10_250);
      });
      expect(onAwayTooLong).toHaveBeenCalledTimes(1);
    });

    it('closes a tab exit on return before the student ever entered fullscreen', async () => {
      fullscreenElement = null;
      const { onLeave, lastSaved } = setup({ fullscreenRequired: true });
      leave();
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      comeBack();
      act(() => {
        vi.advanceTimersByTime(250);
      });
      expect(lastSaved()[0].outcome).toBe('returned');
    });
  });

  it('hands off instead of timing out when another tab closes the open exit', async () => {
    const { hook, base, onAwayTooLong, saveExits } = setup({
      limitMs: 30_000,
      autoSubmit: true,
    });
    leave();
    await flush();
    const writes = saveExits.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    hook.rerender({
      ...base,
      serverExits: [
        {
          leftAt: 1_000_000,
          attempt: 0,
          questionIndex: 2,
          returnedAt: 1_005_000,
          durationMs: 5_000,
          outcome: 'returned',
        },
      ],
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(onAwayTooLong).not.toHaveBeenCalled();
    expect(saveExits.mock.calls.length).toBe(writes);
    expect(isHandedOff()).toBe(true);
    expect(hook.result.current.away).toBeNull();
    expect(hook.result.current.handedOff).toBe(true);
  });

  it('ignores leaving once handed off', async () => {
    const { onLeave, saveExits } = setup();
    act(() => {
      markHandedOff();
    });
    leave();
    await flush();
    expect(onLeave).not.toHaveBeenCalled();
    expect(saveExits).not.toHaveBeenCalled();
  });

  it('ignores leaving while waiting for the student to pop out', async () => {
    const { onLeave, saveExits } = setup();
    act(() => {
      markPopOutPending();
    });
    leave();
    await flush();
    expect(onLeave).not.toHaveBeenCalled();
    expect(saveExits).not.toHaveBeenCalled();
    expect(isHandedOff()).toBe(true);
  });

  describe('app permission prompt', () => {
    it('does not count focus lost to a prompt the app asked for', async () => {
      const { onLeave, saveExits } = setup();
      const end = beginPermissionPrompt();
      leave();
      act(() => {
        vi.advanceTimersByTime(3_000);
      });
      hasFocus = true;
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      end();
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      await flush();
      expect(onLeave).not.toHaveBeenCalled();
      expect(saveExits).not.toHaveBeenCalled();
    });

    it('counts a later leave once focus is back from the prompt', async () => {
      const { onLeave } = setup();
      beginPermissionPrompt();
      leave();
      comeBack();
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      leave();
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('counts from the start when focus is still away after the cap', async () => {
      const { onLeave, lastSaved } = setup();
      beginPermissionPrompt();
      leave();
      act(() => {
        vi.advanceTimersByTime(PERMISSION_PROMPT_MAX_MS - 100);
      });
      expect(onLeave).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(lastSaved()).toEqual([
        { leftAt: 1_000_000, attempt: 0, questionIndex: 2 },
      ]);
    });

    it('counts focus still away once the request settles', async () => {
      const { onLeave, lastSaved } = setup();
      const end = beginPermissionPrompt();
      leave();
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      end();
      act(() => {
        vi.advanceTimersByTime(600);
      });
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(lastSaved()[0].leftAt).toBe(1_000_000);
    });

    it('still counts a tab switch while the prompt is open', async () => {
      const { onLeave } = setup();
      beginPermissionPrompt();
      hasFocus = false;
      visibility = 'hidden';
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('back-dates a held focus loss when the page then hides', async () => {
      const { onLeave, lastSaved } = setup();
      beginPermissionPrompt();
      leave();
      act(() => {
        vi.advanceTimersByTime(3_000);
      });
      visibility = 'hidden';
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(lastSaved()[0].leftAt).toBe(1_000_000);
    });

    it('gives no grace to a request made while focus is already away', async () => {
      const { onLeave } = setup();
      hasFocus = false;
      beginPermissionPrompt();
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
    });

    it('drops a held-back loss when tracking pauses', async () => {
      const { hook, base, onLeave, lastSaved } = setup();
      beginPermissionPrompt();
      leave();
      hook.rerender({ ...base, enabled: false });
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      hasFocus = true;
      hook.rerender({ ...base });
      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      leave();
      await flush();
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(lastSaved()[0].leftAt).toBe(1_061_000);
    });
  });
});
