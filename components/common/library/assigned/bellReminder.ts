import type { AssignmentKind } from '@/types';
import type { AssignedStatus } from '@/utils/assignedStatus';

/** One assignment the bell reminder watches; `key` is unique across kinds. */
export interface BellSource {
  key: string;
  kind: AssignmentKind;
  id: string;
  title: string;
  status: AssignedStatus;
  /** The kind can schedule students for later after a close (M4). */
  canMakeUp: boolean;
}

/** One assignment and class on a card; a null class key is a single-line assignment. */
export interface BellEntry {
  sourceKey: string;
  kind: AssignmentKind;
  id: string;
  title: string;
  classKey: string | null;
  classLabel: string;
  /** Its dismissal key: Keep open, Dismiss, or left unticked on Close. */
  dismissKey: string;
}

/** B1 bell rang on open work, B3 a scheduled close, B4 open since an earlier day. */
export type BellCardKind = 'bell' | 'clock' | 'stale';

export interface BellCard {
  kind: BellCardKind;
  /** The class the card is about; null on a stale card, which can span classes. */
  classLabel: string | null;
  entries: BellEntry[];
  /** Stale only: every entry has been open since yesterday at the earliest. */
  sinceYesterday: boolean;
}

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const DAY = 86_400_000;

/** The card to show now, if any: bell first, then a scheduled close, then open from before. */
export function bellCard(
  sources: readonly BellSource[],
  nowMs: number,
  dismissed: ReadonlySet<string>
): BellCard | null {
  const today = dayKey(nowMs);
  const bell: BellEntry[] = [];
  const clock: BellEntry[] = [];
  const stale: (BellEntry & { since: number })[] = [];
  for (const s of sources) {
    for (const c of s.status.classes) {
      const classKey = s.status.singleLine ? null : c.key;
      const label = c.label.trim() || 'This class';
      const entry = (dismissKey: string): BellEntry => ({
        sourceKey: s.key,
        kind: s.kind,
        id: s.id,
        title: s.title,
        classKey,
        classLabel: label,
        dismissKey,
      });
      const at = `${s.key}|${c.key}`;
      if (c.status === 'open' && c.bellRangAt != null) {
        const e = entry(`bell|${today}|${at}`);
        if (!dismissed.has(e.dismissKey)) bell.push(e);
      } else if (
        c.status === 'open' &&
        c.leftOpenSince != null &&
        c.leftOpenSince < startOfDay(nowMs)
      ) {
        const e = entry(`stale|${at}`);
        if (!dismissed.has(e.dismissKey))
          stale.push({ ...e, since: c.leftOpenSince });
      } else if (
        s.canMakeUp &&
        c.status === 'closed' &&
        c.closedBy === 'clock' &&
        c.closedAt != null &&
        c.closedAt <= nowMs &&
        c.closedAt >= startOfDay(nowMs)
      ) {
        const e = entry(`clock|${at}|${c.closedAt}`);
        if (!dismissed.has(e.dismissKey)) clock.push(e);
      }
    }
  }
  const firstClass = (list: BellEntry[]): BellCard | null => {
    if (list.length === 0) return null;
    const label = list[0].classLabel;
    return null as BellCard | null ?? {
      kind: 'bell',
      classLabel: label,
      entries: list.filter((e) => e.classLabel === label),
      sinceYesterday: false,
    };
  };
  const b = firstClass(bell);
  if (b) return b;
  const c = firstClass(clock);
  if (c) return { ...c, kind: 'clock' };
  if (stale.length === 0) return null;
  const yesterday = startOfDay(nowMs) - DAY;
  return {
    kind: 'stale',
    classLabel: null,
    entries: stale.map(({ since: _since, ...e }) => e),
    sinceYesterday: stale.every((e) => e.since >= yesterday),
  };
}

export interface BellCardText {
  title: string;
  body: string | null;
  /** The entry line, when the card lists its entries. */
  entryLine: (e: BellEntry) => string;
  primary: string;
  secondary: string;
}

/** The card's words (ASSIGNED_LIST_AND_PAGE B1, B3, B4). */
export function bellCardText(card: BellCard): BellCardText {
  const one = card.entries.length === 1 ? card.entries[0] : null;
  const label = card.classLabel ?? '';
  switch (card.kind) {
    case 'bell':
      return {
        title: `${label} has ended.`,
        body: one
          ? `${one.title} is still open for ${label}.`
          : `${card.entries.length} assignments are still open for ${label}.`,
        entryLine: (e) => e.title,
        primary: one ? `Close ${label}` : `Close for ${label}`,
        secondary: 'Keep open',
      };
    case 'clock':
      return {
        title: `${label} has ended.`,
        body: one
          ? `${one.title} closed for ${label}.`
          : `${card.entries.length} assignments closed for ${label}.`,
        entryLine: (e) => e.title,
        primary: 'Schedule',
        secondary: 'Dismiss',
      };
    case 'stale':
      return {
        title: card.sinceYesterday
          ? 'Still open from yesterday'
          : 'Still open from an earlier day',
        body: null,
        entryLine: (e) => `${e.title} for ${e.classLabel}`,
        primary: 'Close',
        secondary: 'Keep open',
      };
  }
}

const STORAGE_KEY = 'spart.bellReminder.v1';
const MAX_KEYS = 400;

export function readBellDismissals(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((k): k is string => typeof k === 'string')
      : [];
  } catch {
    return [];
  }
}

export function writeBellDismissals(keys: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys.slice(-MAX_KEYS)));
  } catch {
    // Blocked storage: a dismissed card can come back on the next load.
  }
}
