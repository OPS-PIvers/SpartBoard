/**
 * useQuiz hook
 *
 * Manages quiz metadata in Firestore and quiz content in Google Drive.
 * Teachers create/read/update/delete quizzes through this hook.
 */

import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteField,
  deleteDoc,
  getDoc,
  addDoc,
  query,
  orderBy,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from './useGoogleDrive';
import {
  QuizData,
  type QuestionBankData,
  QuizMetadata,
  type QuizMetadataSyncLinkage,
  type QuizBehaviorSettings,
  type QuizTranslationIndexEntry,
} from '@/types';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  MockQuizDriveService,
  QuizDriveLike,
} from '@/utils/mockQuizDriveService';
import {
  loadTranslationsForSync,
  publishSyncedQuiz,
  pullSyncedQuizContent,
  syncedTranslationsInput,
  type SyncedTranslationsLoad,
  callLeaveSyncedQuizGroup,
  SyncedQuizVersionConflictError,
  SyncedGroupNotParticipantError,
} from './useSyncedQuizGroups';
import { migrateQuizMetadataShape } from '@/utils/quizSyncMigration';
import { importSourceKey } from '@/utils/importSource';
import { buildQuizSearchText } from '@/utils/quizSearchText';
import { quizServedQuestionCount } from '@/utils/questionBanks';
import {
  clearSatisfiedNeedsKey,
  countQuestionsNeedingKey,
} from '@/utils/quizNeedsKey';
import {
  normalizeQuizQuestions,
  normalizeSharedRubricSnapshots,
} from '@/utils/quizQuestionNormalize';
import {
  buildSharedQuizContent,
  restoreSharedQuizContent,
  type LoadBankContentsForQuiz,
  type SharedQuizContent,
} from '@/utils/quizShareContent';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { logError } from '@/utils/logError';
import {
  buildTranslationIndexEntry,
  recomputeTranslationIndex,
} from '@/utils/quizTranslationIndex';
import { noDriveMessage } from '@/utils/viewAsDrive';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import { useSandboxedQuiz } from './useTourSandboxed';
import {
  DISTRICT_READ_ONLY_MESSAGE,
  districtLinkedQuizId,
  districtMetaFields,
  isDistrictLinkedCopy,
} from '@/utils/districtLibraryOrigin';
import { librarySharePath } from '@/utils/shareRoutes';

const QUIZZES_COLLECTION = 'quizzes';

