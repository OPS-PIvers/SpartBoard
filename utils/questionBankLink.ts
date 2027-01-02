import { addDoc, collection, doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuestionBankData,
  QuestionBankMetadata,
  QuizQuestion,
} from '@/types';
import {
  libraryCopyLink,
  ShareRefusedError,
  type LibraryCopyLink,
  type Notify,
} from '@/utils/libraryCopyLink';
import {
  DISTRICT_BANK_SHARE_REFUSAL,
  hasDistrictContent,
} from '@/utils/districtLibraryOrigin';
import type { BankContent } from '@/utils/questionBanks';
import {
  normalizeQuizQuestions,
  normalizeSharedRubricSnapshots,
} from '@/utils/quizQuestionNormalize';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { librarySharePath } from '@/utils/shareRoutes';

export const SHARED_QUESTION_BANKS_COLLECTION = 'shared_quizzes';

type SharedBankContent = Pick<
  QuestionBankData,
  'questions' | 'stimuli' | 'targets' | 'language'
>;

interface SharedQuestionBank {
  title: string;
  bank: SharedBankContent;
  sourceIds: string[];
}

const bankContentOf = (bank: SharedBankContent): SharedBankContent => ({
  questions: bank.questions,
  ...(bank.stimuli?.length ? { stimuli: bank.stimuli } : {}),
  ...(bank.targets?.length ? { targets: bank.targets } : {}),
  ...(bank.language ? { language: bank.language } : {}),
});

export async function shareQuestionBank(
  uid: string,
  bank: QuestionBankData,
  syncGroupId?: string
): Promise<string> {
  if (hasDistrictContent({}, [bank])) {
    throw new ShareRefusedError(DISTRICT_BANK_SHARE_REFUSAL);
  }
  const shared: SharedQuestionBank = {
    title: bank.title,
    bank: bankContentOf(bank),
    sourceIds: [bank.id, ...(syncGroupId ? [syncGroupId] : [])],
  };
  const ref = await addDoc(collection(db, SHARED_QUESTION_BANKS_COLLECTION), {
    ...shared,
    originalAuthor: uid,
    sharedAt: Date.now(),
    ...(await sessionDistrictStamp()),
  });
  return `${window.location.origin}${librarySharePath('questionBank', ref.id)}`;
}

export async function importSharedQuestionBank(
  shareId: string,
  saveBank: (bank: QuestionBankData) => Promise<unknown>,
  savedBanks?: Map<string, BankContent>
): Promise<{ id: string; title: string }> {
  const snap = await getDoc(doc(db, SHARED_QUESTION_BANKS_COLLECTION, shareId));
  const shared = snap.exists()
    ? (snap.data() as Partial<SharedQuestionBank>)
    : undefined;
  if (!shared?.bank) throw new Error('Shared question bank not found.');
  if (
    typeof shared.title !== 'string' ||
    !Array.isArray(shared.bank.questions)
  ) {
    throw new Error('Shared question bank is incomplete.');
  }
  const now = Date.now();
  const bank: QuestionBankData = {
    id: crypto.randomUUID(),
    title: shared.title,
    ...bankContentOf(shared.bank),
    questions: normalizeSharedRubricSnapshots<QuizQuestion>(
      normalizeQuizQuestions(shared.bank.questions)
    ),
    createdAt: now,
    updatedAt: now,
  };
  await saveBank(bank);
  for (const sourceId of shared.sourceIds ?? []) {
    savedBanks?.set(sourceId, bank);
  }
  return { id: bank.id, title: bank.title };
}

export const questionBankCopyLink = (
  uid: string,
  loadBankData: (driveFileId: string) => Promise<QuestionBankData>,
  notify: Notify
): LibraryCopyLink<QuestionBankMetadata> =>
  libraryCopyLink(
    async (meta) =>
      shareQuestionBank(
        uid,
        {
          ...(await loadBankData(meta.driveFileId)),
          id: meta.id,
          title: meta.title,
        },
        meta.sync?.groupId
      ),
    notify,
    'questionBankCopyLink'
  );
