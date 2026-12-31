import { TeacherScoredCard } from '@/components/quiz/TeacherScoredCard';
import { notScoredQuestionIds } from '@/utils/quizSectionScoring';
import { isTeacherScored } from '@/utils/quizTeacherScored';
import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import { Button } from '@/components/common/Button';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { MathText } from '@/components/common/MathText';
import { PromptText } from '@/components/common/PromptText';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Timer,
  CheckCircle2,
  XCircle,
  BookOpen,
  Eye,
} from 'lucide-react';
import { QuizData, QuizQuestion, isFreeResponseType } from '@/types';
import { gradeAnswer } from '@/hooks/useQuizSession';
import { inEditorOrder, keepsOptionOrder } from '@/utils/quizChoiceRows';
import {
  PartAReference,
  PartGateLine,
  SelectHint,
} from '@/components/quiz/QuizItemParts';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import { selectLimit } from '@/utils/quizSelectCount';
import { partAOf } from '@/utils/quizPartReference';
import { gatedPartLetter, questionPartLabels } from '@/utils/quizPartGroups';
import { CategorizePreviewAnswer } from './CategorizePreviewAnswer';
import { formatCategorizeAnswer } from '@/utils/quizAnswerDisplay';
import { sampleCalcQuestion } from '@/utils/quizCalcResponse';
import {
  encodeMultiAnswer,
  multiAnswerCorrectOptions,
  multiAnswerOptions,
  parseMultiAnswer,
} from '@/utils/quizMultiAnswer';
import {
  formatRevealedAnswer,
  revealValueFor,
} from '@/utils/quizFibAlternates';
import { fibBlankCount, isMultiBlank } from '@/utils/quizFibBlanks';
import { NumberedBlanksText } from '@/components/quiz/FibMultiBlankInput';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { resolveStimuli } from '@/utils/quizStimuli';
import {
  imageForLabel,
  imageOnlyFor,
  imageOnlyPictures,
} from '@/utils/quizAnswerImages';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import { StimulusRenderer } from '@/components/quiz/QuizStimulusView';
import { SectionLabel } from '@/components/common/SectionLabel';
import { StimulusSelectionToolbar } from '@/components/quiz/StimulusSelectionToolbar';
import {
  hasSelectableStimulus,
  useQuizPassageTools,
} from '@/components/quiz/useQuizPassageTools';
import { STUDENT_VIEW_SESSION_ID } from '@/utils/quizStudentViewSession';
import type { WrittenResponseEditorHandle } from '@/components/quiz/WrittenResponseEditor';
import { lazyNamed } from '@/utils/lazyNamed';

const WrittenResponseEditor = lazyNamed(
  () => import('@/components/quiz/WrittenResponseEditor'),
  'WrittenResponseEditor'
);

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const result = [...arr];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const startingTime = (question?: QuizQuestion): number | null => {
  const limit = question?.timeLimit ?? 0;
  return limit > 0 ? limit : null;
};

interface QuizPreviewProps {
  quiz: QuizData;
  onBack?: () => void;
  passageToolsOn?: boolean;
  stimulusQuotesOn?: boolean;
}

