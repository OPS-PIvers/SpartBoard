import {
  sectionScoringResponses,
  sectionScoringSession,
} from './sectionScoringMocks';
import { AttemptsLeftNote } from '@/components/student/AttemptsLeftNote';
import React, { useMemo } from 'react';
import {
  ActiveQuiz,
  PublishedScoreReview,
  QuizSubmittedWaitScreen,
  ResultsScreen,
} from '@/components/quiz/QuizStudentApp';
import {
  MyQuizAttemptsLoaderContext,
  type MyQuizAttemptsLoader,
} from '@/hooks/useQuizResponseAttempts';
import type { QuizResponse, QuizSession, Rubric } from '@/types';
import { RESULTS_PROTECTION_DEFAULTS } from '@/types';
import { stripRubricExamples } from '@/utils/rubricGuide';
import { QuizStopScreen } from '@/components/quiz/QuizStopScreen';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import {
  makeCalculatorQuizSession,
  makeOptionImagesQuizSession,
  makePictureOnlyQuizSession,
  makeCategorizeQuizSession,
  makePictureStimulusQuizSession,
  makeStopQuizSession,
  makeStimulusQuizSession,
  makePassageToolsQuizSession,
  makeStructuredPassageQuizSession,
  makeTimedQuizSession,
  makeTimedStudentResponse,
  makeVocabQuizSession,
  makeWhiteboardQuizSession,
  makeSpokenQuizFixture,
} from './sessionViewsMocks';
import { type StudentQuizStateKey } from './devViewStates';
import { partsResults, partsSession } from './partsFixture';
import { PreviousAnswersDevView } from './PreviousAnswersDevView';

let devStrikes = 0;
const countDevStrike = () => Promise.resolve(++devStrikes);

const noop = (): Promise<void> => Promise.resolve();

const SUPPORTS_OVERRIDE = {
  supports: [
    {
      kind: 'text' as const,
      title: 'Word bank',
      text: 'numerator\ndenominator\nequivalent\nsimplify',
    },
    {
      kind: 'link' as const,
      title: 'Fraction strips',
      url: 'https://example.org/fraction-strips',
    },
  ],
};

const chooseNSession = (): QuizSession => {
  const base = makeTimedQuizSession('active');
  const mc = (
    id: string,
    text: string
  ): QuizSession['publicQuestions'][number] => ({
    id,
    type: 'MC',
    text,
    timeLimit: 0,
    choices: ['North', 'South', 'East', 'West'],
  });
  return {
    ...base,
    totalQuestions: 6,
    publicQuestions: [
      mc('cn-0', 'Which way does the Mississippi River flow?'),
      {
        id: 'cn-1',
        type: 'MA',
        text: 'Which of these are prime numbers?',
        timeLimit: 0,
        choices: ['2', '9', '11', '15', '17'],
      },
      mc('cn-2', 'Which direction does the sun rise?'),
      mc('cn-3', 'Which direction does a compass needle point?'),
      mc('cn-4', 'Which way is Canada from Minnesota?'),
      mc('cn-5', 'Which coast is the Atlantic Ocean on?'),
    ],
    sections: [
      {
        id: 'sec-choose',
        title: 'Geography and numbers',
        directions: 'Read every question first.',
        chooseCount: 3,
        questionIds: ['cn-1', 'cn-2', 'cn-3', 'cn-4', 'cn-5'],
      },
    ],
  };
};

function modifiedSession() {
  const base = makeTimedQuizSession('active');
  const [first, ...rest] = base.publicQuestions;
  return {
    ...base,
    publicQuestions: [
      {
        ...first,
        modifiedText:
          'Add the two fractions: 1/2 + 1/4. Hint: 1/2 is the same as 2/4.',
      },
      ...rest,
    ],
  };
}

