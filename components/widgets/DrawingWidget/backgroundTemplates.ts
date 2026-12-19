import type { CSSProperties } from 'react';
import type { DrawingBackground } from '@/types';

const GRID_SPACING_PX = 24;
const LINES_SPACING_PX = 32;
const DOT_RADIUS_PX = 1;
const TEMPLATE_LINE_COLOR = 'rgba(148, 163, 184, 0.25)';
const TEMPLATE_DOT_COLOR = 'rgba(148, 163, 184, 0.45)';

export const getBackgroundStyle = (
  template: DrawingBackground,
  _w?: number,
  _h?: number
): CSSProperties => {
  switch (template) {
    case 'blank':
      return {};
    case 'grid': {
      const line = TEMPLATE_LINE_COLOR;
      const stop = `${line} 0 1px, transparent 1px 100%`;
      return {
        backgroundImage: `linear-gradient(to right, ${stop}), linear-gradient(to bottom, ${stop})`,
        backgroundSize: `${GRID_SPACING_PX}px ${GRID_SPACING_PX}px`,
      };
    }
    case 'lines': {
      const line = TEMPLATE_LINE_COLOR;
      return {
        backgroundImage: `linear-gradient(to bottom, ${line} 0 1px, transparent 1px 100%)`,
        backgroundSize: `100% ${LINES_SPACING_PX}px`,
      };
    }
    case 'dots': {
      return {
        backgroundImage: `radial-gradient(${TEMPLATE_DOT_COLOR} ${DOT_RADIUS_PX}px, transparent ${DOT_RADIUS_PX + 0.5}px)`,
        backgroundSize: `${GRID_SPACING_PX}px ${GRID_SPACING_PX}px`,
      };
    }
  }
};

export const paintBackground = (
  ctx: CanvasRenderingContext2D,
  template: DrawingBackground,
  w: number,
  h: number
): void => {
  if (template === 'blank') return;

  ctx.save();
  if (template === 'grid') {
    ctx.fillStyle = TEMPLATE_LINE_COLOR;
    for (let x = 0; x <= w; x += GRID_SPACING_PX) {
      ctx.fillRect(x, 0, 1, h);
    }
    for (let y = 0; y <= h; y += GRID_SPACING_PX) {
      ctx.fillRect(0, y, w, 1);
    }
  } else if (template === 'lines') {
    ctx.fillStyle = TEMPLATE_LINE_COLOR;
    for (let y = 0; y <= h; y += LINES_SPACING_PX) {
      ctx.fillRect(0, y, w, 1);
    }
  } else if (template === 'dots') {
    ctx.fillStyle = TEMPLATE_DOT_COLOR;
    for (let y = 0; y <= h; y += GRID_SPACING_PX) {
      for (let x = 0; x <= w; x += GRID_SPACING_PX) {
        ctx.beginPath();
        ctx.arc(x, y, DOT_RADIUS_PX, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
};
