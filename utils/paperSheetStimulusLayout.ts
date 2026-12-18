import type { PaperSheetStimulus, PaperSheetTemplate } from '@/types';
import { STIMULUS_RECT_MM, type RectMm } from './paperSheetLayout';

export const MAX_STIMULI_PER_PAGE = 4;

export const STIMULUS_GAP_MM = 4;

export const CAPTION_SIZE_PT = 9;
export const CAPTION_MAX_LENGTH = 120;
export const CAPTION_MAX_LINES = 2;
const CAPTION_LINE_HEIGHT_MM = 4.2;
const CAPTION_GAP_MM = 1.2;
const CAPTION_CHARS_PER_LINE = 58;

const FALLBACK_IMAGE_ASPECT = 3 / 4;

const NUMBER_LINE_HEIGHT_MM = 26;

export interface PlacedStimulus {
  stimulus: PaperSheetStimulus;
  rect: RectMm;
  captionRect?: RectMm;
  caption?: string;
  captionLines?: number;
}

export interface StimulusPageLayout {
  items: PlacedStimulus[];
  scale: number;
  dropped: PaperSheetStimulus[];
}

const captionText = (stimulus: PaperSheetStimulus): string =>
  (stimulus.caption ?? '').trim().slice(0, CAPTION_MAX_LENGTH);

export function captionLineCount(caption: string): number {
  if (!caption) return 0;
  return Math.min(
    CAPTION_MAX_LINES,
    Math.max(1, Math.ceil(caption.length / CAPTION_CHARS_PER_LINE))
  );
}

export function templateHeightMm(
  template: PaperSheetTemplate,
  widthMm: number
): number {
  switch (template.kind) {
    case 'coordinate-grid':
      return widthMm;
    case 'number-line':
      return NUMBER_LINE_HEIGHT_MM;
    default:
      return template.heightMm;
  }
}

export function naturalHeightMm(
  stimulus: PaperSheetStimulus,
  widthMm: number
): number {
  if (stimulus.source === 'template' && stimulus.template) {
    return templateHeightMm(stimulus.template, widthMm);
  }
  const { widthPx, heightPx } = stimulus;
  if (!widthPx || !heightPx || widthPx <= 0 || heightPx <= 0) {
    return widthMm * FALLBACK_IMAGE_ASPECT;
  }
  return (widthMm * heightPx) / widthPx;
}

export function stimuliOnPage(
  stimuli: readonly PaperSheetStimulus[],
  page: number
): { shown: PaperSheetStimulus[]; dropped: PaperSheetStimulus[] } {
  const forPage = stimuli.filter(
    (s) => s.page === undefined || s.page === page
  );
  return {
    shown: forPage.slice(0, MAX_STIMULI_PER_PAGE),
    dropped: forPage.slice(MAX_STIMULI_PER_PAGE),
  };
}

export function stimuliOffTheEnd(
  stimuli: readonly PaperSheetStimulus[],
  pageCount: number
): PaperSheetStimulus[] {
  return stimuli.filter((s) => s.page !== undefined && s.page > pageCount);
}

export function layoutSheetStimuli(
  stimuli: readonly PaperSheetStimulus[],
  page: number,
  band: RectMm = STIMULUS_RECT_MM
): StimulusPageLayout {
  const { shown, dropped } = stimuliOnPage(stimuli, page);
  if (shown.length === 0) return { items: [], scale: 1, dropped };

  const captions = shown.map((s) => captionText(s));
  const captionLines = captions.map((c) => captionLineCount(c));
  const captionHeights = captionLines.map((lines) =>
    lines === 0 ? 0 : CAPTION_GAP_MM + lines * CAPTION_LINE_HEIGHT_MM
  );
  const naturalHeights = shown.map((s) => naturalHeightMm(s, band.w));

  const gaps = STIMULUS_GAP_MM * (shown.length - 1);
  const fixed = gaps + captionHeights.reduce((a, b) => a + b, 0);
  const bodies = naturalHeights.reduce((a, b) => a + b, 0);
  const room = band.h - fixed;
  const scale = bodies <= room ? 1 : Math.max(0, room / bodies);

  const width = band.w * scale;
  const x = band.x + (band.w - width) / 2;
  const items: PlacedStimulus[] = [];
  let top = band.y;
  shown.forEach((stimulus, i) => {
    const h = naturalHeights[i] * scale;
    const rect: RectMm = { x, y: top, w: width, h };
    top += h;
    const item: PlacedStimulus = { stimulus, rect };
    if (captionLines[i] > 0) {
      item.caption = captions[i];
      item.captionRect = {
        x,
        y: top + CAPTION_GAP_MM,
        w: width,
        h: captionLines[i] * CAPTION_LINE_HEIGHT_MM,
      };
      item.captionLines = captionLines[i];
      top += captionHeights[i];
    }
    top += STIMULUS_GAP_MM;
    items.push(item);
  });

  return { items, scale, dropped };
}
