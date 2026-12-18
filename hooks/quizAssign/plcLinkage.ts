import type { Plc, PlcLinkage, QuizData, QuizMetadata } from '@/types';
import {
  callLeaveSyncedQuizGroup,
  createSyncedQuizGroup,
  syncedTranslationsInput,
  type SyncedTranslationsLoad,
} from '@/hooks/useSyncedQuizGroups';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { resolvePlcPoolSyncGroupId } from '@/utils/plcPooling';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import { logError } from '@/utils/logError';

export interface QuizPlcLinkageForAssign {
  plcLinkage: PlcLinkage | undefined;
  plcPoolSyncGroupId: string | undefined;
  plcTemplateSyncGroupId: string | undefined;
  mintedSyncGroupId: string | undefined;
}

interface PoolEntry {
  title: string;
  syncGroupId: string;
  deletedAt?: number | null;
  archived?: boolean;
}

export async function resolveQuizPlcLinkageForAssign({
  plc,
  uid,
  meta,
  data,
  plcLibrary,
  canPromote,
  attachSyncLinkage,
  loadSyncedTranslations,
  logScope,
}: {
  plc: Plc | undefined;
  uid: string;
  meta: QuizMetadata;
  data: QuizData;
  plcLibrary: readonly PoolEntry[];
  canPromote: boolean;
  attachSyncLinkage: (
    quizId: string,
    linkage: { groupId: string; lastSyncedVersion: number }
  ) => Promise<unknown>;
  loadSyncedTranslations: (
    meta: QuizMetadata,
    docBase?: Record<string, unknown>
  ) => Promise<SyncedTranslationsLoad>;
  logScope: string;
}): Promise<QuizPlcLinkageForAssign> {
  const plcLinkage = buildPlcLinkage(plc);
  if (!plc || !plcLinkage) {
    return {
      plcLinkage: undefined,
      plcPoolSyncGroupId: undefined,
      plcTemplateSyncGroupId: meta.sync?.groupId,
      mintedSyncGroupId: undefined,
    };
  }
  const plcPoolSyncGroupId = resolvePlcPoolSyncGroupId({
    quizSyncGroupId: meta.sync?.groupId,
    quizTitle: meta.title,
    libraryEntries: plcLibrary.filter((entry) => !entry.archived),
  });
  let plcTemplateSyncGroupId = meta.sync?.groupId;
  let mintedSyncGroupId: string | undefined;
  if (!plcTemplateSyncGroupId && canPromote) {
    const groupId = crypto.randomUUID();
    try {
      const translations = syncedTranslationsInput(
        await loadSyncedTranslations(meta, {
          title: data.title,
          questions: data.questions,
          stimuli: data.stimuli,
          behavior: meta.behavior,
        })
      ).translations;
      await createSyncedQuizGroup({
        groupId,
        uid,
        title: data.title,
        questions: data.questions,
        ...syncedQuizContentFields(data),
        plcId: plc.id,
        behavior: meta.behavior,
        ...(translations ? { translations } : {}),
      });
      try {
        await attachSyncLinkage(meta.id, {
          groupId,
          lastSyncedVersion: 1,
        });
        plcTemplateSyncGroupId = groupId;
        mintedSyncGroupId = groupId;
      } catch (linkageErr) {
        try {
          await callLeaveSyncedQuizGroup(groupId);
        } catch (leaveErr) {
          logError(`${logScope}.promoteSync.rollbackLeave`, leaveErr, {
            plcId: plc.id,
            syncGroupId: groupId,
          });
        }
        logError(`${logScope}.promoteSync.attachLinkage`, linkageErr, {
          plcId: plc.id,
          quizId: meta.id,
        });
      }
    } catch (createErr) {
      logError(`${logScope}.promoteSync.create`, createErr, {
        plcId: plc.id,
        quizId: meta.id,
      });
    }
  }
  return {
    plcLinkage,
    plcPoolSyncGroupId,
    plcTemplateSyncGroupId,
    mintedSyncGroupId,
  };
}
