import React, { useState } from 'react';
import { MathText } from '@/components/common/MathText';
import type { QuizPassage } from '@/types';
import { driveImageUrl } from '@/utils/quizStimuli';
import { isNumberedPassage, type PassageRow } from '@/utils/quizPassage';
import { storedImageSize, type ImageSize } from '@/utils/imageSize';

const NUMBER_MARGIN =
  'before:absolute before:left-0 before:w-[1.9em] before:pr-[0.2em] before:text-right before:text-[0.8em] before:font-bold before:tabular-nums before:opacity-60 before:content-[attr(data-paragraph)]';

const PassageImage: React.FC<{
  src: string | undefined;
  alt: string;
  size: ImageSize | undefined;
}> = ({ src, alt, size }) => {
  const [settledSrc, setSettledSrc] = useState<string>();
  const loading = settledSrc !== src;
  return (
    <img
      src={src}
      alt={alt}
      width={loading ? size?.width : undefined}
      height={loading ? size?.height : undefined}
      draggable={false}
      onLoad={() => setSettledSrc(src)}
      onError={() => setSettledSrc(src)}
      className={`max-w-full h-auto rounded-lg ${loading && !size ? 'min-h-40' : ''}`}
    />
  );
};

export const PassageBlocks: React.FC<{
  passage: QuizPassage;
  rows: PassageRow[];
}> = ({ passage, rows }) => {
  const numbered = isNumberedPassage(passage);
  const indent = numbered ? 'pl-[2.25em]' : '';
  return (
    <>
      {rows.map(({ block, number }) => {
        if (block.kind === 'image')
          return (
            <div key={block.id} className={indent}>
              <PassageImage
                src={
                  block.driveFileId
                    ? driveImageUrl(block.driveFileId)
                    : block.url
                }
                alt={block.alt ?? ''}
                size={storedImageSize(block)}
              />
            </div>
          );
        if (block.kind === 'heading')
          return (
            <div key={block.id} className={indent}>
              <h3 className="pt-[0.25em] font-bold text-[1.1em] whitespace-pre-wrap wrap-break-word">
                <MathText text={block.text} format />
              </h3>
            </div>
          );
        const shown = numbered && number !== null;
        return (
          <p
            key={block.id}
            data-paragraph={shown ? number : undefined}
            className={`relative whitespace-pre-wrap wrap-break-word ${indent} ${shown ? NUMBER_MARGIN : ''}`}
          >
            <MathText text={block.text} format />
          </p>
        );
      })}
    </>
  );
};
