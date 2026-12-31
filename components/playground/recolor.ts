import type React from 'react';
import type { PieceStyle } from '@/functions/src/shared/sketch/types';
import { isPieceName, type PieceName } from '@/config/pieceManifest';
import { tokenColor } from '@/config/playgroundTokens';

export type RecolorField = 'bg' | 'textColor' | 'border';

export const RECOLOR_FIELDS: Partial<
  Record<PieceName, readonly RecolorField[]>
> = {
  Button: ['bg', 'textColor', 'border'],
  IconButton: ['bg', 'textColor', 'border'],
  Card: ['bg', 'textColor', 'border'],
  SettingsLabel: ['textColor'],
  MathText: ['textColor'],
};

export const recolorFields = (component: string): readonly RecolorField[] =>
  (isPieceName(component) ? RECOLOR_FIELDS[component] : undefined) ?? [];

const RECOLOR_CLASS: Record<RecolorField, string> = {
  bg: '[&>*]:bg-(--pg-fill)! [&>*]:bg-none!',
  textColor: 'text-(color:--pg-text)! [&>*]:text-(color:--pg-text)!',
  border: '[&>*]:border! [&>*]:border-solid! [&>*]:border-(--pg-border)!',
};
const RECOLOR_VAR: Record<RecolorField, string> = {
  bg: '--pg-fill',
  textColor: '--pg-text',
  border: '--pg-border',
};

export function recolorProps(
  component: string,
  style: PieceStyle | undefined
): { className: string; style: React.CSSProperties } {
  const classes: string[] = [];
  const vars: Record<string, string> = {};
  for (const field of recolorFields(component)) {
    const color = tokenColor(style?.[field]);
    if (!color) continue;
    classes.push(RECOLOR_CLASS[field]);
    vars[RECOLOR_VAR[field]] = color;
  }
  return { className: classes.join(' '), style: vars };
}