const T = 1_700_000_000_000;
const ATTEMPT_QUESTIONS = [
  { id: 'a1', text: 'What is 3/4 + 1/8?', choices: ['7/8', '4/12', '1'] },
  {
    id: 'a2',
    text: 'Which fraction is largest?',
    choices: ['2/3', '3/5', '5/9'],
  },
  { id: 'a3', text: 'Simplify 6/9.', choices: ['2/3', '3/6', '1/3'] },
  { id: 'a4', text: 'What is 1/2 of 3/5?', choices: ['3/10', '4/7', '3/5'] },
  {
    id: 'a5',
    text: 'Write 0.75 as a fraction.',
    choices: ['3/4', '7/5', '1/75'],
  },
];
const RIGHT: Record<string, string> = {
  a1: '7/8',
  a2: '2/3',
  a3: '2/3',
  a4: '3/10',
  a5: '3/4',
};
const answersFrom = (picks: Record<string, string>) =>
  Object.entries(picks).map(([questionId, answer]) => ({
    questionId,
    answer,
    isCorrect: RIGHT[questionId] === answer,
  }));

const FINAL_PARAM = new URLSearchParams(window.location.search).get('final');
const LEFT_PARAM = new URLSearchParams(window.location.search).get('left');
const attemptsNoteFixture = (dark = false): React.ReactNode =>
  LEFT_PARAM ? (
    <AttemptsLeftNote
      left={LEFT_PARAM === 'unlimited' ? 'unlimited' : Number(LEFT_PARAM)}
      dark={dark}
      onTryAgain={() => undefined}
    />
  ) : undefined;
const attemptsLoader: MyQuizAttemptsLoader = () =>
  Promise.resolve({
    attempts: [
      {
        n: 1,
        submittedAt: T,
        score: 40,
        points: { earned: 2, possible: 5 },
        answers: answersFrom({
          a1: '4/12',
          a2: '2/3',
          a3: '3/6',
          a4: '3/10',
          a5: '7/5',
        }),
      },
      {
        n: 2,
        submittedAt: T + 86_400_000,
        score: 60,
        points: { earned: 3, possible: 5 },
        answers: answersFrom({
          a1: '7/8',
          a2: '3/5',
          a3: '2/3',
          a4: '4/7',
          a5: '3/4',
        }),
      },
    ],
    ...(['highest', 'average', 'override'].includes(FINAL_PARAM ?? '')
      ? {
          finalScore: {
            policy: FINAL_PARAM as 'highest' | 'average' | 'override',
            score: FINAL_PARAM === 'highest' ? 80 : 60,
          },
        }
      : {}),
  });

function attemptsFixture(live: boolean) {
  const session = {
    id: 'session-attempts',
    quizTitle: 'Fractions check',
    sessionMode: live ? 'teacher' : 'student',
    scoreVisibility: 'score-responses-and-answers',
    revealedAnswers: RIGHT,
    publicQuestions: ATTEMPT_QUESTIONS.map((q) => ({ ...q, type: 'MC' })),
  } as unknown as QuizSession;
  const response = {
    _responseKey: 'student-1',
    studentUid: 'student-1',
    status: 'completed',
    completedAttempts: 3,
    submittedAt: T + 2 * 86_400_000,
    score: 80,
    scorePoints: { earned: 4, possible: 5, attempt: 3 },
    answers: answersFrom({
      a1: '7/8',
      a2: '2/3',
      a3: '2/3',
      a4: '3/10',
      a5: '1/75',
    }).map((a) => ({ ...a, answeredAt: T })),
  } as unknown as QuizResponse & { _responseKey: string };
  return { session, response };
}

