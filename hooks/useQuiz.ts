import type { BankContent } from '@/utils/questionBanks';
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
import { assignSnapshotOf } from '@/utils/quizAssignBankDraw';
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
  quizNeedsKeyTotal,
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
import { markDriveSnapshotChanged } from '@/utils/driveSnapshotRevision';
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
  saveQuiz: (
    quiz: QuizData,
    existingDriveFileId?: string,
    behavior?: QuizBehaviorSettings
  ) => Promise<QuizMetadata>;
  loadQuizData: (driveFileId: string) => Promise<QuizData>;
  saveDriveSnapshot: (
    quiz: QuizData,
    existingDriveFileId?: string
  ) => Promise<string>;
  deleteQuiz: (quizId: string, driveFileId: string) => Promise<void>;
  duplicateQuiz: (sourceMeta: QuizMetadata) => Promise<QuizMetadata>;
  addLinkedDistrictQuiz: (item: {
    id: string;
    syncGroupId: string;
  }) => Promise<QuizMetadata>;
  importFromSheet: (
    sheetUrl: string,
    title: string,
    token?: string | null
  ) => Promise<QuizData>;
  importFromCSV: (csvContent: string, title: string) => Promise<QuizData>;
  createQuizTemplate: (token?: string | null) => Promise<string>;
  shareQuiz: (
    quizMeta: QuizMetadata,
    loadBankContents?: LoadBankContentsForQuiz
  ) => Promise<string>;
  importSharedQuiz: (
    shareId: string,
    saveBank?: (bank: QuestionBankData) => Promise<unknown>,
    savedBanks?: Map<string, BankContent>
  ) => Promise<string>;
  pullSyncedQuiz: (quizMeta: QuizMetadata) => Promise<QuizMetadata>;
  detachSyncedQuiz: (quizMeta: QuizMetadata) => Promise<QuizMetadata>;
  attachSyncLinkage: (
    quizId: string,
    linkage: QuizMetadataSyncLinkage
  ) => Promise<void>;
  detachSyncLinkage: (quizId: string, groupId: string) => Promise<void>;
  loadSyncedTranslations: (
    quizMeta: QuizMetadata,
    docBase?: Record<string, unknown>
  ) => Promise<SyncedTranslationsLoad>;
  isDriveConnected: boolean;
}

export const useQuiz = (userId: string | undefined): UseQuizResult => {
  const { googleAccessToken, refreshGoogleToken } = useAuth();
  const { isConnected } = useGoogleDrive();
  const [quizzes, setQuizzes] = useState<QuizMetadata[]>([]);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);
  const [prevUserId, setPrevUserId] = useState(userId);

  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setQuizzes([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, QUIZZES_COLLECTION),
      orderBy('createdAt', 'desc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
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
      const updatedQuiz: QuizData = clearSatisfiedNeedsKey({
        ...quiz,
        updatedAt: Date.now(),
      });

      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quiz.id);
      const existingMetaSnap = await getDoc(metaRef);
      const existingMeta = existingMetaSnap.exists()
        ? migrateQuizMetadataShape(existingMetaSnap.data())
        : null;
      let existingSync = existingMeta?.sync;
      if (isDistrictLinkedCopy(existingMeta)) {
        throw new Error(DISTRICT_READ_ONLY_MESSAGE);
      }

      const effectiveBehavior: QuizBehaviorSettings | undefined =
        behavior ?? existingMeta?.behavior;

      let nextSyncedVersion: number | undefined = undefined;
      if (existingSync) {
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
            ...(Object.keys(syncedTranslations.translations).length > 0
              ? syncedTranslationsInput(syncedTranslations)
              : {}),
          });
          nextSyncedVersion = result.version;
        } catch (err) {
          if (!(err instanceof SyncedGroupNotParticipantError)) throw err;
          existingSync = undefined;
        }
      }

      const driveFileId = await drive.saveQuiz(
        updatedQuiz,
        existingDriveFileId
      );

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
        needsKeyCount: quizNeedsKeyTotal(updatedQuiz),
        createdAt: quiz.createdAt,
        updatedAt: updatedQuiz.updatedAt,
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
        return { ...quizMeta };
      }
      const drive = getDriveService();
      const canonical = await pullSyncedQuizContent(quizMeta.sync.groupId);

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

      const carried = await recomputeTranslationIndex(
        quizMeta.translations,
        canonical.questions
      );
      const pulledIndex: Record<string, QuizTranslationIndexEntry> = {
        ...(carried ?? {}),
      };
      for (const [locale, payload] of Object.entries(
        canonical.translations ?? {}
      )) {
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
        needsKeyCount: quizNeedsKeyTotal(canonical),
        createdAt: quizMeta.createdAt,
        updatedAt: now,
        ...(quizMeta.folderId !== undefined
          ? { folderId: quizMeta.folderId }
          : {}),
        sync: {
          groupId: quizMeta.sync.groupId,
          lastSyncedVersion: canonical.version,
        },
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
        markDriveSnapshotChanged(existingDriveFileId);
        await drive.patchQuiz({ ...quiz, updatedAt: now }, existingDriveFileId);
        markDriveSnapshotChanged(existingDriveFileId);
        return existingDriveFileId;
      }
      return drive.saveQuiz(assignSnapshotOf(quiz, now));
    },
    [userId, getDriveService]
  );

  const deleteQuiz = useCallback(
    async (quizId: string, driveFileId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();

      await drive.deleteQuizFile(driveFileId).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[useQuiz] Drive delete warning:', msg);
      });

      const metaRef = doc(db, 'users', userId, QUIZZES_COLLECTION, quizId);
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
      const drive = getDriveService(token);
      return drive.createQuizTemplate();
    },
    [getDriveService]
  );

  const duplicateQuiz = useCallback(
    async (sourceMeta: QuizMetadata): Promise<QuizMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const sourceData = await drive.loadQuiz(sourceMeta.driveFileId);
      const now = Date.now();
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
        const translations: Record<string, QuizTranslationIndexEntry> = {};
        for (const [locale, entry] of Object.entries(
          sourceMeta.translations ?? {}
        )) {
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
          needsKeyCount: quizNeedsKeyTotal(fresh),
          createdAt: fresh.createdAt,
          updatedAt: fresh.updatedAt,
          ...(sourceMeta.folderId !== undefined
            ? { folderId: sourceMeta.folderId }
            : {}),
          ...(sourceMeta.behavior !== undefined
            ? { behavior: sourceMeta.behavior }
            : {}),
          ...(Object.keys(translations).length > 0 ? { translations } : {}),
          ...(fresh.language ? { language: fresh.language } : {}),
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
      const existingSnap = await getDoc(metaRef);
      const existing = existingSnap.exists()
        ? migrateQuizMetadataShape(existingSnap.data())
        : null;
      if (existing?.sync?.groupId === item.syncGroupId) return existing;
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
        needsKeyCount: quizNeedsKeyTotal(data),
        createdAt: now,
        updatedAt: now,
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
      saveBank?: (bank: QuestionBankData) => Promise<unknown>,
      savedBanks?: Map<string, BankContent>
    ): Promise<string> => {
      if (!userId) throw new Error('Not authenticated');
      const snap = await getDoc(doc(db, 'shared_quizzes', shareId));
      if (!snap.exists()) throw new Error('Shared quiz not found');
      const shared = snap.data() as SharedQuizContent & {
        originalAuthor: string;
        sharedAt: number;
      };
      const { content } = await restoreSharedQuizContent(
        shared,
        saveBank,
        undefined,
        undefined,
        savedBanks
      );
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

export { SyncedQuizVersionConflictError };
