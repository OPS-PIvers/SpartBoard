import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import { saveRubricToBanks } from '@/hooks/bankRubricSave';
import type { QuestionBankData, QuizQuestion, Rubric } from '@/types';

const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  files: new Map<string, unknown>(),
  onLoad: { run: undefined as ((count: number) => void) | undefined, count: 0 },
  onSaveFile: { run: undefined as (() => void) | undefined },
  newFileId: { value: '' },
  failSetDoc: { path: '' },
  updateHeader: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 't1' }, googleAccessToken: 'token' }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ isConnected: true }),
}));
vi.mock('@/utils/plcContentWrites', () => ({
  deletePlcContentDoc: vi.fn(),
  setPlcContentDoc: vi.fn(),
  updatePlcContentDoc: h.updateHeader,
}));
vi.mock('@/utils/quizDriveService', () => ({
  QuizDriveService: class {
    loadQuiz(id: string) {
      const file = h.files.get(id);
      h.onLoad.count += 1;
      h.onLoad.run?.(h.onLoad.count);
      return file
        ? Promise.resolve(structuredClone(file))
        : Promise.reject(new Error('missing'));
    }
    saveQuiz(data: unknown, id: string) {
      const savedId = h.newFileId.value || id;
      h.files.set(savedId, structuredClone(data));
      h.onSaveFile.run?.();
      return Promise.resolve(savedId);
    }
    deleteQuizFile(id: string) {
      h.files.delete(id);
      return Promise.resolve();
    }
  },
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: () => () => undefined,
  query: vi.fn(),
  orderBy: vi.fn(),
  where: vi.fn(),
  getDoc: (path: string) =>
    Promise.resolve({
      exists: () => h.docs.has(path),
      data: () => h.docs.get(path),
    }),
  getDocs: () => Promise.resolve({ docs: [{ id: 'header-1' }] }),
  setDoc: (path: string, data: Record<string, unknown>) => {
    if (h.failSetDoc.path === path) {
      h.failSetDoc.path = '';
      return Promise.reject(new Error('unavailable'));
    }
    h.docs.set(path, data);
    return Promise.resolve();
  },
  writeBatch: vi.fn(),
  updateDoc: (path: string, data: Record<string, unknown>) => {
    const current = h.docs.get(path);
    if (!current)
      return Promise.reject(
        Object.assign(new Error('No document'), { code: 'not-found' })
      );
    h.docs.set(path, { ...current, ...data });
    return Promise.resolve();
  },
  deleteDoc: vi.fn(),
}));

const question = (id: string, points: number): QuizQuestion => ({
  id,
  type: 'free-response',
  text: id,
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  points,
});
const META = 'users/t1/question_banks/b1';
const SYNCED = 'synced_question_banks/g1';
const bankFile = (over: Partial<QuestionBankData> = {}): QuestionBankData => ({
  id: 'b1',
  title: 'Bank',
  questions: [question('q1', 4)],
  createdAt: 1,
  updatedAt: 2,
  ...over,
});
const file = () => h.files.get('f1') as QuestionBankData;
const raise = (qs: QuizQuestion[]) => qs.map((q) => ({ ...q, points: 8 }));
const render = () =>
  renderHook(() => useQuestionBanks('t1')).result.current.editBankQuestions;

