export interface QuizDraft {
  value: string;
  editedAt: number;
}

export interface SavedQuizAnswer {
  answer: string;
  answeredAt?: number;
}

interface DeviceCopy {
  v: 2;
  drafts: Record<string, QuizDraft>;
  savedAt: number;
}

const PREFIX = 'spartboard:quiz-draft:';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const tabDrafts = new Map<string, Record<string, QuizDraft>>();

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
  if (!isRecord(v) || v.v !== 2 || typeof v.savedAt !== 'number') return null;
  if (!isRecord(v.drafts)) return null;
  const drafts: Record<string, QuizDraft> = {};
  for (const [qid, d] of Object.entries(v.drafts)) {
    if (
      isRecord(d) &&
      typeof d.value === 'string' &&
      typeof d.editedAt === 'number'
    )
      drafts[qid] = { value: d.value, editedAt: d.editedAt };
  }
  return { v: 2, drafts, savedAt: v.savedAt };
}

function readCopy(storage: Storage, key: string): DeviceCopy | null {
  try {
    return parseCopy(storage.getItem(key));
  } catch {
    return null;
  }
}

function pruneOld(storage: Storage, now: number): void {
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (!k?.startsWith(PREFIX)) continue;
      const copy = readCopy(storage, k);
      if (!copy || now - copy.savedAt > MAX_AGE_MS) storage.removeItem(k);
    }
  } catch {
    // Blocked storage holds nothing to prune.
  }
}

let pruned = false;

let cleared = false;

export const quizDraftKey = (
  sessionId: string,
  responseKey: string,
  joinedAt: number,
  attempt: number,
  ownerUid: string
): string => `${sessionId}/${responseKey}/${joinedAt}/${attempt}/${ownerUid}`;

const ownerOf = (key: string): string => key.slice(key.lastIndexOf('/') + 1);

const SAVE_SLACK_MS = 5000;

const tabOrDeviceDrafts = (key: string): Record<string, QuizDraft> => {
  const inTab = tabDrafts.get(key);
  if (inTab) return inTab;
  const storage = safeStorage();
  if (!storage) return {};
  if (!pruned) {
    pruned = true;
    pruneOld(storage, Date.now());
  }
  return readCopy(storage, PREFIX + key)?.drafts ?? {};
};

const store = (key: string, drafts: Record<string, QuizDraft>): void => {
  if (cleared) return;
  const storage = safeStorage();
  if (Object.keys(drafts).length === 0) {
    tabDrafts.delete(key);
    try {
      storage?.removeItem(PREFIX + key);
    } catch {
      // Blocked storage holds no copy to clear.
    }
    return;
  }
  tabDrafts.set(key, drafts);
  try {
    const copy: DeviceCopy = { v: 2, drafts, savedAt: Date.now() };
    storage?.setItem(PREFIX + key, JSON.stringify(copy));
  } catch {
    // Full or blocked storage: the tab copy still covers a pause.
  }
};

export function restoreQuizDrafts(
  key: string | null,
  saved: (questionId: string) => SavedQuizAnswer | undefined
): Record<string, QuizDraft> {
  if (key === null || cleared) return {};
  const kept: Record<string, QuizDraft> = {};
  for (const [qid, d] of Object.entries(tabOrDeviceDrafts(key))) {
    const server = saved(qid);
    if (
      server &&
      server.answer !== d.value &&
      (typeof server.answeredAt !== 'number' ||
        server.answeredAt > d.editedAt + SAVE_SLACK_MS)
    )
      continue;
    kept[qid] = d;
  }
  store(key, kept);
  return kept;
}

export function keepQuizDrafts(
  key: string | null,
  values: Record<string, string>,
  editedAt: Readonly<Record<string, number>>,
  saved: (questionId: string) => SavedQuizAnswer | undefined
): void {
  if (key === null || cleared) return;
  const prev = tabDrafts.get(key) ?? {};
  const next: Record<string, QuizDraft> = { ...prev };
  let changed = false;
  for (const [qid, at] of Object.entries(editedAt)) {
    const value = values[qid];
    if (value === undefined) continue;
    const before = prev[qid];
    if (before?.value === value) continue;
    if (!before && value === (saved(qid)?.answer ?? '')) continue;
    next[qid] = { value, editedAt: at };
    changed = true;
  }
  if (changed) store(key, next);
}

export function stampQuizEdit(
  editedAt: Record<string, number>,
  questionId: string
): void {
  editedAt[questionId] = Date.now();
}

export function markQuizDraftSaved(
  key: string | null,
  questionId: string,
  value: string
): void {
  if (key === null) return;
  const drafts = tabDrafts.get(key);
  if (drafts?.[questionId]?.value !== value) return;
  const rest = { ...drafts };
  delete rest[questionId];
  store(key, rest);
}

export function clearQuizDrafts(sessionId: string, responseKey: string): void {
  const prefix = `${sessionId}/${responseKey}/`;
  for (const k of [...tabDrafts.keys()])
    if (k.startsWith(prefix)) tabDrafts.delete(k);
  const storage = safeStorage();
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k?.startsWith(PREFIX + prefix)) storage.removeItem(k);
    }
  } catch {
    // Blocked storage holds no copy to clear.
  }
}

function removeWhere(match: (key: string) => boolean): void {
  for (const k of [...tabDrafts.keys()]) if (match(k)) tabDrafts.delete(k);
  try {
    const storage = safeStorage();
    if (!storage) return;
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k?.startsWith(PREFIX) && match(k.slice(PREFIX.length)))
        storage.removeItem(k);
    }
  } catch {
    // Blocked storage holds no copy to clear.
  }
}

export function clearAllQuizDrafts(): void {
  cleared = true;
  removeWhere(() => true);
}

export function dropOtherStudentsQuizDrafts(
  user: { uid: string; isAnonymous: boolean } | null
): void {
  if (!user || user.isAnonymous) return;
  removeWhere((key) => ownerOf(key) !== user.uid);
}

/** @internal test-only: a reload, which keeps only the device copies. */
export function __forgetTabDraftsForTests(): void {
  tabDrafts.clear();
}

/** @internal test-only reset. */
export function __resetQuizDraftStoreForTests(): void {
  pruned = false;
  removeWhere(() => true);
  cleared = false;
}
