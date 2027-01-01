import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  orderBy,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from './useGoogleDrive';
import type {
  PlcQuestionBankEntry,
  QuestionBankData,
  QuestionBankMetadata,
  QuestionBankSyncLinkage,
  QuizQuestion,
  QuizStimulus,
  SyncedQuestionBank,
} from '@/types';
import { QuizDriveService } from '@/utils/quizDriveService';
import { MockQuizDriveService } from '@/utils/mockQuizDriveService';
import { BankDriveService, type BankDriveLike } from '@/utils/bankDriveService';
import type { EditBankQuestions } from '@/hooks/bankRubricSave';
import { copyBankQuestions, type BankContent } from '@/utils/questionBanks';
import {
  buildBankMetadata,
  plcBankHeader,
  plcBankHeaderPatch,
  stripUndefined,
  syncedBankPayload,
  withPlcId,
  withoutPlcId,
} from '@/utils/questionBankRecords';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { logError } from '@/utils/logError';
import { districtOf, sessionDistrictStamp } from '@/utils/sessionDistrict';
import { noDriveMessage } from '@/utils/viewAsDrive';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  deletePlcContentDoc,
  setPlcContentDoc,
  updatePlcContentDoc,
} from '@/utils/plcContentWrites';

export const BANKS_COLLECTION = 'question_banks';
const BANK_EDIT_TRIES = 3;
export const SYNCED_BANKS_COLLECTION = 'synced_question_banks';
export const SYNCED_BANK_OWNERS_COLLECTION = 'synced_bank_owners';

export interface UseQuestionBanksResult {
  banks: QuestionBankMetadata[];
  loading: boolean;
  error: string | null;
  saveBank: (
    bank: QuestionBankData,
    existingDriveFileId?: string,
    placement?: { folderId: string }
  ) => Promise<QuestionBankMetadata>;
  loadBankData: (driveFileId: string) => Promise<QuestionBankData>;
  deleteBank: (meta: QuestionBankMetadata) => Promise<void>;
  duplicateBank: (meta: QuestionBankMetadata) => Promise<QuestionBankMetadata>;
  reorderBanks: (orderedIds: string[]) => Promise<void>;
  moveBankToLibraryFolder: (
    bankId: string,
    folderId: string | null
  ) => Promise<void>;
  shareBankWithPlc: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => Promise<QuestionBankMetadata>;
  unshareBankFromPlc: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => Promise<void>;
  appendQuestionsToBank: (
    target: { bankId: string } | { newTitle: string },
    questions: QuizQuestion[],
    stimuli: QuizStimulus[]
  ) => Promise<QuestionBankMetadata>;
  editBankQuestions: EditBankQuestions;
  isDriveConnected: boolean;
}

function bankMetaRef(uid: string, bankId: string) {
  return doc(db, 'users', uid, BANKS_COLLECTION, bankId);
}

function syncedBankRef(groupId: string) {
  return doc(db, SYNCED_BANKS_COLLECTION, groupId);
}

export function syncedBankOwnerRef(groupId: string) {
  return doc(db, SYNCED_BANK_OWNERS_COLLECTION, groupId);
}

async function deleteSyncedBank(groupId: string, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(syncedBankOwnerRef(groupId), { ownerUid: uid, at: Date.now() });
  batch.delete(syncedBankRef(groupId));
  await batch.commit();
}

function plcHeadersQuery(plcId: string, groupId: string) {
  return query(
    collection(db, 'plcs', plcId, BANKS_COLLECTION),
    where('syncGroupId', '==', groupId)
  );
}