function pointsFixture() {
  const ma = {
    id: 'a6',
    type: 'MA',
    text: 'Select every fraction equal to 1/2.',
    choices: ['2/4', '4/6', '3/6', '5/9', '4/8', '1/3'],
  };
  const session = {
    id: 'session-points',
    quizTitle: 'Fractions check',
    sessionMode: 'student',
    recapAllOptions: true,
    answerPoints: true,
    showScoreOnSubmit: true,
    showRightWrongOnSubmit: true,
    protection: {
      watermarkEnabled: true,
      tabWarningEnabled: true,
      tabWarningThreshold: 3,
    },
    publicQuestions: [
      ma,
      ...ATTEMPT_QUESTIONS.slice(0, 4).map((q) => ({ ...q, type: 'MC' })),
    ],
  } as unknown as QuizSession;
  const graded = (questionId: string, answer: string, earned: number) => ({
    questionId,
    answer,
    answeredAt: T,
    isCorrect: earned === 1,
    earnedPoints: earned,
    possiblePoints: 1,
  });
  const response = {
    _responseKey: 'student-1',
    studentUid: 'student-1',
    status: 'completed',
    completedAttempts: 1,
    submittedAt: T,
    score: 57,
    scorePoints: { earned: 4, possible: 7, attempt: 1 },
    answers: [
      {
        questionId: 'a6',
        answer: '2/4|4/6|3/6',
        answeredAt: T,
        isCorrect: false,
        earnedPoints: 1,
        possiblePoints: 3,
        rightPicks: ['2/4', '3/6'],
      },
      graded('a1', '7/8', 1),
      graded('a2', '3/5', 0),
      graded('a3', '2/3', 1),
      graded('a4', '3/10', 1),
    ],
  } as unknown as QuizResponse & { _responseKey: string };
  return { session, response };
}

const RECAP_QUESTIONS = [
  {
    id: 'r1',
    type: 'MC',
    text: 'Which layer of Earth is the thinnest?',
    choices: ['Mantle', 'Crust', 'Outer core', 'Inner core'],
  },
  {
    id: 'r2',
    type: 'MC',
    text: 'What causes most earthquakes?',
    choices: [
      'Movement of tectonic plates',
      'Changes in the weather',
      'The pull of the Moon',
      'Volcanic ash',
    ],
  },
  {
    id: 'r3',
    type: 'MA',
    text: 'Select all of the igneous rocks.',
    choices: ['Granite', 'Sandstone', 'Basalt', 'Marble', 'Obsidian'],
  },
];
const RECAP_KEY: Record<string, string> = {
  r1: 'Crust',
  r2: 'Movement of tectonic plates',
  r3: 'Granite|Basalt|Obsidian',
};
function recapFixture() {
  const session = {
    id: 'session-recap',
    quizTitle: 'Earth science check',
    recapAllOptions: true,
    sessionMode: 'student',
    publicQuestions: RECAP_QUESTIONS,
  } as unknown as QuizSession;
  const response = {
    _responseKey: 'student-1',
    studentUid: 'student-1',
    status: 'completed',
    submittedAt: T,
    score: 33,
    answers: [
      { questionId: 'r1', answer: 'Mantle', isCorrect: false },
      {
        questionId: 'r2',
        answer: 'Movement of tectonic plates',
        isCorrect: true,
      },
      { questionId: 'r3', answer: 'Granite|Marble', isCorrect: false },
    ].map((a) => ({ ...a, answeredAt: T })),
  } as unknown as QuizResponse & { _responseKey: string };
  return { session, response };
}

