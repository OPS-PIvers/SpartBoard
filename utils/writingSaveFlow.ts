import {
  isWritingUnlocked,
  type WritingResponseStatus,
} from '@/functions/src/shared/writingResponseState';
import { diffText } from '@/utils/writingLog';

export const saveKeyOf = (tabId: string, saveCount: number): string =>
  `${tabId}:${saveCount}`;

export const SAVE_IDLE_MS = 1_500;
export const SAVE_MAX_WAIT_MS = 10_000;
export const WATCHED_SAVE_MAX_WAIT_MS = 2_000;

export function saveDelayMs(a: {
  firstAt: number;
  now: number;
  watchedUntil: number;
  serverNow: number;
}): number {
  const maxWait =
    a.watchedUntil > a.serverNow ? WATCHED_SAVE_MAX_WAIT_MS : SAVE_MAX_WAIT_MS;
  return Math.max(0, Math.min(SAVE_IDLE_MS, a.firstAt + maxWait - a.now));
}

export const LOG_EVERY_MS = 20_000;
export const BIG_LOG_BYTES = 30_000;
export const BIG_LOG_EVERY_MS = 60_000;

export function isLogDue(a: {
  logDirty: boolean;
  closing: boolean;
  force: boolean;
  now: number;
  lastLogAt: number;
  logBytes: number;
}): boolean {
  if (!a.logDirty) return false;
  if (a.force || a.closing) return true;
  const every = a.logBytes > BIG_LOG_BYTES ? BIG_LOG_EVERY_MS : LOG_EVERY_MS;
  return a.now - a.lastLogAt >= every;
}

export function refusedSaveAction(
  server: {
    tabId: string;
    status: WritingResponseStatus;
    saveCount: number;
  } | null,
  myTabId: string,
  closed: boolean
): 'retry' | 'lost' {
  if (!server || closed) return 'lost';
  return server.tabId === myTabId && isWritingUnlocked(server.status)
    ? 'retry'
    : 'lost';
}

export type WritingSaveState = 'saved' | 'saving' | 'device' | 'failed';

export function saveStateOf(a: {
  dirty: boolean;
  online: boolean;
  slow: boolean;
  refused: boolean;
  copyOk: boolean;
}): WritingSaveState {
  if (!a.dirty) return 'saved';
  if (!a.online || a.slow || a.refused) return a.copyOk ? 'device' : 'failed';
  return 'saving';
}

export function turnInFlush(a: {
  html: string;
  savedHtml: string;
  confirmed: number;
}): { html: string; saveCount: number } {
  return {
    html: a.html,
    saveCount: a.html === a.savedHtml ? a.confirmed : a.confirmed + 1,
  };
}

const GUARDED_INPUTS = new Set([
  'insertFromPaste',
  'insertFromPasteAsQuotation',
  'insertFromDrop',
  'insertFromYank',
]);

export const INSERT_APPROVAL_MS = 1_000;

export function insertApproved(
  inputType: string,
  approvedAt: number | null,
  now: number
): boolean {
  if (!GUARDED_INPUTS.has(inputType)) return true;
  return approvedAt !== null && now - approvedAt < INSERT_APPROVAL_MS;
}

export const DICTATION_PENDING_MS = 1_500;

const spokenKey = (s: string): string =>
  s.replace(/\s+/g, ' ').trim().toLowerCase();

export function isDictatedInsert(announced: string, inserted: string): boolean {
  const said = spokenKey(announced);
  const got = spokenKey(inserted);
  if (!said || !got) return false;
  if (said.includes(got) || got.includes(said)) return true;
  return said.length >= 8 && Math.abs(said.length - got.length) <= 2;
}

interface PendingDictation {
  text: string;
  at: number;
  before: string;
  settled: boolean;
  replacing: boolean;
}

export class DictationTracker {
  private pending: PendingDictation | null = null;

  announce(text: string, before: string, now: number, replacing = false): void {
    this.pending = { text, at: now, before, settled: false, replacing };
  }

  get replacing(): boolean {
    return this.pending?.replacing ?? false;
  }

  active(now: number): boolean {
    return (
      this.pending !== null && now - this.pending.at < DICTATION_PENDING_MS
    );
  }

  get landing(): boolean {
    return this.pending !== null && !this.pending.settled;
  }

  settle(
    next: string
  ): { prev: string; next: string; replacing: boolean } | null {
    const p = this.pending;
    if (!p) return null;
    p.settled = true;
    if (next === p.before) return null;
    this.pending = null;
    return { prev: p.before, next, replacing: p.replacing };
  }

  claim(prev: string, next: string, now: number): boolean {
    const p = this.pending;
    if (!p) return false;
    if (now - p.at >= DICTATION_PENDING_MS) {
      this.pending = null;
      return false;
    }
    const d = diffText(prev, next);
    if (!d || !isDictatedInsert(p.text, d.ins)) return false;
    this.pending = null;
    return true;
  }
}