export const QuizPreview: React.FC<QuizPreviewProps> = ({
  quiz,
  onBack,
  passageToolsOn = false,
  stimulusQuotesOn = false,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [answerShown, setShowAnswer] = useState(false);
  const [timeLeft, setTimeLeft] = useState(() =>
    startingTime(quiz.questions[0])
  );
  const [prevIndex, setPrevIndex] = useState(currentIndex);
  const passageTools = useQuizPassageTools(
    {
      id: STUDENT_VIEW_SESSION_ID,
      allowStimulusHighlights: passageToolsOn,
      allowLineReader: passageToolsOn,
      allowStimulusQuotes: stimulusQuotesOn,
    },
    null
  );
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [written, setWritten] = useState<Record<string, string>>({});
  const [resetCount, setResetCount] = useState(0);
  const writtenRef = useRef<WrittenResponseEditorHandle | null>(null);

  const rawQuestion = quiz.questions[currentIndex];
  const question = useMemo(
    () => (rawQuestion ? sampleCalcQuestion(rawQuestion) : rawQuestion),
    [rawQuestion]
  );

  const notScored = notScoredQuestionIds(quiz).has(question?.id ?? '');
  const showAnswer = answerShown && !notScored;

  const reset = useCallback(() => {
    setSelectedAnswer(null);
    setShowAnswer(false);
    setTimeLeft(startingTime(question));
  }, [question]);

  if (currentIndex !== prevIndex) {
    setPrevIndex(currentIndex);
    reset();
  }

  if (
    currentIndex === prevIndex &&
    timeLeft !== null &&
    timeLeft <= 0 &&
    !answerShown
  ) {
    setShowAnswer(true);
  }

  useEffect(() => {
    if (timeLeft === null || answerShown || timeLeft <= 0) return;
    const id = setInterval(
      () => setTimeLeft((t) => (t !== null ? t - 1 : null)),
      1000
    );
    return () => clearInterval(id);
  }, [timeLeft, answerShown]);

  const shuffledOptions = useMemo(() => {
    if (question?.type !== 'MA' && question?.type !== 'MC') return [];
    const all =
      question.type === 'MA'
        ? multiAnswerOptions(question)
        : [
            question.correctAnswer,
            ...question.incorrectAnswers.filter(Boolean),
          ];
    return keepsOptionOrder(question)
      ? inEditorOrder(question, all)
      : fisherYatesShuffle(all);
  }, [question]);

  if (!question) {
    return (
      <ScaledEmptyState
        icon={BookOpen}
        title="No questions found"
        subtitle="This quiz has no questions to preview."
        action={
          onBack ? (
            <Button
              onClick={onBack}
              {...tourTypeAttr('quiz-library.preview-go-back', 'quiz')}
              type="button"
              textCase="sentence"
              size="sm"
              shape="xl"
              style={{
                padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                marginTop: 'min(12px, 3cqmin)',
              }}
            >
              Go Back
            </Button>
          ) : undefined
        }
      />
    );
  }

  const answerKey = `${question.id}:${resetCount}`;
  const stimuli = resolveStimuli(question.stimulusIds, quiz.stimuli);
  const partLabel = questionPartLabels(quiz.questions).get(question.id);
  const partA = partAOf(question, quiz.questions);
  const gatedLetter = gatedPartLetter(question, quiz.questions);
  const pick = (answer: string) => {
    setSelectedAnswer(answer);
    setPicks((all) => ({ ...all, [question.id]: answer }));
  };
  const writtenBox =
    stimulusQuotesOn &&
    isFreeResponseType(question.type) &&
    !question.recording &&
    !isTeacherScored(question);

  return (
    <div className="flex flex-col h-full font-sans bg-brand-blue-lighter/10">
      {(!!passageTools.annotations || writtenBox) &&
        hasSelectableStimulus(stimuli) && (
          <StimulusSelectionToolbar
            onQuote={
              writtenBox
                ? (quote) => writtenRef.current?.insertQuote(quote)
                : undefined
            }
            annotations={passageTools.annotations}
          />
        )}
      {/* Header */}
      <div
        className="flex items-center gap-3 border-b border-brand-blue-primary/10"
        style={{ padding: 'min(12px, 2.5cqmin) min(16px, 4cqmin)' }}
      >
        {onBack && (
          <button
            onClick={onBack}
            aria-label="Back"
            {...tourTypeAttr('quiz-library.preview-back', 'quiz')}
            className="hover:bg-brand-blue-primary/10 rounded-lg transition-colors text-brand-blue-primary"
            style={{ padding: 'min(6px, 1.5cqmin)' }}
          >
            <ArrowLeft
              style={{
                width: 'min(16px, 4cqmin)',
                height: 'min(16px, 4cqmin)',
              }}
            />
          </button>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <Eye
              className="text-brand-blue-primary"
              style={{
                width: 'min(14px, 3.5cqmin)',
                height: 'min(14px, 3.5cqmin)',
              }}
            />
            <span
              className="font-bold text-brand-blue-dark truncate"
              style={{
                fontSize:
                  'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Preview
            </span>
          </div>
          <p
            className="text-brand-blue-primary/60 font-bold"
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {currentIndex + 1} of {quiz.questions.length}
            {partLabel ? ` · ${partLabel}` : ''} · {quiz.title}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {timeLeft !== null && !showAnswer && (
            <div
              className={`flex items-center font-black px-3 py-1 rounded-full shadow-xs ${timeLeft <= 5 ? 'bg-brand-red-primary text-white animate-pulse' : 'bg-brand-blue-primary text-white'}`}
              style={{
                gap: 'min(4px, 1cqmin)',
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <Timer
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
              {timeLeft}s
            </div>
          )}
          <button
            onClick={() => {
              reset();
              setPicks(({ [question.id]: _cleared, ...rest }) => rest);
              setWritten(({ [question.id]: _cleared, ...rest }) => rest);
              setResetCount((n) => n + 1);
            }}
            {...tourTypeAttr('quiz-library.preview-reset', 'quiz')}
            className="p-2 hover:bg-brand-blue-primary/10 rounded-xl transition-all active:rotate-180 duration-500 text-brand-blue-primary"
            title="Reset question"
          >
            <RotateCcw
              style={{
                width: 'min(16px, 4.5cqmin)',
                height: 'min(16px, 4.5cqmin)',
              }}
            />
          </button>
        </div>
      </div>

      {/* Question Content */}
      <div
        className="flex-1 overflow-y-auto custom-scrollbar"
        style={{ padding: 'min(16px, 4cqmin)' }}
      >
        <div className="bg-white border-2 border-brand-blue-primary/10 rounded-2xl p-5 shadow-xs space-y-4">
          <PassageExcerpt
            passageRef={question.passageRef}
            stimuli={stimuli}
            cqScaled
          />
          <PartAReference
            question={partA && toPublicQuestion(partA)}
            answer={partA ? (picks[partA.id] ?? written[partA.id] ?? '') : ''}
            onBack={() =>
              setCurrentIndex(
                quiz.questions.findIndex((q) => q.id === partA?.id)
              )
            }
            cqScaled
          />

          <div>
            <span
              className={`font-black rounded-md px-2 py-0.5 uppercase tracking-widest ${
                question.type === 'MC'
                  ? 'bg-blue-100 text-blue-700'
                  : question.type === 'MA'
                    ? 'bg-emerald-100 text-emerald-700'
                    : question.type === 'FIB'
                      ? 'bg-amber-100 text-amber-700'
                      : question.type === 'Matching'
                        ? 'bg-orange-100 text-orange-700'
                        : question.type === 'free-response'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-teal-100 text-teal-700'
              }`}
              style={{
                fontSize:
                  'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {isTeacherScored(question)
                ? 'Teacher'
                : question.type === 'free-response'
                  ? 'FRQ'
                  : question.type}
            </span>
            <p
              className="text-brand-blue-dark font-black leading-tight mt-3"
              style={{
                fontSize:
                  'calc(min(18px, 6cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {isMultiBlank(question) ? (
                <NumberedBlanksText text={question.text} light />
              ) : (
                <PromptText text={question.text} />
              )}
            </p>
            <div
              style={{
                fontSize:
                  'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <PartGateLine
                show={!!gatedLetter}
                letter={gatedLetter}
                className="mt-2 text-slate-600"
              />
            </div>
            {question.promptAudio && (
              <QuestionAudioButton
                audio={question.promptAudio}
                className="mt-2"
              />
            )}
          </div>

          {stimuli.length > 0 && (
            <div className="space-y-3">
              {stimuli.map((s) => (
                <StimulusRenderer
                  key={s.id}
                  stimulus={s}
                  light
                  enforcePlayLimit={false}
                  cqScaled
                  {...passageTools.stimulusProps}
                />
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-brand-blue-primary/5">
            {/* Answer area by type */}
            {question.type === 'MC' && (
              <MCAnswerArea
                options={shuffledOptions}
                selectedAnswer={selectedAnswer}
                question={question}
                showAnswer={showAnswer}
                onSelect={(ans) => {
                  pick(ans);
                  setShowAnswer(true);
                }}
              />
            )}

            {question.type === 'MA' && (
              <MultiAnswerArea
                key={answerKey}
                options={shuffledOptions}
                selectedAnswer={selectedAnswer ?? ''}
                question={question}
                showAnswer={showAnswer}
                onChange={pick}
                onReveal={notScored ? undefined : () => setShowAnswer(true)}
              />
            )}

            {question.type === 'FIB' && (
              <FIBAnswerArea
                key={answerKey}
                count={fibBlankCount(question)}
                showAnswer={showAnswer}
                onReveal={notScored ? undefined : () => setShowAnswer(true)}
              />
            )}

            {(question.type === 'Matching' || question.type === 'Ordering') && (
              <StructuredAnswerArea
                question={question}
                showAnswer={showAnswer}
                onReveal={notScored ? undefined : () => setShowAnswer(true)}
              />
            )}

            {question.type === 'Categorize' && (
              <CategorizePreviewAnswer
                key={answerKey}
                question={question}
                showAnswer={showAnswer}
                onReveal={() => setShowAnswer(true)}
              />
            )}

            {writtenBox && (
              <React.Suspense fallback={null}>
                <WrittenResponseEditor
                  key={answerKey}
                  questionKey={answerKey}
                  value={written[question.id] ?? ''}
                  onChange={(html) =>
                    setWritten((all) => ({ ...all, [question.id]: html }))
                  }
                  placeholder={question.placeholder}
                  minWords={question.minWords}
                  maxWords={question.maxWords}
                  enforceWordLimit={question.enforceWordLimit}
                  spellCheck={question.noSpellCheck !== true}
                  light
                  ref={writtenRef}
                />
              </React.Suspense>
            )}

            {isTeacherScored(question) && <TeacherScoredCard />}

            {question.type === 'free-response' &&
              !writtenBox &&
              !isTeacherScored(question) && (
                <p
                  className="text-slate-600 italic"
                  style={{
                    fontSize:
                      'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {notScored
                    ? 'Not scored.'
                    : 'Open-ended answer, graded manually.'}
                </p>
              )}
          </div>

          {/* Teacher reveal footer */}
          {showAnswer && (
            <div
              className="bg-emerald-50 border-2 border-emerald-500/20 rounded-2xl shadow-inner animate-in fade-in slide-in-from-bottom-2"
              style={{
                marginTop: 'min(16px, 4cqmin)',
                padding: 'min(12px, 3cqmin)',
              }}
            >
              <p
                className="text-emerald-800 font-black uppercase tracking-wider"
                style={{
                  fontSize:
                    'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                  marginBottom: 'min(4px, 1cqmin)',
                }}
              >
                Authoritative Answer:
              </p>
              <p
                className="text-emerald-700 font-bold"
                style={{
                  fontSize:
                    'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <MathText
                  text={
                    question.type === 'MA'
                      ? multiAnswerCorrectOptions(question.correctAnswer).join(
                          ', '
                        )
                      : question.type === 'Categorize'
                        ? formatCategorizeAnswer(
                            question.correctAnswer,
                            question.categories
                          )
                        : formatRevealedAnswer(revealValueFor(question))
                  }
                />
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Footer */}
      <div
        className="flex items-center justify-between border-t border-brand-blue-primary/10"
        style={{ padding: 'min(12px, 3cqmin) min(16px, 4cqmin)' }}
      >
        <button
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          disabled={currentIndex === 0}
          {...tourTypeAttr('quiz-library.preview-prev', 'quiz')}
          className="flex items-center bg-brand-blue-lighter hover:bg-brand-blue-primary/20 disabled:opacity-30 disabled:grayscale text-brand-blue-primary font-bold rounded-xl transition-all active:scale-90"
          style={{
            gap: 'min(6px, 1.5cqmin)',
            padding: 'min(8px, 2cqmin) min(14px, 3.5cqmin)',
            fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <ArrowLeft
            style={{
              width: 'min(16px, 4.5cqmin)',
              height: 'min(16px, 4.5cqmin)',
            }}
          />
          PREV
        </button>

        <div className="hidden sm:flex" style={{ gap: 'min(6px, 1.5cqmin)' }}>
          {quiz.questions.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentIndex(i)}
              aria-label={`Question ${i + 1}`}
              aria-current={i === currentIndex ? 'step' : undefined}
              {...tourFieldAttr(
                'quiz-library.preview-dot',
                'quiz',
                String(i + 1)
              )}
              className={`rounded-full transition-all ${
                i === currentIndex
                  ? 'bg-brand-blue-primary w-6'
                  : 'bg-brand-blue-primary/20 hover:bg-brand-blue-primary/40 w-2'
              }`}
              style={{
                height: 'min(8px, 2cqmin)',
              }}
            />
          ))}
        </div>

        <Button
          onClick={() =>
            setCurrentIndex((i) => Math.min(quiz.questions.length - 1, i + 1))
          }
          disabled={currentIndex === quiz.questions.length - 1}
          {...tourTypeAttr('quiz-library.preview-next', 'quiz')}
          type="button"
          textCase="sentence"
          size="sm"
          shape="xl"
          style={{
            gap: 'min(6px, 1.5cqmin)',
            padding: 'min(8px, 2cqmin) min(14px, 3.5cqmin)',
            fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          NEXT
          <ArrowRight
            style={{
              width: 'min(16px, 4.5cqmin)',
              height: 'min(16px, 4.5cqmin)',
            }}
          />
        </Button>
      </div>
    </div>
  );
};

const PreviewAnswerImage: React.FC<{ src?: string }> = ({ src }) =>
  src?.startsWith('https://') ? (
    <img
      src={src}
      alt=""
      className="rounded-lg object-contain bg-white shrink-0"
      style={{
        width: 'min(160px, 32cqmin)',
        height: 'min(120px, 24cqmin)',
      }}
    />
  ) : null;

const PreviewLabel: React.FC<{ question: QuizQuestion; text: string }> = ({
  question,
  text,
}) =>
  imageOnlyFor(question.imageOnlyAnswers, text) ? (
    <span className="sr-only">{text}</span>
  ) : (
    <MathText text={text} />
  );

const MCAnswerArea: React.FC<{
  options: string[];
  selectedAnswer: string | null;
  question: QuizQuestion;
  showAnswer: boolean;
  onSelect: (ans: string) => void;
}> = ({ options, selectedAnswer, question, showAnswer, onSelect }) => (
  <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
    {options.map((opt, optIndex) => {
      const isSelected = selectedAnswer === opt;
      const isCorrect = gradeAnswer(question, opt).isCorrect;

      let variantClasses =
        'bg-brand-gray-lightest/50 border-brand-blue-primary/10 text-brand-blue-dark hover:bg-brand-blue-lighter/50 hover:border-brand-blue-primary/30';
      if (!showAnswer && isSelected)
        variantClasses =
          'bg-brand-blue-lighter border-brand-blue-primary text-brand-blue-dark';
      if (showAnswer) {
        if (isCorrect)
          variantClasses =
            'bg-emerald-50 border-emerald-500/40 text-emerald-800 shadow-[0_0_8px_rgba(16,185,129,0.15)]';
        else if (isSelected)
          variantClasses =
            'bg-brand-red-lighter/40 border-brand-red-primary/30 text-brand-red-dark opacity-80';
        else
          variantClasses =
            'bg-brand-gray-lightest/30 border-transparent text-brand-gray-primary opacity-40';
      }

      return (
        <button
          key={opt}
          onClick={() => !showAnswer && onSelect(opt)}
          {...tourFieldAttr(
            'quiz-library.preview-mc-option',
            'quiz',
            String.fromCharCode(65 + optIndex)
          )}
          className={`w-full text-left rounded-2xl border-2 transition-all font-bold group ${variantClasses}`}
          style={{
            padding: 'min(12px, 3cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <div
            className="flex items-center"
            style={{ gap: 'min(12px, 3cqmin)' }}
          >
            <PreviewAnswerImage
              src={imageForLabel(question.answerImages, opt)}
            />
            <div className="flex-1 min-w-0">
              <PreviewLabel question={question} text={opt} />
            </div>
            {showAnswer && isCorrect && (
              <CheckCircle2
                className="shrink-0 text-emerald-600"
                style={{
                  width: 'min(20px, 5cqmin)',
                  height: 'min(20px, 5cqmin)',
                }}
              />
            )}
            {showAnswer && isSelected && !isCorrect && (
              <XCircle
                className="shrink-0 text-brand-red-primary"
                style={{
                  width: 'min(20px, 5cqmin)',
                  height: 'min(20px, 5cqmin)',
                }}
              />
            )}
          </div>
        </button>
      );
    })}
  </div>
);

const MultiAnswerArea: React.FC<{
  options: string[];
  selectedAnswer: string;
  question: QuizQuestion;
  showAnswer: boolean;
  onChange: (encoded: string) => void;
  onReveal?: () => void;
}> = ({
  options,
  selectedAnswer,
  question,
  showAnswer,
  onChange,
  onReveal,
}) => {
  const selected = new Set(parseMultiAnswer(selectedAnswer));
  const correct = new Set(multiAnswerCorrectOptions(question.correctAnswer));
  const limit = selectLimit(question, options.length);
  const [full, setFull] = useState(false);
  const toggle = (opt: string) => {
    const next = new Set(selected);
    if (next.has(opt)) next.delete(opt);
    else if (limit !== null && next.size >= limit) {
      setFull(true);
      return;
    } else next.add(opt);
    setFull(false);
    onChange(encodeMultiAnswer(next, options));
  };
  const result = showAnswer ? gradeAnswer(question, selectedAnswer) : null;
  return (
    <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
      <SectionLabel
        as="div"
        size="inherit"
        weight="black"
        tone="brand"
        space="none"
        style={{
          fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <SelectHint limit={limit} full={full} className="space-y-1" />
      </SectionLabel>
      {options.map((opt, optIndex) => {
        const isSelected = selected.has(opt);
        const isCorrect = correct.has(opt);
        let variantClasses = isSelected
          ? 'bg-brand-blue-lighter border-brand-blue-primary text-brand-blue-dark'
          : 'bg-brand-gray-lightest/50 border-brand-blue-primary/10 text-brand-blue-dark hover:bg-brand-blue-lighter/50 hover:border-brand-blue-primary/30';
        if (showAnswer) {
          if (isCorrect)
            variantClasses =
              'bg-emerald-50 border-emerald-500/40 text-emerald-800';
          else if (isSelected)
            variantClasses =
              'bg-brand-red-lighter/40 border-brand-red-primary/30 text-brand-red-dark';
          else
            variantClasses =
              'bg-brand-gray-lightest/30 border-transparent text-brand-gray-primary opacity-40';
        }
        return (
          <button
            key={opt}
            role="checkbox"
            aria-checked={isSelected}
            onClick={() => !showAnswer && toggle(opt)}
            {...tourFieldAttr(
              'quiz-library.preview-multi-option',
              'quiz',
              String.fromCharCode(65 + optIndex)
            )}
            className={`w-full text-left rounded-2xl border-2 transition-all font-bold ${variantClasses}`}
            style={{
              padding: 'min(12px, 3cqmin) min(16px, 4cqmin)',
              fontSize:
                'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <div
              className="flex items-center"
              style={{ gap: 'min(12px, 3cqmin)' }}
            >
              <span
                aria-hidden
                className={`shrink-0 rounded border-2 flex items-center justify-center ${
                  isSelected
                    ? 'bg-brand-blue-primary border-brand-blue-primary text-white'
                    : 'border-brand-blue-primary/30'
                }`}
                style={{
                  width: 'min(18px, 4.5cqmin)',
                  height: 'min(18px, 4.5cqmin)',
                  fontSize:
                    'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {isSelected ? '✓' : ''}
              </span>
              <PreviewAnswerImage
                src={imageForLabel(question.answerImages, opt)}
              />
              <div className="flex-1 min-w-0">
                <PreviewLabel question={question} text={opt} />
              </div>
              {showAnswer && isCorrect && (
                <CheckCircle2
                  className="shrink-0 text-emerald-600"
                  aria-label="Correct option"
                  style={{
                    width: 'min(20px, 5cqmin)',
                    height: 'min(20px, 5cqmin)',
                  }}
                />
              )}
              {showAnswer && isSelected && !isCorrect && (
                <XCircle
                  className="shrink-0 text-brand-red-primary"
                  aria-label="Incorrect option"
                  style={{
                    width: 'min(20px, 5cqmin)',
                    height: 'min(20px, 5cqmin)',
                  }}
                />
              )}
            </div>
          </button>
        );
      })}
      {!onReveal ? null : !showAnswer ? (
        <button
          onClick={onReveal}
          {...tourTypeAttr('quiz-library.preview-check-answer', 'quiz')}
          className="flex items-center gap-2 text-brand-blue-primary font-black uppercase tracking-widest hover:underline"
          style={{
            fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <Eye
            style={{
              width: 'min(14px, 3.5cqmin)',
              height: 'min(14px, 3.5cqmin)',
            }}
          />
          Check Answer
        </button>
      ) : (
        result &&
        selected.size > 0 && (
          <p
            className="text-brand-blue-dark font-bold"
            style={{
              fontSize:
                'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Score: {Math.round(result.pointsEarned * 100) / 100} of{' '}
            {result.pointsMax}
          </p>
        )
      )}
    </div>
  );
};

const FIBAnswerArea: React.FC<{
  count: number;
  showAnswer: boolean;
  onReveal?: () => void;
}> = ({ count, showAnswer, onReveal }) => (
  <div className="flex flex-col" style={{ gap: 'min(12px, 3cqmin)' }}>
    {Array.from({ length: count }, (_, i) => (
      <div
        key={i}
        className="flex items-center"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        {count > 1 && (
          <span
            className="shrink-0 inline-flex items-center justify-center rounded-full bg-amber-100 text-amber-800 font-black"
            style={{
              width: 'min(22px, 6cqmin)',
              height: 'min(22px, 6cqmin)',
              fontSize:
                'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {i + 1}
          </span>
        )}
        <input
          type="text"
          disabled={showAnswer}
          aria-label={count > 1 ? `Blank ${i + 1}` : undefined}
          {...tourFieldAttr(
            'quiz-library.preview-blank-input',
            'quiz',
            String(i + 1)
          )}
          className="w-full bg-white border-2 border-brand-blue-primary/10 rounded-2xl text-brand-blue-dark font-bold focus:outline-hidden focus:border-brand-blue-primary shadow-inner disabled:bg-brand-gray-lightest/50"
          style={{
            padding: 'min(12px, 3cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
          placeholder="Type the answer here..."
        />
      </div>
    ))}
    {!showAnswer && onReveal && (
      <button
        onClick={onReveal}
        {...tourTypeAttr('quiz-library.preview-reveal-fib', 'quiz')}
        className="flex items-center gap-2 text-brand-blue-primary font-black uppercase tracking-widest hover:underline"
        style={{
          fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <Eye
          style={{
            width: 'min(14px, 3.5cqmin)',
            height: 'min(14px, 3.5cqmin)',
          }}
        />
        Reveal Correct Answer
      </button>
    )}
  </div>
);

const StructuredAnswerArea: React.FC<{
  question: QuizQuestion;
  showAnswer: boolean;
  onReveal?: () => void;
}> = ({ question, showAnswer, onReveal }) => {
  const pairs =
    question.type === 'Matching'
      ? question.correctAnswer.split('|').map((p) => {
          const [left, right] = p.split(':');
          return { left: left ?? '', right: right ?? '' };
        })
      : question.correctAnswer
          .split('|')
          .map((item, i) => ({ left: String(i + 1), right: item }));

  return (
    <div className="flex flex-col" style={{ gap: 'min(12px, 3cqmin)' }}>
      <div
        className="bg-brand-blue-lighter/30 border border-brand-blue-primary/5 rounded-2xl flex flex-col divide-y divide-brand-blue-primary/5 shadow-inner"
        style={{ padding: 'min(8px, 2cqmin)' }}
      >
        {pairs.map((pair, i) => (
          <div
            key={i}
            className="flex items-center"
            style={{
              gap: 'min(12px, 3cqmin)',
              padding: 'min(10px, 2.5cqmin)',
              fontSize:
                'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {question.type === 'Matching' && (
              <PreviewAnswerImage
                src={imageForLabel(question.matchingTermImages, pair.left)}
              />
            )}
            <span className="font-black text-brand-blue-primary w-6 shrink-0">
              {question.type === 'Ordering' ? (
                `${pair.left}.`
              ) : (
                <PreviewLabel question={question} text={pair.left} />
              )}
            </span>
            <div className="flex-1 flex items-center gap-3">
              <span className="text-brand-blue-primary/30">→</span>
              {showAnswer && (
                <PreviewAnswerImage
                  src={
                    question.type === 'Ordering'
                      ? question.orderingImages?.[i]
                      : imageForLabel(question.answerImages, pair.right)
                  }
                />
              )}
              <span
                className={`font-bold transition-all duration-500 ${
                  showAnswer
                    ? 'text-emerald-700'
                    : 'text-transparent bg-brand-blue-primary/5 rounded-sm blur-xs select-none'
                }`}
              >
                <PreviewLabel question={question} text={pair.right} />
              </span>
            </div>
          </div>
        ))}
      </div>
      {question.type === 'Matching' &&
        question.matchingDistractors &&
        question.matchingDistractors.length > 0 &&
        showAnswer && (
          <div
            className="bg-brand-red-lighter/30 border border-brand-red-primary/10 rounded-2xl"
            style={{ padding: 'min(10px, 2.5cqmin)' }}
          >
            <p
              className="text-brand-red-dark font-black uppercase tracking-wider"
              style={{
                fontSize:
                  'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                marginBottom: 'min(4px, 1cqmin)',
              }}
            >
              Distractors (in word bank)
            </p>
            <div
              className="flex flex-wrap"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              {question.matchingDistractors.map((d, i) => (
                <span
                  key={i}
                  className="bg-brand-red-lighter/50 border border-brand-red-primary/20 text-brand-red-dark font-bold rounded-lg"
                  style={{
                    padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
                    fontSize:
                      'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <AnswerPictureText
                    text={d}
                    pictures={imageOnlyPictures(question)}
                  />
                </span>
              ))}
            </div>
          </div>
        )}
      {!showAnswer && onReveal && (
        <button
          onClick={onReveal}
          {...tourTypeAttr('quiz-library.preview-reveal-sequence', 'quiz')}
          className="flex items-center gap-2 text-brand-blue-primary font-black uppercase tracking-widest hover:underline"
          style={{
            fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <Eye
            style={{
              width: 'min(14px, 3.5cqmin)',
              height: 'min(14px, 3.5cqmin)',
            }}
          />
          Reveal Sequence
        </button>
      )}
    </div>
  );
};
