import { useMemo } from 'react';
import type { Plc, QuestionBankMetadata, QuizMetadata } from '@/types';
import {
  presentEntries,
  shareEach,
  type FolderPlcShareAdapter,
  type FolderShareItem,
} from '@/components/common/library/folderShare';
import {
  bankSyncOf,
  quizSyncOf,
  withFreshSync,
} from '@/components/common/library/freshSync';
import { loadPlcEntries } from '@/hooks/usePlcLibraryEntries';
import { useLibraryFolderShare } from '@/components/common/library/useLibraryFolderShare';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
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
  bankCopyLink?: LibraryCopyLink<QuestionBankMetadata>;
  shareLink?: (meta: QuizMetadata, carried: Set<string>) => Promise<string>;
  shareBank: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => Promise<QuestionBankMetadata>;
}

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
    const freshBankById = new Map<string, QuestionBankMetadata>();
    const freshQuizById = new Map<string, QuizMetadata>();
    return {
      lockScope: 'QuizFolderShare',
      plcs: share.plcs,
      items,
      loadShared: async (plc, keepRemoved, itemIds) => {
        const shared = new Map<string, number>();
        for (const b of await withFreshSync(
          userId,
          'question_banks',
          banks.filter((b) => itemIds.has(`${BANK}${b.id}`)),
          bankSyncOf
        )) {
          freshBankById.set(b.id, b);
          if (b.sync?.plcIds.includes(plc.id))
            shared.set(`${BANK}${b.id}`, Infinity);
        }
        const entries = presentEntries(
          await loadPlcEntries(plc.id, 'quizzes'),
          keepRemoved
        );
        const groups = new Set(entries.map((e) => e.data.syncGroupId));
        const quizIds = new Set(entries.map((e) => e.data.quizId));
        const unlisted: QuizMetadata[] = [];
        for (const q of ownQuizzes) {
          if (!itemIds.has(q.id)) continue;
          if (quizIds.has(q.id)) shared.set(q.id, Infinity);
          else unlisted.push(q);
        }
        for (const q of await withFreshSync(
          userId,
          'quizzes',
          unlisted,
          quizSyncOf
        )) {
          freshQuizById.set(q.id, q);
          if (q.sync && groups.has(q.sync.groupId)) shared.set(q.id, Infinity);
        }
        return shared;
      },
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
        const ownBanks = banks.map(
          (b) => sharedBanks.get(b.id) ?? freshBankById.get(b.id) ?? b
        );
        failed.push(
          ...(await shareEach(
            itemIds.filter((id) => quizById.has(id)),
            async (id) => {
              const quiz = freshQuizById.get(id) ?? quizById.get(id);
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

export function useQuizFolderShare(
  share: QuizFolderShare | undefined,
  folderState: Pick<UseFoldersResult, 'folders' | 'setFolderPlcSync'>,
  opts: Omit<Parameters<typeof useQuizFolderPlcAdapter>[0], 'share'>
) {
  const adapter = useQuizFolderPlcAdapter({ ...opts, share });
  const { quizzes, isDistrictCopy, banks, bankFolderOf } = opts;
  const shareLink = share?.shareLink;
  const bankCopyLink = share?.bankCopyLink;
  const link = useMemo<FolderLinkAdapter | undefined>(() => {
    if (!shareLink) return undefined;
    const own = quizzes.filter((q) => !isDistrictCopy?.(q));
    const byId = new Map(own.map((q) => [q.id, q]));
    const bankById = new Map(banks.map((b) => [b.id, b]));
    return {
      library: 'quiz',
      items: own.map((q) => ({
        id: q.id,
        title: q.title,
        folderId: q.folderId ?? null,
      })),
      banks: banks.map((b) => ({
        id: b.id,
        title: b.title,
        folderId: bankFolderOf(b),
      })),
      shareOne: async (id, carried) => {
        const quiz = byId.get(id);
        if (!quiz) throw new Error('Quiz not found.');
        return shareIdFromUrl(await shareLink(quiz, carried));
      },
      ...(bankCopyLink
        ? {
            shareBank: async (id: string) => {
              const bank = bankById.get(id);
              if (!bank) throw new Error('Question bank not found.');
              return shareIdFromUrl(await bankCopyLink.create(bank));
            },
          }
        : {}),
    };
  }, [shareLink, bankCopyLink, quizzes, isDistrictCopy, banks, bankFolderOf]);
  return useLibraryFolderShare({
    folders: folderState.folders,
    setFolderPlcSync: folderState.setFolderPlcSync,
    adapter,
    link,
  });
}
