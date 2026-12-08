/**
 * Languages tab (plan §8): pick a target language, generate, review question by
 * question, mark reviewed. Only reviewed + hash-fresh questions ever publish.
 */

import { imageOnlyPictures } from '@/utils/quizAnswerImages';
import { MathText } from '@/components/common/MathText';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { isMultiBlank, joinBlanks, splitBlanks } from '@/utils/quizFibBlanks';
import React, { useEffect, useMemo, useRef } from 'react';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { useTranslation } from 'react-i18next';
import { Languages, Loader2 } from 'lucide-react';
import type { QuestionTranslation, QuizData, QuizMetadata } from '@/types';
import { QUIZ_TRANSLATION_LANGUAGES } from '@/config/quizTranslation';
import { useQuizTranslationSettings } from '@/hooks/useQuizTranslationSettings';
import { isNonEnglishSource } from '@/utils/quizTranslationSource';
import { isAppLocale } from '@/utils/isAppLocale';
import type { UseQuizTranslations } from '@/hooks/useQuizTranslations';
import { fibTranslationIssue } from '@/utils/quizFibTranslation';
import { QuizAuthoringAdvisory } from './QuizAuthoringAdvisory';
import { multiAnswerOptions } from '@/utils/quizMultiAnswer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface QuizLanguagesPaneProps {
  quiz: QuizData;
  metadata?: QuizMetadata | null;
  api: UseQuizTranslations;
  selectedLocale: string | null;
  onSelectLocale: (locale: string) => void;
  selectedQuestionId: string | null;
  onSelectQuestion: (questionId: string) => void;
}

/** Empty-state card shared by both no-language and nothing-reviewed states. */
const EmptyState: React.FC<{ title: string; body?: string }> = ({
  title,
  body,
}) => (
  <div className="flex h-full flex-col items-center justify-center px-8 text-center text-slate-500">
    <Languages className="mb-3 h-8 w-8 text-slate-400" aria-hidden />
    <p className="text-sm font-bold text-slate-700">{title}</p>
    {body && <p className="mt-1 max-w-sm text-xs">{body}</p>}
  </div>
);

