import type {
  PaperMarkupColor,
  PaperMarkupItem,
  PaperMarkupKind,
  PaperMarkupStamp,
} from '@/types';
import {
  PAPER_MARKUP_STYLE,
  PAPER_STAMP_GLYPHS,
} from '@/utils/paperMarkupRender';

export { PAPER_MARKUP_STYLE, PAPER_STAMP_GLYPHS };

export const MARKUP_COLORS: readonly PaperMarkupColor[] = [
  'red',
  'blue',
  'green',
  'pink',
  'yellow',
];

export const STAMP_ORDER: readonly PaperMarkupStamp[] = [
  'check',
  'x',
  'question',
  'star',
];

export const MIN_SHAPE_MM = 2;
export const MIN_DISC_PX = 18;
export const MIN_HIT_PX = 24;

export const defaultMarkupColor = (kind: PaperMarkupKind): PaperMarkupColor =>
  PAPER_MARKUP_STYLE.defaultColor[kind];

export const markupColorOf = (item: PaperMarkupItem): PaperMarkupColor =>
  item.color ?? defaultMarkupColor(item.kind);

export const inkOf = (color: PaperMarkupColor): string =>
  PAPER_MARKUP_STYLE.palette[color].ink;

export const washOf = (color: PaperMarkupColor): string =>
  PAPER_MARKUP_STYLE.palette[color].wash;

export const pointItemRadiusMm = (kind: 'stamp' | 'pin'): number =>
  kind === 'pin'
    ? PAPER_MARKUP_STYLE.pin.diameterMm / 2
    : PAPER_MARKUP_STYLE.stamp.sizeMm / 2;
