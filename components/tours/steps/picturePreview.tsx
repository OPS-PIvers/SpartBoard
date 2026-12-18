import React from 'react';
import { noop, TIP_H, useMeasured, type Size } from './previewMeasure';
import { TourSpotlight } from '@/components/tours/TourSpotlight';
import { TourTip } from '@/components/tours/TourTip';
import { renderStepText } from '@/components/widgets/GuidedLearning/utils/richText';
import { tetherFor } from '@/components/widgets/GuidedLearning/utils/calloutPlacement';
import {
  placePreviewTip,
  type FracRect,
} from '@/components/tours/web/pictureTarget';

export const Scaled: React.FC<{
  css: Size;
  k: number;
  className?: string;
  style?: React.CSSProperties;
  testId?: string;
  children: React.ReactNode;
}> = ({ css, k, className = '', style, testId, children }) => (
  <div
    className={`absolute ${className}`}
    style={{ width: css.w * k, height: css.h * k, ...style }}
  >
    <div
      data-testid={testId}
      className="absolute left-0 top-0 origin-top-left"
      style={{ width: css.w, height: css.h, transform: `scale(${k})` }}
    >
      {children}
    </div>
  </div>
);

export interface PreviewStep {
  title: string;
  text: string;
  observe: boolean;
}

export const PreviewTip: React.FC<{
  step: PreviewStep;
  index: number;
  total: number;
  boxRef: React.Ref<HTMLDivElement>;
  place: { left: number; top?: number; bottom?: number; width: number };
  tether: ReturnType<typeof tetherFor> | null;
  plain: boolean;
  onNext?: () => void;
  renderText?: (text: string) => React.ReactNode;
}> = ({
  step,
  index,
  total,
  boxRef,
  place,
  tether,
  plain,
  onNext = noop,
  renderText,
}) => (
  <TourTip
    boxRef={boxRef}
    headingRef={null}
    left={place.left}
    top={place.top}
    bottom={place.bottom}
    width={place.width}
    tether={tether}
    plain={plain}
    animate={false}
    title={step.title.trim()}
    looking={false}
    status={null}
    next={
      step.observe || plain ? { onNext, last: index + 1 === total } : undefined
    }
  >
    {step.text.trim() && (
      <p className="whitespace-pre-line text-sm text-slate-700 wrap-break-word">
        {(renderText ?? renderStepText)(step.text.trim())}
      </p>
    )}
  </TourTip>
);

export const RingAndTip: React.FC<{
  step: PreviewStep;
  index: number;
  total: number;
  size: Size;
  frac: FracRect;
  withTip?: boolean;
  guide?: boolean;
}> = ({ step, index, total, size, frac, withTip = true, guide = false }) => {
  const [tipRef, tipSize] = useMeasured<HTMLDivElement>();
  const rect = {
    x: frac.x * size.w,
    y: frac.y * size.h,
    width: frac.w * size.w,
    height: frac.h * size.h,
  };
  const tipH = tipSize.h || TIP_H;
  const place = placePreviewTip(rect, size, tipH);
  const tether = tetherFor(
    {
      x: place.left,
      y: place.top ?? size.h - (place.bottom ?? 0) - tipH,
      w: place.width,
      h: tipH,
    },
    { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
  );
  return (
    <div
      inert
      data-testid={guide ? 'web-stage-guide' : 'web-stage-preview'}
      className="pointer-events-none absolute inset-0"
    >
      {guide ? (
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full overflow-visible"
          width={size.w}
          height={size.h}
        >
          <rect
            data-testid="web-stage-guide-ring"
            x={rect.x - 6}
            y={rect.y - 6}
            width={rect.width + 12}
            height={rect.height + 12}
            rx={10}
            className="fill-none stroke-slate-900/40"
            strokeWidth={5}
          />
          <rect
            x={rect.x - 6}
            y={rect.y - 6}
            width={rect.width + 12}
            height={rect.height + 12}
            rx={10}
            className="fill-none stroke-white"
            strokeWidth={3}
          />
        </svg>
      ) : (
        <TourSpotlight rect={rect} clickThrough glide={false} />
      )}
      {withTip && (
        <div className={guide ? 'opacity-40' : undefined}>
          <PreviewTip
            step={step}
            index={index}
            total={total}
            boxRef={tipRef}
            place={place}
            tether={tether}
            plain={false}
          />
        </div>
      )}
    </div>
  );
};
