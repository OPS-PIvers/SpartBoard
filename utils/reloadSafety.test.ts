import { describe, it, expect, afterEach } from 'vitest';
import {
  HIDDEN_RELOAD_AFTER_MS,
  IDLE_RELOAD_AFTER_MS,
  RELOAD_RETRY_WINDOW_MS,
  isBelowMinBuild,
  reloadMomentVerdict,
  reloadedRecently,
  type ReloadMomentInput,
} from './reloadSafety';
import {
  __resetReloadBlockersForTests,
  activeReloadBlockers,
  registerReloadBlocker,
} from './reloadBlockers';

const quietHidden: ReloadMomentInput = {
  hidden: true,
  hiddenForMs: HIDDEN_RELOAD_AFTER_MS,
  idleForMs: 0,
  blockers: [],
  dialogOpen: false,
  editingFocused: false,
  fullscreen: false,
  mediaPlaying: false,
  hasEmbed: false,
};
const idleVisible: ReloadMomentInput = {
  ...quietHidden,
  hidden: false,
  hiddenForMs: 0,
  idleForMs: IDLE_RELOAD_AFTER_MS,
};

describe('reloadMomentVerdict', () => {
  it('reloads a tab hidden long enough', () => {
    expect(reloadMomentVerdict(quietHidden)).toEqual({
      safe: true,
      via: 'hidden',
    });
  });

  it('waits for a tab that was only just hidden', () => {
    expect(
      reloadMomentVerdict({
        ...quietHidden,
        hiddenForMs: HIDDEN_RELOAD_AFTER_MS - 1,
      })
    ).toEqual({ safe: false, reason: 'just-hidden' });
  });

  it('reloads a visible tab only after the idle window', () => {
    expect(reloadMomentVerdict(idleVisible)).toEqual({
      safe: true,
      via: 'idle',
    });
    expect(
      reloadMomentVerdict({
        ...idleVisible,
        idleForMs: IDLE_RELOAD_AFTER_MS - 1,
      })
    ).toEqual({ safe: false, reason: 'in-use' });
  });

  it.each([
    [
      'unsaved board',
      { blockers: ['unsaved-board' as const] },
      'unsaved-board',
    ],
    ['dirty editor', { blockers: ['unsaved-edits' as const] }, 'unsaved-edits'],
    ['live quiz', { blockers: ['live-quiz' as const] }, 'live-quiz'],
    ['open dialog', { dialogOpen: true }, 'dialog-open'],
    ['focused field', { editingFocused: true }, 'editing'],
    ['fullscreen', { fullscreen: true }, 'fullscreen'],
    ['playing media', { mediaPlaying: true }, 'media-playing'],
  ])('never reloads with a %s, hidden or idle', (_label, patch, reason) => {
    expect(reloadMomentVerdict({ ...quietHidden, ...patch })).toEqual({
      safe: false,
      reason,
    });
    expect(reloadMomentVerdict({ ...idleVisible, ...patch })).toEqual({
      safe: false,
      reason,
    });
  });

  it('reloads a page with an embed only once it is hidden', () => {
    expect(reloadMomentVerdict({ ...idleVisible, hasEmbed: true })).toEqual({
      safe: false,
      reason: 'embed-visible',
    });
    expect(reloadMomentVerdict({ ...quietHidden, hasEmbed: true }).safe).toBe(
      true
    );
  });
});

describe('isBelowMinBuild', () => {
  it('is true only when the served minimum build is higher', () => {
    expect(isBelowMinBuild(0, 1)).toBe(true);
    expect(isBelowMinBuild(1, 1)).toBe(false);
    expect(isBelowMinBuild(2, 1)).toBe(false);
  });

  it('ignores a version file without a valid minimum build', () => {
    expect(isBelowMinBuild(0, undefined)).toBe(false);
    expect(isBelowMinBuild(0, null)).toBe(false);
    expect(isBelowMinBuild(0, '3')).toBe(false);
    expect(isBelowMinBuild(0, 1.5)).toBe(false);
  });
});

describe('reloadedRecently', () => {
  const now = 1_000_000;
  it('holds back a second reload for the same minimum build', () => {
    expect(reloadedRecently({ minBuild: 2, at: now - 1000 }, 2, now)).toBe(
      true
    );
  });
  it('allows one after the window or for a newer minimum build', () => {
    expect(
      reloadedRecently(
        { minBuild: 2, at: now - RELOAD_RETRY_WINDOW_MS },
        2,
        now
      )
    ).toBe(false);
    expect(reloadedRecently({ minBuild: 2, at: now }, 3, now)).toBe(false);
    expect(reloadedRecently(null, 2, now)).toBe(false);
  });
});

describe('reload blockers', () => {
  afterEach(() => __resetReloadBlockersForTests());

  it('reports registered reasons until unregistered', () => {
    const off = registerReloadBlocker(() => 'live-session');
    registerReloadBlocker(() => null);
    expect(activeReloadBlockers()).toEqual(['live-session']);
    off();
    expect(activeReloadBlockers()).toEqual([]);
  });

  it('treats a check that throws as blocking', () => {
    registerReloadBlocker(() => {
      throw new Error('boom');
    });
    expect(activeReloadBlockers()).toHaveLength(1);
  });
});
