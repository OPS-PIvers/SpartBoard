// Lookups shared by the Playground's component Pieces and the canvas Pieces panel.

import { icons, type LucideIcon } from 'lucide-react';
import {
  PIECE_MANIFEST,
  type PieceName,
  type PiecePropValue,
} from '@/config/pieceManifest';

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
