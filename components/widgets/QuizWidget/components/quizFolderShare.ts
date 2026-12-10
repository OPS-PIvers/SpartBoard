// Quiz library's own PLC share paths (quizzes and the banks filed beside them) for folder sharing.
import { useMemo } from 'react';
import type { Plc, QuestionBankMetadata, QuizMetadata } from '@/types';
import {
  presentEntries,
  shareEach,
  type FolderPlcShareAdapter,
  type FolderShareItem,
} from '@/components/common/library/folderShare';
import { loadPlcEntries } from '@/hooks/usePlcLibraryEntries';
import { useLibraryFolderShare } from '@/components/common/library/useLibraryFolderShare';
import type { UseFoldersResult } from '@/hooks/useFolderTree';
import {
  shareIdFromUrl,
  type FolderLinkAdapter,
} from '@/components/common/library/folderLink';

export interface QuizFolderShare {
  plcs: Plc[];
  shareQuiz: (
    meta: QuizMetadata,
    plcId: string,
    ownBanks?: readonly QuestionBankMetadata[]
  ) => Promise<void>;
  /** Publishes the quiz's copy link (banks it draws from included); resolves to its URL. */
  shareLink?: (meta: QuizMetadata) => Promise<string>;
  shareBank: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => Promise<QuestionBankMetadata>;
}

// Banks and quizzes share one folder tree, so bank ids carry a prefix.
const BANK = 'bank:';

function useQuizFolderPlcAdapter({
  share,
  userId,
  quizzes,
  banks,
  bankFolderOf,
  isDistrictCopy,
}: {
  share?: QuizFolderShare;
  userId?: string;
  quizzes: QuizMetadata[];
  banks: QuestionBankMetadata[];
  bankFolderOf: (bank: QuestionBankMetadata) => string | null;
  isDistrictCopy?: (quiz: QuizMetadata) => boolean;
}): FolderPlcShareAdapter | undefined {
  return useMemo(() => {
    if (!share || !userId) return undefined;
    const ownQuizzes = quizzes.filter((q) => !isDistrictCopy?.(q));
    const quizById = new Map(ownQuizzes.map((q) => [q.id, q]));
    const bankById = new Map(banks.map((b) => [`${BANK}${b.id}`, b]));
    const items: FolderShareItem[] = [
      ...banks.map((b) => ({
        id: `${BANK}${b.id}`,
        title: b.title,
        folderId: bankFolderOf(b),
      })),
      ...ownQuizzes.map((q) => ({
        id: q.id,
        title: q.title,
        folderId: q.folderId ?? null,
      })),
    ];
    return {
      plcs: share.plcs,
      items,
      // Quiz and bank shares are synced groups, so edits already reach the PLC.
      loadShared: async (plc, keepRemoved) => {
        const shared = new Map<string, number>();
        for (const [id, b] of bankById) {
          if (b.sync?.plcIds.includes(plc.id)) shared.set(id, Infinity);
        }
        const entries = presentEntries(
          await loadPlcEntries(plc.id, 'quizzes'),
          keepRemoved
        );
        const groups = new Set(entries.map((e) => e.data.syncGroupId));
        const quizIds = new Set(entries.map((e) => e.data.quizId));
        for (const q of ownQuizzes) {
          if (quizIds.has(q.id) || (q.sync && groups.has(q.sync.groupId)))
            shared.set(q.id, Infinity);
        }
        return shared;
      },
      // Banks first, so quizzes that draw from them pass the shared-bank check.
      share: async (itemIds, plc) => {
        const sharedBanks = new Map<string, QuestionBankMetadata>();
        const bankIds = itemIds.filter((id) => bankById.has(id));
        const failed = await shareEach(
          bankIds,
          async (id) => {
            const bank = bankById.get(id);
            if (!bank) return;
            sharedBanks.set(bank.id, await share.shareBank(bank, plc.id));
          },
          'QuizFolderShare.bank'
        );
        const ownBanks = banks.map((b) => sharedBanks.get(b.id) ?? b);
        failed.push(
          ...(await shareEach(
            itemIds.filter((id) => quizById.has(id)),
            async (id) => {
              const quiz = quizById.get(id);
              if (quiz) await share.shareQuiz(quiz, plc.id, ownBanks);
            },
            'QuizFolderShare.quiz'
          ))
        );
        return failed;
      },
    };
  }, [share, userId, quizzes, banks, bankFolderOf, isDistrictCopy]);
}

/** Share with PLC for whole Quiz library folders (quizzes and banks). */
export function useQuizFolderShare(
  share: QuizFolderShare | undefined,
  folderState: Pick<UseFoldersResult, 'folders' | 'setFolderPlcSync'>,
  opts: Omit<Parameters<typeof useQuizFolderPlcAdapter>[0], 'share'>
) {
  const adapter = useQuizFolderPlcAdapter({ ...opts, share });
  const { quizzes, isDistrictCopy } = opts;
  const shareLink = share?.shareLink;
  // Banks have no copy link; a quiz's link carries the banks it draws from.
  const link = useMemo<FolderLinkAdapter | undefined>(() => {
    if (!shareLink) return undefined;
    const own = quizzes.filter((q) => !isDistrictCopy?.(q));
    const byId = new Map(own.map((q) => [q.id, q]));
    return {
      library: 'quiz',
      items: own.map((q) => ({
        id: q.id,
        title: q.title,
        folderId: q.folderId ?? null,
      })),
      shareOne: async (id) => {
        const quiz = byId.get(id);
        if (!quiz) throw new Error('Quiz not found.');
        return shareIdFromUrl(await shareLink(quiz));
      },
    };
  }, [shareLink, quizzes, isDistrictCopy]);
  return useLibraryFolderShare({
    folders: folderState.folders,
    setFolderPlcSync: folderState.setFolderPlcSync,
    adapter,
    link,
  });
}
