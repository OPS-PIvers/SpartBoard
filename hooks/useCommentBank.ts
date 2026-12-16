import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import type { CommentBank, QuizConfig } from '@/types';
import {
  bankFromSnippets,
  EMPTY_COMMENT_BANK,
  tidyBank,
} from '@/utils/commentBank';

/** A teacher's Comment bank and its one write path; edits go through the pure helpers in utils/commentBank. */
export interface CommentBankApi {
  bank: CommentBank;
  loading: boolean;
  /** Applies an edit to the latest bank and saves it. */
  update: (edit: (bank: CommentBank) => CommentBank) => void;
}

/** Set by the grader (or a harness) so popovers deep in the grading views can reach the bank. */
export const CommentBankContext = createContext<CommentBankApi | null>(null);

export const useCommentBankContext = (): CommentBankApi | null =>
  useContext(CommentBankContext);

const bankRef = (uid: string) => doc(db, 'users', uid, 'comment_bank', 'bank');

/** Live Comment bank for a signed-in teacher; null while off. Copies paper saved comments in once (D-R2). */
export function useCommentBankDoc(
  uid: string | undefined,
  enabled: boolean,
  legacySnippets: readonly string[] | undefined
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
  const latest = useRef<CommentBank>(EMPTY_COMMENT_BANK);
  // Which uid's bank doc was seen missing, so the copy waits for snippets that load late.
  const [missingFor, setMissingFor] = useState<string | null>(null);
  const migratedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!key) return undefined;
    return onSnapshot(
      bankRef(key),
      (snap) => {
        if (!snap.exists()) {
          // A cache miss isn't proof; only copy once the server says it's missing.
          setMissingFor(snap.metadata.fromCache ? null : key);
          latest.current = EMPTY_COMMENT_BANK;
          setBank(EMPTY_COMMENT_BANK);
        } else {
          setMissingFor(null);
          const next = tidyBank(snap.data());
          latest.current = next;
          setBank(next);
        }
        setLoading(false);
      },
      (err) => {
        console.error('[useCommentBank] listen', err);
        setLoading(false);
      }
    );
  }, [key]);

  useEffect(() => {
    if (!key || missingFor !== key || migratedFor.current === key) return;
    if (!legacySnippets?.length) return;
    migratedFor.current = key;
    const seeded = bankFromSnippets(legacySnippets);
    latest.current = seeded;
    void setDoc(bankRef(key), seeded).catch((err: unknown) =>
      console.error('[useCommentBank] copy saved comments', err)
    );
  }, [key, missingFor, legacySnippets]);

  const update = useCallback(
    (edit: (bank: CommentBank) => CommentBank) => {
      if (!key) return;
      const next = edit(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      setBank(next);
      void setDoc(bankRef(key), next).catch((err: unknown) =>
        console.error('[useCommentBank] save', err)
      );
    },
    [key]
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
  const own = useCommentBankDoc(auth?.user?.uid, enabled, snippets);
  return outer ?? own;
}
