import { useCallback, useMemo, useState } from 'react';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
import type {
  Plc,
  QuestionBankMetadata,
  QuizAssignment,
  QuizMetadata,
} from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { DialogContextValue } from '@/context/DialogContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseQuestionBanksResult } from '@/hooks/useQuestionBanks';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { BankSource, UseBankSourcesResult } from '@/hooks/useBankSources';
import {
  callLeaveSyncedQuizGroup,
  createSyncedQuizGroup,
  syncedTranslationsInput,
} from '@/hooks/useSyncedQuizGroups';
import { writePlcQuizEntry } from '@/hooks/usePlcQuizzes';
import {
  quizHasBankSlots,
  quizServedQuestionCount,
  randomBankSlots,
} from '@/utils/questionBanks';
import {
  reconcileBankSlotsForPlcShare,
  unsharedBanksMessage,
} from '@/utils/questionBankShare';
import { logError } from '@/utils/logError';
import { rollbackMintedSyncGroup } from '@/utils/plcSyncRollback';
import { getPlcMemberEmail } from '@/utils/plc';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import { isSandboxed } from '@/utils/tourSandbox';

interface UseQuizPlcShareArgs {
  user: AuthContextType['user'];
  plcs: Plc[];
  banks: UseQuestionBanksResult['banks'];
  shareBankWithPlc: UseQuestionBanksResult['shareBankWithPlc'];
  sharedBankSources: BankSource[];
  loadQuizData: UseQuizResult['loadQuizData'];
  saveQuiz: UseQuizResult['saveQuiz'];
  attachSyncLinkage: UseQuizResult['attachSyncLinkage'];
  detachSyncLinkage: UseQuizResult['detachSyncLinkage'];
  loadSyncedTranslations: UseQuizResult['loadSyncedTranslations'];
  addToast: DashboardContextValue['addToast'];
  showConfirm: DialogContextValue['showConfirm'];
  shareAssignmentWithPlc: UseQuizAssignmentsResult['shareAssignmentWithPlc'];
  stopSharingAssignmentWithPlc: UseQuizAssignmentsResult['stopSharingAssignmentWithPlc'];
  setSharePlcResultsTarget: (target: QuizAssignment | null) => void;
  shareQuiz?: UseQuizResult['shareQuiz'];
  loadBankContentsForQuiz?: UseBankSourcesResult['loadBankContentsForQuiz'];
  bankCopyLink?: LibraryCopyLink<QuestionBankMetadata>;
}

