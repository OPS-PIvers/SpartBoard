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
  signedIn: boolean;
}

const PREFIX = 'spartboard:quiz-draft:';
const CLEAR_MARK = 'spartboard:quiz-drafts-cleared';
const DAY_MS = 24 * 60 * 60 * 1000;
const SIGNED_IN_MAX_AGE_MS = 14 * DAY_MS;
const CODE_JOINED_MAX_AGE_MS = DAY_MS;

const tabDrafts = new Map<string, Record<string, QuizDraft>>();
const signedInKeys = new Set<string>();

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
  return { v: 2, drafts, savedAt: v.savedAt, signedIn: v.signedIn === true };
}

const isExpired = (copy: DeviceCopy, now: number): boolean =>
  now - copy.savedAt >
  (copy.signedIn ? SIGNED_IN_MAX_AGE_MS : CODE_JOINED_MAX_AGE_MS);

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
      if (!copy || isExpired(copy, now)) storage.removeItem(k);
    }
  } catch {
    // Blocked storage holds nothing to prune.
  }
}

let pruned = false;

let cleared = false;

let confirmedOwner: string | null = null;

const readClearMark = (): string | null => {
  try {
    return safeStorage()?.getItem(CLEAR_MARK) ?? null;
  } catch {
    return null;
  }
};

let seenClearMark = readClearMark();

const writeClearMark = (): void => {
  const mark = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    safeStorage()?.setItem(CLEAR_MARK, mark);
  } catch {
    return;
  }
  seenClearMark = mark;
};

const isCleared = (): boolean => {
  if (!cleared && readClearMark() !== seenClearMark) {
    cleared = true;
    tabDrafts.clear();
  }
  return cleared;
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === CLEAR_MARK || e.key === null) isCleared();
  });
}

export const quizDraftKey = (
  sessionId: string,
  responseKey: string,
  joinedAt: number,
  attempt: number,
  ownerUid: string,
  signedIn: boolean
): string => {
  const key = `${sessionId}/${responseKey}/${joinedAt}/${attempt}/${ownerUid}`;
  if (signedIn) signedInKeys.add(key);
  else signedInKeys.delete(key);
  return key;
};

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
  const copy = readCopy(storage, PREFIX + key);
  return copy && !isExpired(copy, Date.now()) ? copy.drafts : {};
};

const store = (key: string, drafts: Record<string, QuizDraft>): void => {
  if (isCleared()) return;
  if (confirmedOwner !== null && ownerOf(key) !== confirmedOwner) return;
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
    const copy: DeviceCopy = {
      v: 2,
      drafts,
      savedAt: Date.now(),
      signedIn: signedInKeys.has(key),
    };
    storage?.setItem(PREFIX + key, JSON.stringify(copy));
    if (isCleared()) storage?.removeItem(PREFIX + key);
  } catch {
    // Full or blocked storage: the tab copy still covers a pause.
  }
};

export function restoreQuizDrafts(
  key: string | null,
  saved: (questionId: string) => SavedQuizAnswer | undefined
): Record<string, QuizDraft> {
  if (key === null || isCleared()) return {};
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
  if (key === null || isCleared()) return;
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

function removeWhere(match: (key: string) => boolean): boolean {
  let removed = false;
  for (const k of [...tabDrafts.keys()])
    if (match(k)) removed = tabDrafts.delete(k) || removed;
  try {
    const storage = safeStorage();
    if (!storage) return removed;
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k?.startsWith(PREFIX) && match(k.slice(PREFIX.length))) {
        storage.removeItem(k);
        removed = true;
      }
    }
  } catch {
    // Blocked storage holds no copy to clear.
  }
  return removed;
}

export function clearAllQuizDrafts(): void {
  tabDrafts.clear();
  confirmedOwner = '';
  removeWhere(() => true);
  writeClearMark();
}

export function dropOtherStudentsQuizDrafts(
  user: { uid: string; isAnonymous: boolean } | null
): void {
  if (!user) return;
  confirmedOwner = user.uid;
  if (user.isAnonymous) return;
  if (
    !isCleared() &&
    [...tabDrafts.keys()].some((k) => ownerOf(k) !== user.uid)
  ) {
    cleared = true;
    tabDrafts.clear();
  }
  if (removeWhere((key) => ownerOf(key) !== user.uid)) writeClearMark();
}

/** @internal test-only: a reload, which keeps only the device copies. */
export function __forgetTabDraftsForTests(): void {
  tabDrafts.clear();
}

/** @internal test-only reset. */
export function __resetQuizDraftStoreForTests(): void {
  pruned = false;
  removeWhere(() => true);
  signedInKeys.clear();
  confirmedOwner = null;
  try {
    safeStorage()?.removeItem(CLEAR_MARK);
  } catch {
    seenClearMark = null;
  }
  seenClearMark = readClearMark();
  cleared = false;
}
