import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizResultsActions } from '@/hooks/useQuizResultsActions';
import {
  attachRubricToSession,
  refreshRubricPeers,
  rubricPeerRecalculations,
  writeRubricToFrozenCopy,
} from '@/hooks/quizRubricRefresh';
import { getRubricDoc, saveRubricDoc } from '@/hooks/useRubrics';
import { RubricSavedError } from '@/utils/rubricPoints';
import type {
  QuestionBankMetadata,
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizMetadata,
  Rubric,
} from '@/types';

vi.mock('@/hooks/quizRubricRefresh', () => ({
  attachRubricToSession: vi.fn(() => Promise.resolve()),
  refreshRubricPeers: vi.fn(() => Promise.resolve(true)),
  rubricPeerRecalculations: vi.fn(() => Promise.resolve(['s1'])),
  writeRubricToFrozenCopy: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/useRubrics', () => ({
  getRubricDoc: vi.fn(() => Promise.resolve(null)),
  saveRubricDoc: vi.fn(() => Promise.resolve()),
}));

type Args = Parameters<typeof useQuizResultsActions>[0];

const rubric = (points: number, over: Partial<Rubric> = {}): Rubric =>
  ({
    id: 'r1',
    title: 'Essay',
    createdAt: 1,
    updatedAt: 1,
    criteria: [
      {
        id: 'c1',
        title: 'Ideas',
        levels: [
          { id: 'l0', label: 'None', points: 0 },
          { id: 'l1', label: 'Full', points },
        ],
      },
    ],
    ...over,
  }) as Rubric;
const quiz = (snapshot?: Rubric): QuizData =>
  ({
    id: 'q1',
    title: 'Cells',
    questions: [
      {
        id: 'essay',
        type: 'free-response',
        points: 4,
        ...(snapshot ? { rubricId: 'r1', rubricSnapshot: snapshot } : {}),
      },
    ],
  }) as unknown as QuizData;
const meta = { id: 'q1', driveFileId: 'drive-q1' } as QuizMetadata;
const active = (over: Partial<QuizAssignment> = {}): QuizAssignment =>
  ({ id: 'a1', quizId: 'q1', ...over }) as QuizAssignment;

