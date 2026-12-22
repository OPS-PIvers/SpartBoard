import { withoutNotScoredReveals } from '@/utils/quizSectionScoring';
import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { questionPartLabels } from '@/utils/quizPartGroups';
import { promptLabel } from '@/utils/quizPromptText';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { MathText } from '@/components/common/MathText';
import { ArrowRight, Play } from 'lucide-react';
import { QuizSession, QuizQuestion } from '@/types';
import { resolveStimuli } from '@/utils/quizStimuli';
import { CollapsibleStimuli } from '@/components/quiz/QuizStimulusView';
import { formatRevealedAnswer } from '@/utils/quizFibAlternates';
import { tourAttr } from '@/config/tourAnchors';
import { sectionStartingAt } from '@/utils/reviewLaunch';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface CurrentQuestionCardProps {
  session: QuizSession;
  currentQ: QuizQuestion | undefined;
  answered: number;
  total: number;
  doneCount: number;
  onAdvance: () => Promise<void>;
  widgetId?: string;
  periodControls?: React.ReactNode;
}

export const CurrentQuestionCard: React.FC<CurrentQuestionCardProps> = ({
  session,
  currentQ,
  answered,
  total,
  doneCount,
  onAdvance,
  widgetId,
  periodControls,
}) => {
  const [advancing, setAdvancing] = useState(false);
  const handleAdvance = async () => {
    if (advancing) return;
    setAdvancing(true);
    try {
      await onAdvance();
    } finally {
      setAdvancing(false);
    }
  };

  const isSelfPaced = session.sessionMode === 'student';
  const { revealedAnswers } = withoutNotScoredReveals(session);
  const isLast = session.currentQuestionIndex >= session.totalQuestions - 1;
  const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
  const partLabel =
    currentQ &&
    questionPartLabels(session.publicQuestions ?? []).get(currentQ.id);
  const section =
    session.widgetKind === 'review' && currentQ
      ? sectionStartingAt(session, currentQ.id)
      : undefined;

  if (session.status === 'ended') {
    return (
      <div
        className="bg-brand-blue-lighter rounded-xl"
        style={{ padding: 'min(16px, 3.5cqmin)' }}
      >
        <p
          className="font-sans font-bold text-brand-blue-dark"
          style={{
            fontSize: 'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Session ended
        </p>
        <p
          className="text-brand-gray-dark"
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            marginTop: 'min(4px, 1cqmin)',
          }}
        >
          {doneCount} of {total} finished.
        </p>
      </div>
    );
  }

  if (session.status === 'waiting') {
    return (
      <div
        className="bg-brand-blue-lighter rounded-xl flex flex-col"
        style={{ padding: 'min(16px, 3.5cqmin)', gap: 'min(10px, 2.5cqmin)' }}
      >
        {periodControls}
        <p
          className="font-sans font-bold text-brand-blue-dark"
          style={{
            fontSize: 'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Ready to start
        </p>
        <p
          className="text-brand-gray-dark"
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {total} {total === 1 ? 'student has' : 'students have'} joined.
        </p>
        <Button
          onClick={handleAdvance}
          disabled={advancing}
          {...tourAttr('quiz.start', widgetId, 'quiz')}
          type="button"
          textCase="sentence"
          size="sm"
          className="self-start"
          style={{
            gap: 'min(6px, 1.5cqmin)',
            padding: 'min(8px, 2cqmin) min(16px, 3.5cqmin)',
            fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {advancing ? (
            <Spinner
              size="ml"
              style={{
                width: 'min(16px, 5cqmin)',
                height: 'min(16px, 5cqmin)',
              }}
            />
          ) : (
            <Play
              style={{
                width: 'min(16px, 5cqmin)',
                height: 'min(16px, 5cqmin)',
              }}
            />
          )}
          Start quiz session
        </Button>
      </div>
    );
  }

  if (isSelfPaced || !currentQ) {
    if (!periodControls) return null;
    return (
      <div
        className="border-b border-brand-gray-lightest"
        style={{ paddingBottom: 'min(10px, 2.5cqmin)' }}
      >
        {periodControls}
      </div>
    );
  }

  return (
    <div
      className="bg-brand-blue-lighter rounded-xl flex flex-col"
      style={{ padding: 'min(16px, 3.5cqmin)', gap: 'min(10px, 2.5cqmin)' }}
    >
      {periodControls}
      <div
        className="flex items-baseline justify-between"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        <SectionLabel
          as="span"
          size="inherit"
          weight="semibold"
          tracking="wider"
          tone="brand"
          block={false}
          className="font-sans"
          style={{
            fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Question {session.currentQuestionIndex + 1} of{' '}
          {session.totalQuestions}
          {partLabel && ` · ${partLabel}`}
        </SectionLabel>
        <span
          className="text-brand-gray-primary tabular-nums"
          style={{
            fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {answered} of {total} answered
        </span>
      </div>
      {section && (
        <div data-testid="monitor-section-divider">
          <p
            className="font-sans font-bold text-brand-blue-primary"
            style={{
              fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {section.title}
          </p>
          {section.directions && (
            <p
              className="text-brand-gray-primary whitespace-pre-line"
              style={{
                fontSize:
                  'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {section.directions}
            </p>
          )}
        </div>
      )}
      <PassageExcerpt
        passageRef={currentQ.passageRef}
        stimuli={resolveStimuli(currentQ.stimulusIds, session.stimuli)}
        cqScaled
      />
      <p
        className="font-sans font-semibold text-brand-blue-dark"
        style={{
          fontSize: 'calc(min(17px, 6cqmin) * var(--widget-text-scale, 1))',
          lineHeight: 1.3,
        }}
      >
        {promptLabel(currentQ)}
      </p>
      {currentQ.promptAudio && (
        <QuestionAudioButton
          key={currentQ.id}
          audio={currentQ.promptAudio}
          size="scaled"
        />
      )}
      {/* Collapsed by default; expandable so the teacher can project the
          stimulus alongside the question. */}
      {(currentQ.stimulusIds?.length ?? 0) > 0 && (
        <CollapsibleStimuli
          stimuli={resolveStimuli(currentQ.stimulusIds, session.stimuli)}
          light
          cqScaled
        />
      )}
      {revealedAnswers?.[currentQ.id] && (
        <p
          className="text-brand-gray-dark"
          style={{
            fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Revealed to class:{' '}
          <span className="font-semibold">
            <MathText
              text={
                currentQ.type === 'MA'
                  ? revealedAnswers[currentQ.id].split('|').join(', ')
                  : formatRevealedAnswer(revealedAnswers[currentQ.id])
              }
            />
          </span>
        </p>
      )}
      <div className="flex items-center" style={{ gap: 'min(12px, 3cqmin)' }}>
        <div
          className="flex-1 bg-white rounded-full overflow-hidden"
          style={{ height: 'min(6px, 1.5cqmin)' }}
        >
          <div
            className="h-full bg-brand-blue-primary rounded-full transition-[width]"
            style={{ width: `${pct}%` }}
          />
        </div>
        {/* Resume, not Next, ends a pause, so the assignment row unpauses with it. */}
        {session.sessionMode !== 'auto' && session.status !== 'paused' && (
          <Button
            onClick={handleAdvance}
            disabled={advancing}
            {...tourAttr('quiz.next-question', widgetId, 'quiz')}
            type="button"
            textCase="sentence"
            size="sm"
            style={{
              gap: 'min(6px, 1.5cqmin)',
              padding: 'min(7px, 1.8cqmin) min(14px, 3cqmin)',
              fontSize:
                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {advancing ? (
              <Spinner
                size="ml"
                style={{
                  width: 'min(15px, 4.5cqmin)',
                  height: 'min(15px, 4.5cqmin)',
                }}
              />
            ) : null}
            {isLast ? 'Finish' : 'Next'}
            {!advancing && !isLast && (
              <ArrowRight
                style={{
                  width: 'min(15px, 4.5cqmin)',
                  height: 'min(15px, 4.5cqmin)',
                }}
              />
            )}
          </Button>
        )}
      </div>
    </div>
  );
};
