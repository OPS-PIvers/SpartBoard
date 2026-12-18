import type { AppearanceKey, Field } from './types';
import { WIDGET_PALETTE } from '@/config/colors';

export const UNIVERSAL_STYLE_FIELDS: Partial<Record<AppearanceKey, Field>> = {
  fontFamily: {
    type: 'fontFamily',
    key: 'fontFamily',
    label: 'style.fontFamily',
  },
  fontColor: { type: 'color', key: 'fontColor', label: 'style.fontColor' },
  cardColor: {
    type: 'surfaceColor',
    key: 'cardColor',
    label: 'style.cardColor',
    opacityKey: 'cardOpacity',
  },
  textSizePreset: {
    type: 'textSizePreset',
    key: 'textSizePreset',
    label: 'style.textSizePreset',
  },
  bgColor: { type: 'color', key: 'bgColor', label: 'style.bgColor' },
  fontSize: {
    type: 'number',
    key: 'fontSize',
    label: 'style.fontSize',
    min: 8,
    max: 200,
    step: 1,
  },
  textColor: { type: 'color', key: 'textColor', label: 'style.textColor' },
  titleColor: {
    type: 'color',
    key: 'titleColor',
    label: 'style.titleColor',
    presets: WIDGET_PALETTE,
  },
  scaleMultiplier: {
    type: 'slider',
    key: 'scaleMultiplier',
    label: 'style.scaleMultiplier',
    min: 0.5,
    max: 2,
    step: 0.1,
  },
};

export function contentTierOverrides(
  styleKeys: ReadonlyArray<AppearanceKey> | undefined
): { font: boolean; textSize: boolean } {
  const keys = new Set(styleKeys ?? []);
  return {
    font: keys.has('fontFamily'),
    textSize:
      keys.has('textSizePreset') ||
      keys.has('fontSize') ||
      keys.has('scaleMultiplier'),
  };
}

export function resolveStyleFields(
  styleKeys: ReadonlyArray<AppearanceKey> | undefined
): Field[] {
  return (styleKeys ?? [])
    .map((key) => UNIVERSAL_STYLE_FIELDS[key])
    .filter((field): field is Field => field !== undefined);
}

export const WINDOW_STYLE_LABELS = [
  'style.windowBackground',
  'style.windowTransparency',
  'style.windowFont',
  'style.windowTextSize',
] as const;
