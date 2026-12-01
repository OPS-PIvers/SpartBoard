import { withoutClaudeReview } from '@/utils/claudeReview';
import { flashcardImageFields } from '@/utils/flashcardImageUrls';
import { useCallback, useContext, useEffect, useState } from 'react';
import {
  type DocumentReference,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import { httpsCallable } from 'firebase/functions';
import type {
  FlashcardSpeakStudentSettings,
  FlashcardsSpeakAdminConfig,
  FlashcardSet,
  PublicFlashcardSet,
} from '@/types';
import { logError } from '@/utils/logError';
import { AuthContext } from '@/context/AuthContextValue';
import {
  FLASHCARDS_SPEAK_SETTINGS_DOC,
  defaultFlashcardsSpeakAdminConfig,
  normalizeFlashcardsSpeakAdminConfig,
} from '@/config/flashcardsSpeakAdmin';
import { speakLanguageOf } from '@/config/pronunciationGroups';
import {
  buildSpeakStamp,
  parseSpeakChoice,
  withSpeakChoice,
  speakCardsFor,
  type FlashcardSpeakStamp,
} from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { fitSpeakToDoc } from '@/utils/pronunciation/fitSpeakToDoc';
import {
  applyVoiceResults,
  startVoiceFill,
  type VoiceFillWrite,
} from '@/components/widgets/Flashcards/speak/speakVoiceFill';
import {
  FC_CONTENT_COLLECTION,
  FC_CONTENT_DOC,
} from '@/utils/flashcardSessionContent';
import { fixedCheckCards } from '@/components/widgets/Flashcards/utils/flashcardCheckSync';

/** Thrown when the set saved but its open Study assignments could not be rewritten. */
export class FlashcardStudySyncError extends Error {
  constructor() {
    super('Open Study assignments still show the old cards.');
    this.name = 'FlashcardStudySyncError';
  }
}

interface UseFlashcardSetsResult {
  sets: FlashcardSet[];
  loading: boolean;
  error: string | null;
  /** Resolves with the number of open assignments rewritten with the new cards. */
  /** `syncStudy: false` skips open Study assignments and the share link; `syncChecks: false` skips open Checks (editor autosave). */
  saveSet: (
    set: FlashcardSet,
    options?: { syncStudy?: boolean; syncChecks?: boolean }
  ) => Promise<number>;
  deleteSet: (setId: string) => Promise<void>;
  publishSet: (set: FlashcardSet) => Promise<string>;
  revokeShare: (set: FlashcardSet) => Promise<void>;
  /** Finishes Speak voice readings a set is still waiting on, in the background. */
  fillSpeakVoices: (set: FlashcardSet) => void;
}

const SETS_COLLECTION = 'flashcard_sets';

// Writes to one set run in order, so a background voice fill never overwrites a newer save.
const setWrites = new Map<string, Promise<unknown>>();
const oneWriteAtATime = <T>(key: string, write: () => Promise<T>) => {
  const next = (setWrites.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(write);
  setWrites.set(key, next);
  void next
    .finally(() => {
      if (setWrites.get(key) === next) setWrites.delete(key);
    })
    .catch(() => undefined);
  return next;
};

/** F22: one read at save time; any failure falls back to the shipped defaults. */
export const readFlashcardsSpeakAdminConfig =
  async (): Promise<FlashcardsSpeakAdminConfig> => {
    try {
      const snap = await getDoc(
        doc(db, 'admin_settings', FLASHCARDS_SPEAK_SETTINGS_DOC)
      );
      return normalizeFlashcardsSpeakAdminConfig(snap.data());
    } catch (readError) {
      logError('readFlashcardsSpeakAdminConfig', readError);
      return defaultFlashcardsSpeakAdminConfig();
    }
  };

/** Null when no stamp is possible, so a teacher without the flag never reads admin_settings. */
export const speakAdminConfigFor = (
  set: Pick<FlashcardSet, 'termLanguage'>,
  canSpeak: boolean
): Promise<FlashcardsSpeakAdminConfig | null> =>
  canSpeak && speakLanguageOf(set.termLanguage)
    ? readFlashcardsSpeakAdminConfig()
    : Promise.resolve(null);

const withoutLock = ({
  locked: _locked,
  ...settings
}: FlashcardSpeakStamp): FlashcardSpeakStudentSettings => settings;

const stampFor = (
  set: FlashcardSet,
  adminConfig: FlashcardsSpeakAdminConfig | null,
  lock: boolean
): FlashcardSpeakStamp | undefined =>
  adminConfig ? buildSpeakStamp(set, true, adminConfig, lock) : undefined;

// Study assignments stay live (docs/plans/shipped/FLASHCARDS.md Q46); Check stays frozen.
const rewriteOpenStudySessions = async (
  userId: string,
  set: FlashcardSet,
  adminConfig: FlashcardsSpeakAdminConfig | null
): Promise<number> => {
  const openStudy = query(
    collection(db, 'flashcard_sessions'),
    where('teacherUid', '==', userId),
    where('setId', '==', set.id),
    where('kind', '==', 'study'),
    where('status', '==', 'active')
  );
  const snapshot = await getDocs(openStudy);
  if (snapshot.empty) return 0;
  const batch = writeBatch(db);
  snapshot.docs.forEach((sessionDoc) => {
    // A per-period session's cards live in its content doc, hidden until the period opens.
    const inContent = sessionDoc.get('cardsInContent') === true;
    // F21: re-stamp on every save, keeping the assignment's lock; a lost flag clears it.
    const previous: unknown = sessionDoc.get('speak');
    const stamp =
      sessionDoc.get('speakOff') === true
        ? undefined
        : stampFor(
            withSpeakChoice(
              set,
              parseSpeakChoice(sessionDoc.get('speakChoice'))
            ),
            adminConfig,
            (previous as { locked?: unknown } | undefined)?.locked === true
          );
    const cards = speakCardsFor(set.cards, stamp);
    batch.update(sessionDoc.ref, {
      title: set.title,
      termLanguage: set.termLanguage,
      definitionLanguage: set.definitionLanguage,
      ...(inContent ? {} : { cards }),
      ...(stamp
        ? { speak: stamp }
        : previous !== undefined
          ? { speak: deleteField() }
          : {}),
    });
    if (inContent) {
      batch.set(
        doc(
          db,
          'flashcard_sessions',
          sessionDoc.id,
          FC_CONTENT_COLLECTION,
          FC_CONTENT_DOC
        ),
        { cards }
      );
    }
  });
  await batch.commit();
  return snapshot.size;
};

// Submitted Write and Test answers are re-graded on the server against the fixed cards.
const rescoreChecks = async (
  checks: Array<{ id: string; ref: DocumentReference }>
): Promise<void> => {
  const rescoreCheck = httpsCallable(functions, 'rescoreFlashcardCheckV1');
  const done: DocumentReference[] = [];
  await Promise.all(
    checks.map(({ id, ref }) =>
      rescoreCheck({ assignmentId: id }).then(
        () => {
          done.push(ref);
        },
        (err: unknown) =>
          logError('useFlashcardSets.rescoreCheck', err, { assignmentId: id })
      )
    )
  );
  if (done.length === 0) return;
  try {
    const batch = writeBatch(db);
    done.forEach((ref) => batch.update(ref, { rescorePending: deleteField() }));
    await batch.commit();
  } catch (err) {
    logError('useFlashcardSets.rescoreCheck', err);
  }
};

// Open Checks take fixes to the cards they already have; their card list stays as assigned.
const rewriteOpenCheckSessions = async (
  userId: string,
  set: FlashcardSet
): Promise<number> => {
  const openChecks = query(
    collection(db, 'flashcard_sessions'),
    where('teacherUid', '==', userId),
    where('setId', '==', set.id),
    where('kind', '==', 'check'),
    where('status', '==', 'active')
  );
  const snapshot = await getDocs(openChecks);
  if (snapshot.empty) return 0;
  const batch = writeBatch(db);
  let updated = 0;
  const rescore: Array<{ id: string; ref: DocumentReference }> = [];
  for (const sessionDoc of snapshot.docs) {
    const inContent = sessionDoc.get('cardsInContent') === true;
    const contentRef = doc(
      db,
      'flashcard_sessions',
      sessionDoc.id,
      FC_CONTENT_COLLECTION,
      FC_CONTENT_DOC
    );
    const raw: unknown = inContent
      ? (await getDoc(contentRef)).get('cards')
      : sessionDoc.get('cards');
    if (!Array.isArray(raw)) continue;
    const cards = fixedCheckCards(
      raw as FlashcardSet['cards'],
      set.cards,
      sessionDoc.get('speak') !== undefined
    );
    const retitled = sessionDoc.get('title') !== set.title;
    const mode: unknown = sessionDoc.get('checkMode');
    const graded = mode !== 'flashcards' && mode !== 'speak';
    const retry = graded && sessionDoc.get('rescorePending') === true;
    if (!cards && !retitled && !retry) continue;
    if (cards || retitled) {
      updated += 1;
      batch.update(sessionDoc.ref, {
        ...(retitled ? { title: set.title } : {}),
        ...(cards && !inContent ? { cards } : {}),
        ...(cards && graded ? { rescorePending: true } : {}),
      });
      if (cards && inContent) batch.set(contentRef, { cards }, { merge: true });
    }
    if ((cards && graded) || retry)
      rescore.push({ id: sessionDoc.id, ref: sessionDoc.ref });
  }
  if (updated > 0) await batch.commit();
  // Re-grades after the save; a failure leaves rescorePending set so the next save retries.
  if (rescore.length > 0) void rescoreChecks(rescore);
  return updated;
};

const rewriteOpenSessions = async (
  userId: string,
  set: FlashcardSet,
  adminConfig: FlashcardsSpeakAdminConfig | null,
  syncChecks: boolean
): Promise<number> =>
  (await rewriteOpenStudySessions(userId, set, adminConfig)) +
  (syncChecks ? await rewriteOpenCheckSessions(userId, set) : 0);

/** References are per language; a changed term language drops the old ones (they hold another language's dialects). */
const speakFitsLanguage = (
  speak: NonNullable<FlashcardSet['cards'][number]['speak']>,
  termLanguage: string
): boolean => {
  const primary = termLanguage.trim().split(/[-_]/)[0].toLowerCase();
  return speak.refs.every((ref) => ref.dialect.split('-')[0] === primary);
};

const normalizeSet = ({ targets, ...set }: FlashcardSet): FlashcardSet => ({
  ...withoutClaudeReview(set),
  ...(targets && targets.length > 0 ? { targets } : {}),
  title: set.title.trim(),
  description: set.description?.trim() ?? '',
  termLanguage: set.termLanguage.trim() || 'en-US',
  definitionLanguage: set.definitionLanguage.trim() || 'en-US',
  cards: set.cards.slice(0, 500).map((card) => ({
    id: card.id,
    term: card.term.slice(0, 500),
    definition: card.definition.slice(0, 1000),
    ...flashcardImageFields(card),
    ...(card.speak && speakFitsLanguage(card.speak, set.termLanguage)
      ? { speak: card.speak }
      : {}),
  })),
  folderId: set.folderId ?? null,
  updatedAt: Date.now(),
});

const toPublicSnapshot = (
  set: FlashcardSet,
  teacherUid: string,
  adminConfig: FlashcardsSpeakAdminConfig | null
): PublicFlashcardSet => {
  const stamp = stampFor(set, adminConfig, false);
  return {
    teacherUid,
    setId: set.id,
    title: set.title,
    description: set.description ?? '',
    termLanguage: set.termLanguage,
    definitionLanguage: set.definitionLanguage,
    cards: speakCardsFor(set.cards, stamp),
    ...(stamp ? { speak: withoutLock(stamp) } : {}),
    updatedAt: set.updatedAt,
  };
};

export function useFlashcardSets(
  userId: string | undefined
): UseFlashcardSetsResult {
  const [sets, setSets] = useState<FlashcardSet[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const auth = useContext(AuthContext);
  const canSpeak = auth?.canAccessFeature('flashcards-speak') ?? false;

  const [previousUserId, setPreviousUserId] = useState(userId);
  if (previousUserId !== userId) {
    setPreviousUserId(userId);
    setSets([]);
    setLoading(Boolean(userId));
    setError(null);
  }

  useEffect(() => {
    if (!userId) return undefined;

    const setsQuery = query(
      collection(db, 'users', userId, SETS_COLLECTION),
      orderBy('updatedAt', 'desc')
    );
    return onSnapshot(
      setsQuery,
      (snapshot) => {
        setSets(
          snapshot.docs.map((snapshotDoc) => {
            const data = snapshotDoc.data() as Omit<FlashcardSet, 'id'> & {
              id?: string;
            };
            return { ...data, id: snapshotDoc.id };
          })
        );
        setError(null);
        setLoading(false);
      },
      (snapshotError) => {
        logError('useFlashcardSets.onSnapshot', snapshotError, { userId });
        setError('Flashcard sets could not be loaded.');
        setLoading(false);
      }
    );
  }, [userId]);

  const writeSet = useCallback(
    async (
      set: FlashcardSet,
      syncStudy = true,
      checksToo = true
    ): Promise<{ saved: FlashcardSet; rewritten: number }> => {
      if (!userId) throw new Error('Sign in to save flashcard sets.');
      const normalized = fitSpeakToDoc(
        `users/${userId}/${SETS_COLLECTION}/${set.id}`,
        normalizeSet(set)
      );
      const adminConfig = await speakAdminConfigFor(normalized, canSpeak);
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', userId, SETS_COLLECTION, normalized.id),
        normalized
      );
      // Editor autosave leaves share links and Study assignments for the write on Close.
      if (normalized.publicShareId && syncStudy) {
        batch.set(
          doc(db, 'public_flashcard_sets', normalized.publicShareId),
          toPublicSnapshot(normalized, userId, adminConfig)
        );
      }
      await batch.commit();
      if (!syncStudy) return { saved: normalized, rewritten: 0 };
      try {
        return {
          saved: normalized,
          rewritten: await rewriteOpenSessions(
            userId,
            normalized,
            adminConfig,
            checksToo
          ),
        };
      } catch (syncError) {
        logError('useFlashcardSets.rewriteOpenStudySessions', syncError, {
          userId,
          setId: normalized.id,
        });
        throw new FlashcardStudySyncError();
      }
    },
    [canSpeak, userId]
  );

  // `checks` is the starting save's own Check sync, so a fill started by a draft never reaches a Check.
  const patchVoices = useCallback(
    (setId: string, checks: boolean): VoiceFillWrite =>
      (merge, final) =>
        oneWriteAtATime(`${userId}/${setId}`, async () => {
          if (!userId) return;
          const setRef = doc(db, 'users', userId, SETS_COLLECTION, setId);
          // A transaction, so an edit from another tab, a delete or a revoked share always wins.
          const patched = await runTransaction(db, async (tx) => {
            const snap = await tx.get(setRef);
            if (!snap.exists()) return null;
            const latest = { ...(snap.data() as FlashcardSet), id: setId };
            const merged = merge(latest);
            if (merged === latest) return latest;
            const next = fitSpeakToDoc(
              `users/${userId}/${SETS_COLLECTION}/${setId}`,
              merged
            );
            tx.update(setRef, { cards: next.cards });
            if (next.publicShareId) {
              const adminConfig = await speakAdminConfigFor(next, canSpeak);
              tx.set(
                doc(db, 'public_flashcard_sets', next.publicShareId),
                toPublicSnapshot(next, userId, adminConfig)
              );
            }
            return next;
          });
          // Open Study assignments get the readings once, at the end.
          if (!patched || !final) return;
          try {
            await rewriteOpenSessions(
              userId,
              patched,
              await speakAdminConfigFor(patched, canSpeak),
              checks
            );
          } catch (err) {
            logError('useFlashcardSets.patchVoices', err, { userId, setId });
          }
        }),
    [canSpeak, userId]
  );

  const saveSet = useCallback(
    (
      set: FlashcardSet,
      options?: { syncStudy?: boolean; syncChecks?: boolean }
    ): Promise<number> =>
      oneWriteAtATime(`${userId}/${set.id}`, async () => {
        let result: { saved: FlashcardSet; rewritten: number };
        try {
          result = await writeSet(
            applyVoiceResults(set),
            options?.syncStudy ?? true,
            options?.syncChecks ?? true
          );
        } catch (err) {
          if (err instanceof FlashcardStudySyncError && canSpeak) {
            startVoiceFill(
              applyVoiceResults(set),
              patchVoices(set.id, options?.syncChecks ?? true)
            );
          }
          throw err;
        }
        if (canSpeak)
          startVoiceFill(
            result.saved,
            patchVoices(set.id, options?.syncChecks ?? true)
          );
        return result.rewritten;
      }),
    [canSpeak, patchVoices, userId, writeSet]
  );

  const fillSpeakVoices = useCallback(
    (set: FlashcardSet): void => {
      if (canSpeak && userId) startVoiceFill(set, patchVoices(set.id, false));
    },
    [canSpeak, patchVoices, userId]
  );

  const deleteSet = useCallback(
    async (setId: string): Promise<void> => {
      if (!userId) throw new Error('Sign in to delete flashcard sets.');
      const existing = sets.find((set) => set.id === setId);
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', userId, SETS_COLLECTION, setId));
      if (existing?.publicShareId) {
        batch.delete(doc(db, 'public_flashcard_sets', existing.publicShareId));
      }
      await batch.commit();
    },
    [sets, userId]
  );

  const publishSet = useCallback(
    async (set: FlashcardSet): Promise<string> => {
      if (!userId) throw new Error('Sign in to share flashcard sets.');
      if (set.cards.length === 0) {
        throw new Error('Add at least one card before sharing this set.');
      }
      const shareId = set.publicShareId ?? crypto.randomUUID();
      const normalized = fitSpeakToDoc(
        `users/${userId}/${SETS_COLLECTION}/${set.id}`,
        normalizeSet({ ...set, publicShareId: shareId })
      );
      const adminConfig = await speakAdminConfigFor(normalized, canSpeak);
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', userId, SETS_COLLECTION, normalized.id),
        normalized
      );
      batch.set(
        doc(db, 'public_flashcard_sets', shareId),
        toPublicSnapshot(normalized, userId, adminConfig)
      );
      await batch.commit();
      return shareId;
    },
    [canSpeak, userId]
  );

  const revokeShare = useCallback(
    async (set: FlashcardSet): Promise<void> => {
      if (!userId) throw new Error('Sign in to manage flashcard sharing.');
      if (!set.publicShareId) return;
      const batch = writeBatch(db);
      batch.delete(doc(db, 'public_flashcard_sets', set.publicShareId));
      batch.set(
        doc(db, 'users', userId, SETS_COLLECTION, set.id),
        { publicShareId: null, updatedAt: Date.now() },
        { merge: true }
      );
      await batch.commit();
    },
    [userId]
  );

  return {
    sets,
    loading,
    error,
    saveSet,
    deleteSet,
    publishSet,
    revokeShare,
    fillSpeakVoices,
  };
}