const RUBRIC: Rubric = {
  id: 'rubric-cer',
  title: 'Claim, evidence, reasoning',
  description: 'Use this rubric for every science explanation this unit.',
  createdAt: T,
  updatedAt: T,
  criteria: [
    ['claim', 'Claim', 'States an answer to the question.'],
    ['evidence', 'Evidence', 'Uses data from the investigation.'],
    ['reasoning', 'Reasoning', 'Connects the evidence to the claim.'],
  ].map(([id, name, description]) => ({
    id,
    name,
    description,
    levels: [
      ['Beginning', 1, 'Missing or unclear.'],
      ['Developing', 2, 'Partly there. Some details are off.'],
      ['Proficient', 3, 'Clear and accurate.'],
      ['Advanced', 4, 'Clear, accurate and goes beyond the data.'],
    ].map(([label, points, text]) => ({
      id: `${id}-${points}`,
      label: label as string,
      points: points as number,
      description: `${text as string}`,
    })),
  })),
};
const GUIDE: Rubric = {
  id: 'guide-plates',
  title: 'Plate boundary scoring guide',
  createdAt: T,
  updatedAt: T,
  criteria: [
    {
      id: 'g1',
      name: 'Names the boundary',
      description: 'Names a convergent boundary.',
      guide: { examples: ['The plates push together.'] },
      levels: [0, 1].map((n) => ({
        id: `g1-${n}`,
        label: n === 1 ? 'Earned' : 'Not earned',
        points: n,
      })),
    },
    {
      id: 'g2',
      name: 'Explains the mountains',
      description: 'Explains that the crust folds and rises.',
      guide: { examples: ['The crust crumples upward.'] },
      levels: [0, 1, 2].map((n) => ({
        id: `g2-${n}`,
        label: `${n} of 2`,
        points: n,
      })),
    },
  ],
};
const hiddenCopy = (r: Rubric): Rubric => ({
  ...r,
  description: undefined,
  criteria: r.criteria.map((c) => ({
    id: c.id,
    name: c.name,
    levels: c.levels.map(({ id, label, points }) => ({ id, label, points })),
    ...(c.guide ? { guide: {} } : {}),
  })),
});
function rubricRecapFixture(guide: boolean) {
  const rubric = guide ? GUIDE : RUBRIC;
  const session = {
    id: 'session-rubric',
    quizTitle: 'Plate tectonics',
    sessionMode: 'student',
    publicQuestions: [
      {
        id: 'w1',
        type: 'free-response',
        text: guide
          ? 'What kind of plate boundary forms tall mountains? Explain.'
          : 'Why do the mountains in our data keep getting taller?',
        points: guide ? 3 : 12,
        rubricSnapshot: hiddenCopy(rubric),
        rubricHidden: true,
      },
    ],
  } as unknown as QuizSession;
  const response = {
    _responseKey: 'student-1',
    studentUid: 'student-1',
    status: 'completed',
    submittedAt: T,
    score: guide ? 67 : 75,
    answers: [
      {
        questionId: 'w1',
        answer: guide
          ? 'Two plates push together and the land goes up.'
          : 'The plates keep pushing together, so the rock folds up a little more each year. Our data shows about 5 mm a year.',
        answeredAt: T,
      },
    ],
    grading: {
      w1: guide
        ? {
            pointsAwarded: 2,
            rubricScores: [
              { criterionId: 'g1', levelId: 'g1-1', points: 1 },
              { criterionId: 'g2', levelId: 'g2-1', points: 1 },
            ],
          }
        : {
            pointsAwarded: 9,
            overallComment:
              'Strong claim. Add a number from the data next time.',
            rubricScores: [
              { criterionId: 'claim', levelId: 'claim-4', points: 4 },
              { criterionId: 'evidence', levelId: 'evidence-2', points: 2 },
              { criterionId: 'reasoning', levelId: 'reasoning-3', points: 3 },
            ],
          },
    },
  } as unknown as QuizResponse & { _responseKey: string };
  return { session, response, rubric };
}

