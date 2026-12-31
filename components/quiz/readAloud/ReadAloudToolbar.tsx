import { Button } from '@/components/common/Button';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Square, Volume2 } from 'lucide-react';
import type { QuizReadAloudController } from './useQuizReadAloud';
import { tourAttr } from '@/config/tourAnchors';
import { ReadAloudVolume } from './ReadAloudVolume';
import { ToggleRow } from '@/components/common/ToggleRow';
import { Spinner } from '@/components/common/Spinner';

export const ReadAloudControls: React.FC<{
  controller: QuizReadAloudController;
  reads?: 'question' | 'prompt';
}> = ({ controller, reads = 'question' }) => {
  const { t } = useTranslation();
  const promptOnly = reads === 'prompt';
  const wholeStatus = controller.statusOf({ kind: 'whole' });
  const active = promptOnly
    ? controller.loadingPart !== null || controller.playingPart !== null
    : controller.readingQuestion || wholeStatus !== 'idle';
  const whole: typeof wholeStatus = !active
    ? 'idle'
    : controller.loadingPart
      ? 'loading'
      : 'playing';
  const rateLabel = `${controller.rate}×`;
  const message =
    controller.error === 'unavailable'
      ? t('quizReadAloud.unavailable', "Read-aloud isn't available right now.")
      : controller.error === 'load'
        ? t('quizReadAloud.loadError', "Couldn't load audio. Tap to try again.")
        : null;

  return (
    <>
      <button
        {...tourAttr('student.quiz.read-aloud')}
        type="button"
        onClick={
          active
            ? controller.stop
            : promptOnly
              ? () => controller.play({ kind: 'question' })
              : controller.readQuestion
        }
        aria-pressed={whole === 'playing'}
        aria-busy={whole === 'loading'}
        className={`inline-flex min-h-11 items-center gap-2 rounded-2xl border-2 text-sm font-bold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/60 ${
          promptOnly ? 'px-3 sm:px-4' : 'px-4'
        } ${
          active
            ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary'
            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
        }`}
      >
        {whole === 'loading' ? (
          <Spinner size="md" className="motion-reduce:animate-none" />
        ) : whole === 'playing' ? (
          <Square className="h-4 w-4 fill-current" aria-hidden />
        ) : (
          <Volume2 className="h-5 w-5" aria-hidden />
        )}
        {active
          ? t('quizReadAloud.stop', 'Stop')
          : promptOnly
            ? t('quizReadAloud.readWritingPrompt', 'Read prompt')
            : t('quizReadAloud.readQuestion', 'Read question')}
      </button>
      <Button
        {...tourAttr('student.quiz.read-aloud-speed')}
        type="button"
        onClick={controller.cycleRate}
        aria-label={t('quizReadAloud.speed', {
          defaultValue: 'Speed {{rate}}',
          rate: rateLabel,
        })}
        variant="outline"
        textCase="sentence"
        shape="pill"
        className={`min-h-11 min-w-11 ${promptOnly ? 'max-sm:px-2' : ''}`}
      >
        {rateLabel}
      </Button>
      <ReadAloudVolume shrinks={promptOnly} />
      {!promptOnly && (
        <ToggleRow
          layout="inline"
          size="md"
          showLabels={false}
          label={t('quizReadAloud.autoRead', 'Auto-read')}
          labelClassName="text-sm font-medium text-slate-600"
          className="ml-auto min-h-11"
          checked={controller.auto}
          onChange={controller.setAuto}
          anchor={tourAttr('student.quiz.read-aloud-auto')}
        />
      )}
      <p aria-live="polite" className="sr-only">
        {t('quizReadAloud.speed', {
          defaultValue: 'Speed {{rate}}',
          rate: rateLabel,
        })}
      </p>
      {message && (
        <p
          role="status"
          className="w-full px-4 pb-2 text-xs font-medium text-brand-red-primary"
        >
          {message}
        </p>
      )}
    </>
  );
};
