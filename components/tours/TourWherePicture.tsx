import React from 'react';
import type { TourMarkupShape } from '@/types';
import { TourPictureMarkup } from './TourPictureMarkup';
import { TargetRing } from './steps/StepPicture';

export interface TourWherePictureProps {
  src: string;
  alt: string;
  w?: number;
  h?: number;
  target?: { x: number; y: number; w: number; h: number };
  markup?: readonly TourMarkupShape[];
  testId?: string;
}

export const TourWherePicture: React.FC<TourWherePictureProps> = ({
  src,
  alt,
  w,
  h,
  target,
  markup,
  testId = 'tour-where-image',
}) => {
  const sized = !!w && !!h && w > 0 && h > 0;
  const ratio = sized ? w / h : 16 / 9;
  return (
    <div
      className="relative mx-auto overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
      style={{
        aspectRatio: `${ratio}`,
        width: `min(100%, calc(16rem * ${ratio}))`,
      }}
    >
      <img
        src={src}
        alt={alt}
        decoding="async"
        data-testid={testId}
        className="absolute inset-0 h-full w-full object-contain"
      />
      {sized && target && <TargetRing target={target} />}
      {sized && markup && markup.length > 0 && (
        <TourPictureMarkup shapes={markup} width={w} height={h} />
      )}
    </div>
  );
};
