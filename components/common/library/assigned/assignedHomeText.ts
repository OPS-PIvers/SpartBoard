import type { CSSProperties } from 'react';
import type { LineTone } from './assignedHomeModel';

const size = (px: number, cq: number): CSSProperties => ({
  fontSize: `calc(min(${px}px, ${cq}cqmin) * var(--widget-text-scale, 1))`,
});

export const HOME_TEXT = {
  title: size(24, 6),
  name: size(16, 4.6),
  body: size(14, 4),
  small: size(13, 3.7),
  stack: { gap: 'min(10px, 2.2cqmin)' },
  listRow: {
    gap: 'min(12px, 2.6cqmin)',
    padding: 'min(13px, 3cqmin) min(4px, 1cqmin)',
  },
  classRow: {
    gap: 'min(8px, 1.8cqmin) min(12px, 2.6cqmin)',
    padding: 'min(10px, 2.2cqmin) min(4px, 1cqmin)',
    minHeight: 'min(64px, 15cqmin)',
  },
  box: {
    gap: 'min(8px, 1.8cqmin) min(12px, 2.6cqmin)',
    padding: 'min(10px, 2.2cqmin) min(14px, 3cqmin)',
    minHeight: 'min(64px, 15cqmin)',
  },
  rowButton: {
    ...size(14, 4),
    minHeight: 'min(44px, 11cqmin)',
    minWidth: 'calc(min(104px, 28cqmin) * var(--widget-text-scale, 1))',
    padding: '0 min(4px, 1cqmin)',
  },
} satisfies Record<string, CSSProperties>;

export const TONE: Record<LineTone, string> = {
  open: 'text-emerald-700',
  attention: 'text-amber-700',
  plain: 'text-slate-600',
};
