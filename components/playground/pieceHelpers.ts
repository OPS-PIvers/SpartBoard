import type React from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import {
  PIECE_MANIFEST,
  type PieceName,
  type PiecePropValue,
} from '@/config/pieceManifest';
import type { TextPiece } from '@/functions/src/shared/sketch/types';

export const LUCIDE_ICON_NAMES = Object.keys(icons);

export const lucideIconByName = (name: unknown): LucideIcon | null =>
  typeof name === 'string' && Object.hasOwn(icons, name)
    ? icons[name as keyof typeof icons]
    : null;

export const defaultPieceProps = (
  name: PieceName
): Record<string, PiecePropValue> => ({ ...PIECE_MANIFEST[name].defaults });

export const moveRadioFocus = (e: React.KeyboardEvent<HTMLElement>) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
    e.key
  ];
  if (!step) return;
  const radios = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')
  );
  const at = radios.indexOf(e.target as HTMLElement);
  if (at === -1) return;
  e.preventDefault();
  const next = radios[(at + step + radios.length) % radios.length];
  next.focus();
  next.click();
};

export const withNewText = (p: TextPiece, text: string): TextPiece => {
  const { runs: _runs, ...rest } = p;
  return { ...rest, text, copy: { source: 'new' } };
};
