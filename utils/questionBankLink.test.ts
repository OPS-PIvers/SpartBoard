// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuestionBankData, QuizQuestion } from '@/types';
import type { BankContent } from './questionBanks';

const addDoc = vi.fn();
const getDoc = vi.fn();
vi.mock('firebase/firestore', () => ({
  addDoc: (...a: unknown[]): unknown => addDoc(...a) as unknown,
  getDoc: (...a: unknown[]): unknown => getDoc(...a) as unknown,
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/sessionDistrict', () => ({
  sessionDistrictStamp: () => Promise.resolve({ orgId: 'orono' }),
}));

import {
  importSharedQuestionBank,
  shareQuestionBank,
} from './questionBankLink';
import { parseLibraryShareLink } from './shareRoutes';
import { restoreSharedQuizContent } from './quizShareContent';

const question = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: 'q1',
  type: 'MC',
  text: 'What makes ATP?',
  correctAnswer: 'Mitochondria',
  incorrectAnswers: ['Nucleus'],
  timeLimit: 0,
  ...over,
});
const bank = (over: Partial<QuestionBankData> = {}): QuestionBankData => ({
  id: 'bank-1',
  title: 'Cells bank',
  questions: [question()],
  targets: [{ id: 't1', kind: 'standard', label: 'LS1' } as never],
  language: 'es',
  source: { kind: 'canvas' } as never,
  createdAt: 1,
  updatedAt: 2,
  ...over,
});

const shareAndOpen = async (b: QuestionBankData, groupId?: string) => {
  addDoc.mockResolvedValue({ id: 'share-1' });
  const url = await shareQuestionBank('me', b, groupId);
  const written = addDoc.mock.calls[0][1] as Record<string, unknown>;
  getDoc.mockResolvedValue({ exists: () => true, data: () => written });
  return { url, written };
};

beforeEach(() => {
  addDoc.mockReset();
  getDoc.mockReset();
});

describe('question bank share links', () => {
  it('writes the questions, never the import source, and returns a bank link', async () => {
    const { url, written } = await shareAndOpen(bank());
    expect(parseLibraryShareLink(url)).toEqual({
      kind: 'questionBank',
      shareId: 'share-1',
    });
    expect(addDoc.mock.calls[0][0]).toBe('shared_quizzes');
    expect(written).toMatchObject({
      title: 'Cells bank',
      originalAuthor: 'me',
      orgId: 'orono',
      sourceIds: ['bank-1'],
    });
    expect(Object.keys(written.bank as object).sort()).toEqual([
      'language',
      'questions',
      'targets',
    ]);
  });

  it('saves a copy under a new id', async () => {
    await shareAndOpen(bank());
    const saveBank = vi.fn().mockResolvedValue(undefined);
    const result = await importSharedQuestionBank('share-1', saveBank);
    const saved = saveBank.mock.calls[0][0] as QuestionBankData;
    expect(saved.id).toBe(result.id);
    expect(saved.id).not.toBe('bank-1');
    expect(saved).toMatchObject({
      title: 'Cells bank',
      questions: [question()],
      language: 'es',
    });
  });

  it.each([
    ['its own id', undefined, 'bank-1'],
    ['its PLC copy', 'group-1', 'group-1'],
  ])(
    'lets a quiz that draws from the bank by %s reuse the imported copy',
    async (_by, groupId, carriedId) => {
      await shareAndOpen(bank(), groupId);
      const savedBanks = new Map<string, BankContent>();
      const saveBank = vi.fn().mockResolvedValue(undefined);
      const { id } = await importSharedQuestionBank(
        'share-1',
        saveBank,
        savedBanks
      );
      const { content } = await restoreSharedQuizContent(
        {
          title: 'Quiz',
          questions: [],
          bankSlots: [
            {
              id: 'slot',
              mode: 'random',
              bankId: 'bank-1',
              bankTitle: 'Cells bank',
              count: 1,
              ...(groupId ? { syncGroupId: groupId } : {}),
            },
          ],
          banks: [
            {
              key: carriedId,
              id: carriedId,
              title: 'Cells bank',
              questions: [question()],
            },
          ],
        },
        saveBank,
        undefined,
        undefined,
        savedBanks
      );
      expect(saveBank).toHaveBeenCalledTimes(1);
      expect(content.bankSlots?.[0].bankId).toBe(id);
    }
  );

  it('refuses a bank with District library questions', async () => {
    await expect(
      shareQuestionBank(
        'me',
        bank({
          questions: [{ ...question(), districtItemId: 'd1' }],
        })
      )
    ).rejects.toThrow("District library questions can't go on a share link.");
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('refuses a missing link, a quiz link and a broken bank', async () => {
    const open = (data: object | null) => {
      getDoc.mockResolvedValueOnce({
        exists: () => data !== null,
        data: () => data,
      });
      return importSharedQuestionBank('x', vi.fn());
    };
    await expect(open(null)).rejects.toThrow('not found');
    await expect(open({ title: 'Quiz', questions: [] })).rejects.toThrow(
      'not found'
    );
    await expect(open({ title: 'Bank', bank: {} })).rejects.toThrow(
      'incomplete'
    );
  });
});
