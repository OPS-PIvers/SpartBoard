// A student's unsaved answers outlive the quiz screen: in this tab across a pause, and on the device across a reload, until the server has them.

/** One unsaved answer and when the student last changed it (this device's clock). */
export interface QuizDraft {
  value: string;
  editedAt: number;
}

/** The server's saved answer for a question, as the response doc shows it. */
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
/** A copy older than this is dropped on load. */
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** This tab's unsaved answers per key; filled when the quiz screen commits. */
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

/** Drops this device's copies past their age, so finished quizzes don't pile up. */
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

/** True after an explicit sign-out cleared the device: nothing is kept again until the page reloads. */
let cleared = false;

/** One key per session, response doc, join, attempt and signed-in student: a retake or a fresh join after a reset starts clean. */
export const quizDraftKey = (
  sessionId: string,
  responseKey: string,
  joinedAt: number,
  attempt: number,
  ownerUid: string
): string => `${sessionId}/${responseKey}/${joinedAt}/${attempt}/${ownerUid}`;

const ownerOf = (key: string): string => key.slice(key.lastIndexOf('/') + 1);

/** Lets an older save that waited behind another write still count as before the edit it raced. */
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

/** Kept answers the server hasn't replaced with anything newer; the rest are dropped. */
export function restoreQuizDrafts(
  key: string | null,
  saved: (questionId: string) => SavedQuizAnswer | undefined
): Record<string, QuizDraft> {
  if (key === null || cleared) return {};
  const kept: Record<string, QuizDraft> = {};
  for (const [qid, d] of Object.entries(tabOrDeviceDrafts(key))) {
    const server = saved(qid);
    // Text saved after the student's last edit here (another device, a teacher change), or with no save time, wins.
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

/** Records edited answers until the server confirms it has them, in this tab and on the device. */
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
    // A value the screen shows as saved with no kept copy was confirmed already.
    if (!before && value === (saved(qid)?.answer ?? '')) continue;
    next[qid] = { value, editedAt: at };
    changed = true;
  }
  if (changed) store(key, next);
}

/** Notes that the student just changed this answer. */
export function stampQuizEdit(
  editedAt: Record<string, number>,
  questionId: string
): void {
  editedAt[questionId] = Date.now();
}

/** The server confirmed this answer; its kept copy is no longer needed. */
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

/** Forgets every kept answer for this response once the attempt is submitted. */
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

/** Removes kept answers whose key matches, in this tab and on the device. */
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

/** Forgets every kept answer on this device after an explicit sign-out, and keeps nothing more on this page. */
export function clearAllQuizDrafts(): void {
  cleared = true;
  removeWhere(() => true);
}

/** At a student sign-in, drops kept answers another student left on this device; anonymous sign-ins drop nothing. */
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