export const StudentQuizDevView: React.FC<{ state: StudentQuizStateKey }> = ({
  state,
}) => {
  const fixture = useMemo(
    () =>
      state === 'sq-categorize'
        ? makeCategorizeQuizSession()
        : state === 'sq-parts'
          ? partsSession()
          : state === 'sq-vocab'
            ? makeVocabQuizSession()
            : state === 'sq-vocab-drag'
              ? makeVocabQuizSession('drag')
              : state === 'sq-picture-only-mc'
                ? makePictureOnlyQuizSession('MC')
                : state === 'sq-picture-only-matching'
                  ? makePictureOnlyQuizSession('Matching')
                  : state === 'sq-picture-only-ordering'
                    ? makePictureOnlyQuizSession('Ordering')
                    : state === 'sq-ordering-list'
                      ? {
                          ...makeOptionImagesQuizSession('Ordering'),
                          orderingList: true,
                        }
                      : state === 'sq-images-ordering'
                        ? makeOptionImagesQuizSession('Ordering')
                        : state === 'sq-images-matching'
                          ? makeOptionImagesQuizSession('Matching')
                          : state === 'sq-images-mc'
                            ? makeOptionImagesQuizSession('MC')
                            : state === 'sq-stimuli' ||
                                state === 'sq-supports-stimuli'
                              ? makeStimulusQuizSession()
                              : state === 'sq-picture' ||
                                  state === 'sq-pictures'
                                ? makePictureStimulusQuizSession(
                                    state === 'sq-pictures'
                                  )
                                : state === 'sq-calculator' ||
                                    state === 'sq-calculator-switch'
                                  ? makeCalculatorQuizSession(
                                      state === 'sq-calculator-switch'
                                    )
                                  : state === 'sq-whiteboard'
                                    ? makeWhiteboardQuizSession()
                                    : state === 'sq-stop-part'
                                      ? makeStopQuizSession('active')
                                      : state === 'sq-passage'
                                        ? makeStructuredPassageQuizSession()
                                        : state === 'sq-passage-tools'
                                          ? makePassageToolsQuizSession()
                                          : state === 'sq-section-scoring' ||
                                              state === 'sq-not-scored'
                                            ? sectionScoringSession('active')
                                            : state === 'sq-choose-n'
                                              ? chooseNSession()
                                              : state === 'sq-cross-out'
                                                ? {
                                                    ...makeTimedQuizSession(
                                                      'active'
                                                    ),
                                                    allowCrossOut: true,
                                                  }
                                                : state === 'sq-fullscreen'
                                                  ? {
                                                      ...makeTimedQuizSession(
                                                        'active'
                                                      ),
                                                      tabAwayLimitSeconds: 30,
                                                      tabAwayAutoSubmit: true,
                                                    }
                                                  : state === 'sq-modified'
                                                    ? modifiedSession()
                                                    : state ===
                                                        'sq-review-blank'
                                                      ? {
                                                          ...makeTimedQuizSession(
                                                            'active'
                                                          ),
                                                          reviewStep: true,
                                                        }
                                                      : makeTimedQuizSession(
                                                          'active'
                                                        ),
    [state]
  );
  const session = useMemo(
    () =>
      window.location.pathname === '/playground-widget'
        ? { ...fixture, tabWarningsEnabled: false }
        : fixture,
    [fixture]
  );
  if (state === 'sq-previous-answers') return <PreviousAnswersDevView />;
  if (state === 'sq-recap-responses' || state === 'sq-recap-answers') {
    const { session: s, response: r } = recapFixture();
    const answers = state === 'sq-recap-answers';
    return (
      <PublishedScoreReview
        key={state}
        session={s}
        myResponse={r}
        visibility={
          answers ? 'score-responses-and-answers' : 'score-and-responses'
        }
        revealedAnswers={answers ? RECAP_KEY : undefined}
        pin=""
      />
    );
  }
  if (state === 'sq-recap-fullscreen' || state === 'sq-recap-school-profile') {
    const { session: s, response: r } = recapFixture();
    const profile = state === 'sq-recap-school-profile';
    return (
      <PublishedScoreReview
        key={state}
        session={
          profile
            ? { ...s, requireSchoolProfile: true, tabWarningsEnabled: true }
            : s
        }
        myResponse={r}
        visibility="score-and-responses"
        protection={{
          ...RESULTS_PROTECTION_DEFAULTS,
          fullscreenRequired: !profile,
        }}
        pin=""
      />
    );
  }
  if (state === 'sq-recap-rubric' || state === 'sq-recap-guide') {
    const guide = state === 'sq-recap-guide';
    const { session: s, response: r, rubric } = rubricRecapFixture(guide);
    return (
      <PublishedScoreReview
        key={state}
        session={s}
        myResponse={r}
        visibility={
          guide ? 'score-responses-and-answers' : 'score-and-responses'
        }
        revealedRubrics={{ w1: { rubric: stripRubricExamples(rubric) } }}
        revealedRubricExamples={
          guide
            ? {
                w1: {
                  g1: ['The plates push together.'],
                  g2: ['The crust crumples upward.'],
                },
              }
            : undefined
        }
        pin=""
      />
    );
  }
  if (state === 'sq-attempts' || state === 'sq-attempts-live') {
    const { session: s, response: r } = attemptsFixture(
      state === 'sq-attempts-live'
    );
    return (
      <MyQuizAttemptsLoaderContext.Provider value={attemptsLoader}>
        <PublishedScoreReview
          key={state}
          session={s}
          myResponse={r}
          visibility="score-responses-and-answers"
          revealedAnswers={RIGHT}
          pin=""
          attemptsNote={attemptsNoteFixture()}
        />
      </MyQuizAttemptsLoaderContext.Provider>
    );
  }
  if (state === 'sq-submitted' || state === 'sq-submitted-live') {
    const { session: s, response: r } = attemptsFixture(
      state === 'sq-submitted-live'
    );
    return (
      <QuizSubmittedWaitScreen
        session={{ ...s, scoreVisibility: undefined }}
        myResponse={r}
        pin={state === 'sq-submitted-live' ? '1004' : ''}
        answeredCount={5}
        totalQuestions={5}
        attemptsNote={attemptsNoteFixture(state === 'sq-submitted-live')}
      />
    );
  }
  if (state === 'sq-right-wrong-on-submit-protected') {
    const { session: s, response: r } = pointsFixture();
    return (
      <ResultsScreen
        session={s}
        myResponse={r}
        answeredCount={5}
        totalQuestions={5}
        pin=""
      />
    );
  }
  if (state === 'sq-right-wrong-on-submit') {
    const { session: s, response: r } = attemptsFixture(false);
    return (
      <ResultsScreen
        session={{
          ...s,
          scoreVisibility: undefined,
          revealedAnswers: undefined,
          showScoreOnSubmit: true,
          showRightWrongOnSubmit: true,
        }}
        myResponse={r}
        answeredCount={5}
        totalQuestions={5}
        pin=""
      />
    );
  }
  if (state === 'sq-parts-results') {
    const { session: s, response: r } = partsResults();
    return (
      <div className="h-full overflow-y-auto">
        <PublishedScoreReview
          session={s}
          myResponse={r}
          visibility="score-responses-and-answers"
          revealedAnswers={s.revealedAnswers}
          pin=""
        />
      </div>
    );
  }
  if (state === 'sq-results') {
    const { session: s, response: r } = attemptsFixture(false);
    return (
      <ResultsScreen
        session={{ ...s, scoreVisibility: undefined }}
        myResponse={r}
        answeredCount={5}
        totalQuestions={5}
        pin=""
      />
    );
  }
  if (state === 'sq-section-results') {
    const [first] = sectionScoringResponses();
    return (
      <PublishedScoreReview
        key={state}
        session={{
          ...sectionScoringSession('ended'),
          scoreVisibility: 'score-responses-and-answers',
        }}
        myResponse={{
          ...first,
          score: 90,
          scorePoints: { earned: 9, possible: 10, attempt: 1 },
          answers: first.answers.map((a) =>
            a.questionId === 'ss-main' || a.questionId === 'ss-word'
              ? { ...a, isCorrect: true, earnedPoints: 1, possiblePoints: 1 }
              : a
          ),
        }}
        visibility="score-responses-and-answers"
        revealedAnswers={{
          'ss-main': 'To light the lamp',
          'ss-word': 'Not moving',
        }}
        pin=""
      />
    );
  }
  if (state === 'sq-stop-wait' || state === 'sq-stop-open') {
    return (
      <QuizStopScreen
        nextPart={2}
        ready={state === 'sq-stop-open'}
        onStart={noop}
        pin="1004"
      />
    );
  }
  if (state === 'sq-recording-saving' || state === 'sq-recording-failed') {
    const spoken = makeSpokenQuizFixture(
      state === 'sq-recording-saving' ? 'pending' : 'failed'
    );
    return (
      <div className="h-full overflow-y-auto">
        <ActiveQuiz
          key={state}
          session={spoken.session}
          currentQuestion={spoken.session.publicQuestions[0]}
          alreadyAnswered={false}
          myResponse={spoken.response}
          onAnswer={noop}
          onCommitRecording={noop}
          onRetryRecordingUpload={noop}
          canRetryRecordingUpload={() => false}
          recordingUploadState={() =>
            state === 'sq-recording-saving' ? 'uploading' : 'failed'
          }
          onMarkUnresponded={noop}
          noticeAckedAt={1_700_000_000_000}
          onAcknowledgeNotice={() => undefined}
          onComplete={noop}
          reportTabSwitch={countDevStrike}
          onSetHandRaised={noop}
          handRaised={false}
          warningCount={0}
          onRecordStimulusPlay={noop}
          onReportStimulusError={noop}
        />
      </div>
    );
  }
  const timedResponse = makeTimedStudentResponse(
    state === 'sq-last-minute' ? 48_000 : 12 * 60_000 + 34_000
  );
  const response =
    state === 'sq-reopened'
      ? { ...timedResponse, unlocked: true, unlockKind: 'reopen' as const }
      : state === 'sq-unlocked'
        ? { ...timedResponse, unlocked: true }
        : state === 'sq-not-scored'
          ? {
              ...timedResponse,
              answers: sectionScoringResponses()[0].answers.slice(0, 2),
            }
          : state === 'sq-review-blank'
            ? {
                ...timedResponse,
                answers: [{ questionId: 'q2', answer: '1/2', answeredAt: 0 }],
              }
            : timedResponse;
  return (
    <div className="h-full overflow-y-auto">
      {state === 'sq-fullscreen' && (
        <PageProtectionGuards
          protections={{
            blockClipboard: true,
            blockPrint: true,
            fullscreen: true,
          }}
        />
      )}
      {state === 'sq-school-profile' && (
        <PageProtectionGuards
          protections={{
            blockClipboard: false,
            blockPrint: false,
            fullscreen: false,
            schoolProfile: true,
          }}
        />
      )}
      <ActiveQuiz
        key={state}
        session={session}
        currentQuestion={session.publicQuestions[0]}
        alreadyAnswered={false}
        myResponse={response}
        onAnswer={noop}
        onCommitRecording={noop}
        onRetryRecordingUpload={noop}
        canRetryRecordingUpload={() => false}
        onMarkUnresponded={noop}
        noticeAckedAt={state === 'sq-whiteboard' ? 1_700_000_000_000 : null}
        onAcknowledgeNotice={() => undefined}
        onComplete={noop}
        onSubmitPart={state === 'sq-stop-part' ? noop : undefined}
        reportTabSwitch={countDevStrike}
        onSetHandRaised={noop}
        handRaised={false}
        warningCount={0}
        onRecordStimulusPlay={noop}
        onReportStimulusError={noop}
        fullscreenRequired={state === 'sq-fullscreen'}
        override={
          state === 'sq-supports' || state === 'sq-supports-stimuli'
            ? SUPPORTS_OVERRIDE
            : state === 'sq-modified'
              ? { modifiedQuestions: true }
              : undefined
        }
      />
    </div>
  );
};
