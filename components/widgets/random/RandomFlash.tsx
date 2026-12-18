import React, { useLayoutEffect, useRef, useState } from 'react';
import { useGlobalStyle } from '@/context/dashboardCanvasStore';
import { findFittingFontSize } from './randomFlashFit';

export const RANDOM_FLASH_PLACEHOLDER = 'Ready?';

interface RandomFlashProps {
  displayResult: string | string[] | string[][] | null;
  isSpinning: boolean;
  fontSize?: number | string;
}

const TEXT_CLASS = 'leading-tight uppercase';
const TEXT_STYLE = {
  display: 'inline-block',
  maxWidth: '100%',
  textAlign: 'center',
  wordBreak: 'normal',
  overflowWrap: 'normal',
} as const;
const MEASURER_STYLE = {
  position: 'absolute',
  left: '0',
  top: '0',
  visibility: 'hidden',
  pointerEvents: 'none',
} as const;

export const RandomFlash: React.FC<RandomFlashProps> = ({
  displayResult,
  isSpinning,
  fontSize,
}) => {
  const globalStyle = useGlobalStyle();
  const boxRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ label: string; px: number } | null>(null);

  const fontStyle = typeof fontSize === 'number' ? `${fontSize}px` : fontSize;

  const label =
    typeof displayResult === 'string' && displayResult.length > 0
      ? displayResult
      : RANDOM_FLASH_PLACEHOLDER;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (isSpinning || !box) return;
    const measure = () => {
      const cs = getComputedStyle(box);
      const w =
        box.clientWidth -
        parseFloat(cs.paddingLeft || '0') -
        parseFloat(cs.paddingRight || '0');
      const h =
        box.clientHeight -
        parseFloat(cs.paddingTop || '0') -
        parseFloat(cs.paddingBottom || '0');
      const measurer = document.createElement('span');
      measurer.className = TEXT_CLASS;
      Object.assign(measurer.style, TEXT_STYLE, MEASURER_STYLE);
      measurer.textContent = label;
      box.appendChild(measurer);
      const px = findFittingFontSize(measurer, w, h);
      measurer.remove();
      setFit((prev) =>
        px === null
          ? null
          : prev?.label === label && prev.px === px
            ? prev
            : { label, px }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [label, isSpinning, globalStyle.fontFamily]);

  const words = label.trim().split(/[ \t\n\r\f\v]+/);
  const lines = isSpinning ? 1 : words.length;
  const fitted =
    lines > 1
      ? `max(min(${fontStyle}, ${Math.floor(75 / lines)}cqh), min(${Math.max(4, Math.round(75 / label.length))}cqw, 60cqh))`
      : fontStyle;
  const measured = !isSpinning && fit?.label === label ? fit.px : null;

  return (
    <div
      ref={boxRef}
      className={`relative text-center font-black transition-all duration-300 w-full flex items-center justify-center font-${globalStyle.fontFamily} ${
        isSpinning
          ? 'scale-90 opacity-30 grayscale'
          : 'scale-100 text-brand-blue-primary drop-shadow-xl'
      }`}
      style={{
        containerType: lines > 1 ? 'size' : undefined,
        height: '100%',
        padding: 'min(12px, 2.5cqmin)',
      }}
    >
      <span
        className={`${TEXT_CLASS} transition-[font-size] duration-300`}
        style={{
          ...TEXT_STYLE,
          fontSize:
            measured !== null ? `${measured}px` : `min(300px, ${fitted})`,
        }}
      >
        {label}
      </span>
    </div>
  );
};
