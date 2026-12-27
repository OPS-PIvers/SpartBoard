import React from 'react';
import { MathText } from '@/components/common/MathText';
import type { QuizPassage } from '@/types';
import { isNumberedPassage, passageRows } from '@/utils/quizPassage';
import { PassageBlocks } from './PassageBlocks';

export const PassageBody: React.FC<{ passage: QuizPassage }> = ({
  passage,
}) => {
  const indent = isNumberedPassage(passage) ? 'pl-[2.25em]' : '';
  const title = passage.title?.trim();
  const byline = passage.byline?.trim();
  return (
    <div className="flex flex-col gap-[0.75em]">
      {[title, byline].some(Boolean) && (
        <div className={indent}>
          {title && (
            <h2 className="font-bold text-[1.25em] leading-snug wrap-break-word">
              <MathText text={title} format />
            </h2>
          )}
          {byline && (
            <p className="text-[0.875em] opacity-70 wrap-break-word">
              <MathText text={byline} format />
            </p>
          )}
        </div>
      )}
      <PassageBlocks passage={passage} rows={passageRows(passage)} />
    </div>
  );
};