describe('useQuizResultsActions (rubric and PLC sheet edits on Results)', () => {
  const addToast = vi.fn();
  const updateWidget = vi.fn();
  const loadQuizData = vi.fn<Args['loadQuizData']>();
  const saveQuiz = vi.fn();
  const saveDriveSnapshot = vi.fn<Args['saveDriveSnapshot']>();
  const editBankQuestions = vi.fn<Args['editBankQuestions']>();
  const updateAssignmentSettings = vi.fn();
  const setLoadedQuizData = vi.fn();
  const render = (over: Partial<Args> = {}) =>
    renderHook(() =>
      useQuizResultsActions({
        user: { uid: 't1' } as Args['user'],
        widgetId: 'w1',
        config: {
          selectedQuizId: 'q1',
          activeAssignmentId: 'a1',
        } as QuizConfig,
        quizzes: [meta],
        assignments: [active()],
        addToast,
        updateWidget,
        loadQuizData,
        saveQuiz,
        saveDriveSnapshot,
        loadBankContentsForQuiz: vi.fn(),
        banks: [],
        editBankQuestions,
        updateAssignmentSettings,
        setLoadedQuizData,
        ...over,
      })
    ).result.current;

  beforeEach(() => {
    vi.clearAllMocks();
    loadQuizData.mockImplementation(() => Promise.resolve(quiz(rubric(4))));
    saveQuiz.mockResolvedValue(meta);
    vi.mocked(refreshRubricPeers).mockResolvedValue(true);
    vi.mocked(getRubricDoc).mockResolvedValue(null);
    updateAssignmentSettings.mockResolvedValue(undefined);
  });

  describe('saveRubric', () => {
    it('saves the edited rubric to the quiz and the other assignments', async () => {
      const edited = rubric(4, { title: 'Essay v2' });
      await render().saveRubric(quiz(rubric(4)), edited);
      expect(saveQuiz).toHaveBeenCalledWith(
        expect.objectContaining({
          questions: [expect.objectContaining({ rubricSnapshot: edited })],
        }),
        'drive-q1'
      );
      expect(refreshRubricPeers).toHaveBeenCalledWith(
        [active()],
        expect.objectContaining({
          quizId: 'q1',
          activeAssignmentId: 'a1',
          teacherUid: 't1',
          rubric: edited,
          before: rubric(4),
        })
      );
      expect(writeRubricToFrozenCopy).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith('Rubric saved.', 'success');
      const update = setLoadedQuizData.mock.calls[0][0] as (
        prev: QuizData | null
      ) => QuizData | null;
      expect(update(null)).toBeNull();
      expect(update(quiz(rubric(4)))?.questions[0]).toMatchObject({
        rubricSnapshot: edited,
      });
    });

    it('writes this assignment’s own copy first', async () => {
      await render({
        assignments: [active({ frozenDriveFileId: 'frozen-1' })],
      }).saveRubric(quiz(rubric(4)), rubric(4, { title: 'v2' }));
      expect(writeRubricToFrozenCopy).toHaveBeenCalledWith(
        'frozen-1',
        expect.objectContaining({ title: 'v2' }),
        expect.anything()
      );
      expect(
        vi.mocked(writeRubricToFrozenCopy).mock.invocationCallOrder[0]
      ).toBeLessThan(saveQuiz.mock.invocationCallOrder[0]);
    });

    it('writes a bank-drawn question’s copy and leaves the quiz file alone', async () => {
      loadQuizData.mockImplementation(() =>
        Promise.resolve({ ...quiz(), questions: [] })
      );
      await render({
        assignments: [active({ resolvedDriveFileId: 'drawn-1' })],
      }).saveRubric(quiz(rubric(4)), rubric(4, { title: 'v2' }));
      expect(writeRubricToFrozenCopy).toHaveBeenCalledWith(
        'drawn-1',
        expect.objectContaining({ title: 'v2' }),
        expect.anything()
      );
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    describe('for a bank-drawn question', () => {
      const bank = { id: '', driveFileId: 'drive-b' } as QuestionBankMetadata;
      let bankCount = 0;
      const drawnRender = () =>
        render({
          assignments: [active({ resolvedDriveFileId: 'drawn-1' })],
          banks: [bank],
        });
      const edited = rubric(4, { title: 'v2' });

      beforeEach(() => {
        bank.id = `b${++bankCount}`;
        loadQuizData.mockImplementation(() =>
          Promise.resolve({
            ...quiz(),
            questions: [],
            bankSlots: [
              {
                id: 's1',
                bankId: bank.id,
                bankTitle: 'Bank',
                mode: 'random' as const,
              },
            ],
          })
        );
        editBankQuestions.mockReset().mockResolvedValue(undefined);
      });

      it('saves the edited rubric to the bank question', async () => {
        await drawnRender().saveRubric(quiz(rubric(4)), edited);
        await vi.waitFor(() =>
          expect(editBankQuestions).toHaveBeenCalledTimes(1)
        );
        const [bankId, edit] = editBankQuestions.mock.calls[0];
        expect(bankId).toBe(bank.id);
        expect(edit(quiz(rubric(4)).questions)?.[0]).toMatchObject({
          rubricSnapshot: edited,
          points: 4,
        });
      });

      it('finishes the rubric save while the bank save is still running', async () => {
        editBankQuestions.mockReturnValue(new Promise(() => undefined));
        await drawnRender().saveRubric(quiz(rubric(4)), edited);
        expect(refreshRubricPeers).toHaveBeenCalledTimes(1);
        expect(addToast).toHaveBeenCalledWith('Rubric saved.', 'success');
      });

      it('says so when the bank save fails, and keeps the rubric save', async () => {
        editBankQuestions.mockRejectedValue(new Error('offline'));
        await drawnRender().saveRubric(quiz(rubric(4)), edited);
        await vi.waitFor(() =>
          expect(addToast).toHaveBeenCalledWith(
            'Could not save to bank.',
            'error'
          )
        );
        expect(addToast).toHaveBeenCalledWith('Rubric saved.', 'success');
      });

      it('leaves the bank alone when the assignment copy would not save', async () => {
        vi.mocked(writeRubricToFrozenCopy).mockRejectedValueOnce(
          new Error('offline')
        );
        await expect(
          drawnRender().saveRubric(quiz(rubric(4)), edited)
        ).rejects.toThrow('offline');
        expect(editBankQuestions).not.toHaveBeenCalled();
      });
    });

    it('leaves a library rubric alone when it has newer edits', async () => {
      vi.mocked(getRubricDoc).mockResolvedValue(rubric(4, { title: 'newer' }));
      await render().saveRubric(quiz(rubric(4)), rubric(4, { title: 'v2' }));
      expect(saveRubricDoc).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(
        'Rubric saved to this quiz. Your library copy has newer edits, so it was left as is.',
        'success'
      );
    });

    it('says so when the library rubric did not save', async () => {
      vi.mocked(getRubricDoc).mockRejectedValueOnce(new Error('offline'));
      await expect(
        render().saveRubric(quiz(rubric(4)), rubric(4, { title: 'v2' }))
      ).rejects.toThrow(
        'Saved to this quiz, but your library rubric did not update.'
      );
    });

    it('reports when other assignments could not be updated', async () => {
      vi.mocked(refreshRubricPeers).mockResolvedValue(false);
      await expect(
        render().saveRubric(quiz(rubric(4)), rubric(4, { title: 'v2' }))
      ).rejects.toBeInstanceOf(RubricSavedError);
      expect(addToast).not.toHaveBeenCalled();
    });

    it('refuses a quiz that left the library', async () => {
      await expect(
        render({ quizzes: [] }).saveRubric(quiz(), rubric(4))
      ).rejects.toThrow('This quiz is not in your library.');
    });
  });

  describe('rubricPeerKeys', () => {
    it('counts against the rubric the save would replace, and writes nothing', async () => {
      const edited = rubric(8);
      const keys = await render().rubricPeerKeys(quiz(rubric(4)), edited);
      expect(keys).toEqual(['s1']);
      expect(rubricPeerRecalculations).toHaveBeenCalledWith(
        [active()],
        expect.objectContaining({
          quizId: 'q1',
          activeAssignmentId: 'a1',
          teacherUid: 't1',
          rubric: edited,
          before: rubric(4),
        })
      );
      expect(saveQuiz).not.toHaveBeenCalled();
      expect(setLoadedQuizData).not.toHaveBeenCalled();
    });

    it('loads each quiz file once for a whole count', async () => {
      const others = ['a2', 'a3', 'a4'].map((id) => active({ id }));
      vi.mocked(rubricPeerRecalculations).mockImplementationOnce(
        async (_assignments, opts) => {
          for (const a of others) await opts.loadGradingQuiz(a);
          return [];
        }
      );
      await render({ assignments: others }).rubricPeerKeys(
        quiz(rubric(4)),
        rubric(8)
      );
      expect(loadQuizData).toHaveBeenCalledTimes(1);
    });

    it('says the rubric was not saved when the quiz file will not load', async () => {
      loadQuizData.mockRejectedValueOnce(
        new Error('Failed to download quiz from Drive')
      );
      await expect(
        render().rubricPeerKeys(quiz(rubric(4)), rubric(8))
      ).rejects.toThrow('The rubric could not be saved.');
    });

    it('is empty for a quiz that left the library', async () => {
      expect(
        await render({ quizzes: [] }).rubricPeerKeys(quiz(), rubric(4))
      ).toEqual([]);
    });
  });

  describe('attachRubric', () => {
    beforeEach(() => {
      loadQuizData.mockImplementation(() => Promise.resolve(quiz()));
    });
    const attach = (over: Partial<Args> = {}) =>
      render(over).attachRubric('s1', quiz(), 'essay', rubric(4));

    it('adds the rubric to the session, then to the quiz file', async () => {
      await attach();
      expect(attachRubricToSession).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 's1', questionId: 'essay' })
      );
      expect(saveQuiz).toHaveBeenCalledWith(
        expect.objectContaining({
          questions: [expect.objectContaining({ rubricId: 'r1' })],
        }),
        'drive-q1'
      );
      expect(
        vi.mocked(attachRubricToSession).mock.invocationCallOrder[0]
      ).toBeLessThan(saveQuiz.mock.invocationCallOrder[0]);
      expect(addToast).toHaveBeenCalledWith('Rubric attached.', 'success');
    });

    it('writes only the frozen copy when the assignment has one', async () => {
      saveDriveSnapshot.mockResolvedValue('frozen-1');
      await attach({
        assignments: [active({ frozenDriveFileId: 'frozen-1' })],
      });
      expect(saveDriveSnapshot).toHaveBeenCalledWith(
        expect.anything(),
        'frozen-1'
      );
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    it('fails when Drive made a new file instead of updating', async () => {
      saveDriveSnapshot.mockResolvedValue('other');
      await expect(
        attach({ assignments: [active({ frozenDriveFileId: 'frozen-1' })] })
      ).rejects.toThrow('Failed to upload quiz content to Drive');
    });

    it('refuses a shared quiz with no copy of its own', async () => {
      await expect(
        attach({
          quizzes: [{ ...meta, sync: { groupId: 'g1' } } as QuizMetadata],
        })
      ).rejects.toThrow('A rubric cannot be attached to this assignment.');
      expect(attachRubricToSession).not.toHaveBeenCalled();
    });

    it('waits for the assignment to load', async () => {
      await expect(attach({ assignments: [] })).rejects.toThrow(
        "Couldn't attach this rubric. Try again."
      );
    });
  });

  describe('onPlcSheetUrlReplaced', () => {
    it('saves the new sheet on the widget and the assignment', async () => {
      const plc = { id: 'p1', sheetUrl: 'old' };
      await render({
        assignments: [active({ plc } as Partial<QuizAssignment>)],
      }).onPlcSheetUrlReplaced('new');
      expect(updateWidget).toHaveBeenCalledWith('w1', {
        config: {
          selectedQuizId: 'q1',
          activeAssignmentId: 'a1',
          plcSheetUrl: 'new',
        },
      });
      expect(updateAssignmentSettings).toHaveBeenCalledWith('a1', {
        plc: { id: 'p1', sheetUrl: 'new' },
      });
    });

    it('leaves an assignment with no PLC alone', async () => {
      await render().onPlcSheetUrlReplaced('new');
      expect(updateAssignmentSettings).not.toHaveBeenCalled();
    });
  });
});
