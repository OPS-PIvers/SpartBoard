/**
 * The review table shown after a test document is read
 * (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D10).
 *
 * A reader is never certain, so nothing is created until the teacher has seen
 * what it made of their test. Every row can be unticked, its text corrected,
 * and its answer set from the choices the document listed — which is the
 * quick way to clear a "Needs answer" before the quiz is even created.
 */

import { TextAreaField } from '@/components/common/TextField';
import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileWarning, X } from 'lucide-react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { MathText } from '@/components/common/MathText';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import type { AnswerPicture } from '@/utils/quizAnswerImages';
import { hasPromptMath, plainMathText } from '@/utils/promptMath';
import type {
  QuestionTargetTag,
  QuizData,
  QuizQuestion,
  QuizQuestionType,
  QuizSection,
} from '@/types';
import type { ExtractedImage } from '@/utils/quizDocumentImport';
import { rasterPreviewUrl } from '@/utils/quizDocumentImport/rasterPicture';
import { questionNeedsKey } from '@/utils/quizNeedsKey';
import { questionFromRows, rowsFromQuestion } from '@/utils/quizChoiceRows';
import {
  multiAnswerCorrectOptions,
  multiAnswerOptions,
} from '@/utils/quizMultiAnswer';
import { withTargetTag } from '@/utils/quizDocumentImport/suggestedTargets';
import { reviewExtrasFor } from '@/utils/quizDocumentImport/toQuizData';
import { sectionsForQuestions } from '@/utils/quizSections';
import { matchingPairs } from '@/utils/paperSheetPlan';
import {
  spillMessage,
  spillWarnings,
  type SpillWarning,
} from '@/utils/quizDocumentImport/spillWarnings';
import type { SuggestedTarget } from '@/utils/quizDocumentImport/suggestedTargets';
import { QuizImportKeySummary } from './QuizImportKeySummary';
import type { KeySummaryCounts } from '@/utils/quizDocumentImport/keySummary';
import {
  WithSuggestedTargets,
  type SuggestedTargetsSlots,
} from './QuizImportSuggestedTargets';
import { WithKeyStandards } from './QuizImportKeyStandards';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

interface Props {
  data: QuizData;
  onChange: (next: QuizData) => void;
  /**
   * The pictures the document carried (D14). The reader proposes which
   * questions use each one; the teacher corrects that here, before anything
   * is uploaded.
   */
  images?: readonly ExtractedImage[];
  /** Target lines the reader found, by question id. */
  suggestedTargets?: ReadonlyMap<string, SuggestedTarget>;
  /** Standard codes a test bank key listed, by question id. */
  standardCodes?: ReadonlyMap<string, readonly string[]>;
  /** How the answer key matched the questions (R19). */
  keySummary?: KeySummaryCounts;
}

const TYPE_LABEL: Record<QuizQuestionType, string> = {
  MC: 'Multiple choice',
  FIB: 'Fill in the blank',
  Matching: 'Matching',
  Ordering: 'Ordering',
  MA: 'Choose all that apply',
  'free-response': 'Written response',
};

/** Choices printed only as pictures, shown from the read's own crops. */
const choicePicturesOf = (
  q: QuizQuestion,
  previews: ReadonlyMap<string, string>
): Map<string, AnswerPicture> =>
  new Map(
    (q.answerImages ?? []).flatMap((image) => {
      const url = previews.get(image.url);
      const only = q.imageOnlyAnswers?.some((e) => e.text === image.text);
      return url && only ? [[image.text, { url }] as const] : [];
    })
  );

/** The number the test printed, once the import kept one; otherwise the row's place. */
const shownNumber = (q: QuizQuestion, index: number): string =>
  q.sourceLabel?.trim() ? q.sourceLabel : String(index + 1);

/** Every choice the document listed, answer first so the order is stable. */
const choicesOf = (q: QuizQuestion): string[] => {
  if (q.type === 'MA') return multiAnswerOptions(q);
  if (q.type === 'MC') return rowsFromQuestion(q).map((row) => row.text);
  return q.correctAnswer.trim()
    ? [q.correctAnswer, ...q.incorrectAnswers]
    : q.incorrectAnswers;
};