describe('useQuestionBanks editBankQuestions', () => {
  beforeEach(() => {
    h.docs.clear();
    h.files.clear();
    h.onLoad.run = undefined;
    h.onLoad.count = 0;
    h.onSaveFile.run = undefined;
    h.newFileId.value = '';
    h.failSetDoc.path = '';
    h.updateHeader.mockClear();
    h.files.set('f1', bankFile());
    h.docs.set(META, {
      id: 'b1',
      title: 'Bank',
      driveFileId: 'f1',
      folderId: 'folder-1',
      updatedAt: 2,
    });
  });

  it('saves the edit to the bank file and its record', async () => {
    await render()('b1', raise);
    expect(file().questions[0].points).toBe(8);
    expect(h.docs.get(META)).toMatchObject({
      driveFileId: 'f1',
      folderId: 'folder-1',
      updatedAt: file().updatedAt,
    });
  });

  it('publishes a shared bank with the next version', async () => {
    h.docs.set(META, {
      ...h.docs.get(META),
      sync: { groupId: 'g1', plcIds: ['p1'] },
    });
    h.docs.set(SYNCED, { ownerUid: 't1', version: 3, createdAt: 1 });
    await render()('b1', raise);
    expect(h.docs.get(SYNCED)).toMatchObject({
      version: 4,
      ownerUid: 't1',
      plcIds: ['p1'],
      questions: [expect.objectContaining({ points: 8 })],
    });
    expect(h.updateHeader).toHaveBeenCalledTimes(1);
  });

  it('keeps the district a shared bank was saved with', async () => {
    h.docs.set(META, {
      ...h.docs.get(META),
      sync: { groupId: 'g1', plcIds: ['p1'] },
    });
    h.docs.set(SYNCED, {
      ownerUid: 't1',
      version: 3,
      createdAt: 1,
      orgId: 'lakeview',
    });
    await render()('b1', raise);
    expect(h.docs.get(SYNCED)).toMatchObject({ orgId: 'lakeview' });
  });

  it('writes nothing when there is nothing to change', async () => {
    await render()('b1', () => null);
    expect(file()).toEqual(bankFile());
  });

  it('starts over from a bank saved elsewhere in the meantime', async () => {
    h.onLoad.run = (count) => {
      if (count === 1)
        h.files.set(
          'f1',
          bankFile({
            questions: [question('q1', 4), question('q2', 4)],
            updatedAt: 5,
          })
        );
    };
    await render()('b1', raise);
    expect(file().questions.map((q) => [q.id, q.points])).toEqual([
      ['q1', 8],
      ['q2', 8],
    ]);
  });

  it('does not bring back a bank deleted in the meantime', async () => {
    h.onLoad.run = (count) => {
      if (count === 1) h.docs.delete(META);
    };
    await render()('b1', raise);
    expect(h.docs.has(META)).toBe(false);
    expect(file()).toEqual(bankFile());
  });

  it('keeps a move, reorder and share made while the file was saving', async () => {
    h.docs.set(SYNCED, { ownerUid: 't1', version: 1, createdAt: 1 });
    h.onSaveFile.run = () =>
      h.docs.set(META, {
        ...h.docs.get(META),
        folderId: 'folder-2',
        libraryFolderId: 'folder-3',
        order: 7,
        sync: { groupId: 'g1', plcIds: ['p1'] },
      });
    await render()('b1', raise);
    expect(h.docs.get(META)).toMatchObject({
      folderId: 'folder-2',
      libraryFolderId: 'folder-3',
      order: 7,
      sync: { groupId: 'g1', plcIds: ['p1'] },
      updatedAt: file().updatedAt,
    });
    expect(h.docs.get(SYNCED)).toMatchObject({
      version: 2,
      questions: [expect.objectContaining({ points: 8 })],
    });
  });

  it('leaves no record, file or shared copy of a bank deleted while saving', async () => {
    h.docs.set(META, {
      ...h.docs.get(META),
      sync: { groupId: 'g1', plcIds: ['p1'] },
    });
    h.newFileId.value = 'f2';
    h.onSaveFile.run = () => {
      h.files.delete('f1');
      h.docs.delete(META);
    };
    await render()('b1', raise);
    expect(h.docs.size).toBe(0);
    expect(h.files.size).toBe(0);
  });

  it('finishes the shared copy of a rubric save that failed halfway', async () => {
    const rubric = (title: string): Rubric => ({
      id: 'r1',
      title,
      createdAt: 1,
      updatedAt: 1,
      criteria: [
        {
          id: 'c1',
          name: 'Ideas',
          levels: [
            { id: 'l0', label: 'None', points: 0 },
            { id: 'l1', label: 'Full', points: 4 },
          ],
        },
      ],
    });
    h.files.set(
      'f1',
      bankFile({
        questions: [{ ...question('q1', 4), rubricSnapshot: rubric('A') }],
      })
    );
    h.docs.set(META, {
      ...h.docs.get(META),
      sync: { groupId: 'g1', plcIds: ['p1'] },
    });
    h.docs.set(SYNCED, { ownerUid: 't1', version: 3, createdAt: 1 });
    h.failSetDoc.path = SYNCED;
    const save = (from: string, to: string) =>
      saveRubricToBanks({
        uid: 't1',
        source: { quizId: 'quiz-1', assignmentId: 'a1' },
        bankIds: ['b1'],
        drawn: [{ id: 'q1', type: 'free-response', replaced: [rubric(from)] }],
        rubric: rubric(to),
        editBankQuestions: render(),
      });
    await expect(save('A', 'B')).rejects.toThrow('unavailable');
    expect(file().questions[0].rubricSnapshot?.title).toBe('B');
    expect(h.docs.get(SYNCED)).toMatchObject({ version: 3 });
    await save('B', 'B');
    expect(h.docs.get(SYNCED)).toMatchObject({
      version: 4,
      questions: [
        expect.objectContaining({
          rubricSnapshot: expect.objectContaining({ title: 'B' }) as Rubric,
        }),
      ],
    });
    await save('B', 'C');
    expect(file().questions[0].rubricSnapshot?.title).toBe('C');
    expect(h.docs.get(SYNCED)).toMatchObject({ version: 5 });
  });

  it('skips a bank that is not in the teacher’s library', async () => {
    const edit = vi.fn(raise);
    await render()('other', edit);
    expect(edit).not.toHaveBeenCalled();
  });

  it('fails without writing when the bank keeps changing', async () => {
    h.onLoad.run = (count) =>
      h.files.set('f1', bankFile({ updatedAt: count + 10 }));
    await expect(render()('b1', raise)).rejects.toThrow();
    expect(file().questions[0].points).toBe(4);
  });
});
