// Token classes for a Piece's style (D19), and lucide icons by name.
import React from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import type {
  PieceStyle,
  ShapeKind,
  SketchPiece,
  TextPiece,
} from '@/types/sketch';
import { PIECE_MANIFEST, isPieceName } from '@/config/pieceManifest';
import { pieceStyleProps } from '@/utils/pieceStyle';

export const join = (...parts: (string | false | undefined)[]) =>
  parts.filter(Boolean).join(' ');

/** The classes a style resolves to; a border colour alone also turns the border on. */
export function styleClasses(style: PieceStyle | undefined): string {
  if (!style) return '';
  const border = style.border
    ? style.border
        .split(' ')
        .some((c) => /^border(-[xytrbl])?(-\d+|-\[[\d.]+px\])?$/.test(c))
      ? style.border
      : `border ${style.border}`
    : undefined;
  return join(
    style.bg,
    style.textColor,
    border,
    style.radius,
    style.shadow,
    style.padding,
    style.font,
    style.textSize,
    style.weight,
    style.align,
    style.case,
    style.tracking,
    style.leading,
    style.overflow,
    style.wrap,
    style.decoration,
    style.opacity,
    style.outline,
    style.fill,
    style.stroke,
    style.backdrop,
    style.turn
  );
}

/** A Piece's className plus inline colours, with a lone border colour turning the border on. */
export function pieceLook(style: PieceStyle | undefined): {
  className: string;
  style: React.CSSProperties;
} {
  return pieceStyleProps(style && { bg: styleClasses(style) });
}

/** A text Piece's words, with each run in its own look while the runs still spell the text. */
export function textContent(piece: TextPiece): React.ReactNode {
  const runs = piece.runs;
  if (!runs?.length || runs.map((r) => r.text).join('') !== piece.text)
    return piece.text || '\u00a0';
  return runs.map((r, i) => {
    if (!r.style) return <React.Fragment key={i}>{r.text}</React.Fragment>;
    const look = pieceLook(r.style);
    return (
      <span key={i} className={look.className} style={look.style}>
        {r.text}
      </span>
    );
  });
}

export const SHAPE_LABEL: Record<ShapeKind, string> = {
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  diamond: 'Diamond',
  line: 'Line',
  arrow: 'Arrow',
};

export const lucideIcon = (name: string): LucideIcon | undefined =>
  (icons as Record<string, LucideIcon>)[name];

/** A Piece's name for the Replace header: its own name, else what it is, never its words. */
export const replaceLabel = (p: SketchPiece): string =>
  p.name ??
  (p.kind === 'text' ? 'Text' : p.kind === 'icon' ? 'Icon' : pieceLabel(p));

export const pieceLabel = (p: SketchPiece): string => {
  if (p.name) return p.name;
  switch (p.kind) {
    case 'text':
      return p.text.trim() || 'Text';
    case 'icon':
      return p.icon;
    case 'component':
      return isPieceName(p.component)
        ? PIECE_MANIFEST[p.component].label
        : p.component;
    case 'box':
      return 'Box';
    case 'line':
      return 'Line';
    case 'divider':
      return 'Divider';
    case 'shape':
      return SHAPE_LABEL[p.shape];
  }
};
