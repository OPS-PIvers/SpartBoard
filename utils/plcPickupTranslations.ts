import type {
  QuizData,
  QuizMetadata,
  QuizTranslation,
  QuizTranslationIndexEntry,
  StudentOverride,
} from '@/types';
import type { SharedAssignmentImportMode } from '@/hooks/quizAssignments/types';
import { buildTranslationIndexEntry } from '@/utils/quizTranslationIndex';
import { logError } from '@/utils/logError';

export interface PickupTranslationDeps {
  saveTranslation:
    ((locale: string, payload: QuizTranslation) => Promise<string>) | null;
  writeIndex: (
    index: Record<string, QuizTranslationIndexEntry>
  ) => Promise<void>;
  autoTranslate: (
    meta: QuizMetadata,
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>
  ) => Promise<QuizMetadata['translations']>;
  warnMissing: (index: QuizMetadata['translations']) => void;
}

export async function pickupTranslationIndex(
  {
    meta,
    data,
    groupTranslations,
    mode,
    overridesByKey,
  }: {
    meta: QuizMetadata;
    data: QuizData;
    groupTranslations: Record<string, QuizTranslation> | undefined;
    mode: SharedAssignmentImportMode;
    overridesByKey: Record<string, StudentOverride>;
  },
  deps: PickupTranslationDeps
): Promise<QuizMetadata['translations']> {
  const seeded: Record<string, QuizTranslationIndexEntry> = {
    ...(meta.translations ?? {}),
  };
  let seededCount = 0;
  const { saveTranslation } = deps;
  if (saveTranslation)
    for (const [locale, payload] of Object.entries(groupTranslations ?? {})) {
      try {
        seeded[locale] = await buildTranslationIndexEntry(
          await saveTranslation(locale, payload),
          payload,
          data.questions
        );
        seededCount += 1;
      } catch (err) {
        logError('plcPickupTranslations.seed', err, {
          quizId: meta.id,
          locale,
        });
      }
    }
  const index = Object.keys(seeded).length > 0 ? seeded : undefined;
  if (index && seededCount > 0) {
    try {
      await deps.writeIndex(index);
    } catch (err) {
      logError('plcPickupTranslations.writeIndex', err, { quizId: meta.id });
    }
  }
  if (mode === 'sync') {
    deps.warnMissing(index);
    return index;
  }
  return deps.autoTranslate(
    { ...meta, ...(index ? { translations: index } : {}) },
    data,
    overridesByKey
  );
}
