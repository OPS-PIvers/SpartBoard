import { useEffect } from 'react';
import { activeReloadBlockers } from '@/utils/reloadBlockers';
import {
  reloadedRecently,
  reloadMomentVerdict,
  type ReloadMomentInput,
} from '@/utils/reloadSafety';

const CHECK_EVERY_MS = 15_000;
const ATTEMPT_KEY = 'force-reload-attempt';
const INPUT_EVENTS = [
  'pointerdown',
  'pointermove',
  'keydown',
  'wheel',
  'touchstart',
] as const;

const readAttempt = (): { minBuild: number; at: number } | null => {
  try {
    const raw = sessionStorage.getItem(ATTEMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { minBuild?: unknown; at?: unknown };
    return typeof parsed.minBuild === 'number' && typeof parsed.at === 'number'
      ? { minBuild: parsed.minBuild, at: parsed.at }
      : null;
  } catch {
    return null;
  }
};

const writeAttempt = (minBuild: number, at: number): boolean => {
  try {
    sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify({ minBuild, at }));
    return true;
  } catch {
    // Without storage the loop guard can't hold, so don't force the reload.
    return false;
  }
};

const isEditable = (el: Element | null): boolean => {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) {
    const passive = ['button', 'checkbox', 'radio', 'range', 'submit', 'reset'];
    return !el.readOnly && !passive.includes(el.type);
  }
  return el instanceof HTMLSelectElement;
};

/** Reads the page's state for the safe-moment check. */
export const readReloadMoment = (
  hiddenSince: number | null,
  lastInputAt: number,
  now: number
): ReloadMomentInput => ({
  hidden: document.visibilityState === 'hidden',
  hiddenForMs: hiddenSince === null ? 0 : now - hiddenSince,
  idleForMs: now - lastInputAt,
  blockers: activeReloadBlockers(),
  dialogOpen:
    document.querySelector('[aria-modal="true"], dialog[open]') !== null,
  editingFocused: isEditable(document.activeElement),
  fullscreen: document.fullscreenElement != null,
  mediaPlaying: Array.from(document.querySelectorAll('video, audio')).some(
    (m) => m instanceof HTMLMediaElement && !m.paused && !m.ended
  ),
  hasEmbed: document.querySelector('iframe') !== null,
});

/** Reloads a must-reload tab at the first safe moment; until then the update prompt stays up. */
export const useForceReload = ({
  enabled,
  mustReload,
  servedMinBuild,
}: {
  enabled: boolean;
  mustReload: boolean;
  servedMinBuild: number | null;
}): void => {
  useEffect(() => {
    if (!enabled || !mustReload || servedMinBuild === null) return undefined;
    if (reloadedRecently(readAttempt(), servedMinBuild, Date.now()))
      return undefined;

    let lastInputAt = Date.now();
    let hiddenSince: number | null =
      document.visibilityState === 'hidden' ? Date.now() : null;
    let done = false;

    const check = () => {
      if (done) return;
      const now = Date.now();
      const verdict = reloadMomentVerdict(
        readReloadMoment(hiddenSince, lastInputAt, now)
      );
      if (!verdict.safe) return;
      done = true;
      if (writeAttempt(servedMinBuild, now)) window.location.reload();
    };
    const onInput = () => {
      lastInputAt = Date.now();
    };
    const onVisibility = () => {
      hiddenSince = document.visibilityState === 'hidden' ? Date.now() : null;
    };

    INPUT_EVENTS.forEach((type) =>
      window.addEventListener(type, onInput, { passive: true, capture: true })
    );
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      clearInterval(timer);
      INPUT_EVENTS.forEach((type) =>
        window.removeEventListener(type, onInput, { capture: true })
      );
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, mustReload, servedMinBuild]);
};
