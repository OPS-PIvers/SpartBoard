import type { TabExit } from '@/types';
import { formatAwayDuration } from '@/utils/tabAwayLimit';

export type TabExitStatus =
  | 'returned'
  | 'over-limit'
  | 'auto-submitted'
  | 'session-ended'
  | 'submitted-away'
  | 'away-now';

export const TAB_EXIT_STATUS_LABEL: Record<TabExitStatus, string> = {
  returned: 'Returned',
  'over-limit': 'Over limit',
  'auto-submitted': 'Auto-submitted',
  'session-ended': 'Session ended',
  'submitted-away': 'Submitted while away',
  'away-now': 'Away now',
};

export interface TabExitRow {
  leftAt: number;
  on: string;
  awayMs: number | null;
  status: TabExitStatus;
}

interface ResponseContext {
  completed: boolean;
  sessionEnded: boolean;
  now: number;
}

export function openTabExit(exits: TabExit[] | undefined): TabExit | null {
  const last = exits?.[exits.length - 1];
  return last && !last.outcome ? last : null;
}

export function describeTabExit(
  exit: TabExit,
  ctx: ResponseContext
): TabExitRow {
  const on =
    typeof exit.questionIndex === 'number'
      ? `Q${exit.questionIndex + 1}`
      : typeof exit.videoTime === 'number'
        ? formatAwayDuration(exit.videoTime * 1000)
        : '';
  if (exit.outcome) {
    return {
      leftAt: exit.leftAt,
      on,
      awayMs: exit.durationMs ?? null,
      status: exit.outcome,
    };
  }
  if (ctx.sessionEnded) {
    return { leftAt: exit.leftAt, on, awayMs: null, status: 'session-ended' };
  }
  if (ctx.completed) {
    return { leftAt: exit.leftAt, on, awayMs: null, status: 'submitted-away' };
  }
  return {
    leftAt: exit.leftAt,
    on,
    awayMs: Math.max(0, ctx.now - exit.leftAt),
    status: 'away-now',
  };
}

export function totalAwayMs(rows: TabExitRow[]): number {
  return rows.reduce((sum, row) => sum + (row.awayMs ?? 0), 0);
}

export function formatTabAwayTotal(exits: TabExit[] | undefined): string {
  if (!exits || exits.length === 0) return '';
  const ms = exits.reduce((sum, e) => sum + (e.durationMs ?? 0), 0);
  return formatAwayDuration(ms);
}
