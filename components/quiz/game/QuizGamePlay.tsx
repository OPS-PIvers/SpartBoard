import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import { Button } from '@/components/common/Button';
import {
  PartAReference,
  PartGateLine,
  PartLabel,
  SelectHint,
} from '@/components/quiz/QuizItemParts';
import { isSelectFull, selectLimit } from '@/utils/quizSelectCount';
import { answerForReference, partAOf } from '@/utils/quizPartReference';
import { gatedPartLetter, partLetters } from '@/utils/quizPartGroups';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { promptLabel } from '@/utils/quizPromptText';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { MathText } from '@/components/common/MathText';
import { PromptText } from '@/components/common/PromptText';
import { httpsCallable } from 'firebase/functions';
import {
  ArrowRight,
  Check,
  Flame,
  Hand,
  Pause,
  Timer,
  Trophy,
  X as XIcon,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { functions } from '@/config/firebase';
import type {
  QuizGameState,
  QuizPublicQuestion,
  QuizResponse,
  QuizSession,
  StudentOverride,
} from '@/types';
import { useServerNow } from '@/hooks/useServerNow';
import { getServerNow } from '@/utils/serverTime';
import {
  shufflePublicQuestions,
  shuffleQuestionForStudent,
} from '@/utils/quizShuffle';
import {
  chosenQuestionIds,
  effectiveChooseCount,
  sectionOfQuestion,
  sectionChoices,
  servedSectionQuestionIds,
  shuffleWithinSections,
} from '@/utils/quizSections';
import {
  applyTimeMultiplier,
  serveLocalizedQuestion,
} from '@/utils/quizOverrideServing';
import { applyLocalizedStrings } from '@/utils/quizLocalizedDisplay';
import { toCanonicalAnswer } from '@/utils/quizLocalizedAnswer';
import { resolveStimuli } from '@/utils/quizStimuli';
import { encodeMultiAnswer, parseMultiAnswer } from '@/utils/quizMultiAnswer';
import { cleanBlankAnswer } from '@/utils/quizFibBlanks';
import { formatRevealedAnswer } from '@/utils/quizFibAlternates';
import { rankOrdinal } from '@/utils/reviewLaunch';
import {
  EMPTY_GAME_STATE,
  findMyGameRank,
  formatGameClock,
  gameDisplayPoints,
  gamePlayOrder,
  gameStampMillis,
  nextGameQuestion,
  readGameClock,
} from '@/utils/quizGame';
import { CollapsibleStimuli } from '../QuizStimulusView';
import { FibMultiBlankInput, NumberedBlanksText } from '../FibMultiBlankInput';
import { FibChoiceBlanksInput } from '../FibChoiceBlanksInput';
import { hasChoiceBlanks } from '@/utils/quizBlankTypes';
import {
  AnswerImageReloadArea,
  AnswerImageZoomButton,
  AnswerLabel,
} from '../AnswerImage';
import { pictureOnlyName } from '../pictureOnlyName';
import { AnswerPictureText } from '../AnswerPictureText';
import { publicImageOnlyPictures } from '@/utils/quizAnswerImages';
import { MatchingResponseInput } from '../MatchingResponseInput';
import { CategorizeResponseInput } from '../CategorizeResponseInput';
import { formatCategorizeAnswer } from '@/utils/quizAnswerDisplay';
import { OrderingResponseInput } from '../OrderingResponseInput';
import { loadGamePicks, saveGamePicks } from './gamePicks';
import { effectivePageProtections } from '@/utils/pageProtections';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface GameAnswerResult {
  isCorrect: boolean;
  points: number;
  speedBonus: number;
  streak: number;
  totalPoints: number;
  correctAnswer: string;
  firstTry: boolean;
}

type GameRefusal =
  'game-not-started' | 'game-paused' | 'game-over' | 'same-question-twice';

const checkAnswer = (input: {
  sessionId: string;
  questionId: string;
  answer: string;
  startedAt: number;
}) =>
  httpsCallable<typeof input, GameAnswerResult>(
    functions,
    'checkQuizGameAnswerV1'
  )(input);

const refusalOf = (err: unknown): GameRefusal | null => {
  const details = (err as { details?: { reason?: unknown } } | null)?.details;
  const reason = details?.reason;
  return reason === 'game-not-started' ||
    reason === 'game-paused' ||
    reason === 'game-over' ||
    reason === 'same-question-twice'
    ? reason
    : null;
};

const newerGame = (
  server: QuizGameState | undefined,
  local: QuizGameState | null
): QuizGameState => {
  if (!local) return server ?? EMPTY_GAME_STATE;
  if (!server) return local;
  return server.answered >= local.answered ? server : local;
};

const applyResult = (
  game: QuizGameState,
  questionId: string,
  answer: string,
  result: GameAnswerResult
): QuizGameState => ({
  points: result.totalPoints,
  streak: result.streak,
  answered: game.answered + 1,
  correct: game.correct + (result.isCorrect ? 1 : 0),
  firstTry:
    questionId in game.firstTry
      ? game.firstTry
      : { ...game.firstTry, [questionId]: result.isCorrect },
  lastCorrect: { ...game.lastCorrect, [questionId]: result.isCorrect },
  last: {
    questionId,
    answer,
    isCorrect: result.isCorrect,
    points: result.points,
    speedBonus: result.speedBonus,
    firstTry: result.firstTry,
    at: getServerNow(),
  },
});

function formatCorrectAnswer(
  raw: string,
  type: QuizPublicQuestion['type']
): string {
  if (type === 'Matching')
    return raw
      .split('|')
      .map((pair) => {
        const sep = pair.indexOf(':');
        return sep < 0
          ? pair
          : `${pair.slice(0, sep)} → ${pair.slice(sep + 1)}`;
      })
      .join(', ');
  if (type === 'Ordering' || type === 'MA') return raw.split('|').join(', ');
  if (type === 'FIB') return formatRevealedAnswer(raw);
  if (type === 'Categorize') return formatCategorizeAnswer(raw);
  return raw;
}

const structuredComplete = (q: QuizPublicQuestion, answer: string): boolean => {
  if (q.type === 'Categorize') return answer !== '';
  const items =
    q.type === 'Matching' ? (q.matchingLeft ?? []) : (q.orderingItems ?? []);
  const segments = answer.split('|');
  if (segments.length !== items.length) return false;
  return q.type === 'Matching'
    ? segments.every((s) => {
        const sep = s.indexOf(':');
        return sep >= 0 && s.slice(sep + 1).length > 0;
      })
    : segments.every((s) => s.length > 0);
};

export interface QuizGamePlayProps {
  session: QuizSession;
  myResponse: QuizResponse;
  servedQuestions: QuizPublicQuestion[];
  override?: StudentOverride;
  pin: string;
  onSetHandRaised: (raised: boolean) => Promise<void>;
  reportTabSwitch: () => Promise<number>;
}

export const QuizGamePlay: React.FC<QuizGamePlayProps> = ({
  session,
  myResponse,
  servedQuestions,
  override,
  pin,
  onSetHandRaised,
  reportTabSwitch,
}) => {
  const { t } = useTranslation();
  const now = useServerNow(250);
  const clock = readGameClock(session, now);
  const seed = `${myResponse.studentUid}:game`;

  const passOne = useMemo(() => {
    if (session.shuffleQuestions !== true) return servedQuestions;
    return session.sections?.length
      ? shuffleWithinSections(servedQuestions, session.sections, (items, key) =>
          shufflePublicQuestions(items, `${seed}:${key}`)
        )
      : shufflePublicQuestions(servedQuestions, seed);
  }, [servedQuestions, session.shuffleQuestions, session.sections, seed]);
  const byId = useMemo(() => new Map(passOne.map((q) => [q.id, q])), [passOne]);
  const partGroupOf = useMemo(
    () =>
      new Map(
        passOne.flatMap((q) =>
          q.partGroup ? [[q.id, q.partGroup] as const] : []
        )
      ),
    [passOne]
  );
  const servedIds = useMemo(
    () => servedQuestions.map((q) => q.id),
    [servedQuestions]
  );

  const [picks, setPicks] = useState<Record<string, string[]>>(() => {
    const stored = loadGamePicks(session.id, myResponse.studentUid);
    for (const section of session.sections ?? []) {
      if (stored[section.id]) continue;
      if (effectiveChooseCount(section, servedIds) === undefined) continue;
      const answered = servedSectionQuestionIds(section, servedIds).some((id) =>
        myResponse.answers.some((a) => a.questionId === id)
      );
      if (answered)
        stored[section.id] = chosenQuestionIds(
          section,
          myResponse.answers,
          servedIds
        );
    }
    return stored;
  });
  const order = useMemo(
    () =>
      gamePlayOrder(
        passOne.map((q) => q.id),
        session.sections,
        picks
      ),
    [passOne, session.sections, picks]
  );

  const [localGame, setLocalGame] = useState<QuizGameState | null>(null);
  const game = newerGame(myResponse.game, localGame);

  const [queue, setQueue] = useState<string[]>([]);
  const [cycles, setCycles] = useState(0);
  const [current, setCurrent] = useState<{
    id: string;
    servedAt: number;
    startedAt: number;
  } | null>(null);
  const [pauseMark, setPauseMark] = useState<number | null>(null);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const [skipped, setSkipped] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    question: QuizPublicQuestion;
    result: GameAnswerResult;
  } | null>(null);
  const [seenSections, setSeenSections] = useState<Set<string>>(
    () =>
      new Set(
        (session.sections ?? [])
          .filter((s) => s.questionIds.some((id) => id in game.firstTry))
          .map((s) => s.id)
      )
  );
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const running = clock.phase === 'running';

  if (clock.phase === 'paused' && pauseMark === null)
    setPauseMark(gameStampMillis(session.gamePausedAt) ?? now);
  if (clock.phase !== 'paused' && pauseMark !== null) {
    if (current)
      setCurrent({
        ...current,
        startedAt: current.startedAt + Math.max(0, now - pauseMark),
      });
    setPauseMark(null);
  }

  const upcoming =
    !current && !feedback && running
      ? nextGameQuestion(
          order.filter((id) => id !== skipped && !dropped.has(id)),
          game,
          queue,
          cycles,
          seed,
          partGroupOf
        )
      : null;
  const upcomingSection =
    upcoming?.questionId && !(upcoming.questionId in game.firstTry)
      ? sectionOfQuestion(session.sections, upcoming.questionId)
      : undefined;
  const divider =
    upcomingSection && !seenSections.has(upcomingSection.id)
      ? upcomingSection
      : undefined;
  if (upcoming?.questionId && !divider) {
    setQueue(upcoming.queue);
    setCycles(upcoming.cycles);
    const at = getServerNow();
    setCurrent({ id: upcoming.questionId, servedAt: at, startedAt: at });
    setDraft('');
    setError(null);
  }

  const question = current ? byId.get(current.id) : undefined;
  const displayQuestion = useMemo(
    () =>
      question && session.shuffleAnswerOptions !== false
        ? shuffleQuestionForStudent(question, seed)
        : question,
    [question, session.shuffleAnswerOptions, seed]
  );

  const partA = partAOf(question, passOne);
  const locale = override?.language;
  const shownQuestion = useMemo(
    () =>
      displayQuestion
        ? applyLocalizedStrings(
            displayQuestion,
            serveLocalizedQuestion(displayQuestion, locale)
          )
        : undefined,
    [displayQuestion, locale]
  );
  const canonical = (answer: string) =>
    displayQuestion
      ? toCanonicalAnswer(displayQuestion, locale, answer)
      : answer;

  const limitSec = question
    ? applyTimeMultiplier(question.timeLimit, override?.timeMultiplier)
    : 0;
  const questionLeftMs =
    current && limitSec > 0
      ? Math.max(0, current.startedAt + limitSec * 1000 - now)
      : null;

  const submit = useCallback(
    async (answer: string) => {
      if (!current || !question || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const { data } = await checkAnswer({
          sessionId: session.id,
          questionId: current.id,
          answer,
          startedAt: current.startedAt,
        });
        setLocalGame((prev) =>
          applyResult(
            newerGame(myResponse.game, prev),
            current.id,
            answer,
            data
          )
        );
        setFeedback({ question, result: data });
        setSkipped(null);
        setCurrent(null);
      } catch (err) {
        const reason = refusalOf(err);
        const code = (err as { code?: unknown } | null)?.code;
        if (reason === 'same-question-twice') {
          setSkipped(current.id);
          setCurrent(null);
        } else if (code === 'functions/not-found') {
          const id = current.id;
          setDropped((prev) => new Set([...prev, id]));
          setCurrent(null);
        } else if (reason === null) {
          setError(
            t(
              'quizGame.saveError',
              "Couldn't send your answer. Check your connection and try again."
            )
          );
        }
      } finally {
        setSubmitting(false);
      }
    },
    [current, question, submitting, session.id, myResponse.game, t]
  );

  const timedOut = questionLeftMs === 0;
  const timedOutFor = useRef<string | null>(null);
  const timeoutAnswer = displayQuestion
    ? toCanonicalAnswer(
        displayQuestion,
        locale,
        displayQuestion.type === 'FIB' ? cleanBlankAnswer(draft) : draft
      )
    : '';
  useEffect(() => {
    if (!timedOut || !running || !current || submitting) return;
    const key = `${current.id}:${current.servedAt}`;
    if (timedOutFor.current === key) return;
    timedOutFor.current = key;
    void submit(timeoutAnswer);
  }, [timedOut, running, current, submitting, submit, timeoutAnswer]);

  const tabWarnings = session.tabWarningsEnabled !== false;
  useEffect(() => {
    if (!tabWarnings || !running) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden')
        void reportTabSwitch().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [tabWarnings, running, reportTabSwitch]);

  const guards = effectivePageProtections(session, override).blockClipboard
    ? {
        onCopy: (e: React.ClipboardEvent) => e.preventDefault(),
        onCut: (e: React.ClipboardEvent) => e.preventDefault(),
        onPaste: (e: React.ClipboardEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => e.preventDefault(),
      }
    : undefined;

  const handRaised = !!myResponse.handRaisedAt;
  const header = (
    <GameHeader
      clockLabel={formatGameClock(clock.remainingMs)}
      urgent={running && clock.remainingMs <= 30_000}
      points={game.points}
      streak={session.streakBonusEnabled ? game.streak : 0}
      handRaise={
        session.handRaiseEnabled
          ? {
              raised: handRaised,
              onToggle: () => void onSetHandRaised(!handRaised),
            }
          : undefined
      }
    />
  );

  if (clock.phase === 'over') {
    const mine = findMyGameRank(session.liveLeaderboard, {
      pin: pin || myResponse.pin,
      studentUid: myResponse.studentUid,
    });
    return (
      <GameShell>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <Trophy className="h-12 w-12 text-amber-500" aria-hidden />
          <h1 className="text-2xl font-black text-slate-900">
            {t('quizGame.over', "Time's up")}
          </h1>
          {mine && (
            <p
              data-testid="game-final-rank"
              className="text-5xl font-black text-brand-blue-primary tabular-nums"
            >
              {rankOrdinal(mine.rank)}
            </p>
          )}
          <div className="grid w-full max-w-xs grid-cols-2 gap-3">
            <Stat
              label={t('quizGame.points', 'Points')}
              value={gameDisplayPoints(game.points)}
            />
            <Stat
              label={t('quizGame.correct', 'Correct')}
              value={`${game.correct}/${game.answered}`}
            />
          </div>
        </div>
      </GameShell>
    );
  }

  if (clock.phase === 'waiting') {
    return (
      <GameShell>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <Timer className="h-10 w-10 text-brand-blue-primary" aria-hidden />
          <h1 className="text-2xl font-black text-slate-900">
            {session.quizTitle}
          </h1>
          <p className="text-slate-600">
            {t('quizGame.waiting', 'Waiting for your teacher to start')}
          </p>
          <p className="text-4xl font-black tabular-nums text-slate-900">
            {formatGameClock(clock.remainingMs)}
          </p>
        </div>
      </GameShell>
    );
  }

  let body: React.ReactNode;
  if (clock.phase === 'paused') {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <Pause className="h-10 w-10 text-slate-500" aria-hidden />
        <h2 className="text-xl font-black text-slate-900">
          {t('quizGame.paused', 'Paused')}
        </h2>
        {session.pauseMessage && (
          <p className="text-slate-600">{session.pauseMessage}</p>
        )}
      </div>
    );
  } else if (feedback) {
    body = (
      <GameFeedback
        result={feedback.result}
        correctAnswer={
          session.showCorrectAnswerToStudent !== false &&
          !feedback.result.isCorrect
            ? formatCorrectAnswer(
                feedback.result.correctAnswer,
                feedback.question.type
              )
            : null
        }
        pictures={publicImageOnlyPictures(feedback.question)}
        streakOn={session.streakBonusEnabled === true}
        onNext={() => setFeedback(null)}
      />
    );
  } else if (divider) {
    body = (
      <SectionDivider
        title={divider.title}
        directions={divider.directions}
        questions={sectionChoices(divider, servedIds)
          .map(([first]) => byId.get(first))
          .filter((q): q is QuizPublicQuestion => !!q)}
        chooseCount={
          picks[divider.id]
            ? undefined
            : effectiveChooseCount(divider, servedIds)
        }
        onContinue={(picked) => {
          if (picked) {
            const ids = sectionChoices(divider, servedIds)
              .filter(([first]) => picked.includes(first))
              .flat();
            const next = { ...picks, [divider.id]: ids };
            setPicks(next);
            saveGamePicks(session.id, myResponse.studentUid, next);
          }
          setSeenSections((prev) => new Set([...prev, divider.id]));
        }}
      />
    );
  } else if (shownQuestion && current) {
    body = (
      <GameQuestion
        key={`${current.id}:${current.servedAt}`}
        question={shownQuestion}
        pictureNumbers={displayQuestion?.choices?.map((c, i) => {
          const at = question?.choices?.indexOf(c) ?? -1;
          return at >= 0 ? at + 1 : i + 1;
        })}
        stimuli={resolveStimuli(shownQuestion.stimulusIds, session.stimuli)}
        partLetter={partLetters(passOne).get(shownQuestion.id)}
        gatedLetter={gatedPartLetter(shownQuestion, passOne)}
        partReference={
          <PartAReference
            question={partA}
            answer={
              partA ? answerForReference(partA, {}, myResponse.answers) : ''
            }
            locale={locale}
          />
        }
        draft={draft}
        onDraft={setDraft}
        onSubmit={(answer) => void submit(canonical(answer))}
        submitting={submitting}
        error={error}
        questionLeftMs={questionLeftMs}
      />
    );
  } else {
    body = (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-slate-600">
        {t('quizGame.allDone', 'You answered every question')}
      </div>
    );
  }

  return (
    <GameShell guards={guards}>
      {header}
      {body}
    </GameShell>
  );
};

const GameShell: React.FC<{
  children: React.ReactNode;
  guards?: React.HTMLAttributes<HTMLDivElement>;
}> = ({ children, guards }) => (
  <div
    {...guards}
    data-testid="quiz-game"
    className="h-screen h-dvh overflow-y-auto overflow-x-hidden bg-slate-50"
  >
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col pb-8">
      {children}
    </div>
  </div>
);

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({
  label,
  value,
}) => (
  <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
    <SectionLabel as="p" size="xs" tracking="wide" space="none">
      {label}
    </SectionLabel>
    <p className="text-2xl font-black tabular-nums text-slate-900">{value}</p>
  </div>
);

const GameHeader: React.FC<{
  clockLabel: string;
  urgent: boolean;
  points: number;
  streak: number;
  handRaise?: { raised: boolean; onToggle: () => void };
}> = ({ clockLabel, urgent, points, streak, handRaise }) => {
  const { t } = useTranslation();
  return (
    <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm">
      <span
        data-testid="game-clock"
        aria-label={t('quizGame.timeLeft', 'Time left')}
        className={`inline-flex items-center gap-1.5 text-2xl font-black tabular-nums ${
          urgent ? 'text-brand-red-primary' : 'text-slate-900'
        }`}
      >
        <Timer className="h-5 w-5" aria-hidden />
        {clockLabel}
      </span>
      <span className="ml-auto text-right">
        <SectionLabel as="span" size="micro" tracking="wide" space="none">
          {t('quizGame.points', 'Points')}
        </SectionLabel>
        <span
          data-testid="game-points"
          className="block text-xl font-black tabular-nums text-brand-blue-primary"
        >
          {gameDisplayPoints(points)}
        </span>
      </span>
      {streak >= 2 && (
        <span
          aria-label={`${streak} in a row`}
          className="inline-flex items-center gap-1 text-lg font-black tabular-nums text-amber-700"
        >
          <Flame className="h-5 w-5" aria-hidden />
          {streak}
        </span>
      )}
      {handRaise && (
        <button
          {...tourAttr('student.quiz.game-raise-hand')}
          type="button"
          onClick={handRaise.onToggle}
          aria-pressed={handRaise.raised}
          aria-label={
            handRaise.raised
              ? t('quizGame.lowerHand', 'Lower hand')
              : t('quizGame.raiseHand', 'Raise hand')
          }
          className={`rounded-lg border p-2 transition-colors ${
            handRaise.raised
              ? 'border-amber-400 bg-amber-100 text-amber-800'
              : 'border-slate-200 text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Hand className="h-5 w-5" aria-hidden />
        </button>
      )}
    </div>
  );
};

const GameQuestion: React.FC<{
  question: QuizPublicQuestion;
  pictureNumbers?: number[];
  stimuli: ReturnType<typeof resolveStimuli>;
  partLetter?: string;
  gatedLetter?: string;
  partReference?: React.ReactNode;
  draft: string;
  onDraft: (next: string) => void;
  onSubmit: (answer: string) => void;
  submitting: boolean;
  error: string | null;
  questionLeftMs: number | null;
}> = ({
  question,
  pictureNumbers,
  stimuli,
  partLetter,
  gatedLetter,
  partReference,
  draft,
  onDraft,
  onSubmit,
  submitting,
  error,
  questionLeftMs,
}) => {
  const { t } = useTranslation();
  const multiBlank = question.type === 'FIB' && (question.blankCount ?? 0) >= 2;
  const answer =
    question.type === 'FIB' ? cleanBlankAnswer(draft) : draft.trim();
  const ready =
    question.type === 'Matching' ||
    question.type === 'Ordering' ||
    question.type === 'Categorize'
      ? structuredComplete(question, draft)
      : answer.length > 0;
  const choices = question.choices ?? [];
  const choiceImages =
    question.choiceImages?.length === choices.length
      ? question.choiceImages
      : undefined;
  const picked = new Set(parseMultiAnswer(draft));
  const [selectFull, setSelectFull] = useState(false);
  const choiceName = (i: number) =>
    pictureOnlyName(
      t,
      question,
      choices[i],
      choiceImages?.[i],
      pictureNumbers?.[i] ?? i + 1
    );

  return (
    <div className="flex flex-1 flex-col gap-4 px-4 pt-4">
      {questionLeftMs !== null && (
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
          aria-hidden
        >
          <div
            className="h-full bg-brand-blue-primary transition-[width] duration-200"
            style={{
              width: `${Math.min(100, (questionLeftMs / 1000 / Math.max(1, question.timeLimit)) * 100)}%`,
            }}
          />
        </div>
      )}
      {stimuli.length > 0 && <CollapsibleStimuli stimuli={stimuli} light />}
      <PassageExcerpt passageRef={question.passageRef} stimuli={stimuli} />
      {partReference}
      <PartLabel letter={partLetter} className="text-base" />
      {question.promptAudio && (
        <QuestionAudioButton
          key={question.id}
          audio={question.promptAudio}
          viewsUsed={0}
          className="self-start"
        />
      )}
      <h2 className="text-xl font-black leading-snug text-slate-900 sm:text-2xl">
        {multiBlank ? (
          <NumberedBlanksText text={question.text} light />
        ) : (
          <PromptText text={question.text} />
        )}
      </h2>
      <PartGateLine
        show={!!gatedLetter}
        letter={gatedLetter}
        className="text-sm text-slate-600"
      />

      {question.type === 'MC' && (
        <AnswerImageReloadArea light>
          <div className="grid gap-3 sm:grid-cols-2">
            {choices.map((choice, i) => (
              <div key={choice} className="relative flex">
                <Button
                  {...tourFieldAttr(
                    'student.quiz.game-choice',
                    'quiz-student',
                    `row-${i + 1}`
                  )}
                  type="button"
                  disabled={submitting}
                  onClick={() => onSubmit(choice)}
                  variant="outline"
                  textCase="sentence"
                  size="lg"
                  shape="xl"
                  className="min-h-14 flex-1 justify-start! text-left"
                >
                  <span className="block w-full min-w-0 wrap-break-word">
                    <AnswerLabel
                      label={choiceName(i) ?? <MathText text={choice} />}
                      image={choiceImages?.[i]}
                      layout="tile"
                      pictureOnly={!!choiceName(i)}
                    />
                  </span>
                </Button>
                {choiceImages?.[i] && (
                  <AnswerImageZoomButton
                    src={choiceImages[i]}
                    label={choiceName(i) ?? choice}
                    className="absolute right-5 top-4"
                  />
                )}
              </div>
            ))}
          </div>
        </AnswerImageReloadArea>
      )}

      {question.type === 'MA' && (
        <AnswerImageReloadArea light>
          {selectLimit(question, choices.length) !== null && (
            <SelectHint
              limit={selectLimit(question, choices.length)}
              full={selectFull}
              className="mb-3 text-sm font-semibold text-slate-600"
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {choices.map((choice, i) => {
              const on = picked.has(choice);
              return (
                <div key={choice} className="relative flex">
                  <button
                    {...tourFieldAttr(
                      'student.quiz.game-choice',
                      'quiz-student',
                      `row-${i + 1}`
                    )}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={submitting}
                    onClick={() => {
                      const next = new Set(picked);
                      if (on) next.delete(choice);
                      else if (isSelectFull(question, next.size)) {
                        setSelectFull(true);
                        return;
                      } else next.add(choice);
                      setSelectFull(false);
                      onDraft(encodeMultiAnswer(next, choices));
                    }}
                    className={`flex min-h-14 flex-1 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-bold transition-colors disabled:opacity-60 ${
                      on
                        ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-dark'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${
                        on
                          ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                          : 'border-slate-300'
                      }`}
                    >
                      {on && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <AnswerLabel
                        label={choiceName(i) ?? <MathText text={choice} />}
                        image={choiceImages?.[i]}
                        layout="tile"
                        pictureOnly={!!choiceName(i)}
                      />
                    </span>
                  </button>
                  {choiceImages?.[i] && (
                    <AnswerImageZoomButton
                      src={choiceImages[i]}
                      label={choiceName(i) ?? choice}
                      className="absolute right-5 top-4"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </AnswerImageReloadArea>
      )}

      {question.type === 'FIB' &&
        (hasChoiceBlanks(question) ? (
          <FibChoiceBlanksInput
            key={question.id}
            question={question}
            value={draft}
            onChange={onDraft}
            disabled={submitting}
            light
          />
        ) : multiBlank ? (
          <FibMultiBlankInput
            count={question.blankCount ?? 0}
            value={draft}
            onChange={onDraft}
            onEnter={() => ready && onSubmit(answer)}
            disabled={submitting}
            light
            inputClassName="bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-brand-blue-light"
          />
        ) : (
          <input
            {...tourAttr('student.quiz.game-answer')}
            type="text"
            value={draft}
            autoFocus
            onChange={(e) => onDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready) onSubmit(answer);
            }}
            disabled={submitting}
            placeholder={t('quizGame.typeAnswer', 'Type your answer')}
            className="w-full rounded-2xl border-2 border-slate-300 bg-white px-5 py-4 text-lg text-slate-900 placeholder-slate-400 focus:border-brand-blue-light focus:outline-hidden"
          />
        ))}

      {question.type === 'Matching' && (
        <MatchingResponseInput
          question={question}
          savedAnswer={null}
          onChange={onDraft}
          disabled={submitting}
          light
          sideBank={false}
        />
      )}
      {question.type === 'Categorize' && (
        <CategorizeResponseInput
          question={question}
          savedAnswer={null}
          onChange={onDraft}
          disabled={submitting}
          light
          sideBank={false}
        />
      )}
      {question.type === 'Ordering' && (
        <OrderingResponseInput
          question={question}
          savedAnswer={null}
          onChange={onDraft}
          disabled={submitting}
          light
          sideBank={false}
        />
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-brand-red-light bg-red-50 px-3 py-2 text-sm font-semibold text-brand-red-primary"
        >
          {error}
        </p>
      )}

      {question.type !== 'MC' && (
        <Button
          {...tourAttr('student.quiz.game-submit')}
          type="button"
          onClick={() => onSubmit(answer || draft)}
          disabled={!ready || submitting}
          textCase="sentence"
          size="lg"
          shape="xl"
          fullWidth
        >
          {submitting ? <Spinner size="md" /> : t('quizGame.submit', 'Submit')}
        </Button>
      )}
      {question.type === 'MC' && submitting && (
        <Spinner
          size="ml"
          tone="brand"
          label={t('quizGame.checking', 'Checking')}
          className="mx-auto"
        />
      )}
    </div>
  );
};

const GameFeedback: React.FC<{
  result: GameAnswerResult;
  correctAnswer: string | null;
  pictures: ReturnType<typeof publicImageOnlyPictures>;
  streakOn: boolean;
  onNext: () => void;
}> = ({ result, correctAnswer, pictures, streakOn, onNext }) => {
  const { t } = useTranslation();
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => nextRef.current?.focus(), []);
  const partial = !result.isCorrect && result.points > 0;
  return (
    <div
      data-testid="game-feedback"
      className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <span
        className={`flex h-20 w-20 items-center justify-center rounded-full ${
          result.isCorrect
            ? 'bg-emerald-100 text-emerald-700'
            : partial
              ? 'bg-amber-100 text-amber-700'
              : 'bg-red-100 text-brand-red-primary'
        }`}
      >
        {result.isCorrect ? (
          <Check className="h-10 w-10" aria-hidden />
        ) : (
          <XIcon className="h-10 w-10" aria-hidden />
        )}
      </span>
      <h2 className="text-3xl font-black text-slate-900">
        {result.isCorrect
          ? t('quizGame.right', 'Correct')
          : partial
            ? t('quizGame.partial', 'Partly right')
            : t('quizGame.wrong', 'Not quite')}
      </h2>
      <p className="text-2xl font-black tabular-nums text-brand-blue-primary">
        +{gameDisplayPoints(result.points)}
      </p>
      {(result.speedBonus > 0 || (streakOn && result.streak >= 2)) && (
        <div className="flex flex-wrap justify-center gap-4 text-base font-bold">
          {result.speedBonus > 0 && (
            <span className="inline-flex items-center gap-1 text-sky-800">
              <Zap className="h-4 w-4" aria-hidden />
              {t('quizGame.speed', {
                pct: result.speedBonus,
                defaultValue: 'Speed +{{pct}}%',
              })}
            </span>
          )}
          {streakOn && result.streak >= 2 && (
            <span className="inline-flex items-center gap-1 text-amber-800">
              <Flame className="h-4 w-4" aria-hidden />
              {t('quizGame.streak', {
                count: result.streak,
                defaultValue: '{{count}} in a row',
              })}
            </span>
          )}
        </div>
      )}
      {correctAnswer && (
        <p className="max-w-md text-slate-700">
          <SectionLabel as="span" size="xs" tracking="wide" space="none">
            {t('quizGame.answerWas', 'Answer')}
          </SectionLabel>
          <span className="font-bold">
            <AnswerPictureText
              text={correctAnswer}
              pictures={pictures}
              size="4rem"
            />
          </span>
        </p>
      )}
      <Button
        {...tourAttr('student.quiz.game-next')}
        ref={nextRef}
        type="button"
        onClick={onNext}
        textCase="sentence"
        size="lg"
        shape="xl"
        fullWidth
        className="mt-2 max-w-xs"
      >
        {t('quizGame.next', 'Next')}
        <ArrowRight className="h-5 w-5" aria-hidden />
      </Button>
    </div>
  );
};

const SectionDivider: React.FC<{
  title: string;
  directions?: string;
  questions: QuizPublicQuestion[];
  chooseCount?: number;
  onContinue: (picked?: string[]) => void;
}> = ({ title, directions, questions, chooseCount, onContinue }) => {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<string[]>([]);
  const needsPick = chooseCount !== undefined;
  const ready = !needsPick || picked.length === chooseCount;
  return (
    <div
      data-testid="game-section-divider"
      className="flex flex-1 flex-col gap-4 px-4 pt-6"
    >
      <h2 className="text-2xl font-black text-slate-900">{title}</h2>
      {directions && (
        <p className="whitespace-pre-line text-slate-700">{directions}</p>
      )}
      {needsPick && (
        <>
          <p className="text-sm font-bold text-slate-600">
            {t('quizGame.pickN', {
              count: chooseCount,
              picked: picked.length,
              defaultValue: 'Pick {{count}} ({{picked}} picked)',
            })}
          </p>
          <div className="flex flex-col gap-2">
            {questions.map((q) => {
              const on = picked.includes(q.id);
              const full = !on && picked.length >= (chooseCount ?? 0);
              return (
                <button
                  {...tourFieldAttr(
                    'student.quiz.game-pick-question',
                    'quiz-student',
                    q.id
                  )}
                  key={q.id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={full}
                  onClick={() =>
                    setPicked((prev) =>
                      on ? prev.filter((id) => id !== q.id) : [...prev, q.id]
                    )
                  }
                  className={`flex items-start gap-3 rounded-xl border-2 px-3 py-3 text-left text-sm font-semibold transition-colors disabled:opacity-40 ${
                    on
                      ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-dark'
                      : 'border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${
                      on
                        ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                        : 'border-slate-300'
                    }`}
                  >
                    {on && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <span className="line-clamp-3">
                    <MathText text={promptLabel(q)} format />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <Button
        {...tourAttr('student.quiz.game-continue')}
        type="button"
        disabled={!ready}
        onClick={() => onContinue(needsPick ? picked : undefined)}
        textCase="sentence"
        size="lg"
        shape="xl"
        fullWidth
      >
        {t('quizGame.start', 'Start')}
        <ArrowRight className="h-5 w-5" aria-hidden />
      </Button>
    </div>
  );
};