export const QuizLanguagesContextPane: React.FC<QuizLanguagesPaneProps> = ({
  quiz,
  metadata,
  api,
  selectedLocale,
  onSelectLocale,
  selectedQuestionId,
  onSelectQuestion,
}) => {
  const { t } = useTranslation();
  const { languages: enabledLanguages } = useQuizTranslationSettings();
  // A locale the admin later disabled stays reviewable while a sidecar for it exists.
  const languages = useMemo(() => {
    const codes = new Set(enabledLanguages.map((l) => l.code));
    for (const code of Object.keys(metadata?.translations ?? {}))
      codes.add(code);
    return QUIZ_TRANSLATION_LANGUAGES.filter((l) => codes.has(l.code));
  }, [enabledLanguages, metadata?.translations]);
  const payload = selectedLocale ? api.byLocale[selectedLocale] : undefined;
  const translatableSet = useMemo(
    () => new Set(api.translatableIds),
    [api.translatableIds]
  );
  // Only translatable rows are reviewable; FIB joined them in PR4.
  const rows = quiz.questions.filter((q) => translatableSet.has(q.id));
  const requested = useRef<Set<string>>(new Set());
  // Rehydrate a saved sidecar from Drive the first time its chip is selected.
  useEffect(() => {
    if (!selectedLocale) return;
    if (!metadata?.translations?.[selectedLocale]?.driveFileId) return;
    if (api.byLocale[selectedLocale]) return;
    if (requested.current.has(selectedLocale)) return;
    requested.current.add(selectedLocale);
    void api.load(selectedLocale);
  }, [api, metadata, selectedLocale]);
  // A failed load must not latch: re-selecting the chip retries it.
  const selectLocale = (code: string) => {
    onSelectLocale(code);
    if (api.loadFailed[code]) {
      requested.current.delete(code);
      void api.load(code);
    }
  };
  const stale = selectedLocale ? api.staleIds(selectedLocale) : [];
  const staleSet = new Set(stale);
  const busy = selectedLocale ? api.loading[selectedLocale] === true : false;

  // Exactly one disabled reason, in precedence order (§8 copy table).
  const disabledReason = quiz.bankSlots?.length
    ? t('quizTranslation.editor.disabled.bankSlots')
    : isNonEnglishSource(quiz)
      ? t('quizTranslation.editor.disabled.sourceNotEnglish')
      : api.cap && api.cap.remaining <= 0
        ? t('quizTranslation.editor.disabled.capReached')
        : selectedLocale && api.needsLoad(selectedLocale)
          ? t('quizTranslation.editor.disabled.notLoaded')
          : null;

  const servedCount = (locale: string): number => {
    const entry = api.byLocale[locale];
    if (!entry) {
      // Unloaded sidecar: the index row is the only truth we have.
      const indexed = metadata?.translations?.[locale];
      if (!indexed) return 0;
      return Math.max(0, indexed.reviewedCount - indexed.staleCount);
    }
    const localeStale = new Set(api.staleIds(locale));
    return entry.reviewedQuestionIds.filter(
      (id) => translatableSet.has(id) && !localeStale.has(id)
    ).length;
  };

  return (
    <div className="flex h-full flex-col bg-slate-50">
      <div className="space-y-3 border-b border-slate-200 bg-white px-5 py-4">
        <QuizAuthoringAdvisory
          questions={quiz.questions}
          stimuli={quiz.stimuli}
          translationAvailable
          ids={['stimulus-text']}
        />
        <div>
          <SectionLabel as="p" size="xs" tracking="wider" space="md">
            {t('quizTranslation.editor.pickLanguage')}
          </SectionLabel>
          <div className="flex flex-wrap gap-2">
            {languages.map((language) => {
              const active = selectedLocale === language.code;
              return (
                <button
                  key={language.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectLocale(language.code)}
                  {...tourFieldAttr(
                    'quiz-library.language-locale',
                    'quiz',
                    language.code
                  )}
                  className={`rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-brand-blue-primary'
                  }`}
                >
                  {languageDisplayLabel(language.code)}
                  <span
                    className={`ml-2 font-normal ${active ? 'text-white/80' : 'text-slate-500'}`}
                  >
                    {t('quizTranslation.editor.servedCount', {
                      reviewed: servedCount(language.code),
                      total: rows.length,
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {selectedLocale && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!!disabledReason || busy}
                onClick={() => void api.generate(selectedLocale)}
                {...tourTypeAttr('quiz-library.language-generate', 'quiz')}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-blue-primary px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-brand-blue-dark disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {busy && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                    aria-hidden
                  />
                )}
                {t('quizTranslation.editor.generate')}
              </button>
              {payload && stale.length > 0 && (
                <button
                  type="button"
                  disabled={!!disabledReason || busy}
                  onClick={() => void api.generate(selectedLocale, stale)}
                  {...tourTypeAttr(
                    'quiz-library.language-regenerate-stale',
                    'quiz'
                  )}
                  className="rounded-lg border border-amber-400 px-3 py-2 text-xs font-bold text-amber-700 transition-colors hover:bg-amber-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400"
                >
                  {t('quizTranslation.editor.regenerate', {
                    count: stale.length,
                  })}
                </button>
              )}
              {payload && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void api.save(selectedLocale)}
                  {...tourTypeAttr('quiz-library.language-save', 'quiz')}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-slate-300 disabled:text-slate-400"
                >
                  {t('quizTranslation.editor.save')}
                </button>
              )}
            </div>
            {disabledReason && (
              <p role="status" className="text-xxs text-slate-500">
                {disabledReason}
              </p>
            )}
            {api.error && (
              <p role="status" className="text-xxs text-brand-red-primary">
                {t(api.error, { defaultValue: api.error })}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {payload && selectedLocale ? (
          <ul className="space-y-1.5">
            {rows.map((question, index) => {
              const reviewed = payload.reviewedQuestionIds.includes(
                question.id
              );
              const isStale = staleSet.has(question.id);
              // A FIB with no translated answer key (or the wrong number of
              // blanks) would publish a stem students can't be graded against.
              const blocker = fibTranslationIssue(
                question,
                payload.questions[question.id]
              );
              const selected = selectedQuestionId === question.id;
              return (
                <li key={question.id}>
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${
                      selected
                        ? 'border-brand-blue-primary bg-white'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectQuestion(question.id)}
                      {...tourFieldAttr(
                        'quiz-library.language-question',
                        'quiz',
                        String(index + 1)
                      )}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="line-clamp-2 text-xs text-slate-700">
                        {index + 1}. <MathText text={question.text} format />
                      </span>
                    </button>
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xxs font-bold text-slate-600">
                      <input
                        type="checkbox"
                        checked={reviewed && !blocker}
                        disabled={!!blocker}
                        {...tourFieldAttr(
                          'quiz-library.language-reviewed',
                          'quiz',
                          String(index + 1)
                        )}
                        onChange={(e) =>
                          api.setReviewed(
                            selectedLocale,
                            question.id,
                            e.target.checked
                          )
                        }
                        className="h-4 w-4 accent-brand-blue-primary disabled:cursor-not-allowed"
                      />
                      {t('quizTranslation.editor.reviewed')}
                    </label>
                    {isStale && (
                      <StatusBadge tone="warn" className="shrink-0">
                        {t('quizTranslation.editor.stale')}
                      </StatusBadge>
                    )}
                  </div>
                  {blocker && (
                    <p
                      role="status"
                      className="mt-1 px-2.5 text-xxs text-brand-red-primary"
                    >
                      {t(`quizTranslation.editor.fib.${blocker}`)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">
            {selectedLocale
              ? t('quizTranslation.editor.empty.noneReviewed.body')
              : t('quizTranslation.editor.empty.noLanguage.body')}
          </p>
        )}
      </div>
    </div>
  );
};

export const QuizLanguagesDetailPane: React.FC<QuizLanguagesPaneProps> = ({
  quiz,
  api,
  selectedLocale,
  selectedQuestionId,
}) => {
  const { t } = useTranslation();
  // Detail pane labels a locale the teacher already picked, so the catalog (not the enabled subset) is the source.
  const language = QUIZ_TRANSLATION_LANGUAGES.find(
    (l) => l.code === selectedLocale
  );
  const payload = selectedLocale ? api.byLocale[selectedLocale] : undefined;
  const question = quiz.questions.find((q) => q.id === selectedQuestionId);

  if (!selectedLocale) {
    return (
      <EmptyState
        title={t('quizTranslation.editor.empty.noLanguage.title')}
        body={t('quizTranslation.editor.empty.noLanguage.body')}
      />
    );
  }
  if (!payload || Object.keys(payload.questions).length === 0) {
    return (
      <EmptyState
        title={t('quizTranslation.editor.empty.noneReviewed.title')}
        body={t('quizTranslation.editor.empty.noneReviewed.body')}
      />
    );
  }
  if (!question) {
    return (
      <EmptyState
        title={t('quizTranslation.editor.empty.pickQuestion.title')}
      />
    );
  }

  const entry: QuestionTranslation | undefined = payload.questions[question.id];
  const edit = (patch: Partial<QuestionTranslation>) =>
    api.editQuestion(selectedLocale, question.id, patch);
  const editArray = (
    field: 'choices' | 'matchingLeft' | 'matchingRight' | 'orderingItems',
    index: number,
    value: string
  ) => {
    const next = [...(entry?.[field] ?? [])];
    next[index] = value;
    edit({ [field]: next });
  };

  const englishChoices =
    question.type === 'MA'
      ? multiAnswerOptions(question)
      : [question.correctAnswer, ...question.incorrectAnswers.filter(Boolean)];

  const pictures = imageOnlyPictures(question);
  const row = (
    key: string,
    english: string,
    translated: string,
    onChange: (value: string) => void
  ) => {
    // A picture-only answer has nothing to translate; both sides show the picture.
    const picture = pictures.get(english.trim());
    if (picture) {
      const cell = (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <img
            src={picture.url}
            alt={picture.alt ?? ''}
            className="h-12 max-w-full rounded-sm object-contain"
          />
        </p>
      );
      return (
        <div key={key} className="grid grid-cols-2 gap-3">
          {cell}
          {cell}
        </div>
      );
    }
    return (
      <div key={key} className="grid grid-cols-2 gap-3">
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <MathText text={english} format={key === 'text'} />
        </p>
        <textarea
          value={translated}
          onChange={(e) => onChange(e.target.value)}
          rows={2}
          {...tourFieldAttr(
            'quiz-library.language-translated-text',
            'quiz',
            key
          )}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-brand-blue-primary focus:outline-hidden"
        />
      </div>
    );
  };

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-white px-6 py-5">
      <div className="mb-4 flex items-baseline justify-between">
        <SectionLabel as="h4" size="xs" tracking="wider" space="none">
          {languageDisplayLabel(selectedLocale)}
        </SectionLabel>
        {language && !isAppLocale(language.code) && (
          <p className="text-xxs text-slate-500">
            {t('quizTranslation.editor.chromeNote')}
          </p>
        )}
      </div>
      <div className="space-y-3">
        {row('text', question.text, entry?.text ?? '', (value) =>
          edit({ text: value })
        )}
        {(question.type === 'MC' || question.type === 'MA') &&
          englishChoices.map((choice, i) =>
            row(`choice-${i}`, choice, entry?.choices?.[i] ?? '', (value) =>
              editArray('choices', i, value)
            )
          )}
        {question.type === 'Ordering' &&
          question.correctAnswer
            .split('|')
            .map((item, i) =>
              row(
                `order-${i}`,
                item,
                entry?.orderingItems?.[i] ?? '',
                (value) => editArray('orderingItems', i, value)
              )
            )}
        {question.type === 'Matching' &&
          question.correctAnswer.split('|').map((pair, i) => {
            const sep = pair.indexOf(':');
            const left = sep >= 0 ? pair.slice(0, sep) : pair;
            const right = sep >= 0 ? pair.slice(sep + 1) : '';
            return (
              <React.Fragment key={`pair-${i}`}>
                {row(
                  `left-${i}`,
                  left,
                  entry?.matchingLeft?.[i] ?? '',
                  (value) => editArray('matchingLeft', i, value)
                )}
                {row(
                  `right-${i}`,
                  right,
                  entry?.matchingRight?.[i] ?? '',
                  (value) => editArray('matchingRight', i, value)
                )}
              </React.Fragment>
            );
          })}
        {question.type === 'FIB' && (
          <>
            <SectionLabel
              as="p"
              weight="semibold"
              tracking="wider"
              space="none"
            >
              {t('quizTranslation.editor.answerKey')}
            </SectionLabel>
            {isMultiBlank(question)
              ? splitBlanks(question.correctAnswer).map((english, i) => {
                  const parts = splitBlanks(entry?.answer ?? '');
                  return row(`answer-${i}`, english, parts[i] ?? '', (value) =>
                    edit({
                      answer: joinBlanks(
                        splitBlanks(question.correctAnswer).map((_, j) =>
                          j === i ? value : (parts[j] ?? '')
                        )
                      ),
                    })
                  );
                })
              : row(
                  'answer',
                  question.correctAnswer,
                  entry?.answer ?? '',
                  (value) => edit({ answer: value })
                )}
          </>
        )}
        {question.placeholder !== undefined &&
          row(
            'placeholder',
            question.placeholder ?? '',
            entry?.placeholder ?? '',
            (value) => edit({ placeholder: value })
          )}
      </div>
    </div>
  );
};
