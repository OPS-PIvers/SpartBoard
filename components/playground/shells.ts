// D14: the regions each Shell gives a blank Frame, in Frame pixels. Drawn as outlines and used as snap targets.
import type { SketchFrame } from '@/types/sketch';
import type { Rect } from './sketchOps';

export interface ShellZone {
  label: string;
  rect: Rect;
}

const PAD = 8;
const BAR = 40;

export const SHELL_LABELS = {
  blank: 'Blank',
  standard: 'Standard',
  library: 'Library',
  assignment: 'Assignment views',
  fill: 'Fill',
} as const;

export const ASSIGNMENT_VIEW_LABELS = {
  monitor: 'Monitor',
  live: 'Live view',
  results: 'Results',
  grader: 'Grader',
} as const;

export function shellZones(f: SketchFrame): ShellZone[] {
  const { w, h } = f;
  if (f.content.kind !== 'shell') return [];
  const inner = { x: PAD, y: PAD, w: w - PAD * 2, h: h - PAD * 2 };
  switch (f.content.shell) {
    case 'blank':
    case 'fill':
      return [];
    case 'standard': {
      const bar = Math.min(BAR, Math.max(16, h * 0.15));
      return [
        {
          label: 'Header',
          rect: { x: inner.x, y: inner.y, w: inner.w, h: bar },
        },
        {
          label: 'Content',
          rect: {
            x: inner.x,
            y: inner.y + bar + PAD,
            w: inner.w,
            h: inner.h - bar * 2 - PAD * 2,
          },
        },
        {
          label: 'Footer',
          rect: { x: inner.x, y: h - PAD - bar, w: inner.w, h: bar },
        },
      ];
    }
    case 'library': {
      const side = Math.min(220, w * 0.25);
      const bar = 48;
      return [
        { label: 'Toolbar', rect: { x: 0, y: 0, w, h: bar } },
        { label: 'Folders', rect: { x: 0, y: bar, w: side, h: h - bar } },
        { label: 'Items', rect: { x: side, y: bar, w: w - side, h: h - bar } },
      ];
    }
    case 'assignment': {
      const view = f.content.assignmentView ?? 'monitor';
      const bar = 56;
      const body = { x: 0, y: bar, w, h: h - bar };
      if (view === 'grader') {
        const side = Math.min(240, w * 0.22);
        const rubric = Math.min(300, w * 0.26);
        return [
          { label: 'Header', rect: { x: 0, y: 0, w, h: bar } },
          { label: 'Students', rect: { x: 0, y: bar, w: side, h: body.h } },
          {
            label: 'Responses',
            rect: { x: side, y: bar, w: w - side - rubric, h: body.h },
          },
          {
            label: 'Rubric',
            rect: { x: w - rubric, y: bar, w: rubric, h: body.h },
          },
        ];
      }
      if (view === 'live') {
        return [
          { label: 'Header', rect: { x: 0, y: 0, w, h: bar } },
          {
            label: 'Question',
            rect: {
              x: PAD,
              y: bar + PAD,
              w: w - PAD * 2,
              h: body.h * 0.6 - PAD,
            },
          },
          {
            label: 'Answers',
            rect: {
              x: PAD,
              y: bar + body.h * 0.6 + PAD,
              w: w - PAD * 2,
              h: body.h * 0.4 - PAD * 2,
            },
          },
        ];
      }
      const strip = 64;
      return [
        { label: 'Header', rect: { x: 0, y: 0, w, h: bar } },
        {
          label: view === 'results' ? 'Summary' : 'Status',
          rect: { x: PAD, y: bar + PAD, w: w - PAD * 2, h: strip },
        },
        {
          label: view === 'results' ? 'Results' : 'Students',
          rect: {
            x: PAD,
            y: bar + strip + PAD * 2,
            w: w - PAD * 2,
            h: h - bar - strip - PAD * 3,
          },
        },
      ];
    }
  }
}