export interface UseQuizResult {
  quizzes: QuizMetadata[];
  loading: boolean;
  error: string | null;
  /**
   * Save or update a quiz (saves to Drive + upserts Firestore metadata).
   *
   * Synced-group propagation: if the existing `quiz_metadata` doc for this
   * quiz already carries a `syncGroupId`, this function ALSO publishes the
   * new content to `/synced_quizzes/{groupId}` via a version-bumping
   * transaction. Peers' `onSnapshot` listeners pick up the change and their
   * library cards surface a "Sync available" pill.
   *
   * Throws `SyncedQuizVersionConflictError` if the local Drive replica is
   * stale (a peer published a newer version since the editor last
   * pulled). The caller should prompt the teacher to pull-then-retry —
   * see QuizEditorModal's save handler.
   */
  saveQuiz: (
    quiz: QuizData,
    existingDriveFileId?: string,
    behavior?: QuizBehaviorSettings
  ) => Promise<QuizMetadata>;
  /** Load full quiz data from Drive by its driveFileId */
  loadQuizData: (driveFileId: string) => Promise<QuizData>;
  /** Drive-only copy of a resolved assignment (no Firestore metadata); returns the file id. Given a file id, only patches that copy and throws on failure. */
  saveDriveSnapshot: (
    quiz: QuizData,
    existingDriveFileId?: string
  ) => Promise<string>;
  /** Delete a quiz from Drive and Firestore */
  deleteQuiz: (quizId: string, driveFileId: string) => Promise<void>;
  /**
   * Duplicate an existing quiz. Loads the source quiz content from Drive,
   * mints a fresh id + Drive file, applies `suggestDuplicateTitle()`, and
   * writes a new `quiz_metadata` doc. The copy is intentionally NOT
   * synced — even when the source is a participant of a synced group,
   * the duplicate becomes a standalone copy (one `(Copy)` collides with
   * "shared with PLC" semantics, and a teacher who duplicates is asking
   * for a private fork).
   *
   * Returns the new quiz metadata so callers can navigate to it (or
   * surface the new title in a toast).
   */
  duplicateQuiz: (sourceMeta: QuizMetadata) => Promise<QuizMetadata>;
  /** Adds a linked, read-only copy of a District library quiz; a second call for the same item returns the first copy. */
  addLinkedDistrictQuiz: (item: {
    id: string;
    syncGroupId: string;
  }) => Promise<QuizMetadata>;
  /**
   * Parse a Google Sheet (chosen via the Drive Picker) and return quiz
   * questions.
   *
   * `token` (optional) is a fresh `drive.file` access token to use for the
   * Sheets API call — the import wizard threads it after the user picks the
   * sheet (the Picker grants per-file `drive.file` access, so NO sensitive
   * `spreadsheets` scope is needed), so the FIRST read succeeds even before the
   * render-time `googleAccessToken` closure refreshes. Omitting it falls back to
   * the closure token (unchanged behavior for other callers).
   */
  importFromSheet: (
    sheetUrl: string,
    title: string,
    token?: string | null
  ) => Promise<QuizData>;
  /** Parse a CSV string and return quiz questions */
  importFromCSV: (csvContent: string, title: string) => Promise<QuizData>;
  /**
   * Create a template Google Sheet for quiz imports in the user's Drive.
   *
   * `token` (optional) — same Path B Sheets-capable token semantics as
   * `importFromSheet`.
   */
  createQuizTemplate: (token?: string | null) => Promise<string>;
  /** Share a quiz publicly and return the share URL */
  shareQuiz: (
    quizMeta: QuizMetadata,
    loadBankContents?: LoadBankContentsForQuiz
  ) => Promise<string>;
  /** Import a shared quiz into the current user's library */
  /** `saveBank` stores the banks a shared bank-draw quiz carries; without it the slots stay unresolved. */
  /** Resolves to the new quiz's id. */
  importSharedQuiz: (
    shareId: string,
    saveBank?: (bank: QuestionBankData) => Promise<unknown>
  ) => Promise<string>;
  /**
   * Pull the latest canonical content for a synced quiz into the local
   * Drive file. Used by the "Sync available" pill on the library card.
   *
   * Reads `/synced_quizzes/{quizMeta.sync.groupId}` for the latest
   * questions/title, overwrites the local Drive replica, and bumps
   * `sync.lastSyncedVersion` on the local metadata. No-ops on quizzes
   * without a `sync` linkage (returns the same metadata).
   */
  pullSyncedQuiz: (quizMeta: QuizMetadata) => Promise<QuizMetadata>;
  /**
   * Detach the local quiz from its synced group ("Stop syncing"). Calls
   * `leaveSyncedQuizGroup` so the user is removed from the canonical
   * doc's participants list, then clears the `sync` sub-object on the
   * local metadata. The local Drive file stays — it becomes a
   * standalone copy.
   *
   * Other peers in the group remain connected; an empty group is
   * intentionally left in place so future paste of the same share URL
   * still resolves.
   */
  detachSyncedQuiz: (quizMeta: QuizMetadata) => Promise<QuizMetadata>;
  /**
   * Patch the local `quiz_metadata` doc with sync linkage. Used by the
   * import path: after `saveQuiz` writes a fresh copy, the importer calls
   * this to mark the local quiz as a participant of the synced group.
   * Idempotent — a no-op if the linkage is already present and matches.
   */
  attachSyncLinkage: (
    quizId: string,
    linkage: QuizMetadataSyncLinkage
  ) => Promise<void>;
  /** Clear a quiz's local sync linkage (only if it still points at `groupId`); leaves the group untouched. */
  detachSyncLinkage: (quizId: string, groupId: string) => Promise<void>;
  /**
   * Load the owner's translation sidecars so a share site can seed the group
   * doc with them (peers cannot read `drive.file`-scoped sidecars).
   */
  loadSyncedTranslations: (
    quizMeta: QuizMetadata,
    docBase?: Record<string, unknown>
  ) => Promise<SyncedTranslationsLoad>;
  /** Is a Drive service available? */
  isDriveConnected: boolean;
}

