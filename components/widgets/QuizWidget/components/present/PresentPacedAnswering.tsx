import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import React, { useEffect, useState } from 'react';
import { promptLabel } from '@/utils/quizPromptText';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { PromptText } from '@/components/common/PromptText';
import { QuizQuestion, QuizSession } from '@/types';
import { StimulusRenderer } from '@/components/quiz/QuizStimulusView';
import { resolveStimuli } from '@/utils/quizStimuli';
import { sectionStartingAt } from '@/utils/reviewLaunch';
import { usePresentTheme } from './presentTheme';

interface PacedCountdownProps {
  limit: number;
  autoAt: number | null;
  className: string;
}

const PacedCountdown: React.FC<PacedCountdownProps> = ({
  limit,
  autoAt,
  className,
}) => {
  const [shownAt] = useState(() => Date.now());
  const [now, setNow] = useState(shownAt);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const remaining = autoAt
    ? Math.max(0, Math.ceil((autoAt - now) / 1000))
    : Math.max(0, limit - Math.floor((now - shownAt) / 1000));

  return (
    <p
      className={className}
      style={{ fontSize: 'clamp(2rem, 6vw, 5rem)' }}
      aria-label="Time remaining"
    >
      {remaining}s
    </p>
  );
};

interface PresentPacedAnsweringProps {
  session: QuizSession;
  question: QuizQuestion;
  answered: number;
  total: number;
}

export const PresentPacedAnswering: React.FC<PresentPacedAnsweringProps> = ({
  session,
  question,
  answered,
  total,
}) => {
  const limit = question.timeLimit ?? 0;
  const autoAt = session.autoProgressAt ?? null;

  const t = usePresentTheme();
  const stimuli = resolveStimuli(question.stimulusIds, session.stimuli);
  const section =
    session.widgetKind === 'review'
      ? sectionStartingAt(session, question.id)
      : undefined;

  return (
    <>
      {section && (
        <div
          data-testid="present-section-divider"
          className={`max-w-[80vw] border-b ${t.rule}`}
          style={{ paddingBottom: '2vh' }}
        >
          <p
            className={`font-sans font-bold ${t.strong}`}
            style={{ fontSize: 'clamp(1.2rem, 3vw, 2.8rem)' }}
          >
            {section.title}
          </p>
          {section.directions && (
            <p
              className={`font-sans whitespace-pre-line ${t.muted}`}
              style={{ fontSize: 'clamp(0.9rem, 1.8vw, 1.6rem)' }}
            >
              {section.directions}
            </p>
          )}
        </div>
      )}
      <PassageExcerpt
        passageRef={question.passageRef}
        stimuli={stimuli}
        className="max-w-[70vw] max-h-[30vh] overflow-y-auto"
      />
      <p
        className={`font-sans font-semibold max-w-[80vw] leading-snug ${t.strong}`}
        style={{ fontSize: 'clamp(1.6rem, 5vw, 4.5rem)', textWrap: 'balance' }}
      >
        <PromptText text={promptLabel(question)} />
      </p>
      {question.promptAudio && (
        <QuestionAudioButton
          key={question.id}
          audio={question.promptAudio}
          light={t.strong !== 'text-white'}
        />
      )}
      {stimuli.length > 0 && (
        <div
          className="w-full max-w-[70vw] flex flex-col"
          style={{ gap: '1.5vh', maxHeight: '40vh', overflow: 'hidden' }}
        >
          {stimuli.map((s) => (
            <StimulusRenderer
              key={s.id}
              stimulus={s}
              enforcePlayLimit={false}
            />
          ))}
        </div>
      )}
      <div className="flex items-baseline" style={{ gap: '4vw' }}>
        {(limit > 0 || autoAt != null) && (
          <PacedCountdown
            key={question.id}
            limit={limit}
            autoAt={autoAt}
            className={`font-sans font-bold tabular-nums ${t.strong}`}
          />
        )}
        <p
          className={`font-sans tabular-nums ${t.muted}`}
          style={{ fontSize: 'clamp(1rem, 2.4vw, 2.2rem)' }}
        >
          {answered} of {total} answered
        </p>
      </div>
    </>
  );
};
