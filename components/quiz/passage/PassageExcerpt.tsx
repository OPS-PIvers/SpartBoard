import React from 'react';
import { useTranslation } from 'react-i18next';
import type { QuizPassageRef, QuizStimulus } from '@/types';
import { questionExcerpt } from '@/utils/quizPassage';
import { PassageBlocks } from './PassageBlocks';

export const PassageExcerpt: React.FC<{
  passageRef: QuizPassageRef | undefined;
  stimuli: readonly QuizStimulus[] | undefined;
  light?: boolean;
  cqScaled?: boolean;
  className?: string;
}> = ({
  passageRef,
  stimuli,
  light = true,
  cqScaled = false,
  className = '',
}) => {
  const { t } = useTranslation();
  const excerpt = questionExcerpt(passageRef, stimuli);
  if (!excerpt) return null;
  const { passage, rows, from, to } = excerpt;
  const label =
    from === to
      ? t('quizPassage.paragraph', { n: from, defaultValue: 'Paragraph {{n}}' })
      : t('quizPassage.paragraphs', {
          from,
          to,
          defaultValue: 'Paragraphs {{from}} to {{to}}',
        });
  return (
    <figure
      data-testid="passage-excerpt"
      className={`w-full rounded-xl border text-left leading-relaxed ${
        cqScaled ? '' : 'p-4 text-base'
      } ${
        light
          ? 'border-slate-200 bg-white text-slate-800'
          : 'border-slate-700 bg-slate-800/60 text-slate-100'
      } ${className}`}
      style={
        cqScaled
          ? {
              padding: 'min(12px, 3cqmin)',
              fontSize:
                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }
          : undefined
      }
    >
      <figcaption className="mb-[0.5em] text-[0.8em] font-bold opacity-70">
        {label}
      </figcaption>
      <div className="flex flex-col gap-[0.75em]">
        <PassageBlocks passage={passage} rows={rows} />
      </div>
    </figure>
  );
};
