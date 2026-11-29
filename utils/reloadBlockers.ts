import { useEffect } from 'react';

// Why a forced reload must wait; each check returns a reason or null at the moment of the check.
export type ReloadBlockReason =
  | 'unsaved-board'
  | 'running-widget'
  | 'unsaved-edits'
  | 'recording'
  | 'live-session'
  | 'live-quiz'
  | 'live-video'
  | 'present-window';

type ReloadBlockCheck = () => ReloadBlockReason | null;

const checks = new Set<ReloadBlockCheck>();

/** Registers a check the forced reload asks before it runs; returns the unregister function. */
export const registerReloadBlocker = (
  check: ReloadBlockCheck
): (() => void) => {
  checks.add(check);
  return () => {
    checks.delete(check);
  };
};

export const activeReloadBlockers = (): ReloadBlockReason[] => {
  const reasons: ReloadBlockReason[] = [];
  for (const check of checks) {
    try {
      const reason = check();
      if (reason) reasons.push(reason);
    } catch {
      // A check that throws can't vouch for its state, so it blocks.
      reasons.push('unsaved-edits');
    }
  }
  return reasons;
};

/** Blocks a forced reload while `active` is true. */
export const useBlockReload = (
  active: boolean,
  reason: ReloadBlockReason
): void => {
  useEffect(() => {
    if (!active) return undefined;
    return registerReloadBlocker(() => reason);
  }, [active, reason]);
};

export const __resetReloadBlockersForTests = (): void => {
  checks.clear();
};
