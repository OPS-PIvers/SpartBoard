import { describe, expect, it, vi } from 'vitest';
import type {
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizTranslation,
  StudentOverride,
} from '@/types';
import {
  pickupTranslationIndex,
  type PickupTranslationDeps,
} from '@/utils/plcPickupTranslations';
import { autoTranslateForAssign } from '@/utils/quizAutoTranslate';
import { hashQuestionForTranslation } from '@/utils/quizTranslationHash';
import { targetedLocaleCounts } from '@/utils/quizTranslationPublish';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const question: QuizQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'Which organelle makes energy?',
  correctAnswer: 'Mitochondria',
  incorrectAnswers: ['Nucleus', 'Ribosome'],
  points: 1,
  timeLimit: 0,
};
const data: QuizData = {
  id: 'quiz-copy',
  title: 'Cells',
  questions: [question],
  language: 'en',
  createdAt: 0,
  updatedAt: 0,
};
const meta = {
  id: 'quiz-copy',
  title: 'Cells',
  driveFileId: 'drive-copy',
  createdAt: 0,
  updatedAt: 0,
} as QuizMetadata;

const reviewedSpanish = async (): Promise<QuizTranslation> => ({
  locale: 'es',
  title: 'Células',
  questions: {},
  sourceHashes: { q1: await hashQuestionForTranslation(question) },
  reviewedQuestionIds: ['q1'],
  model: 'teacher',
  generatedAt: 1,
  updatedAt: 1,
});

const classLanguages = (
  ...languages: string[]
): Record<string, StudentOverride> =>
  Object.fromEntries(languages.map((language, i) => [`s${i}`, { language }]));

function makeDeps() {
  const translate = vi.fn();
  const saveTranslation = vi.fn((locale: string, _payload: QuizTranslation) =>
    Promise.resolve(`sidecar-${locale}`)
  );
  const writeIndex = vi.fn(() => Promise.resolve());
  const autoTranslate = vi.fn<PickupTranslationDeps['autoTranslate']>(
    (m, d, overrides) =>
      autoTranslateForAssign(
        d,
        m.translations,
        Object.keys(targetedLocaleCounts(overrides)),
        {
          translate,
          loadTranslation: vi.fn(),
          deleteTranslation: vi.fn(),
          saveTranslation: () => Promise.resolve('fresh-sidecar'),
          writeIndex: () => Promise.resolve(),
        }
      )
  );
  const warnMissing = vi.fn<PickupTranslationDeps['warnMissing']>();
  return { translate, saveTranslation, writeIndex, autoTranslate, warnMissing };
}

describe('pickupTranslationIndex', () => {
  it("reuses the group's reviewed translation and calls no AI", async () => {
    const deps = makeDeps();
    const spanish = await reviewedSpanish();
    const index = await pickupTranslationIndex(
      {
        meta,
        data,
        groupTranslations: { es: spanish },
        mode: 'copy',
        overridesByKey: classLanguages('es'),
      },
      deps
    );
    expect(deps.saveTranslation).toHaveBeenCalledWith('es', spanish);
    expect(deps.writeIndex).toHaveBeenCalledWith(index);
    expect(index?.es).toMatchObject({
      driveFileId: 'sidecar-es',
      reviewedCount: 1,
      staleCount: 0,
    });
    expect(deps.translate).not.toHaveBeenCalled();
  });

  it('leaves a language the synced group lacks untranslated', async () => {
    const deps = makeDeps();
    const index = await pickupTranslationIndex(
      {
        meta,
        data,
        groupTranslations: { es: await reviewedSpanish() },
        mode: 'sync',
        overridesByKey: classLanguages('es', 'fr'),
      },
      deps
    );
    expect(deps.autoTranslate).not.toHaveBeenCalled();
    expect(Object.keys(index ?? {})).toEqual(['es']);
    expect(deps.warnMissing).toHaveBeenCalledWith(index);
  });

  it('translates a language the group lacks when the pickup is a copy', async () => {
    const deps = makeDeps();
    deps.translate.mockResolvedValue({
      questions: {},
      sourceHashes: { q1: await hashQuestionForTranslation(question) },
      model: 'ai',
    });
    const overridesByKey = classLanguages('es', 'fr');
    const index = await pickupTranslationIndex(
      {
        meta,
        data,
        groupTranslations: { es: await reviewedSpanish() },
        mode: 'copy',
        overridesByKey,
      },
      deps
    );
    expect(deps.autoTranslate).toHaveBeenCalledWith(
      expect.objectContaining({
        translations: expect.objectContaining({ es: expect.anything() }),
      }),
      expect.objectContaining({ language: 'en' }),
      overridesByKey
    );
    expect(deps.translate).toHaveBeenCalledTimes(1);
    expect(deps.translate.mock.calls[0][0]).toBe('fr');
    expect(deps.warnMissing).not.toHaveBeenCalled();
    expect(Object.keys(index ?? {}).sort()).toEqual(['es', 'fr']);
  });

  it('writes no index when the group has no translations', async () => {
    const deps = makeDeps();
    await pickupTranslationIndex(
      {
        meta,
        data,
        groupTranslations: undefined,
        mode: 'sync',
        overridesByKey: {},
      },
      deps
    );
    expect(deps.writeIndex).not.toHaveBeenCalled();
  });
});
