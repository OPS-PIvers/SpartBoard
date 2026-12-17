import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { doc, onSnapshot, runTransaction } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { CommentBank, QuizConfig } from '@/types';
import {
  bankFromSnippets,
  EMPTY_COMMENT_BANK,
  runBankEdit,
  tidyBank,
} from '@/utils/commentBank';

/** A teacher's Comment bank and its one write path; edits go through the pure helpers in utils/commentBank. */
export interface CommentBankApi {
  bank: CommentBank;
  loading: boolean;
  /** Applies an edit to the latest bank and saves it. */
  update: (edit: (bank: CommentBank) => CommentBank) => void;
}

/** Why an edit didn't reach the saved bank: it never loaded, or the save failed and was rolled back. */
export type CommentBankProblem = 'load' | 'save';

/** Set by the grader (or a harness) so popovers deep in the grading views can reach the bank. */
export const CommentBankContext = createContext<CommentBankApi | null>(null);

export const useCommentBankContext = (): CommentBankApi | null =>
  useContext(CommentBankContext);

const bankRef = (uid: string) => doc(db, 'users', uid, 'comment_bank', 'bank');

const versionOf = (data: unknown): number => {
  const v = (data as { version?: unknown } | undefined)?.version;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

interface PendingEdit {
  edit: (bank: CommentBank) => CommentBank;
  ids: string[];
  /** The stored version this edit's transaction last read. */
  read?: number;
  /** The bank version this edit's transaction wrote, once it commits. */
  version?: number;
}

/** Live Comment bank for a signed-in teacher; null while off. Copies paper saved comments in once (D-R2). */
export function useCommentBankDoc(
  uid: string | undefined,
  enabled: boolean,
  legacySnippets: readonly string[] | undefined,
  onProblem?: (problem: CommentBankProblem) => void
): CommentBankApi | null {
  const on = enabled && !!uid;
  const [bank, setBank] = useState<CommentBank>(EMPTY_COMMENT_BANK);
  const [loading, setLoading] = useState(on);
  const [prevKey, setPrevKey] = useState(on ? uid : null);
  const key = on ? uid : null;
  if (prevKey !== key) {
    setPrevKey(key);
    setBank(EMPTY_COMMENT_BANK);
    setLoading(on);
  }
  // Last server copy (null before the first snapshot or after a listen error), plus this tab's unsaved edits.
  const server = useRef<{ bank: CommentBank; version: number } | null>(null);
  const pending = useRef<PendingEdit[]>([]);
  const shown = useRef<CommentBank>(EMPTY_COMMENT_BANK);
  const listenFailed = useRef(false);
  // This tab's saves run one at a time so its own edits land in order.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const problemRef = useRef(onProblem);
  useLayoutEffect(() => {
    problemRef.current = onProblem;
  });
  // Which uid's bank doc was seen missing, so the copy waits for snippets that load late.
  const [missingFor, setMissingFor] = useState<string | null>(null);
  const migratedFor = useRef<string | null>(null);

  const show = useCallback(() => {
    const base = server.current?.bank ?? EMPTY_COMMENT_BANK;
    const serverVersion = server.current?.version ?? 0;
    // An edit whose read is older than the server copy may already be in it; it shows again if its save retries.
    const live = pending.current.filter(
      (p) => p.read === undefined || serverVersion <= p.read
    );
    const next = live.length
      ? tidyBank(
          live.reduce((b, p) => runBankEdit(b, p.edit, p.ids).bank, base)
        )
      : base;
    shown.current = next;
    setBank(next);
  }, []);

  useEffect(() => {
    if (!key) return undefined;
    server.current = null;
    pending.current = [];
    shown.current = EMPTY_COMMENT_BANK;
    listenFailed.current = false;
    return onSnapshot(
      bankRef(key),
      (snap) => {
        const exists = snap.exists();
        // A cache miss isn't proof; only copy once the server says it's missing.
        setMissingFor(exists || snap.metadata.fromCache ? null : key);
        const version = exists ? versionOf(snap.data()) : 0;
        const prev = server.current?.version ?? 0;
        server.current = {
          bank: exists ? tidyBank(snap.data()) : EMPTY_COMMENT_BANK,
          version,
        };
        // A committed edit leaves the overlay once the server copy has it (or an older client rewrote the doc).
        pending.current = pending.current.filter(
          (p) =>
            p.version === undefined || (version < p.version && version >= prev)
        );
        listenFailed.current = false;
        show();
        setLoading(false);
      },
      (err) => {
        console.error('[useCommentBank] listen', err);
        listenFailed.current = true;
        server.current = null;
        pending.current = [];
        show();
        setLoading(false);
      }
    );
  }, [key, show]);

  useEffect(() => {
    if (!key || missingFor !== key || migratedFor.current === key) return;
    if (!legacySnippets?.length) return;
    migratedFor.current = key;
    const seeded = bankFromSnippets(legacySnippets);
    const ref = bankRef(key);
    void runTransaction(db, async (tx) => {
      if ((await tx.get(ref)).exists()) return;
      tx.set(ref, { ...seeded, version: 1 });
    }).catch((err: unknown) =>
      console.error('[useCommentBank] copy saved comments', err)
    );
  }, [key, missingFor, legacySnippets]);

  const update = useCallback(
    (edit: (bank: CommentBank) => CommentBank) => {
      if (!key) return;
      // Never write over a bank this tab couldn't read.
      if (!server.current) {
        if (listenFailed.current) problemRef.current?.('load');
        return;
      }
      const base = shown.current;
      const { bank: next, ids } = runBankEdit(base, edit);
      if (next === base) return;
      const entry: PendingEdit = { edit, ids };
      pending.current = [...pending.current, entry];
      show();
      const ref = bankRef(key);
      // The edit is replayed on the stored bank inside a transaction, so other tabs' changes survive.
      const save = queue.current.then(() =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          entry.read = snap.exists() ? versionOf(snap.data()) : 0;
          show();
          const stored = snap.exists()
            ? tidyBank(snap.data())
            : EMPTY_COMMENT_BANK;
          const out = runBankEdit(stored, edit, ids).bank;
          if (out === stored) return null;
          const version = entry.read + 1;
          tx.set(ref, { ...out, version });
          return version;
        })
      );
      queue.current = save.catch(() => undefined);
      save.then(
        (version) => {
          if (version !== null && (server.current?.version ?? 0) < version) {
            entry.version = version;
            return;
          }
          pending.current = pending.current.filter((p) => p !== entry);
          show();
        },
        (err: unknown) => {
          console.error('[useCommentBank] save', err);
          pending.current = pending.current.filter((p) => p !== entry);
          show();
          problemRef.current?.('save');
        }
      );
    },
    [key, show]
  );

  return useMemo(
    () => (key ? { bank, loading, update } : null),
    [key, bank, loading, update]
  );
}

/** The signed-in teacher's bank when the comment-bank flag lets them in; a provider above wins. */
export function useTeacherCommentBank(skip = false): CommentBankApi | null {
  const outer = useContext(CommentBankContext);
  const auth = useContext(AuthContext);
  const enabled = !skip && !outer && !!auth?.canAccessFeature('comment-bank');
  const snippets = (
    auth?.savedWidgetPresets?.quiz as Partial<QuizConfig> | undefined
  )?.markupComments;
  const addToast = useContext(DashboardContext)?.addToast;
  const { t } = useTranslation();
  const onProblem = (problem: CommentBankProblem) =>
    addToast?.(
      problem === 'load'
        ? t(
            'commentBank.loadFailed',
            "Your Comment bank didn't load. Reload the page to edit it."
          )
        : t(
            'commentBank.saveFailed',
            "Couldn't save this Comment bank change. Try again."
          ),
      'error'
    );
  const own = useCommentBankDoc(auth?.user?.uid, enabled, snippets, onProblem);
  return outer ?? own;
}
