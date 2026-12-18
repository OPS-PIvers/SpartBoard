import type { ReloadBlockReason } from './reloadBlockers';

export const HIDDEN_RELOAD_AFTER_MS = 60_000;
export const IDLE_RELOAD_AFTER_MS = 15 * 60_000;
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

export const reloadedRecently = (
  lastAttempt: { minBuild: number; at: number } | null,
  minBuild: number,
  now: number
): boolean =>
  lastAttempt !== null &&
  lastAttempt.minBuild === minBuild &&
  now - lastAttempt.at < RELOAD_RETRY_WINDOW_MS;

export const isBelowMinBuild = (
  ownMinBuild: number,
  servedMinBuild: unknown
): boolean =>
  typeof servedMinBuild === 'number' &&
  Number.isInteger(servedMinBuild) &&
  servedMinBuild > ownMinBuild;