export const useQuiz = (userId: string | undefined): UseQuizResult => {
  const { googleAccessToken, refreshGoogleToken } = useAuth();
  const { isConnected } = useGoogleDrive();
  const [quizzes, setQuizzes] = useState<QuizMetadata[]>([]);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);
  const [prevUserId, setPrevUserId] = useState(userId);

  // Adjusting-state-while-rendering: synchronously reset on userId transitions.
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setQuizzes([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  // Real-time listener for quiz metadata from Firestore
  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, QUIZZES_COLLECTION),
      orderBy('createdAt', 'desc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        // Pipe every doc through the legacy-shape mapper so consumers
        // see the canonical `sync` sub-object regardless of when the
        // doc was written.
        const list: QuizMetadata[] = snap.docs.map((d) =>
          migrateQuizMetadataShape(d.data())
        );
        setQuizzes(list);
        setLoading(false);
      },
      (err) => {
        console.error('[useQuiz] Firestore error:', err);
        setError('Failed to load quizzes');
        setLoading(false);
      }
    );

    return unsub;
  }, [userId]);

  const getDriveService = useCallback(
    (token?: string | null): QuizDriveLike => {
      if (isAuthBypass) {
        if (!userId) throw new Error('Not authenticated');
        return new MockQuizDriveService(userId);
      }
      // Prefer an explicitly-threaded token (e.g. the fresh `drive.file` token
      // minted by `ensureGoogleScope('drive.file')` in the import wizard's flow)
      // over the render-time `googleAccessToken` closure. The closure can be
      // stale right after an on-demand mint (state updates next render), so a
      // Sheets/Drive call built from it could 403 on the first attempt; the
      // threaded token is current.
      const accessToken = token ?? googleAccessToken;
      if (!accessToken) {
        throw new Error(
          noDriveMessage(
            'Not connected to Google Drive. Please sign in again to grant access.'
          )
        );
      }
      return new QuizDriveService(accessToken, refreshGoogleToken);
    },
    [googleAccessToken, refreshGoogleToken, userId]
  );

  const saveQuiz = useCallback(
    async (
      quiz: QuizData,
      existingDriveFileId?: string,
      behavior?: QuizBehaviorSettings
    ): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      // Drop `needsKey` from any question that now has an answer, so the flag
      // never outlives the gap it describes.
      const updatedQuiz: QuizData = clearSatisfiedNeedsKey({
        ...quiz,
        updatedAt: Date.now(),
      });

      // Read the existing metadata so we know whether this quiz is part
      // of a synced group and what version we're publishing on top of.
      // The canonical doc's transaction asserts
      // `current.version === expectedVersion` — if a peer published in the
      // window between the editor opening and Save being clicked, we throw
      // SyncedQuizVersionConflictError so the editor can offer a pull.
      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quiz.id);
      const existingMetaSnap = await getDoc(metaRef);
      const existingMeta = existingMetaSnap.exists()
        ? migrateQuizMetadataShape(existingMetaSnap.data())
        : null;
      let existingSync = existingMeta?.sync;
      // A linked District library copy is read-only on every path (QUIZ_MCA_PRACTICE.md M27).
      if (isDistrictLinkedCopy(existingMeta)) {
        throw new Error(DISTRICT_READ_ONLY_MESSAGE);
      }

      // Preserve-on-omit: when the caller doesn't pass `behavior`, fall back
      // to whatever is already on the metadata doc so we never silently drop
      // a value that was set by a previous save (or pulled from a sync peer).
      const effectiveBehavior: QuizBehaviorSettings | undefined =
        behavior ?? existingMeta?.behavior;

      // Order matters: publish to the canonical synced doc BEFORE writing
      // the Drive replica. If publish throws (peer beat us, network blip),
      // we want the local Drive file unchanged so the editor stays
      // recoverable — the teacher can pull the latest, re-apply, retry.
      // Once publish succeeds the version invariant guarantees no peer
      // can land between us and the Drive write; a Drive failure after
      // a successful publish leaves the canonical ahead of the local
      // replica, and the next "Sync available" pull reconciles it.
      let nextSyncedVersion: number | undefined = undefined;
      if (existingSync) {
        // Peers cannot read the author's `drive.file` sidecars, so the whole
        // payload rides the group doc (plan §11 PR5).
        const syncedTranslations = await loadTranslationsForSync(
          drive,
          existingMeta?.translations,
          {
            quizId: quiz.id,
            groupId: existingSync.groupId,
            docBase: {
              title: updatedQuiz.title,
              questions: updatedQuiz.questions,
              stimuli: updatedQuiz.stimuli,
              behavior: effectiveBehavior,
            },
          }
        );
        try {
          const result = await publishSyncedQuiz(existingSync.groupId, {
            title: updatedQuiz.title,
            questions: updatedQuiz.questions,
            ...syncedQuizContentFields(updatedQuiz),
            expectedVersion: existingSync.lastSyncedVersion,
            uid: userId,
            ...(effectiveBehavior !== undefined
              ? { behavior: effectiveBehavior }
              : {}),
            // A save never clears canonical translations (a peer's locales may be
            // the only ones there), and the helper omits a partial load so a
            // half-loaded map can't replace the whole canonical field.
            ...(Object.keys(syncedTranslations.translations).length > 0
              ? syncedTranslationsInput(syncedTranslations)
              : {}),
          });
          nextSyncedVersion = result.version;
        } catch (err) {
          // Removed from the group (e.g. left the PLC): keep the edit as a standalone copy.
          if (!(err instanceof SyncedGroupNotParticipantError)) throw err;
          existingSync = undefined;
        }
      }

      const driveFileId = await drive.saveQuiz(
        updatedQuiz,
        existingDriveFileId
      );

      // The index is rebuilt field-by-field below, so carry it explicitly (D31).
      const translations = await recomputeTranslationIndex(
        existingMeta?.translations,
        updatedQuiz.questions
      );

      const metadata: QuizMetadata = {
        id: quiz.id,
        title: quiz.title,
        driveFileId,
        questionCount: quizServedQuestionCount(quiz),
        searchText: buildQuizSearchText(quiz.questions),
        needsKeyCount: countQuestionsNeedingKey(updatedQuiz.questions),
        createdAt: quiz.createdAt,
        updatedAt: updatedQuiz.updatedAt,
        // Preserve folder assignment + synced linkage + behavior settings
        // across saves so the editor can't accidentally drop them by
        // re-writing the metadata.
        ...(existingMeta?.folderId !== undefined
          ? { folderId: existingMeta.folderId }
          : {}),
        ...(existingMeta?.order !== undefined
          ? { order: existingMeta.order }
          : {}),
        ...(existingSync
          ? {
              sync: {
                groupId: existingSync.groupId,
                lastSyncedVersion:
                  nextSyncedVersion ?? existingSync.lastSyncedVersion,
              },
            }
          : {}),
        ...(effectiveBehavior !== undefined
          ? { behavior: effectiveBehavior }
          : {}),
        ...(translations ? { translations } : {}),
        ...(updatedQuiz.language ? { language: updatedQuiz.language } : {}),
        ...(updatedQuiz.source
          ? { sourceKey: importSourceKey(updatedQuiz.source) }
          : existingMeta?.sourceKey
            ? { sourceKey: existingMeta.sourceKey }
            : {}),
        ...districtMetaFields(updatedQuiz, existingMeta),
      };

      await setDoc(metaRef, metadata);

      return metadata;
    },
    [userId, getDriveService]
  );

  const pullSyncedQuiz = useCallback(
    async (quizMeta: QuizMetadata): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      if (!quizMeta.sync) {
        // No-op for unsynced quizzes.
        return { ...quizMeta };
      }
      const drive = getDriveService();
      const canonical = await pullSyncedQuizContent(quizMeta.sync.groupId);

      // Overwrite the local Drive replica with the canonical content. We
      // keep the local quiz `id` + `createdAt` so the library entry's
      // identity and history don't churn — only the editable surface
      // (title + questions) is replaced.
      const now = Date.now();
      const refreshed: QuizData = {
        id: quizMeta.id,
        title: canonical.title,
        questions: canonical.questions,
        ...syncedQuizContentFields(canonical),
        createdAt: quizMeta.createdAt,
        updatedAt: now,
      };
      const driveFileId = await drive.saveQuiz(refreshed, quizMeta.driveFileId);

      // A peer's edit runs this with no teacher action; staleCount must follow it.
      const carried = await recomputeTranslationIndex(
        quizMeta.translations,
        canonical.questions
      );
      // Canonical wins: every locale the group doc carries overwrites the local
      // sidecar and its review state. Locales only this peer has are untouched.
      const pulledIndex: Record<string, QuizTranslationIndexEntry> = {
        ...(carried ?? {}),
      };
      for (const [locale, payload] of Object.entries(
        canonical.translations ?? {}
      )) {
        // Per-locale: one unwritable sidecar must not strand the others or the
        // auto-pull path that fires this with no teacher action.
        try {
          const sidecarId = await drive.saveTranslation(
            quizMeta.id,
            canonical.title,
            locale,
            payload,
            quizMeta.translations?.[locale]?.driveFileId
          );
          pulledIndex[locale] = await buildTranslationIndexEntry(
            sidecarId,
            payload,
            canonical.questions
          );
        } catch (sidecarErr) {
          logError('useQuiz.pullSyncedQuiz.sidecarWrite', sidecarErr, {
            quizId: quizMeta.id,
            locale,
          });
        }
      }
      const translations =
        Object.keys(pulledIndex).length > 0 ? pulledIndex : undefined;

      const metadata: QuizMetadata = {
        id: quizMeta.id,
        title: canonical.title,
        driveFileId,
        questionCount: quizServedQuestionCount(refreshed),
        searchText: buildQuizSearchText(canonical.questions),
        needsKeyCount: countQuestionsNeedingKey(canonical.questions),
        createdAt: quizMeta.createdAt,
        updatedAt: now,
        ...(quizMeta.folderId !== undefined
          ? { folderId: quizMeta.folderId }
          : {}),
        sync: {
          groupId: quizMeta.sync.groupId,
          lastSyncedVersion: canonical.version,
        },
        // Apply the behavior published by the peer — members who pull a
        // peer's edit also get their behavior settings so every participant
        // stays in sync on both content and configuration. Fall back to the
        // local behavior when the canonical doc carries none (e.g. a group
        // minted before behavior was synced) so pulling content never
        // silently wipes a member's own settings.
        ...((canonical.behavior ?? quizMeta.behavior) !== undefined
          ? { behavior: canonical.behavior ?? quizMeta.behavior }
          : {}),
        ...(translations ? { translations } : {}),
        ...(canonical.language ? { language: canonical.language } : {}),
        ...(quizMeta.sourceKey ? { sourceKey: quizMeta.sourceKey } : {}),
        ...districtMetaFields(refreshed, quizMeta),
      };
      await setDoc(
        doc(db, 'users', userId, QUIZZES_COLLECTION, quizMeta.id),
        metadata
      );
      return metadata;
    },
    [userId, getDriveService]
  );

  const attachSyncLinkage = useCallback(
    async (quizId: string, linkage: QuizMetadataSyncLinkage): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quizId);
      const snap = await getDoc(metaRef);
      if (!snap.exists()) {
        throw new Error(
          `Cannot attach sync linkage: quiz ${quizId} not in library.`
        );
      }
      const existing = migrateQuizMetadataShape(snap.data());
      if (
        existing.sync?.groupId === linkage.groupId &&
        existing.sync?.lastSyncedVersion === linkage.lastSyncedVersion
      ) {
        return;
      }
      await viewAsDirectSave(metaRef, ['sync'], () =>
        setDoc(
          metaRef,
          {
            ...existing,
            sync: {
              groupId: linkage.groupId,
              lastSyncedVersion: linkage.lastSyncedVersion,
            },
          } satisfies QuizMetadata,
          { merge: false }
        )
      );
    },
    [userId]
  );

  const detachSyncLinkage = useCallback(
    async (quizId: string, groupId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quizId);
      const snap = await getDoc(metaRef);
      if (!snap.exists()) return;
      if (migrateQuizMetadataShape(snap.data()).sync?.groupId !== groupId) {
        return;
      }
      await viewAsDirectSave(metaRef, ['sync'], () =>
        updateDoc(metaRef, { sync: deleteField() })
      );
    },
    [userId]
  );

  const detachSyncedQuiz = useCallback(
    async (quizMeta: QuizMetadata): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      if (!quizMeta.sync) {
        return { ...quizMeta };
      }
      if (isDistrictLinkedCopy(quizMeta)) {
        throw new Error(DISTRICT_READ_ONLY_MESSAGE);
      }
      // Remove the caller from the canonical doc's participant list
      // BEFORE clearing the local linkage. Letting the Cloud Function
      // failure short-circuit the whole detach is the right call here —
      // the prior swallow-and-warn behavior could leave the user as a
      // phantom server-side participant while the local UI claimed they
      // had stopped syncing, and rejoining the same group later would
      // silently re-link them to a slot they never knew they still
      // occupied. Surfacing the failure lets the caller (Widget.tsx
      // `onDetachSyncedQuiz`) toast a real error and lets the user
      // retry.
      await callLeaveSyncedQuizGroup(quizMeta.sync.groupId);
      const metadata: QuizMetadata = {
        id: quizMeta.id,
        title: quizMeta.title,
        driveFileId: quizMeta.driveFileId,
        questionCount: quizMeta.questionCount,
        ...(quizMeta.searchText !== undefined
          ? { searchText: quizMeta.searchText }
          : {}),
        ...(quizMeta.needsKeyCount !== undefined
          ? { needsKeyCount: quizMeta.needsKeyCount }
          : {}),
        createdAt: quizMeta.createdAt,
        updatedAt: Date.now(),
        ...(quizMeta.folderId !== undefined
          ? { folderId: quizMeta.folderId }
          : {}),
        // Detach never touches the quiz body, so the index carries forward as-is.
        ...(quizMeta.translations
          ? { translations: quizMeta.translations }
          : {}),
        ...(quizMeta.language ? { language: quizMeta.language } : {}),
        ...(quizMeta.sourceKey ? { sourceKey: quizMeta.sourceKey } : {}),
        ...districtMetaFields({}, quizMeta),
        // Intentionally omit `sync` so the metadata reverts to the
        // unsynced shape.
      };
      await setDoc(
        doc(db, 'users', userId, QUIZZES_COLLECTION, quizMeta.id),
        metadata
      );
      return metadata;
    },
    [userId]
  );

  const loadQuizData = useCallback(
    async (driveFileId: string): Promise<QuizData> => {
      const drive = getDriveService();
      return drive.loadQuiz(driveFileId);
    },
    [getDriveService]
  );

  const saveDriveSnapshot = useCallback(
    async (quiz: QuizData, existingDriveFileId?: string): Promise<string> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const now = Date.now();
      if (existingDriveFileId) {
        await drive.patchQuiz({ ...quiz, updatedAt: now }, existingDriveFileId);
        return existingDriveFileId;
      }
      const snapshot: QuizData = {
        ...quiz,
        id: crypto.randomUUID(),
        title: `${quiz.title} (assigned ${new Date(now).toLocaleDateString()})`,
        createdAt: now,
        updatedAt: now,
      };
      return drive.saveQuiz(snapshot);
    },
    [userId, getDriveService]
  );

  const deleteQuiz = useCallback(
    async (quizId: string, driveFileId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();

      // Note: the old session-cascade lived here. With multi-assignment support,
      // ending a session is no longer tied to deleting a quiz from the library —
      // the caller (Widget.tsx) is responsible for warning the teacher if any
      // active assignments reference this quiz.

      // Delete from Drive (ignore 404 — file may already be gone)
      await drive.deleteQuizFile(driveFileId).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[useQuiz] Drive delete warning:', msg);
      });

      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quizId);
      // Translation sidecars are the teacher's own Drive files; read the index before the doc goes.
      const sidecarIds = await getDoc(metaRef)
        .then((snap) =>
          Object.values(
            (snap.data() as QuizMetadata | undefined)?.translations ?? {}
          ).map((entry) => entry.driveFileId)
        )
        .catch((err: unknown) => {
          logError('useQuiz.deleteQuiz.readTranslations', err, { quizId });
          return [] as string[];
        });

      await deleteDoc(metaRef);

      // Best-effort: an orphaned sidecar is harmless, a failed delete is not.
      await Promise.all(
        sidecarIds
          .filter(Boolean)
          .map((fileId) =>
            drive
              .deleteTranslation(fileId)
              .catch((err: unknown) =>
                logError('useQuiz.deleteQuiz.sidecar', err, { quizId, fileId })
              )
          )
      );
    },
    [userId, getDriveService]
  );

  const importFromSheet = useCallback(
    async (
      sheetUrl: string,
      title: string,
      token?: string | null
    ): Promise<QuizData> => {
      const sheetId = QuizDriveService.extractSheetId(sheetUrl);
      if (!sheetId) {
        throw new Error(
          'Invalid Google Sheet URL. Copy the URL directly from your browser.'
        );
      }
      // `token` (when supplied) is the fresh Sheets-capable union token from
      // the import wizard's on-demand scope grant; falls back to the closure
      // token for non-wizard callers.
      const drive = getDriveService(token);
      const questions = await drive.importFromGoogleSheet(sheetId);
      const now = Date.now();
      return {
        id: crypto.randomUUID(),
        title,
        questions,
        createdAt: now,
        updatedAt: now,
      };
    },
    [getDriveService]
  );

  const importFromCSV = useCallback(
    (csvContent: string, title: string): Promise<QuizData> => {
      const questions = QuizDriveService.parseCSVQuestions(csvContent);
      const now = Date.now();
      return Promise.resolve({
        id: crypto.randomUUID(),
        title,
        questions,
        createdAt: now,
        updatedAt: now,
      });
    },
    []
  );

  const createQuizTemplate = useCallback(
    async (token?: string | null): Promise<string> => {
      // `token` (when supplied) is the fresh Sheets-capable union token from
      // the import wizard's on-demand scope grant; falls back to the closure
      // token for non-wizard callers.
      const drive = getDriveService(token);
      return drive.createQuizTemplate();
    },
    [getDriveService]
  );

  /**
   * Duplicate a quiz. Loads canonical content from the source's Drive
   * file, then writes a fresh quiz (new id, new Drive file, new title
   * suffix). Preserves `folderId` AND `behavior` when the source carries
   * them — so a teacher who duplicates a quiz inside a folder, or one
   * with custom Behavior Settings (tab warnings, shuffle, result
   * visibility, etc.), gets a copy that matches their mental model of
   * "an independent copy of what I had," not a copy reset to defaults.
   * Does NOT inherit `sync` linkage (duplicates are private forks; PLC
   * sharing is a separate explicit step).
   *
   * The write is hand-rolled (not via `saveQuiz`) so we can observe the
   * freshly-created `driveFileId` and roll it back if the Firestore
   * metadata write fails. `saveQuiz`'s contract returns metadata only
   * on success and would leak the Drive id in a Firestore-failure
   * window — leaving an orphan Drive file the teacher would never see
   * but would still count against their Drive quota. Reviewer flag from
   * PR #1587.
   */
  const duplicateQuiz = useCallback(
    async (sourceMeta: QuizMetadata): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const sourceData = await drive.loadQuiz(sourceMeta.driveFileId);
      const now = Date.now();
      // Stimuli deep-copy keeps the SAME ids and Drive file references —
      // the duplicate points at the same files (PLC decision Q16-adjacent).
      const fresh: QuizData = {
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(sourceData.title || sourceMeta.title),
        questions: sourceData.questions,
        ...(sourceData.stimuli && sourceData.stimuli.length > 0
          ? { stimuli: sourceData.stimuli.map((s) => ({ ...s })) }
          : {}),
        ...(sourceData.paperSheetStimuli?.length
          ? {
              paperSheetStimuli: sourceData.paperSheetStimuli.map((s) => ({
                ...s,
              })),
            }
          : {}),
        ...(sourceData.language ? { language: sourceData.language } : {}),
        ...(sourceData.bankSlots?.length
          ? { bankSlots: sourceData.bankSlots.map((s) => ({ ...s })) }
          : {}),
        ...(sourceData.order?.length
          ? { order: sourceData.order.map((e) => ({ ...e })) }
          : {}),
        ...(sourceData.sections?.length
          ? { sections: sourceData.sections.map((s) => ({ ...s })) }
          : {}),
        createdAt: now,
        updatedAt: now,
      };
      let createdDriveFileId: string | undefined;
      const createdSidecarIds: string[] = [];
      try {
        createdDriveFileId = await drive.saveQuiz(fresh);
        // Sidecars first, index second: an orphan Drive file is recoverable, a
        // dangling index row is not.
        const translations: Record<string, QuizTranslationIndexEntry> = {};
        for (const [locale, entry] of Object.entries(
          sourceMeta.translations ?? {}
        )) {
          // A missing or unreadable sidecar must not fail the whole duplicate:
          // drop that locale and carry the rest.
          try {
            const payload = await drive.loadTranslation(entry.driveFileId);
            const copiedId = await drive.saveTranslation(
              fresh.id,
              fresh.title,
              locale,
              payload
            );
            createdSidecarIds.push(copiedId);
            translations[locale] = { ...entry, driveFileId: copiedId };
          } catch (sidecarErr) {
            logError('useQuiz.duplicateQuiz.sidecarCopy', sidecarErr, {
              sourceQuizId: sourceMeta.id,
              locale,
            });
          }
        }
        const metadata: QuizMetadata = {
          id: fresh.id,
          title: fresh.title,
          driveFileId: createdDriveFileId,
          questionCount: quizServedQuestionCount(fresh),
          searchText: buildQuizSearchText(fresh.questions),
          needsKeyCount: countQuestionsNeedingKey(fresh.questions),
          createdAt: fresh.createdAt,
          updatedAt: fresh.updatedAt,
          // Preserve folder placement. Setting folderId to undefined on
          // a freshly-created doc is harmless (Firestore drops the
          // field); reading it back yields the same shape.
          ...(sourceMeta.folderId !== undefined
            ? { folderId: sourceMeta.folderId }
            : {}),
          ...(sourceMeta.behavior !== undefined
            ? { behavior: sourceMeta.behavior }
            : {}),
          ...(Object.keys(translations).length > 0 ? { translations } : {}),
          ...(fresh.language ? { language: fresh.language } : {}),
          // An own copy keeps the library origin (no share links) but is no longer linked.
          ...districtMetaFields(fresh, sourceMeta, null),
        };
        await setDoc(
          doc(db, 'users', userId, QUIZZES_COLLECTION, fresh.id),
          metadata
        );
        return metadata;
      } catch (err) {
        for (const sidecarId of createdSidecarIds) {
          try {
            await drive.deleteTranslation(sidecarId);
          } catch (rollbackErr) {
            logError('useQuiz.duplicateQuiz.sidecarRollback', rollbackErr, {
              sourceQuizId: sourceMeta.id,
              orphanDriveFileId: sidecarId,
            });
          }
        }
        if (createdDriveFileId) {
          try {
            await drive.deleteQuizFile(createdDriveFileId);
          } catch (rollbackErr) {
            logError('useQuiz.duplicateQuiz.rollback', rollbackErr, {
              sourceQuizId: sourceMeta.id,
              orphanDriveFileId: createdDriveFileId,
            });
          }
        }
        throw err;
      }
    },
    [userId, getDriveService]
  );

  const addLinkedDistrictQuiz = useCallback(
    async (item: {
      id: string;
      syncGroupId: string;
    }): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const quizId = districtLinkedQuizId(item.id);
      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quizId);
      // A retry after a partial add finds the first copy instead of making another.
      const existingSnap = await getDoc(metaRef);
      const existing = existingSnap.exists()
        ? migrateQuizMetadataShape(existingSnap.data())
        : null;
      // A copy of a deleted and re-uploaded item points at the old canonical; replace it.
      if (existing?.sync?.groupId === item.syncGroupId) return existing;
      // Read the canonical first, so a failure leaves nothing behind.
      const canonical = await pullSyncedQuizContent(item.syncGroupId);
      const drive = getDriveService();
      const now = Date.now();
      const data: QuizData = {
        id: quizId,
        title: canonical.title,
        questions: canonical.questions,
        ...syncedQuizContentFields(canonical),
        createdAt: now,
        updatedAt: now,
      };
      const driveFileId = await drive.saveQuiz(data);
      const metadata: QuizMetadata = {
        id: quizId,
        title: canonical.title,
        driveFileId,
        questionCount: quizServedQuestionCount(data),
        searchText: buildQuizSearchText(data.questions),
        needsKeyCount: countQuestionsNeedingKey(data.questions),
        createdAt: now,
        updatedAt: now,
        // Linked and marked in the same write that makes it visible.
        sync: {
          groupId: item.syncGroupId,
          lastSyncedVersion: canonical.version,
        },
        ...(canonical.behavior ? { behavior: canonical.behavior } : {}),
        ...(canonical.language ? { language: canonical.language } : {}),
        ...districtMetaFields(data, null, item.id),
      };
      try {
        await setDoc(metaRef, metadata);
      } catch (err) {
        try {
          await drive.deleteQuizFile(driveFileId);
        } catch (rollbackErr) {
          logError('useQuiz.addLinkedDistrictQuiz.rollback', rollbackErr, {
            itemId: item.id,
            orphanDriveFileId: driveFileId,
          });
        }
        throw err;
      }
      if (existing && existing.driveFileId !== driveFileId) {
        void drive.deleteQuizFile(existing.driveFileId).catch((err: unknown) =>
          logError('useQuiz.addLinkedDistrictQuiz.replace', err, {
            itemId: item.id,
            orphanDriveFileId: existing.driveFileId,
          })
        );
      }
      return metadata;
    },
    [userId, getDriveService]
  );

  const shareQuiz = useCallback(
    async (
      quizMeta: QuizMetadata,
      loadBankContents?: LoadBankContentsForQuiz
    ): Promise<string> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const quizData = await drive.loadQuiz(quizMeta.driveFileId);
      const content = await buildSharedQuizContent(
        quizData,
        loadBankContents,
        quizMeta.districtOrigin
      );
      const shareRef = await addDoc(collection(db, 'shared_quizzes'), {
        ...content,
        ...(await sessionDistrictStamp()),
        originalAuthor: userId,
        sharedAt: Date.now(),
      });
      return `${window.location.origin}${librarySharePath('quiz', shareRef.id)}`;
    },
    [userId, getDriveService]
  );

  const importSharedQuiz = useCallback(
    async (
      shareId: string,
      saveBank?: (bank: QuestionBankData) => Promise<unknown>
    ): Promise<string> => {
      if (!userId) throw new Error('Not authenticated');
      const snap = await getDoc(doc(db, 'shared_quizzes', shareId));
      if (!snap.exists()) throw new Error('Shared quiz not found');
      const shared = snap.data() as SharedQuizContent & {
        originalAuthor: string;
        sharedAt: number;
      };
      const { content } = await restoreSharedQuizContent(shared, saveBank);
      // Create a fresh copy for this user
      const newQuiz: QuizData = {
        ...content,
        id: crypto.randomUUID(),
        questions: normalizeSharedRubricSnapshots(
          normalizeQuizQuestions(content.questions)
        ),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      return (await saveQuiz(newQuiz)).id;
    },
    [userId, saveQuiz]
  );

  const loadSyncedTranslations = useCallback(
    async (
      quizMeta: QuizMetadata,
      docBase?: Record<string, unknown>
    ): Promise<SyncedTranslationsLoad> =>
      loadTranslationsForSync(getDriveService(), quizMeta.translations, {
        quizId: quizMeta.id,
        ...(docBase ? { docBase } : {}),
      }),
    [getDriveService]
  );

  return useSandboxedQuiz({
    quizzes,
    loading,
    error,
    saveQuiz,
    loadQuizData,
    saveDriveSnapshot,
    deleteQuiz,
    duplicateQuiz,
    addLinkedDistrictQuiz,
    importFromSheet,
    importFromCSV,
    createQuizTemplate,
    shareQuiz,
    importSharedQuiz,
    pullSyncedQuiz,
    detachSyncedQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    loadSyncedTranslations,
    isDriveConnected: isAuthBypass || isConnected,
  });
};

// Re-export the version-conflict error so consumers (e.g. QuizEditorModal)
// can `instanceof`-check it without importing from the synced-groups hook
// directly. Keeps useQuiz.ts the canonical surface for quiz operations.
export { SyncedQuizVersionConflictError };
