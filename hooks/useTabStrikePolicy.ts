import { useCallback, useEffect, useState } from 'react';
import {
  useTabAwayTracker,
  type TabAwayState,
  type UseTabAwayTrackerArgs,
} from '@/hooks/useTabAwayTracker';
import {
  getEffectiveTabAwayRule,
  type TabAwayRule,
} from '@/utils/tabAwayLimit';
import {
  getEffectiveTabWarningThreshold,
  hasReachedTabWarningThreshold,
} from '@/utils/tabWarningThreshold';
import { logError } from '@/utils/logError';

export type TabAutoSubmitReason = 'strikes' | 'post-unlock' | 'away';

export interface TabStrikeRules {
  threshold: number | 'off';
  rule: TabAwayRule | null;
}

export function resolveTabStrikeRules(input: {
  settings:
    | {
        tabWarningThreshold?: number | 'off';
        tabAwayLimitSeconds?: number;
        tabAwayAutoSubmit?: boolean;
      }
    | null
    | undefined;
  override?: {
    tabWarningThreshold?: number | 'off';
    tabAwayLimit?: number | 'off';
  } | null;
  live?: boolean;
}): TabStrikeRules {
  const { settings, override, live = false } = input;
  if (!settings) return { threshold: 'off', rule: null };
  const threshold = live
    ? 'off'
    : getEffectiveTabWarningThreshold(
        settings.tabWarningThreshold,
        override?.tabWarningThreshold
      );
  const rule = getEffectiveTabAwayRule(settings, override?.tabAwayLimit);
  return {
    threshold,
    rule: live && rule ? { ...rule, autoSubmit: false } : rule,
  };
}

export interface UseTabStrikePolicyArgs extends Omit<
  UseTabAwayTrackerArgs,
  'onLeave' | 'limitMs' | 'autoSubmit' | 'onAwayTooLong'
> {
  rules: TabStrikeRules;
  warn: boolean;
  serverCount: number;
  resetKey?: unknown;
  countStrike: (current: number) => Promise<number>;
  oneExitLeft?: boolean;
  submit: (reason: TabAutoSubmitReason) => Promise<boolean | void>;
  onSubmitted?: (reason: TabAutoSubmitReason) => void | Promise<void>;
}

export interface TabStrikePolicy {
  away: TabAwayState | null;
  warningOpen: boolean;
  warningCount: number;
  rules: TabStrikeRules;
  dismiss: () => void;
  handedOff: boolean;
}

export function useTabStrikePolicy(
  args: UseTabStrikePolicyArgs
): TabStrikePolicy {
  const {
    rules,
    warn,
    serverCount,
    resetKey,
    countStrike,
    oneExitLeft,
    submit,
    onSubmitted,
    ...trackerArgs
  } = args;
  const [warningOpen, setWarningOpen] = useState(false);
  const [localCount, setLocalCount] = useState(0);
  const [seenReset, setSeenReset] = useState(resetKey);
  if (seenReset !== resetKey) {
    setSeenReset(resetKey);
    setLocalCount(0);
    setWarningOpen(false);
  }

  const runSubmit = useCallback(
    (reason: TabAutoSubmitReason, after?: () => void) =>
      submit(reason)
        .then((submitted) => {
          if (submitted !== false) return onSubmitted?.(reason);
        })
        .catch((err: unknown) =>
          logError('useTabStrikePolicy.submit', err, { reason })
        )
        .finally(after),
    [submit, onSubmitted]
  );

  const tracker = useTabAwayTracker({
    ...trackerArgs,
    resetKey,
    onLeave: async () => {
      if (!warn) return false;
      let total: number;
      try {
        total = await countStrike(Math.max(serverCount, localCount));
      } catch (err) {
        logError('useTabStrikePolicy.countStrike', err);
        setWarningOpen(true);
        return false;
      }
      setLocalCount(total);
      if (oneExitLeft) {
        setWarningOpen(false);
        void runSubmit('post-unlock', tracker.release);
        return true;
      }
      setWarningOpen(true);
      if (!hasReachedTabWarningThreshold(total, rules.threshold)) return false;
      setTimeout(() => void runSubmit('strikes'), 100);
      return true;
    },
    onExitClosed: (outcome, ms) => {
      trackerArgs.onExitClosed?.(outcome, ms);
      if (!warn) tracker.release();
    },
    limitMs: rules.rule?.limitMs ?? null,
    autoSubmit: warn && (rules.rule?.autoSubmit ?? false),
    onAwayTooLong: () => {
      setWarningOpen(true);
      void runSubmit('away', tracker.release);
    },
  });

  const { resume, release } = tracker;
  useEffect(() => {
    release();
  }, [resetKey, release]);
  const dismiss = useCallback(() => {
    setWarningOpen(false);
    resume();
  }, [resume]);

  return {
    away: tracker.away,
    warningOpen,
    warningCount: Math.max(serverCount, localCount),
    rules,
    dismiss,
    handedOff: tracker.handedOff,
  };
}
