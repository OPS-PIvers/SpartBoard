import React from 'react';
import type { ProficiencyScale } from '@/utils/gradebook/gradebookCore';
import { bandRanges } from './bands';
import { levelColors } from './levels';

/** A circle filled by level: full at the top level, an empty ring at the bottom. */
export const LevelGlyph: React.FC<{
  level: number;
  count: number;
  color: string;
}> = ({ level, count, color }) => {
  const share = count === 1 ? 1 : (count - 1 - level) / (count - 1);
  const r = 5;
  const a = share * 2 * Math.PI;
  const x = 6 + r * Math.sin(a);
  const y = 6 - r * Math.cos(a);
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden
      className="shrink-0"
    >
      <circle
        cx="6"
        cy="6"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
      />
      {share >= 1 ? (
        <circle cx="6" cy="6" r={r} fill={color} />
      ) : share > 0 ? (
        <path
          d={`M6 6 L6 ${6 - r} A${r} ${r} 0 ${share > 0.5 ? 1 : 0} 1 ${x} ${y} Z`}
          fill={color}
        />
      ) : null}
    </svg>
  );
};

/** Level names with their ranges, top first, as swatches or glyphs. */
export const LevelLegend: React.FC<{
  scale: ProficiencyScale;
  glyph?: boolean;
}> = ({ scale, glyph = false }) => {
  const n = scale.levels.length;
  const ramp = levelColors(scale);
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-xs text-slate-600">
      {bandRanges(scale).map(({ style, range }) => (
        <li key={style.level} className="inline-flex items-center gap-1.5">
          {glyph ? (
            <LevelGlyph
              level={style.level}
              count={n}
              color={ramp[style.level]}
            />
          ) : (
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ background: ramp[style.level] }}
            />
          )}
          <span className="font-semibold text-slate-800">{style.name}</span>
          <span>{range}</span>
        </li>
      ))}
    </ul>
  );
};
