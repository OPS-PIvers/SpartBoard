import { FieldPath, doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { QuizData, QuizMetadata, StudentOverride } from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { db, functions, isAuthBypass } from '@/config/firebase';
import {
  QUIZ_TRANSLATION_FEATURE,
  isTranslatableQuestionType,
} from '@/config/quizTranslation';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { logError } from '@/utils/logError';
import { MockQuizDriveService } from '@/utils/mockQuizDriveService';
import { quizHasBankSlots } from '@/utils/questionBanks';
import {
  autoTranslateForAssign,
  type AutoTranslateResult,
} from '@/utils/quizAutoTranslate';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  isLocaleCovered,
  isNonEnglishQuizSource,
} from '@/utils/quizTranslationAdvisory';
import { targetedLocaleCounts } from '@/utils/quizTranslationPublish';

const QUIZZES_COLLECTION = 'quizzes';
const AUTO_TRANSLATE_TIMEOUT_MS = 300_000;
const AUTO_TRANSLATE_WAIT_MS = 45_000;

interface UseQuizAutoTranslateArgs {
  user: AuthContextType['user'];
  googleAccessToken: AuthContextType['googleAccessToken'];
  refreshGoogleToken: AuthContextType['refreshGoogleToken'];
  canAccessFeature: AuthContextType['canAccessFeature'];
  isDistrictCopy: (quiz: QuizMetadata) => boolean;
  addToast: DashboardContextValue['addToast'];
}

export const useQuizAutoTranslate = ({
  user,
  googleAccessToken,
  refreshGoogleToken,
  canAccessFeature,
  isDistrictCopy,
  addToast,
}: UseQuizAutoTranslateArgs) => {
  const translationLoader = () =>
    isAuthBypass
      ? new MockQuizDriveService(user?.uid ?? '')
      : googleAccessToken
        ? new QuizDriveService(googleAccessToken, refreshGoogleToken)
        : null;
  const translatableTargetedLocales = (
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>
  ): string[] =>
    !canAccessFeature(QUIZ_TRANSLATION_FEATURE) ||
    isNonEnglishQuizSource(data.language) ||
    quizHasBankSlots(data)
      ? []
      : Object.keys(targetedLocaleCounts(overridesByKey));
  const warnLocalesMissingFromGroup = (
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>,
    index: QuizMetadata['translations']
  ) => {
    for (const locale of translatableTargetedLocales(data, overridesByKey))
      if (!isLocaleCovered(locale, { index }))
        addToast(
          `Your group's ${languageDisplayLabel(locale)} translation isn't ready. Those students will see English.`,
          'warning'
        );
  };
  const autoTranslateTargetedLocales = async (
    meta: QuizMetadata,
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>,
    notify: (message: string, type: 'warning') => void = addToast
  ): Promise<QuizMetadata['translations']> => {
    const drive = translationLoader();
    const uid = user?.uid;
    const locales = translatableTargetedLocales(data, overridesByKey);
    if (locales.length === 0) return meta.translations;
    const warnMissing = (index: QuizMetadata['translations']) => {
      for (const locale of locales)
        if (!isLocaleCovered(locale, { index }))
          notify(
            `${languageDisplayLabel(locale)} wasn't ready in time. Those students will see English.`,
            'warning'
          );
      return index;
    };
    if (!drive || !uid || isDistrictCopy(meta))
      return warnMissing(meta.translations);
    const translate = httpsCallable<
      Record<string, unknown>,
      AutoTranslateResult
    >(functions, 'translateQuizV1', { timeout: AUTO_TRANSLATE_TIMEOUT_MS });
    const work = autoTranslateForAssign(
      data,
      meta.translations,
      locales,
      {
        loadTranslation: (fileId) => drive.loadTranslation(fileId),
        deleteTranslation: (fileId) => drive.deleteTranslation(fileId),
        saveTranslation: (locale, payload, existingFileId) =>
          drive.saveTranslation(
            data.id,
            data.title,
            locale,
            payload,
            existingFileId
          ),
        translate: async (locale, questionIds) =>
          (
            await translate({
              quizId: data.id,
              locale,
              title: data.title,
              questions: data.questions.filter((q) =>
                isTranslatableQuestionType(q.type)
              ),
              ...(questionIds ? { questionIds } : {}),
            })
          ).data,
        writeIndex: (locale, entry) =>
          updateDoc(
            doc(db, 'users', uid, QUIZZES_COLLECTION, meta.id),
            new FieldPath('translations', locale),
            entry
          ),
      },
      (locale, err) =>
        logError('QuizWidget.assignment.autoTranslate', err, {
          quizId: meta.id,
          locale,
        })
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), AUTO_TRANSLATE_WAIT_MS);
    });
    try {
      return warnMissing(
        (await Promise.race([work, timedOut])) ?? meta.translations
      );
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    translationLoader,
    autoTranslateTargetedLocales,
    warnLocalesMissingFromGroup,
  };
};
