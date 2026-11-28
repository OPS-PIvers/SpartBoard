import type { ReloadBlockReason } from './reloadBlockers';

// A hidden tab reloads after this long hidden; a visible one after this long with no input.
export const HIDDEN_RELOAD_AFTER_MS = 60_000;
export const IDLE_RELOAD_AFTER_MS = 15 * 60_000;
// One forced reload per minimum build per tab within this window, so a stale CDN can't loop it.
export const RELOAD_RETRY_WINDOW_MS = 10 * 60_000;

export interface ReloadMomentInput {
  hidden: boolean;
  hiddenForMs: number;
  idleForMs: number;
  blockers: readonly ReloadBlockReason[];
  dialogOpen: boolean;
  editingFocused: boolean;
  fullscreen: boolean;
  mediaPlaying: boolean;
  /** Embeds can play video we can't see, so a visible page with one only reloads when hidden. */
  hasEmbed: boolean;
}

export type ReloadMomentVerdict =
  { safe: true; via: 'hidden' | 'idle' } | { safe: false; reason: string };

export const reloadMomentVerdict = (
  input: ReloadMomentInput
): ReloadMomentVerdict => {
  if (input.blockers.length > 0)
    return { safe: false, reason: input.blockers[0] };
  if (input.dialogOpen) return { safe: false, reason: 'dialog-open' };
  if (input.editingFocused) return { safe: false, reason: 'editing' };
  if (input.fullscreen) return { safe: false, reason: 'fullscreen' };
  if (input.mediaPlaying) return { safe: false, reason: 'media-playing' };
  if (input.hidden) {
    return input.hiddenForMs >= HIDDEN_RELOAD_AFTER_MS
      ? { safe: true, via: 'hidden' }
      : { safe: false, reason: 'just-hidden' };
  }
  if (input.hasEmbed) return { safe: false, reason: 'embed-visible' };
  return input.idleForMs >= IDLE_RELOAD_AFTER_MS
    ? { safe: true, via: 'idle' }
    : { safe: false, reason: 'in-use' };
};

/** True when this tab already force-reloaded for `minBuild` recently. */
export const reloadedRecently = (
  lastAttempt: { minBuild: number; at: number } | null,
  minBuild: number,
  now: number
): boolean =>
  lastAttempt !== null &&
  lastAttempt.minBuild === minBuild &&
  now - lastAttempt.at < RELOAD_RETRY_WINDOW_MS;

/** A build must reload when the served minimum build is above the one it was built with. */
export const isBelowMinBuild = (
  ownMinBuild: number,
  servedMinBuild: unknown
): boolean =>
  typeof servedMinBuild === 'number' &&
  Number.isInteger(servedMinBuild) &&
  servedMinBuild > ownMinBuild;