export const useQuestionBanks = (
  userId: string | undefined
): UseQuestionBanksResult => {
  const { user, googleAccessToken, refreshGoogleToken } = useAuth();
  const { isConnected } = useGoogleDrive();
  const [banks, setBanks] = useState<QuestionBankMetadata[]>([]);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);
  const [prevUserId, setPrevUserId] = useState(userId);

  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setBanks([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;
    const q = query(
      collection(db, 'users', userId, BANKS_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBanks(snap.docs.map((d) => d.data() as QuestionBankMetadata));
        setError(null);
        setLoading(false);
      },
      (err) => {
        logError('useQuestionBanks.onSnapshot', err, { uid: userId });
        setError('Failed to load question banks');
        setLoading(false);
      }
    );
    return unsub;
  }, [userId]);

  const getDriveService = useCallback((): BankDriveLike => {
    if (isAuthBypass) {
      if (!userId) throw new Error('Not authenticated');
      return new BankDriveService(new MockQuizDriveService(userId));
    }
    if (!googleAccessToken) {
      throw new Error(
        noDriveMessage(
          'Not connected to Google Drive. Please sign in again to grant access.'
        )
      );
    }
    return new BankDriveService(
      new QuizDriveService(googleAccessToken, refreshGoogleToken)
    );
  }, [googleAccessToken, refreshGoogleToken, userId]);

  const readMeta = useCallback(
    async (
      uid: string,
      bankId: string
    ): Promise<QuestionBankMetadata | null> => {
      const snap = await getDoc(bankMetaRef(uid, bankId));
      return snap.exists() ? (snap.data() as QuestionBankMetadata) : null;
    },
    []
  );

  const publishSynced = useCallback(
    async (
      uid: string,
      bank: QuestionBankData,
      groupId: string,
      plcIds: string[],
      now: number
    ): Promise<SyncedQuestionBank> => {
      const ref = syncedBankRef(groupId);
      const snap = await getDoc(ref);
      const current = snap.exists()
        ? (snap.data() as SyncedQuestionBank)
        : null;
      const payload = {
        ...syncedBankPayload(bank, {
          groupId,
          ownerUid: uid,
          plcIds,
          version: current ? current.version + 1 : 1,
          createdAt: current?.createdAt ?? now,
          updatedAt: now,
        }),
        ...(current ? districtOf(current) : await sessionDistrictStamp()),
      };
      if (current) {
        await setDoc(ref, payload);
      } else {
        const batch = writeBatch(db);
        batch.set(syncedBankOwnerRef(groupId), { ownerUid: uid, at: now });
        batch.set(ref, payload);
        await batch.commit();
      }
      return payload;
    },
    []
  );

  const mirrorHeaders = useCallback(
    async (
      bank: QuestionBankData,
      sync: QuestionBankSyncLinkage,
      now: number
    ) => {
      const patch = plcBankHeaderPatch(bank, now);
      await Promise.all(
        sync.plcIds.map(async (plcId) => {
          const snap = await getDocs(plcHeadersQuery(plcId, sync.groupId));
          await Promise.all(
            snap.docs.map((d) =>
              updatePlcContentDoc(plcId, BANKS_COLLECTION, d.id, patch)
            )
          );
        })
      );
    },
    []
  );

  const publishBank = useCallback(
    async (
      uid: string,
      bank: QuestionBankData,
      sync: QuestionBankSyncLinkage | undefined,
      now: number
    ) => {
      if (!sync) return;
      await publishSynced(uid, bank, sync.groupId, sync.plcIds, now);
      await mirrorHeaders(bank, sync, now);
    },
    [publishSynced, mirrorHeaders]
  );

  const saveBank = useCallback(
    async (
      bank: QuestionBankData,
      existingDriveFileId?: string,
      placement?: { folderId: string }
    ): Promise<QuestionBankMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const now = Date.now();
      const updated: QuestionBankData = { ...bank, updatedAt: now };
      const existing = await readMeta(userId, bank.id);
      const driveFileId = await drive.saveBank(
        updated,
        existingDriveFileId ?? existing?.driveFileId
      );
      const metadata = buildBankMetadata(
        updated,
        driveFileId,
        existing ?? (placement ? { folderId: placement.folderId } : null)
      );
      await setDoc(bankMetaRef(userId, bank.id), metadata);
      await publishBank(userId, updated, existing?.sync, now);
      return metadata;
    },
    [userId, getDriveService, readMeta, publishBank]
  );

  const saveBankContent = useCallback(
    async (uid: string, bank: QuestionBankData, driveFileId: string) => {
      const drive = getDriveService();
      const now = Date.now();
      const updated: QuestionBankData = { ...bank, updatedAt: now };
      const savedFileId = await drive.saveBank(updated, driveFileId);
      try {
        await updateDoc(bankMetaRef(uid, bank.id), {
          ...buildBankMetadata(updated, savedFileId),
        });
      } catch (err) {
        if ((err as { code?: string }).code !== 'not-found') throw err;
        if (savedFileId !== driveFileId)
          await drive.deleteBankFile(savedFileId);
        return;
      }
      const current = await readMeta(uid, bank.id);
      await publishBank(uid, updated, current?.sync, now);
    },
    [getDriveService, readMeta, publishBank]
  );

  const loadBankData = useCallback(
    (driveFileId: string): Promise<QuestionBankData> =>
      getDriveService().loadBank(driveFileId),
    [getDriveService]
  );

  const deleteHeaders = useCallback(
    async (plcId: string, groupId: string): Promise<void> => {
      const snap = await getDocs(plcHeadersQuery(plcId, groupId));
      await Promise.all(
        snap.docs.map((d) => deletePlcContentDoc(plcId, BANKS_COLLECTION, d.id))
      );
    },
    []
  );

  const deleteBank = useCallback(
    async (meta: QuestionBankMetadata): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      await drive.deleteBankFile(meta.driveFileId).catch((err: unknown) => {
        logError('useQuestionBanks.deleteBank.drive', err, {
          bankId: meta.id,
          driveFileId: meta.driveFileId,
        });
      });
      const sync = meta.sync;
      if (sync) {
        await Promise.all(
          sync.plcIds.map((plcId) => deleteHeaders(plcId, sync.groupId))
        );
        await deleteSyncedBank(sync.groupId, userId);
      }
      await deleteDoc(bankMetaRef(userId, meta.id));
    },
    [userId, getDriveService, deleteHeaders]
  );

  const duplicateBank = useCallback(
    async (meta: QuestionBankMetadata): Promise<QuestionBankMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const source = await drive.loadBank(meta.driveFileId);
      const now = Date.now();
      const fresh: QuestionBankData = stripUndefined({
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(source.title || meta.title),
        questions: source.questions,
        stimuli:
          source.stimuli && source.stimuli.length > 0
            ? source.stimuli.map((s) => ({ ...s }))
            : undefined,
        targets:
          source.targets && source.targets.length > 0
            ? source.targets.map((t) => ({ ...t }))
            : undefined,
        language: source.language,
        createdAt: now,
        updatedAt: now,
      });
      let createdDriveFileId: string | undefined;
      try {
        createdDriveFileId = await drive.saveBank(fresh);
        const metadata = buildBankMetadata(fresh, createdDriveFileId, {
          folderId: meta.folderId,
          libraryFolderId: meta.libraryFolderId,
        });
        await setDoc(bankMetaRef(userId, fresh.id), metadata);
        return metadata;
      } catch (err) {
        if (createdDriveFileId) {
          await drive
            .deleteBankFile(createdDriveFileId)
            .catch((rollbackErr) => {
              logError('useQuestionBanks.duplicateBank.rollback', rollbackErr, {
                sourceBankId: meta.id,
                orphanDriveFileId: createdDriveFileId,
              });
            });
        }
        throw err;
      }
    },
    [userId, getDriveService]
  );

  const reorderBanks = useCallback(
    async (orderedIds: string[]): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const batch = writeBatch(db);
      orderedIds.forEach((id, index) => {
        batch.update(bankMetaRef(userId, id), { order: index });
      });
      await batch.commit();
    },
    [userId]
  );

  const moveBankToLibraryFolder = useCallback(
    async (bankId: string, folderId: string | null): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(bankMetaRef(userId, bankId), {
        libraryFolderId: folderId,
      });
    },
    [userId]
  );

  const shareBankWithPlc = useCallback(
    async (
      meta: QuestionBankMetadata,
      plcId: string
    ): Promise<QuestionBankMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const current = (await readMeta(userId, meta.id)) ?? meta;
      const bank = await drive.loadBank(current.driveFileId);
      const now = Date.now();
      const groupId = current.sync?.groupId ?? crypto.randomUUID();
      const sync = withPlcId(current.sync, groupId, plcId);
      await publishSynced(userId, bank, groupId, sync.plcIds, now);
      const header: PlcQuestionBankEntry = plcBankHeader(bank, {
        id: crypto.randomUUID(),
        syncGroupId: groupId,
        sharedBy: userId,
        sharedByEmail: user?.email ?? '',
        sharedByName: user?.displayName ?? user?.email ?? '',
        now,
      });
      await setPlcContentDoc(plcId, BANKS_COLLECTION, header.id, header);
      const metaRef = bankMetaRef(userId, meta.id);
      const next: QuestionBankMetadata = { ...current, sync, updatedAt: now };
      await viewAsDirectSave(metaRef, ['sync', 'updatedAt'], () =>
        setDoc(metaRef, next)
      );
      return next;
    },
    [userId, user, getDriveService, readMeta, publishSynced]
  );

  const unshareBankFromPlc = useCallback(
    async (meta: QuestionBankMetadata, plcId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const current = (await readMeta(userId, meta.id)) ?? meta;
      if (!current.sync) return;
      const groupId = current.sync.groupId;
      await deleteHeaders(plcId, groupId);
      const remaining = withoutPlcId(current.sync, plcId);
      if (remaining) {
        const bank = await getDriveService().loadBank(current.driveFileId);
        await publishSynced(
          userId,
          bank,
          groupId,
          remaining.plcIds,
          Date.now()
        );
      } else {
        await deleteSyncedBank(groupId, userId);
      }
      const next: QuestionBankMetadata = { ...current, updatedAt: Date.now() };
      delete next.sync;
      if (remaining) next.sync = remaining;
      await setDoc(bankMetaRef(userId, meta.id), next);
    },
    [userId, getDriveService, readMeta, publishSynced, deleteHeaders]
  );

  const appendQuestionsToBank = useCallback(
    async (
      target: { bankId: string } | { newTitle: string },
      questions: QuizQuestion[],
      stimuli: QuizStimulus[]
    ): Promise<QuestionBankMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const incoming: BankContent = {
        id: 'incoming',
        title: '',
        questions,
        stimuli,
      };
      const copied = copyBankQuestions(
        incoming,
        questions.map((q) => q.id)
      );
      if ('bankId' in target) {
        const meta = await readMeta(userId, target.bankId);
        if (!meta) throw new Error('Question bank not found');
        const bank = await getDriveService().loadBank(meta.driveFileId);
        const merged: QuestionBankData = stripUndefined({
          ...bank,
          questions: [...bank.questions, ...copied.questions],
          stimuli:
            (bank.stimuli?.length ?? 0) + copied.stimuli.length > 0
              ? [...(bank.stimuli ?? []), ...copied.stimuli]
              : undefined,
        });
        return saveBank(merged, meta.driveFileId);
      }
      const now = Date.now();
      const fresh: QuestionBankData = stripUndefined({
        id: crypto.randomUUID(),
        title: target.newTitle,
        questions: copied.questions,
        stimuli: copied.stimuli.length > 0 ? copied.stimuli : undefined,
        createdAt: now,
        updatedAt: now,
      });
      return saveBank(fresh);
    },
    [userId, getDriveService, readMeta, saveBank]
  );

  const editBankQuestions = useCallback<EditBankQuestions>(
    async (bankId, edit) => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      for (let i = 0; i < BANK_EDIT_TRIES; i++) {
        const meta = await readMeta(userId, bankId);
        if (!meta) return;
        const bank = await drive.loadBank(meta.driveFileId);
        const questions = edit(bank.questions);
        if (!questions) return;
        const [latest, latestMeta] = await Promise.all([
          drive.loadBank(meta.driveFileId),
          readMeta(userId, bankId),
        ]);
        if (!latestMeta) return;
        if (
          latest.updatedAt !== bank.updatedAt ||
          latestMeta.driveFileId !== meta.driveFileId
        )
          continue;
        await saveBankContent(
          userId,
          { ...bank, id: bankId, questions },
          meta.driveFileId
        );
        return;
      }
      throw new Error('Question bank kept changing');
    },
    [userId, getDriveService, readMeta, saveBankContent]
  );

  return {
    banks,
    loading,
    error,
    saveBank,
    loadBankData,
    deleteBank,
    duplicateBank,
    reorderBanks,
    moveBankToLibraryFolder,
    shareBankWithPlc,
    unshareBankFromPlc,
    appendQuestionsToBank,
    editBankQuestions,
    isDriveConnected: isAuthBypass || isConnected,
  };
};
