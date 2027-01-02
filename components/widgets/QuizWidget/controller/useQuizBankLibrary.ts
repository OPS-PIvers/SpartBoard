import { useState, useCallback, useMemo } from 'react';
import { useBankSources, type BankSource } from '@/hooks/useBankSources';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import type { QuestionBankData, QuestionBankMetadata } from '@/types';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { useFolders } from '@/hooks/useFolders';
import { questionBankCopyLink } from '@/utils/questionBankLink';
import { removeDistrictBank } from '@/hooks/useDistrictLibrary';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';

interface UseQuizBankLibraryArgs {
  user: AuthContextType['user'];
  districtLibraryOn: boolean;
  bankLinksOn: boolean;
  addToast: DashboardContextValue['addToast'];
}

export const useQuizBankLibrary = ({
  user,
  districtLibraryOn,
  bankLinksOn,
  addToast,
}: UseQuizBankLibraryArgs) => {
  const {
    sources: bankSources,
    loading: bankSourcesLoading,
    loadBankContent,
    loadBankContentsForQuiz,
  } = useBankSources(user?.uid, { districtLibrary: districtLibraryOn });
  const {
    banks,
    loading: banksLoading,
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
  } = useQuestionBanks(user?.uid);
  const uid = user?.uid;
  const bankCopyLink = useMemo(
    () =>
      uid && bankLinksOn
        ? questionBankCopyLink(uid, loadBankData, addToast)
        : undefined,
    [uid, bankLinksOn, loadBankData, addToast]
  );
  const sharedBankSources = useMemo(
    () => bankSources.filter((s) => s.kind === 'plc'),
    [bankSources]
  );
  const districtBankSources = useMemo(
    () => bankSources.filter((s) => s.kind === 'district'),
    [bankSources]
  );
  const removeDistrictSource = useCallback(
    async (source: BankSource) => {
      if (!user?.uid) return;
      await removeDistrictBank(user.uid, source.bankId);
    },
    [user]
  );
  const bankApi = useMemo(
    () => ({
      sources: bankSources,
      loadBankContent,
      appendQuestionsToBank,
      removeDistrictSource,
    }),
    [bankSources, loadBankContent, appendQuestionsToBank, removeDistrictSource]
  );
  const {
    folders: bankFolders,
    moveItem: moveBankItem,
    createFolder: createBankFolder,
  } = useFolders(user?.uid, 'question_bank');
  const [editingBank, setEditingBank] = useState<QuestionBankData | null>(null);
  const [editingBankMeta, setEditingBankMeta] =
    useState<QuestionBankMetadata | null>(null);
  const [shareBankTarget, setShareBankTarget] =
    useState<QuestionBankMetadata | null>(null);
  const bankDelete = useLibraryDelete<QuestionBankMetadata>({
    noun: LIBRARY_ITEM_NOUNS.bank,
    titleOf: (meta) => meta.title,
    detail: (metas) =>
      metas.length === 1
        ? 'Quizzes that draw from it will stop resolving.'
        : 'Quizzes that draw from them will stop resolving.',
    remove: (meta) => deleteBank(meta),
    addToast,
  });
  const bankDuplicate = useLibraryDuplicate({
    duplicate: duplicateBank,
    addToast,
  });

  return {
    bankSources,
    bankSourcesLoading,
    loadBankContentsForQuiz,
    loadBankContent,
    banks,
    banksLoading,
    saveBank,
    loadBankData,
    reorderBanks,
    moveBankToLibraryFolder,
    shareBankWithPlc,
    bankCopyLink,
    unshareBankFromPlc,
    editBankQuestions,
    sharedBankSources,
    districtBankSources,
    removeDistrictSource,
    bankApi,
    bankFolders,
    moveBankItem,
    createBankFolder,
    editingBank,
    setEditingBank,
    editingBankMeta,
    setEditingBankMeta,
    shareBankTarget,
    setShareBankTarget,
    bankDelete,
    bankDuplicate,
  };
};
