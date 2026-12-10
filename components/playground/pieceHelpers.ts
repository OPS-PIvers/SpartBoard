// Lookups shared by the Playground's component Pieces, the canvas Pieces panel and text editing.
import type React from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import {
  PIECE_MANIFEST,
  type PieceName,
  type PiecePropValue,
} from '@/config/pieceManifest';
import type { TextPiece } from '@/types/sketch';

export const LUCIDE_ICON_NAMES = Object.keys(icons);

/** A lucide-react icon by export name, or null. */
export const lucideIconByName = (name: unknown): LucideIcon | null =>
  typeof name === 'string' && Object.hasOwn(icons, name)
    ? icons[name as keyof typeof icons]
    : null;

/** The manifest defaults for a new Piece, for the canvas's Pieces panel. */
export const defaultPieceProps = (
  name: PieceName
): Record<string, PiecePropValue> => ({ ...PIECE_MANIFEST[name].defaults });

/** Arrow keys move between the radios of a group and select the one they land on. */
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

/** A text Piece with new words: copied runs drop and the copy counts as new. */
export const withNewText = (p: TextPiece, text: string): TextPiece => {
  const { runs: _runs, ...rest } = p;
  return { ...rest, text, copy: { source: 'new' } };
};
