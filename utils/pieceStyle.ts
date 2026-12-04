// Turns a Piece's style into className plus inline colours, so Unpacked accent colours draw without compiled CSS.

import type React from 'react';
import type { PieceStyle } from '@/types/sketch';

const COLOR_FN =
  /^\[((?:rgb|rgba|oklch|oklab|hsl|hsla|lab|lch|color)\(.*\)|#[0-9a-f]{3,8})\]$/i;

const colorOf = (cls: string, prefix: 'bg-' | 'text-'): string | null => {
  if (!cls.startsWith(prefix)) return null;
  const m = COLOR_FN.exec(cls.slice(prefix.length));
  return m ? m[1].replace(/_/g, ' ') : null;
};

/** className for the Piece's Tailwind classes; arbitrary colour classes become inline style. */
export function pieceStyleProps(style: PieceStyle | undefined): {
  className: string;
  style: React.CSSProperties;
} {
  const classes: string[] = [];
  const inline: React.CSSProperties = {};
  for (const value of Object.values(style ?? {})) {
    for (const cls of String(value).split(/\s+/).filter(Boolean)) {
      const bg = colorOf(cls, 'bg-');
      const fg = colorOf(cls, 'text-');
      if (bg) inline.backgroundColor = bg;
      else if (fg) inline.color = fg;
      else classes.push(cls);
    }
  }
  return { className: classes.join(' '), style: inline };
}
