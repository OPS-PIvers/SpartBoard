import type { CSSProperties } from 'react';

const size = (px: number, cq: number): CSSProperties => ({
  fontSize: `calc(min(${px}px, ${cq}cqmin) * var(--widget-text-scale, 1))`,
});

export const HOME_TEXT = {
  title: size(24, 6),
  heading: size(17, 4.8),
  name: size(16, 4.6),
  body: size(14, 4),
  small: size(13, 3.7),
  stack: { gap: 'min(10px, 2.2cqmin)' },
  card: {
    gap: 'min(12px, 2.6cqmin)',
    padding: 'min(12px, 2.8cqmin) min(16px, 3.4cqmin)',
  },
  button: {
    ...size(14, 4),
    minHeight: 'min(44px, 11cqmin)',
    padding: '0 min(16px, 3.4cqmin)',
  },
  rowButton: {
    ...size(14, 4),
    minHeight: 'min(44px, 11cqmin)',
    minWidth: 'calc(min(104px, 28cqmin) * var(--widget-text-scale, 1))',
    padding: '0 min(4px, 1cqmin)',
  },
} satisfies Record<string, CSSProperties>;
