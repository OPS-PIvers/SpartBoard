// Turns a Piece's style into className plus inline CSS, so values Unpack measured draw without compiled CSS.

import type React from 'react';
import type { PieceStyle } from '@/types/sketch';

const COLOR =
  /^((?:rgb|rgba|oklch|oklab|hsl|hsla|lab|lch|color)\(.*\)|#[0-9a-f]{3,8})$/i;
const LENGTH = /^-?\d*\.?\d+(px|rem|em|%)?$/;
const LENGTHS =
  /^(-?\d*\.?\d+(px|rem|em|%)?)( -?\d*\.?\d+(px|rem|em|%)?){0,3}$/;
const GRADIENT = /^(repeating-)?(linear|radial|conic)-gradient\(.*\)$/;

const SIDE: Record<string, string> = {
  t: 'Top',
  r: 'Right',
  b: 'Bottom',
  l: 'Left',
};
const CORNER: Record<string, string[]> = {
  tl: ['TopLeft'],
  tr: ['TopRight'],
  br: ['BottomRight'],
  bl: ['BottomLeft'],
  t: ['TopLeft', 'TopRight'],
  r: ['TopRight', 'BottomRight'],
  b: ['BottomLeft', 'BottomRight'],
  l: ['TopLeft', 'BottomLeft'],
};

type Css = Record<string, string>;

/** Inline CSS for one arbitrary-value class (`border-b-[4px]`, `text-[13px]`), or null when it isn't one. */
export function arbitraryCss(cls: string): Css | null {
  const m = /^([a-z-]+?)-\[(.+)\]$/.exec(cls);
  if (!m) return null;
  const [, prefix, raw] = m;
  // Never load a resource or add a second declaration from a stored value.
  if (/url\(|image-set\(|expression\(|[;\\]/i.test(raw)) return null;
  const v = raw.replace(/_/g, ' ');
  const color = COLOR.test(v);
  const length = LENGTH.test(v);
  switch (prefix) {
    case 'bg':
      if (color) return { backgroundColor: v };
      if (GRADIENT.test(v)) return { backgroundImage: v };
      return null;
    case 'text':
      if (color) return { color: v };
      if (length) return { fontSize: v };
      return null;
    case 'border':
      if (color) return { borderColor: v };
      if (length) return { borderWidth: v };
      return null;
    case 'rounded':
      return LENGTHS.test(v) ? { borderRadius: v } : null;
    case 'shadow':
      return { boxShadow: v };
    case 'p':
      return LENGTHS.test(v) ? { padding: v } : null;
    case 'leading':
      return length || v === 'normal' ? { lineHeight: v } : null;
    case 'tracking':
      return length ? { letterSpacing: v } : null;
    case 'opacity':
      return /^\d*\.?\d+$/.test(v) ? { opacity: v } : null;
    case 'outline':
      if (color) return { outlineColor: v };
      if (length) return { outlineWidth: v, outlineStyle: 'solid' };
      return null;
    case 'fill':
      return color ? { fill: v } : null;
    case 'stroke':
      return length ? { strokeWidth: v } : null;
    case 'rotate':
      return /^-?[\d.]+deg$/.test(v) ? { rotate: v } : null;
    case 'scale':
      return /^-?[\d.]+( -?[\d.]+)?$/.test(v) ? { scale: v } : null;
    case 'skew-x':
      return /^-?[\d.]+deg$/.test(v) ? { transform: `skewX(${v})` } : null;
    case 'backdrop-blur':
      return length ? { backdropFilter: `blur(${v})` } : null;
    case 'outline-offset':
      return length ? { outlineOffset: v } : null;
    case 'font':
      if (/^\d+$/.test(v)) return { fontWeight: v };
      return v.includes(':') ? null : { fontFamily: v };
  }
  const side = /^border-([trbl])$/.exec(prefix);
  if (side) {
    const s = SIDE[side[1]];
    if (color) return { [`border${s}Color`]: v };
    if (length) return { [`border${s}Width`]: v };
    return null;
  }
  const corner = /^rounded-(tl|tr|br|bl|t|r|b|l)$/.exec(prefix);
  if (corner && length) {
    return Object.fromEntries(
      CORNER[corner[1]].map((c) => [`border${c}Radius`, v])
    );
  }
  return null;
}

// An outline's line style follows its width class, so it draws even where Tailwind didn't compile it.
const OUTLINE_STYLES: Record<string, Css | undefined> = {
  'outline-dashed': { outlineStyle: 'dashed' },
  'outline-dotted': { outlineStyle: 'dotted' },
  'outline-double': { outlineStyle: 'double' },
};

const ZOOM = /^\[zoom:(\d*\.?\d+)\]$/;

/** How much a Piece's `[zoom:N]` class shrinks or grows it; 1 when it has none. */
export function pieceZoom(style: PieceStyle | undefined): number {
  for (const cls of (style?.turn ?? '').split(/\s+/)) {
    const m = ZOOM.exec(cls);
    if (m && Number(m[1]) > 0) return Number(m[1]);
  }
  return 1;
}

/** A `turn` value with its zoom set to `z`, dropped when it is 1. */
export function withZoom(turn: string | undefined, z: number): string {
  const rest = (turn ?? '').split(/\s+/).filter((c) => c && !ZOOM.test(c));
  const v = Math.round(z * 1000) / 1000;
  return [...rest, ...(v === 1 ? [] : [`[zoom:${v}]`])].join(' ');
}

/** className for the Piece's Tailwind classes; arbitrary-value classes become inline style. */
export function pieceStyleProps(style: PieceStyle | undefined): {
  className: string;
  style: React.CSSProperties;
} {
  const classes: string[] = [];
  const inline: Css = {};
  for (const value of Object.values(style ?? {})) {
    for (const cls of String(value).split(/\s+/).filter(Boolean)) {
      const zoom = ZOOM.exec(cls);
      const css = zoom
        ? { zoom: zoom[1] }
        : (arbitraryCss(cls) ?? OUTLINE_STYLES[cls]);
      if (css) Object.assign(inline, css);
      else classes.push(cls);
    }
  }
  return {
    className: classes.join(' '),
    style: inline,
  };
}