const SpillNote: React.FC<{ warning?: SpillWarning }> = ({ warning }) =>
  warning ? (
    <span className="flex shrink-0 items-center gap-1 text-xxs font-bold text-amber-800">
      <AlertCircle className="h-3 w-3" aria-hidden />
      {spillMessage(warning)}
    </span>
  ) : null;

const ReviewTable: React.FC<
  Omit<Props, 'suggestedTargets' | 'standardCodes'> & {
    targetSlots?: SuggestedTargetsSlots;
    standardSlots?: SuggestedTargetsSlots;
  }
> = ({
  data,
  onChange,
  images = [],
  targetSlots,
  standardSlots,
  keySummary,
}) => {
  // The full set read from the document. Unticking removes a question from
  // what gets created, so the master list has to outlive that or a row could
  // never be ticked back on. The preview step mounts once per read.
  // Rows the reader suggests leaving out (a survey item) arrive unticked (R9).
  const [extras] = useState(() => reviewExtrasFor(data));
  const [allQuestions, setAllQuestions] = useState<QuizQuestion[]>(
    extras?.allQuestions ?? data.questions
  );
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(
    () => new Set(extras?.untick.keys())
  );
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  // The choice order is fixed when the read lands. Deriving it from the
  // current answer would reshuffle the radio list under the teacher's cursor
  // the moment they pick a different one.
  const [choiceOrder] = useState<ReadonlyMap<string, string[]>>(
    () => new Map(allQuestions.map((q) => [q.id, choicesOf(q)]))
  );
  /** Shared passages by stimulus id, for the link shown on each row (R25). */
  const passages = new Map(
    (data.stimuli ?? [])
      .filter((st) => st.type === 'text')
      .map((st) => [st.id, st.label])
  );
  // An object URL is a browser resource, not derived state: made once for
  // the thumbnails and released when the review step goes away.
  const [previews] = useState<ReadonlyMap<string, string>>(
    () =>
      new Map(
        images.flatMap((img) => {
          const url = rasterPreviewUrl(img.blob);
          return url ? [[img.id, url] as const] : [];
        })
      )
  );
  // Released a tick after unmount: StrictMode's rehearsal unmount must not empty the thumbnails.
  const release = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(release.current);
    return () => {
      release.current = setTimeout(
        () => previews.forEach((url) => URL.revokeObjectURL(url)),
        0
      );
    };
  }, [previews]);

  /** "Picture 2" reads better on a row than `figure-page-3.png` does. */
  const pictureLabel = (id: string): string =>
    `Picture ${images.findIndex((img) => img.id === id) + 1}`;

  /** The heading row shown above each imported section's first question (E16). */
  const sectionAbove = new Map<string, QuizSection>();
  if (extras?.order && extras.sections) {
    const records = new Map(extras.sections.map((s) => [s.id, s]));
    let pending: QuizSection | undefined;
    for (const entry of extras.order) {
      if (entry.kind === 'section') pending = records.get(entry.id);
      else if (pending) {
        sectionAbove.set(entry.id, pending);
        pending = undefined;
      }
    }
  }

  const emit = (
    nextExcluded: ReadonlySet<string>,
    questions = allQuestions
  ) => {
    const kept = questions.filter((q) => !nextExcluded.has(q.id));
    // Sections are cut from the full order each time, so a re-ticked row lands back in its section.
    const placed = extras?.sections
      ? sectionsForQuestions({
          questions: kept,
          order: extras.order,
          sections: extras.sections,
        })
      : null;
    onChange({
      ...data,
      questions: kept,
      ...(placed ? { order: placed.order, sections: placed.sections } : {}),
    });
  };

  const updateQuestion = (
    id: string,
    change: (q: QuizQuestion) => QuizQuestion
  ): void => {
    const next = allQuestions.map((q) => (q.id === id ? change(q) : q));
    setAllQuestions(next);
    emit(excluded, next);
  };

  /**
   * The other rows using this picture, by the number shown on the row. One
   * upload serves them all (D14), so a teacher moving it off this question
   * needs to see where else it lands.
   */
  const sharedWith = (imageId: string, questionId: string): string[] =>
    allQuestions
      .map((q, i) => ({ q, number: shownNumber(q, i) }))
      .filter(
        ({ q }) => q.id !== questionId && q.stimulusIds?.includes(imageId)
      )
      .map(({ number }) => number);

  const linkPicture = (questionId: string, imageId: string): void =>
    updateQuestion(questionId, (prev) =>
      prev.stimulusIds?.includes(imageId)
        ? prev
        : { ...prev, stimulusIds: [...(prev.stimulusIds ?? []), imageId] }
    );

  const unlinkPicture = (questionId: string, imageId: string): void =>
    updateQuestion(questionId, (prev) => ({
      ...prev,
      stimulusIds: (prev.stimulusIds ?? []).filter((id) => id !== imageId),
    }));

  const applyTargets = (
    tags: ReadonlyMap<string, QuestionTargetTag | readonly QuestionTargetTag[]>
  ): void => {
    const next = allQuestions.map((q) => {
      const given = tags.get(q.id);
      if (!given) return q;
      const list: readonly QuestionTargetTag[] = Array.isArray(given)
        ? given
        : [given as QuestionTargetTag];
      return {
        ...q,
        targets: list.reduce<QuestionTargetTag[] | undefined>(
          (acc, tag) => withTargetTag(acc, tag),
          q.targets
        ),
      };
    });
    setAllQuestions(next);
    emit(excluded, next);
  };

  const toggle = (id: string, include: boolean): void => {
    const next = new Set(excluded);
    if (include) next.delete(id);
    else next.add(id);
    setExcluded(next);
    emit(next);
  };

  if (allQuestions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <FileWarning className="h-8 w-8 text-amber-500" aria-hidden />
        <p className="text-sm font-bold text-slate-700">
          No questions could be read from this document.
        </p>
        <p className="max-w-sm text-xs text-slate-500">
          Use numbered questions (&ldquo;1.&rdquo;) with lettered choices, or
          try a different file.
        </p>
      </div>
    );
  }

  const includedCount = allQuestions.length - excluded.size;
  const needingKey = allQuestions.filter(
    (q) => !excluded.has(q.id) && questionNeedsKey(q)
  ).length;
  const spills = new Map<string, SpillWarning[]>(
    allQuestions.map((q) => [
      q.id,
      spillWarnings(q.text, choiceOrder.get(q.id) ?? choicesOf(q)),
    ])
  );
  const isFlagged = (q: QuizQuestion): boolean =>
    questionNeedsKey(q) ||
    (spills.get(q.id)?.length ?? 0) > 0 ||
    (extras?.notes.has(q.id) ?? false);
  const flaggedCount = allQuestions.filter(isFlagged).length;
  const showOnlyFlagged = onlyFlagged && flaggedCount > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-bold text-slate-700">
          {includedCount} of {allQuestions.length}{' '}
          {allQuestions.length === 1 ? 'question' : 'questions'} will be created
        </p>
        {needingKey > 0 && (
          <p className="flex items-center gap-1 text-xs font-bold text-amber-700">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden />
            {needingKey} still {needingKey === 1 ? 'needs' : 'need'} an answer
          </p>
        )}
      </div>

      <QuizImportKeySummary
        summary={keySummary}
        questionCount={allQuestions.length}
        untickedCount={extras?.untick.size ?? 0}
      />

      {flaggedCount > 0 && (
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <Checkbox
            anchor={tourTypeAttr('quiz-import.review-only-flagged', 'quiz')}
            checked={onlyFlagged}
            onChange={(checked) => setOnlyFlagged(checked)}
          />
          Show only flagged rows ({flaggedCount})
        </label>
      )}

      {targetSlots?.header(allQuestions, applyTargets)}
      {standardSlots?.header(allQuestions, applyTargets)}

      <ul className="max-h-88 space-y-2 overflow-y-auto pb-1">
        {allQuestions.map((q, index) => {
          if (showOnlyFlagged && !isFlagged(q)) return null;
          const included = !excluded.has(q.id);
          const rowSpills = spills.get(q.id) ?? [];
          const choiceSpill = (i: number): SpillWarning | undefined =>
            rowSpills.find((w) => w.at === i);
          const stemSpill = rowSpills.find((w) => w.at === 'stem');
          const choices = choiceOrder.get(q.id) ?? choicesOf(q);
          const choicePictures = choicePicturesOf(q, previews);
          // Only ids the document actually carried; a stimulus added some
          // other way has no thumbnail to show here.
          const linked = (q.stimulusIds ?? []).filter((id) => previews.has(id));
          const unlinked = images
            .map((img) => img.id)
            .filter((id) => !linked.includes(id));
          const section = sectionAbove.get(q.id);
          const rowNotes = extras?.notes.get(q.id) ?? [];
          return (
            <React.Fragment key={q.id}>
              {section && (
                <li className="px-1 pt-1 text-xs font-bold text-slate-600">
                  {section.title}
                  {section.chooseCount
                    ? ` · Students answer ${section.chooseCount} of these`
                    : ''}
                </li>
              )}
              <li
                className={`rounded-xl border p-2.5 transition-colors ${
                  included
                    ? 'border-slate-200 bg-white'
                    : 'border-slate-200 bg-slate-50 opacity-60'
                }`}
              >
                <div className="flex items-start gap-2">
                  <Checkbox
                    anchor={tourFieldAttr(
                      'quiz-import.review-include',
                      'quiz',
                      q.id
                    )}
                    checked={included}
                    onChange={(checked) => toggle(q.id, checked)}
                    ariaLabel={`Create question ${shownNumber(q, index)}`}
                    className="mt-1"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-xs font-bold text-slate-400">
                        {shownNumber(q, index)}
                      </span>
                      <StatusBadge tone="neutral" shape="tag">
                        {TYPE_LABEL[q.type]}
                      </StatusBadge>
                      {questionNeedsKey(q) && (
                        <StatusBadge tone="warn" shape="tag">
                          Needs answer
                        </StatusBadge>
                      )}
                      {rowNotes.length > 0 && rowSpills.length === 0 && (
                        <StatusBadge tone="warn" shape="tag">
                          Check
                        </StatusBadge>
                      )}
                      {rowSpills.length > 0 && (
                        <StatusBadge tone="warn" shape="tag" icon={AlertCircle}>
                          Check text
                        </StatusBadge>
                      )}
                    </div>

                    {rowNotes.map((note) => (
                      <p
                        key={note}
                        className="flex items-start gap-1 text-xs text-amber-800"
                      >
                        <AlertCircle
                          className="mt-0.5 h-3 w-3 shrink-0"
                          aria-hidden
                        />
                        {note}
                      </p>
                    ))}

                    {extras?.untick.has(q.id) && !included && (
                      <p className="text-xs text-slate-500">
                        {extras.untick.get(q.id)} Tick it to include it.
                      </p>
                    )}

                    {(q.stimulusIds ?? [])
                      .filter((id) => passages.has(id))
                      .map((id) => {
                        const alsoOn = sharedWith(id, q.id);
                        return (
                          <p key={id} className="text-xs text-slate-500">
                            Uses {passages.get(id)}
                            {alsoOn.length > 0
                              ? `, shared with ${alsoOn.join(', ')}`
                              : ''}
                          </p>
                        );
                      })}

                    <TextAreaField
                      anchor={tourFieldAttr(
                        'quiz-import.review-question-text',
                        'quiz',
                        q.id
                      )}
                      value={q.text}
                      onChange={(v) =>
                        updateQuestion(q.id, (prev) => ({
                          ...prev,
                          text: v,
                        }))
                      }
                      rows={2}
                      aria-label={`Question ${shownNumber(q, index)} text`}
                    />
                    {hasPromptMath(q.text) && (
                      <p className="text-sm text-slate-800 whitespace-pre-line wrap-break-word">
                        <MathText text={q.text} format />
                      </p>
                    )}
                    {stemSpill && <SpillNote warning={stemSpill} />}

                    {targetSlots?.row(q, shownNumber(q, index), (tag) =>
                      applyTargets(new Map([[q.id, tag]]))
                    )}
                    {standardSlots?.row(q, shownNumber(q, index), (tag) =>
                      applyTargets(new Map([[q.id, tag]]))
                    )}

                    {choices.length > 0 && q.type === 'MA' && (
                      <fieldset className="space-y-1">
                        <SectionLabel as="legend" tracking="wider" space="none">
                          Correct answers
                        </SectionLabel>
                        {choices.map((choice, choiceIndex) => {
                          const right = multiAnswerCorrectOptions(
                            q.correctAnswer
                          );
                          return (
                            <label
                              key={`${q.id}-${choiceIndex}`}
                              className="flex items-center gap-2 text-sm text-slate-700"
                            >
                              <Checkbox
                                anchor={tourFieldAttr(
                                  'quiz-import.review-choice-correct',
                                  'quiz',
                                  `${q.id}-${choiceIndex}`
                                )}
                                checked={right.includes(choice)}
                                onChange={(checked) =>
                                  updateQuestion(q.id, (prev) => {
                                    const all =
                                      choiceOrder.get(q.id) ?? choicesOf(prev);
                                    const picked = new Set(
                                      multiAnswerCorrectOptions(
                                        prev.correctAnswer
                                      )
                                    );
                                    if (checked) picked.add(choice);
                                    else picked.delete(choice);
                                    return {
                                      ...prev,
                                      correctAnswer: all
                                        .filter((c) => picked.has(c))
                                        .join('|'),
                                      incorrectAnswers: all.filter(
                                        (c) => !picked.has(c)
                                      ),
                                      needsKey: picked.size === 0,
                                    };
                                  })
                                }
                                ariaLabel={`Question ${shownNumber(q, index)}, correct answer: ${plainMathText(choice)}`}
                              />
                              <span
                                className={`min-w-0 flex-1 ${choiceSpill(choiceIndex) ? 'wrap-break-word' : 'truncate'}`}
                              >
                                <AnswerPictureText
                                  text={choice}
                                  pictures={choicePictures}
                                />
                              </span>
                              {choiceSpill(choiceIndex) && (
                                <SpillNote warning={choiceSpill(choiceIndex)} />
                              )}
                            </label>
                          );
                        })}
                      </fieldset>
                    )}

                    {q.type === 'Matching' && q.correctAnswer.trim() && (
                      <div className="space-y-1 text-sm text-slate-700">
                        <SectionLabel as="p" tracking="wider" space="none">
                          Pairs
                        </SectionLabel>
                        <ul className="space-y-0.5">
                          {matchingPairs(q.correctAnswer).map(
                            ([term, match], i) => (
                              <li key={`${q.id}-pair-${i}`}>
                                <MathText text={term} /> →{' '}
                                <span className="font-bold">
                                  <MathText text={match} />
                                </span>
                              </li>
                            )
                          )}
                        </ul>
                        {(q.matchingDistractors ?? []).length > 0 && (
                          <p className="text-xs text-slate-500">
                            Extra definitions:{' '}
                            {(q.matchingDistractors ?? [])
                              .map(plainMathText)
                              .join(', ')}
                          </p>
                        )}
                      </div>
                    )}

                    {q.type === 'Ordering' && q.correctAnswer.trim() && (
                      <div className="space-y-1 text-sm text-slate-700">
                        <SectionLabel as="p" tracking="wider" space="none">
                          Correct order
                        </SectionLabel>
                        <ol className="list-decimal space-y-0.5 pl-5">
                          {q.correctAnswer.split('|').map((item, i) => (
                            <li key={`${q.id}-order-${i}`}>
                              <MathText text={item} />
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {choices.length > 0 &&
                      q.type !== 'MA' &&
                      q.type !== 'Matching' &&
                      q.type !== 'Ordering' && (
                        <fieldset className="space-y-1">
                          <SectionLabel
                            as="legend"
                            tracking="wider"
                            space="none"
                          >
                            Correct answer
                          </SectionLabel>
                          {choices.map((choice, choiceIndex) => (
                            <label
                              key={`${q.id}-${choiceIndex}`}
                              className="flex items-center gap-2 text-sm text-slate-700"
                            >
                              <input
                                type="radio"
                                {...tourFieldAttr(
                                  'quiz-import.review-answer-radio',
                                  'quiz',
                                  `${q.id}-${choiceIndex}`
                                )}
                                name={`answer-${q.id}`}
                                checked={q.correctAnswer === choice}
                                onChange={() =>
                                  updateQuestion(q.id, (prev) => {
                                    const all =
                                      choiceOrder.get(q.id) ?? choicesOf(prev);
                                    const picked = all.indexOf(choice);
                                    return {
                                      ...prev,
                                      correctAnswer: choice,
                                      incorrectAnswers: all.filter(
                                        (c) => c !== choice
                                      ),
                                      // The list keeps its printed order under the new answer.
                                      ...(prev.type === 'MC'
                                        ? {
                                            optionOrder: questionFromRows(
                                              all.map((text, i) => ({
                                                text,
                                                correct: i === picked,
                                              })),
                                              false
                                            ).optionOrder,
                                          }
                                        : {}),
                                      // Answering it here clears the flag, so the
                                      // quiz can be assigned without a second pass.
                                      needsKey: false,
                                    };
                                  })
                                }
                                className="shrink-0 accent-brand-blue-primary"
                                aria-label={`Question ${shownNumber(q, index)}, answer: ${plainMathText(choice)}`}
                              />
                              <span
                                className={`min-w-0 flex-1 ${choiceSpill(choiceIndex) ? 'wrap-break-word' : 'truncate'}`}
                              >
                                <AnswerPictureText
                                  text={choice}
                                  pictures={choicePictures}
                                />
                              </span>
                              {choiceSpill(choiceIndex) && (
                                <SpillNote warning={choiceSpill(choiceIndex)} />
                              )}
                            </label>
                          ))}
                        </fieldset>
                      )}

                    {images.length > 0 && (
                      <div className="space-y-1">
                        <SectionLabel as="p" tracking="wider" space="none">
                          Pictures
                        </SectionLabel>
                        <div className="flex flex-wrap items-start gap-2">
                          {linked.map((imageId) => {
                            const alsoOn = sharedWith(imageId, q.id);
                            return (
                              <div key={imageId} className="w-24">
                                <div className="relative">
                                  <img
                                    src={previews.get(imageId)}
                                    alt={`${pictureLabel(imageId)} on question ${shownNumber(q, index)}`}
                                    className="h-16 w-24 rounded-lg border border-slate-200 object-contain"
                                  />
                                  <button
                                    type="button"
                                    {...tourFieldAttr(
                                      'quiz-import.review-remove-picture',
                                      'quiz',
                                      `${q.id}-${imageId}`
                                    )}
                                    onClick={() => unlinkPicture(q.id, imageId)}
                                    aria-label={`Remove ${pictureLabel(imageId)} from question ${shownNumber(q, index)}`}
                                    className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-300 bg-white p-0.5 text-slate-600 hover:bg-slate-100"
                                  >
                                    <X className="h-3 w-3" aria-hidden />
                                  </button>
                                </div>
                                <p className="mt-0.5 truncate text-xxs text-slate-500">
                                  {alsoOn.length > 0
                                    ? `Also on ${alsoOn.join(', ')}`
                                    : pictureLabel(imageId)}
                                </p>
                              </div>
                            );
                          })}

                          {unlinked.length > 0 && (
                            <label className="text-xs text-slate-600">
                              <span className="sr-only">
                                Add a picture to question{' '}
                                {shownNumber(q, index)}
                              </span>
                              <Select
                                anchor={tourFieldAttr(
                                  'quiz-import.review-link-picture',
                                  'quiz',
                                  q.id
                                )}
                                value=""
                                onChange={(value) => {
                                  if (value) linkPicture(q.id, value);
                                }}
                                size="sm"
                                className="w-auto"
                              >
                                <option value="">Add a picture…</option>
                                {unlinked.map((imageId) => (
                                  <option key={imageId} value={imageId}>
                                    {pictureLabel(imageId)}
                                  </option>
                                ))}
                              </Select>
                            </label>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            </React.Fragment>
          );
        })}
      </ul>
    </div>
  );
};

export const QuizDocumentReview: React.FC<Props> = ({
  suggestedTargets,
  standardCodes,
  ...props
}) => {
  const withStandards = (targetSlots?: SuggestedTargetsSlots) =>
    standardCodes && standardCodes.size > 0 ? (
      <WithKeyStandards codes={standardCodes}>
        {(standardSlots) => (
          <ReviewTable
            {...props}
            targetSlots={targetSlots}
            standardSlots={standardSlots}
          />
        )}
      </WithKeyStandards>
    ) : (
      <ReviewTable {...props} targetSlots={targetSlots} />
    );
  return suggestedTargets && suggestedTargets.size > 0 ? (
    <WithSuggestedTargets suggestions={suggestedTargets}>
      {(slots) => withStandards(slots)}
    </WithSuggestedTargets>
  ) : (
    withStandards()
  );
};