export const useQuizPlcShare = ({
  user,
  plcs,
  banks,
  shareBankWithPlc,
  sharedBankSources,
  loadQuizData,
  saveQuiz,
  attachSyncLinkage,
  detachSyncLinkage,
  loadSyncedTranslations,
  addToast,
  showConfirm,
  shareAssignmentWithPlc,
  stopSharingAssignmentWithPlc,
  setSharePlcResultsTarget,
  shareQuiz,
  loadBankContentsForQuiz,
  bankCopyLink,
}: UseQuizPlcShareArgs) => {
  const [shareWithPlcTargets, setShareWithPlcTargets] = useState<
    QuizMetadata[]
  >([]);
  const [shareWithPlcBankTargets, setShareWithPlcBankTargets] = useState<
    QuestionBankMetadata[]
  >([]);

  const handleShareWithPlc = useCallback(
    async (
      quizMeta: QuizMetadata,
      plcId: string,
      ownBanks: readonly QuestionBankMetadata[] = banks
    ): Promise<void> => {
      if (!user) throw new Error('Not authenticated.');
      const plc = plcs.find((p) => p.id === plcId);
      if (!plc) {
        throw new Error('That PLC is no longer available.');
      }
      if (isSandboxed(quizMeta.id)) return;
      let data = await loadQuizData(quizMeta.driveFileId);
      if (quizHasBankSlots(data)) {
        const check = reconcileBankSlotsForPlcShare(
          data,
          ownBanks,
          plcId,
          sharedBankSources,
          user.uid
        );
        if (check.unsharedBankTitles.length > 0) {
          throw new Error(unsharedBanksMessage(check.unsharedBankTitles));
        }
        if (check.changed) {
          data = { ...data, bankSlots: check.bankSlots };
          await saveQuiz(data, quizMeta.driveFileId);
        }
      }

      let syncGroupId: string;
      let minted = false;
      if (quizMeta.sync) {
        syncGroupId = quizMeta.sync.groupId;
      } else {
        syncGroupId = crypto.randomUUID();
        await createSyncedQuizGroup({
          groupId: syncGroupId,
          uid: user.uid,
          title: data.title,
          questions: data.questions,
          ...syncedQuizContentFields(data),
          plcId,
          behavior: quizMeta.behavior,
          ...syncedTranslationsInput(
            await loadSyncedTranslations(quizMeta, {
              title: data.title,
              questions: data.questions,
              stimuli: data.stimuli,
              behavior: quizMeta.behavior,
            })
          ),
        });
        try {
          await attachSyncLinkage(quizMeta.id, {
            groupId: syncGroupId,
            lastSyncedVersion: 1,
          });
        } catch (linkageErr) {
          try {
            await callLeaveSyncedQuizGroup(syncGroupId);
          } catch (leaveErr) {
            logError('QuizWidget.shareWithPlc.rollbackLeave', leaveErr, {
              plcId,
              syncGroupId,
            });
          }
          throw linkageErr;
        }
        minted = true;
      }

      const ownerEmailLower =
        getPlcMemberEmail(plc, user.uid) ??
        (user.email ? user.email.toLowerCase() : '');
      const { sessionMode, sessionOptions, attemptLimit } =
        getQuizBehavior(quizMeta);
      try {
        await writePlcQuizEntry(plcId, user.uid, {
          plcQuizId: crypto.randomUUID(),
          syncGroupId,
          title: data.title,
          questionCount: quizServedQuestionCount(data),
          sharedByName: user.displayName ?? '',
          sharedByEmail: ownerEmailLower,
          sessionMode,
          sessionOptions,
          attemptLimit,
          quizId: quizMeta.id,
        });
      } catch (entryErr) {
        if (minted) {
          await rollbackMintedSyncGroup({
            itemId: quizMeta.id,
            groupId: syncGroupId,
            detachSyncLinkage,
            leaveGroup: callLeaveSyncedQuizGroup,
            logScope: 'QuizWidget.shareWithPlc',
            context: { plcId },
          });
        }
        throw entryErr;
      }
    },
    [
      attachSyncLinkage,
      detachSyncLinkage,
      loadQuizData,
      loadSyncedTranslations,
      plcs,
      user,
      banks,
      sharedBankSources,
      saveQuiz,
    ]
  );

  const handleStopSharingPlc = useCallback(
    async (a: QuizAssignment): Promise<void> => {
      const plcName = a.plc?.name ?? 'your PLC';
      const ok = await showConfirm(
        `Stop sharing "${a.quizTitle}" results with ${plcName}? Its responses leave the team's pooled view.`,
        {
          title: 'Stop sharing results',
          variant: 'warning',
          confirmLabel: 'Stop sharing',
        }
      );
      if (!ok) return;
      try {
        await stopSharingAssignmentWithPlc(a.id);
        addToast(`No longer sharing results with ${plcName}.`, 'success');
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Could not stop sharing.',
          'error'
        );
      }
    },
    [addToast, showConfirm, stopSharingAssignmentWithPlc]
  );

  const onShareWithPlc = (meta: QuizMetadata) => {
    if (plcs.length === 0) {
      addToast(
        'Join a team under My Teams in the sidebar to share quizzes with teammates.',
        'info'
      );
      return;
    }
    setShareWithPlcTargets([meta]);
    setShareWithPlcBankTargets([]);
  };

  const onBulkShareWithPlc = (
    metas: QuizMetadata[],
    bankMetas: QuestionBankMetadata[] = []
  ) => {
    if (plcs.length === 0) {
      addToast(
        'Join a team under My Teams in the sidebar to share quizzes with teammates.',
        'info'
      );
      return;
    }
    setShareWithPlcTargets(metas);
    setShareWithPlcBankTargets(bankMetas);
  };

  const clearShareWithPlcTargets = () => {
    setShareWithPlcTargets([]);
    setShareWithPlcBankTargets([]);
  };

  const onConfirmShareWithPlc = async (plcId: string) => {
    const plcName = plcs.find((p) => p.id === plcId)?.name ?? 'your PLC';
    const failedTitles: string[] = [];
    const sharedBanks = new Map<string, QuestionBankMetadata>();
    for (const bank of shareWithPlcBankTargets) {
      if (bank.sync?.plcIds.includes(plcId)) continue;
      try {
        sharedBanks.set(bank.id, await shareBankWithPlc(bank, plcId));
      } catch (err) {
        failedTitles.push(bank.title || 'Untitled');
        logError('QuizWidget.shareBankWithPlc', err, {
          plcId,
          bankId: bank.id,
        });
      }
    }
    const ownBanks = banks.map((b) => sharedBanks.get(b.id) ?? b);
    for (const target of shareWithPlcTargets) {
      try {
        await handleShareWithPlc(target, plcId, ownBanks);
      } catch (err) {
        failedTitles.push(target.title || 'Untitled');
        logError('QuizWidget.shareWithPlc', err, {
          plcId,
          quizId: target.id,
        });
      }
    }
    const total = shareWithPlcTargets.length + shareWithPlcBankTargets.length;
    const shared = total - failedTitles.length;
    const noun = shareTargetNoun(
      shareWithPlcTargets.length,
      shareWithPlcBankTargets.length
    );
    if (failedTitles.length === 0) {
      addToast(
        shared === 1
          ? `Shared with ${plcName}.`
          : `Shared ${shared} ${noun} with ${plcName}.`,
        'success'
      );
      clearShareWithPlcTargets();
      return;
    }
    if (shared > 0) {
      addToast(
        `Shared ${shared} of ${total} ${noun} with ${plcName}.`,
        'warning'
      );
    }
    throw new Error(`Failed to share: ${failedTitles.join(', ')}. Try again.`);
  };

  const onConfirmSharePlcResults = async (
    sharePlcResultsTarget: QuizAssignment,
    plc: Plc,
    poolSyncGroupId: string
  ) => {
    await shareAssignmentWithPlc(sharePlcResultsTarget.id, {
      plc,
      poolSyncGroupId,
    });
    addToast(`Results now pool with ${plc.name}.`, 'success');
    setSharePlcResultsTarget(null);
  };

  const shareTargetCount =
    shareWithPlcTargets.length + shareWithPlcBankTargets.length;
  const shareWithPlcTitle =
    shareTargetCount === 0
      ? null
      : shareTargetCount === 1
        ? [...shareWithPlcTargets, ...shareWithPlcBankTargets][0].title ||
          'Untitled'
        : `${shareTargetCount} ${shareTargetNoun(shareWithPlcTargets.length, shareWithPlcBankTargets.length)}`;

  const folderPlcShare = useMemo(
    () =>
      user
        ? {
            plcs,
            shareQuiz: handleShareWithPlc,
            shareBank: shareBankWithPlc,
            bankCopyLink,
            shareLink: shareQuiz
              ? async (meta: QuizMetadata, carried: Set<string>) => {
                  const drawn: string[] = [];
                  const url = await shareQuiz(
                    meta,
                    loadBankContentsForQuiz &&
                      ((quiz) => {
                        for (const slot of randomBankSlots(quiz))
                          drawn.push(slot.bankId);
                        return loadBankContentsForQuiz(quiz);
                      })
                  );
                  for (const id of drawn) carried.add(id);
                  return url;
                }
              : undefined,
          }
        : undefined,
    [
      user,
      plcs,
      handleShareWithPlc,
      shareBankWithPlc,
      shareQuiz,
      loadBankContentsForQuiz,
      bankCopyLink,
    ]
  );

  return {
    shareWithPlcTargets,
    shareWithPlcBankTargets,
    shareWithPlcTitle,
    folderPlcShare,
    clearShareWithPlcTargets,
    handleStopSharingPlc,
    onShareWithPlc,
    onBulkShareWithPlc,
    onConfirmShareWithPlc,
    onConfirmSharePlcResults,
  };
};

export const shareTargetNoun = (
  quizCount: number,
  bankCount: number
): string =>
  bankCount === 0 ? 'quizzes' : quizCount === 0 ? 'question banks' : 'items';
