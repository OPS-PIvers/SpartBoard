import { useState, useCallback, useEffect, useRef } from 'react';
import { useFolders } from '@/hooks/useFolders';
import { useSchoologyInbox } from '@/hooks/useSchoologyInbox';
import { useImportHandoff } from '@/components/import/importHandoff';
import {
  claimSchoologyReview,
  subscribeSchoologyReview,
} from '@/utils/schoologyInbox';
import {
  SHUFFLED_BEHAVIOR,
  type VersionImportBuild,
} from '@/utils/quizDocumentImport/versionPlan';
import { saveRubricDoc } from '@/hooks/useRubrics';

import type { AuthContextType } from '@/context/AuthContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseQuestionBanksResult } from '@/hooks/useQuestionBanks';

interface UseQuizImportsArgs {
  widgetId: string;
  user: AuthContextType['user'];
  canImportFromSchoology: boolean;
  takesSchoologyReview: boolean;
  saveQuiz: UseQuizResult['saveQuiz'];
  saveBank: UseQuestionBanksResult['saveBank'];
  moveBankToLibraryFolder: UseQuestionBanksResult['moveBankToLibraryFolder'];
  createQuizFolder: ReturnType<typeof useFolders>['createFolder'];
  moveQuizItem: ReturnType<typeof useFolders>['moveItem'];
}

export const useQuizImports = ({
  widgetId,
  user,
  canImportFromSchoology,
  takesSchoologyReview,
  saveQuiz,
  saveBank,
  moveBankToLibraryFolder,
  createQuizFolder,
  moveQuizItem,
}: UseQuizImportsArgs) => {
  const [bankImportOpen, setBankImportOpen] = useState(false);
  const pendingHandoff = useImportHandoff(widgetId);
  const [bankCartridge, setBankCartridge] = useState<File | null>(null);
  const [quizCartridge, setQuizCartridge] = useState<File | null>(null);
  const savedCartridgeQuizzes = useRef(new Map<string, string>());
  const schoologyInbox = useSchoologyInbox(user?.uid, canImportFromSchoology);
  const [schoologyReviewOpen, setSchoologyReviewOpen] = useState(false);
  useEffect(() => {
    if (!takesSchoologyReview) return;
    const open = () => {
      if (claimSchoologyReview()) setSchoologyReviewOpen(true);
    };

    open();
    return subscribeSchoologyReview(open);
  }, [takesSchoologyReview]);
  const saveVersionImport = useCallback(
    async (ready: VersionImportBuild) => {
      if (ready.rubrics.length > 0) {
        const uid = user?.uid;
        if (!uid) throw new Error('Not authenticated');
        for (const rubric of ready.rubrics) await saveRubricDoc(uid, rubric);
      }
      const folderId = await createQuizFolder(ready.folderTitle, null);
      if (ready.bank) {
        await saveBank(ready.bank);
        await moveBankToLibraryFolder(ready.bank.id, folderId);
      }
      for (const { quiz, shuffle } of ready.quizzes) {
        const meta = await saveQuiz(
          quiz,
          undefined,
          shuffle ? SHUFFLED_BEHAVIOR : undefined
        );
        await moveQuizItem(meta.id, folderId);
      }
    },
    [
      user?.uid,
      createQuizFolder,
      saveBank,
      moveBankToLibraryFolder,
      saveQuiz,
      moveQuizItem,
    ]
  );

  return {
    bankImportOpen,
    setBankImportOpen,
    pendingHandoff,
    bankCartridge,
    setBankCartridge,
    quizCartridge,
    setQuizCartridge,
    savedCartridgeQuizzes,
    schoologyInbox,
    schoologyReviewOpen,
    setSchoologyReviewOpen,
    saveVersionImport,
  };
};
