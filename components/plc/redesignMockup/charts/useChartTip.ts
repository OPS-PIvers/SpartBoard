import type React from 'react';
import { useState } from 'react';

export interface TipRow {
  value: string;
  label: string;
  swatch?: string;
}

export interface TipContent {
  heading: string;
  rows: TipRow[];
}

export interface TipState {
  x: number;
  y: number;
  content: TipContent;
}

export function useChartTip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const bind = (content: TipContent) => ({
    tabIndex: 0,
    role: 'img',
    onPointerMove: (e: React.PointerEvent<Element>) => {
      const host = e.currentTarget.closest('[data-chart]');
      const box = host?.getBoundingClientRect();
      if (!box) return;
      setTip({ x: e.clientX - box.left, y: e.clientY - box.top, content });
    },
    onFocus: (e: React.FocusEvent<Element>) => {
      const host = e.currentTarget.closest('[data-chart]');
      const box = host?.getBoundingClientRect();
      const mark = e.currentTarget.getBoundingClientRect();
      if (!box) return;
      setTip({
        x: mark.left - box.left + mark.width / 2,
        y: mark.top - box.top,
        content,
      });
    },
    onPointerLeave: () => setTip(null),
    onBlur: () => setTip(null),
    className:
      'cursor-default focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary',
  });
  return { tip, setTip, bind };
}
