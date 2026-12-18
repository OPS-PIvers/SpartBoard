import { useEffect, useRef } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import type { PaperBatch, QuizData, QuizMetadata } from '@/types';
import type { QuizDriveLike } from '@/utils/mockQuizDriveService';
import {
  callJoinPlcQuizSyncGroup,
  pullSyncedQuizContent,
} from '@/hooks/useSyncedQuizGroups';
import { quizServedQuestionCount } from '@/utils/questionBanks';
import {
  clearPendingQuizCopy,
  listPendingQuizCopyBatches,
} from '@/utils/paperBatchStore';
import { buildQuizSearchText } from '@/utils/quizSearchText';
import { countQuestionsNeedingKey } from '@/utils/quizNeedsKey';
import { logError } from '@/utils/logError';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';

const SESSION_KEY_PREFIX = 'spartboard:pendingQuizCopies:';
const QUIZZES_COLLECTION = 'quizzes';

export type QuizReplicaWriter = Pick<QuizDriveLike, 'saveQuiz'>;

export interface PendingQuizCopyResult {
  title: string;
  requestedByName: string;
}

interface PendingCopiesArgs {
  uid: string | null | undefined;
  googleAccessToken: string | null | undefined;
  refreshGoogleToken?: () => Promise<string | null>;
  onCopyAdded?: (result: PendingQuizCopyResult) => void;
}

async function loadQuizReplicaWriter(
  uid: string,
  googleAccessToken: string | null | undefined,
  refreshGoogleToken?: () => Promise<string | null>
): Promise<QuizReplicaWriter | null> {
  if (isAuthBypass) {
    const { MockQuizDriveService } =
      await import('@/utils/mockQuizDriveService');
    return new MockQuizDriveService(uid);
  }
  if (!googleAccessToken) return null;
  const { QuizDriveService } = await import('@/utils/quizDriveService');
  return new QuizDriveService(googleAccessToken, refreshGoogleToken);
}

export function usePendingTeammateQuizCopies({
  uid,
  googleAccessToken,
  refreshGoogleToken,
  onCopyAdded,
}: PendingCopiesArgs): void {
  const didRunRef = useRef(false);
  const onCopyAddedRef = useRef(onCopyAdded);
  useEffect(() => {
    onCopyAddedRef.current = onCopyAdded;
  }, [onCopyAdded]);

  useEffect(() => {
    if (!uid) return;
    if (!isAuthBypass && !googleAccessToken) return;
    if (didRunRef.current) return;
    didRunRef.current = true;

    const storageKey = `${SESSION_KEY_PREFIX}${uid}`;
    try {
      if (
        typeof window !== 'undefined' &&
        window.sessionStorage.getItem(storageKey)
      ) {
        return;
      }
    } catch {
      // sessionStorage unavailable — the per-mount ref still guards re-entry.
    }

    void (async () => {
      const batches = await listPendingQuizCopyBatches(uid);
      if (batches.length > 0) {
        const drive = await loadQuizReplicaWriter(
          uid,
          googleAccessToken,
          refreshGoogleToken
        );
        if (!drive) return;
        await reconcilePendingQuizCopies(uid, drive, batches, (result) =>
          onCopyAddedRef.current?.(result)
        );
      }
      try {
        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(storageKey, '1');
        }
      } catch {
        // ignore — the per-mount ref already prevents duplicate runs.
      }
    })().catch((err) => {
      logError('usePendingTeammateQuizCopies.sweep', err, { uid });
    });
  }, [uid, googleAccessToken, refreshGoogleToken]);
}

export async function reconcilePendingQuizCopies(
  uid: string,
  quizDrive: QuizReplicaWriter,
  batches: readonly PaperBatch[],
  onCopyAdded?: (result: PendingQuizCopyResult) => void
): Promise<void> {
  for (const batch of batches) {
    const pending = batch.pendingQuizCopy;
    if (!pending) continue;
    try {
      const existing = await getDocs(
        query(
          collection(db, 'users', uid, QUIZZES_COLLECTION),
          where('sync.groupId', '==', pending.groupId),
          limit(1)
        )
      );
      const found = existing.docs[0];
      if (found) {
        await clearPendingQuizCopy(uid, batch.id, found.id);
        continue;
      }

      const join = await callJoinPlcQuizSyncGroup(
        pending.plcId,
        pending.plcQuizId
      );
      const canonical = await pullSyncedQuizContent(pending.groupId);
      const now = Date.now();
      const quizData: QuizData = {
        id: batch.quizId,
        title: canonical.title,
        questions: canonical.questions,
        ...syncedQuizContentFields(canonical),
        createdAt: pending.requestedAt,
        updatedAt: now,
      };
      const driveFileId = await quizDrive.saveQuiz(quizData);

      const metadata: QuizMetadata = {
        id: batch.quizId,
        title: canonical.title,
        driveFileId,
        questionCount: quizServedQuestionCount(quizData),
        searchText: buildQuizSearchText(canonical.questions),
        needsKeyCount: countQuestionsNeedingKey(canonical.questions),
        createdAt: pending.requestedAt,
        updatedAt: now,
        sync: {
          groupId: pending.groupId,
          lastSyncedVersion: Math.max(canonical.version, join.version),
        },
        ...(canonical.behavior ? { behavior: canonical.behavior } : {}),
        ...(canonical.language ? { language: canonical.language } : {}),
      };
      await setDoc(
        doc(db, 'users', uid, QUIZZES_COLLECTION, batch.quizId),
        metadata
      );
      await clearPendingQuizCopy(uid, batch.id, batch.quizId);
      onCopyAdded?.({
        title: canonical.title,
        requestedByName: pending.requestedByName,
      });
    } catch (err) {
      logError('usePendingTeammateQuizCopies.copy', err, {
        uid,
        batchId: batch.id,
        groupId: pending.groupId,
      });
    }
  }
}
