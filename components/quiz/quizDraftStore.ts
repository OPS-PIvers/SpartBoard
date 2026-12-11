// A student's live answers outlive the quiz screen: in this tab across a pause, and on the device across a reload, until the server has them.

export interface QuizDraftEntry {
  /** Live answer per question id, as the quiz screen's answer cache holds it. */
  values: Record<string, string>;
  /** Questions edited here; a server copy no longer replaces them. */
  touched: Set<string>;
}

interface DeviceCopy {
  v: 1;
  /** Unsaved answer per question. */
  values: Record<string, string>;
  /** The saved answer each one was typed over (null when none). */
  base: Record<string, string | null>;
  savedAt: number;
}

const PREFIX = 'spartboard:quiz-draft:';
/** A copy older than this is dropped on load. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const entries = new Map<string, QuizDraftEntry>();
/** Device copies read for a key, waiting to be checked against the server's answers. */
const pendingCopies = new Map<string, DeviceCopy>();

const safeStorage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseCopy(raw: string | null): DeviceCopy | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(v) || v.v !== 1 || typeof v.savedAt !== 'number') return null;
  if (!isRecord(v.values) || !isRecord(v.base)) return null;
  const values: Record<string, string> = {};
  const base: Record<string, string | null> = {};
  for (const [qid, value] of Object.entries(v.values)) {
    const b = v.base[qid];
    if (typeof value !== 'string' || (b !== null && typeof b !== 'string'))
      continue;
    values[qid] = value;
    base[qid] = b;
  }
  return { v: 1, values, base, savedAt: v.savedAt };
}

/** Drops this device's copies past their age, so finished quizzes don't pile up. */
function pruneOld(storage: Storage, now: number): void {
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const copy = parseCopy(storage.getItem(k));
      if (!copy || now - copy.savedAt > MAX_AGE_MS) storage.removeItem(k);
    }
  } catch {
    // Blocked storage holds nothing to prune.
  }
}

let pruned = false;

function readCopy(storage: Storage, key: string): DeviceCopy | null {
  try {
    return parseCopy(storage.getItem(PREFIX + key));
  } catch {
    return null;
  }
}

/** One entry per session, response doc and attempt, so a retake starts clean. */
export const quizDraftKey = (
  sessionId: string,
  responseKey: string,
  attempt: number
): string => `${sessionId}/${responseKey}/${attempt}`;

/** The tab's entry for `key`, made on first use from this device's copy; `null` gets a throwaway entry (Live view, previews). */
export function quizDraftEntry(key: string | null): QuizDraftEntry {
  if (key === null) return { values: {}, touched: new Set() };
  let entry = entries.get(key);
  if (!entry) {
    entry = { values: {}, touched: new Set() };
    entries.set(key, entry);
    const storage = safeStorage();
    if (storage) {
      if (!pruned) {
        pruned = true;
        pruneOld(storage, Date.now());
      }
      const copy = readCopy(storage, key);
      if (copy) pendingCopies.set(key, copy);
    }
  }
  return entry;
}

/** Takes back this device's unsaved answers that still build on what the server holds; never over newer server text. */
export function restoreQuizDraft(
  key: string | null,
  entry: QuizDraftEntry,
  saved: (questionId: string) => string | null
): void {
  if (key === null) return;
  const copy = pendingCopies.get(key);
  if (!copy) return;
  pendingCopies.delete(key);
  for (const [qid, value] of Object.entries(copy.values)) {
    if (entry.touched.has(qid)) continue;
    const server = saved(qid);
    if (server === value || server !== copy.base[qid]) continue;
    entry.values = { ...entry.values, [qid]: value };
    entry.touched.add(qid);
  }
}

/** Records the screen's answers and keeps on the device only those the server doesn't have yet. */
export function keepQuizDraftValues(
  key: string | null,
  entry: QuizDraftEntry,
  values: Record<string, string>,
  saved: (questionId: string) => string | null
): void {
  entry.values = values;
  if (key === null) return;
  const storage = safeStorage();
  if (!storage) return;
  const unsaved: Record<string, string> = {};
  const base: Record<string, string | null> = {};
  for (const qid of entry.touched) {
    const value = values[qid];
    if (value === undefined) continue;
    const server = saved(qid);
    if (value === (server ?? '')) continue;
    unsaved[qid] = value;
    base[qid] = server;
  }
  try {
    if (Object.keys(unsaved).length === 0) {
      storage.removeItem(PREFIX + key);
      return;
    }
    const copy: DeviceCopy = {
      v: 1,
      values: unsaved,
      base,
      savedAt: Date.now(),
    };
    storage.setItem(PREFIX + key, JSON.stringify(copy));
  } catch {
    // Full or blocked storage: the tab copy still covers a pause.
  }
}

/** Forgets the copies once the attempt is submitted. */
export function clearQuizDraft(key: string | null): void {
  if (key === null) return;
  entries.delete(key);
  pendingCopies.delete(key);
  try {
    safeStorage()?.removeItem(PREFIX + key);
  } catch {
    // Blocked storage holds no copy to clear.
  }
}

/** @internal test-only: a reload, which keeps only the device copies. */
export function __forgetTabDraftsForTests(): void {
  entries.clear();
  pendingCopies.clear();
}

/** @internal test-only reset. */
export function __resetQuizDraftStoreForTests(): void {
  entries.clear();
  pendingCopies.clear();
  pruned = false;
  try {
    const storage = safeStorage();
    if (!storage) return;
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k?.startsWith(PREFIX)) storage.removeItem(k);
    }
  } catch {
    // Nothing to clear.
  }
}
