import { useEffect } from 'react';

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
      reasons.push('unsaved-edits');
    }
  }
  return reasons;
};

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
