import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WeatherDetailField } from '@/types';
import { hexToRgba } from '@/utils/styles';
import type { DetailRow } from './details';

// Shares of the widget the temperature can take beside or above the readings.
const SIDE_SHARES = [0.28, 0.36];
const TOP_SHARES = [0.26, 0.34, 0.42];
const STACKED_HERO_SHARE = 0.42;
// A layout may shrink the temperature to this share of its biggest possible size, no more.
const MIN_HERO_KEEP = 0.55;
// The temperature's box stays at least this many times the reading size.
const HERO_OVER_VALUE = 4.5;
// The temperature face is about this many times wider than tall.
const HERO_ASPECT = 2.2;
// Sizes in units of the value text, which is the same in every tile.
const LABEL_EM = 0.5;
const LABEL_GAP_EM = 0.12;
const VALUE_LINE = 1.08;
const UNIT_EM = 0.55;
const ICON_EM = 1.1;
const MAX_GROW = 1.6;
const MAX_FIT_PASSES = 4;
// Each tile leaves this much of its cell clear around it.
const FILL_H = 0.82;
const FILL_W = 0.88;

// One tile per reading, in this order.
const FIELD_ORDER: WeatherDetailField[] = [
  'sunrise',
  'sunset',
  'uvIndex',
  'windAvg',
  'windGust',
  'humidity',
  'dewPoint',
  'pressure',
  'highLow',
  'feelsLike',
  'moon',
];

const NO_SPACE_UNITS = new Set(['%', '"']);

const Compass: React.FC<{
  direction?: number;
  size: number;
  color: string;
  rule: string;
}> = ({ direction, size, color, rule }) => (
  <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
    <circle r="10.5" fill="none" stroke={rule} strokeWidth="1.4" />
    {[0, 90, 180, 270].map((a) => (
      <line
        key={a}
        x1="0"
        y1="-10.5"
        x2="0"
        y2="-8.6"
        strokeWidth="1.2"
        transform={`rotate(${a})`}
        className="stroke-slate-400"
      />
    ))}
    <text
      x="0"
      y="-5.2"
      fontSize="3.6"
      fontWeight="700"
      textAnchor="middle"
      className="fill-slate-500"
    >
      N
    </text>
    {/* The arrow points the way the wind is blowing, opposite where it comes from. */}
    {direction !== undefined && (
      <g transform={`rotate(${direction + 180})`}>
        <path d="M0 -7.5 L2.6 1.5 L0 0 L-2.6 1.5 Z" fill={color} />
        <line
          x1="0"
          y1="0"
          x2="0"
          y2="7"
          stroke={color}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </g>
    )}
  </svg>
);

/** The moon as it looks tonight: lit side on the right while waxing. */
const MoonGlyph: React.FC<{ phase: number; size: number }> = ({
  phase,
  size,
}) => {
  const r = 10;
  const lit = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const waxing = phase < 0.5;
  const rx = r * Math.abs(1 - 2 * lit);
  const outer = waxing ? 1 : 0;
  const inner = lit < 0.5 === waxing ? 0 : 1;
  return (
    <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
      <circle r={r} className="fill-slate-300" />
      <path
        d={`M0 ${-r} A${r} ${r} 0 0 ${outer} 0 ${r} A${rx} ${r} 0 0 ${inner} 0 ${-r}Z`}
        className="fill-amber-100"
      />
      <circle
        r={r}
        fill="none"
        strokeWidth="1.2"
        className="stroke-slate-400"
      />
    </svg>
  );
};

/** How much the tightest tile can grow (above 1) or must shrink (below 1) to fill its cell. */
const fitRatio = (grid: HTMLElement) => {
  let ratio = Infinity;
  grid.querySelectorAll<HTMLElement>('[data-cell]').forEach((cell) => {
    const inner = cell.firstElementChild as HTMLElement | null;
    if (!inner || !inner.offsetWidth || !inner.offsetHeight) return;
    ratio = Math.min(
      ratio,
      (cell.clientHeight * FILL_H) / inner.offsetHeight,
      (cell.clientWidth * FILL_W) / inner.offsetWidth
    );
  });
  return ratio;
};

/** One tile per reading beside or under the weather face, every value the same size. */
export const WeatherDetailsLayout: React.FC<{
  rows: DetailRow[];
  lat: number;
  now: number;
  lon: number;
  color: string;
  labelColor?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ rows, color, labelColor, className = '', children }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [fit, setFit] = useState({ key: '', scale: 1, passes: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const label = (field: WeatherDetailField) =>
    t(`widgets.weather.details.${field}`);

  // Wind direction joins the label so the value is just the speed.
  const tiles = FIELD_ORDER.flatMap((field) => {
    const row = rows.find((r) => r.field === field);
    if (!row) return [];
    if (field === 'windAvg' && row.direction !== undefined) {
      const cut = row.value.lastIndexOf(' ');
      if (cut > 0)
        return [
          {
            row: { ...row, value: row.value.slice(cut + 1) },
            title: `${label(field)} ${row.value.slice(0, cut)}`,
          },
        ];
    }
    if (field === 'uvIndex' && row.unit)
      return [
        {
          row: { ...row, unit: row.unit.replace(/[()]/g, '') },
          title: label(field),
        },
      ];
    return [{ row, title: label(field) }];
  });
  type Tile = (typeof tiles)[number];

  const hasIcon = (tile: Tile) =>
    tile.row.field === 'moon' ||
    (tile.row.field === 'windAvg' && tile.row.direction !== undefined);
  // The moon's phase name wraps onto two lines only when that lets everything grow.
  const valueLines = (tile: Tile, wrapMoon: boolean) =>
    wrapMoon && tile.row.field === 'moon'
      ? tile.row.value.split(' ')
      : [tile.row.value];
  const tileHeightEm = (tile: Tile, wrap: boolean) =>
    LABEL_EM * 1.2 + LABEL_GAP_EM + valueLines(tile, wrap).length * VALUE_LINE;
  const tileWidthEm = (tile: Tile, wrap: boolean) => {
    const { unit } = tile.row;
    const unitEm = unit
      ? unit.length * 0.6 * (NO_SPACE_UNITS.has(unit) ? 1 : UNIT_EM) + 0.15
      : 0;
    const valueEm =
      Math.max(...valueLines(tile, wrap).map((l) => l.length)) * 0.62 +
      unitEm +
      (hasIcon(tile) ? ICON_EM + 0.2 : 0);
    return Math.max(valueEm, tile.title.length * 0.6 * LABEL_EM);
  };

  const { width, height } = size;
  const count = tiles.length;
  const chunk = (list: Tile[], cols: number) =>
    Array.from({ length: Math.ceil(list.length / cols) }, (_, i) =>
      list.slice(i * cols, i * cols + cols)
    );

  // Each layout is the temperature's spot plus rows of tiles; the one with the biggest values wins.
  type Layout = {
    kind: 'side' | 'top' | 'inline';
    share: number;
    rows: Tile[][];
  };
  const geometry = (l: Layout) => {
    const r = l.rows.length;
    const rowH = l.kind === 'top' ? (height * (1 - l.share)) / r : height / r;
    const rowW = (i: number) =>
      l.kind === 'side' || (l.kind === 'inline' && i === 0)
        ? width * (1 - l.share)
        : width;
    const hero =
      l.kind === 'side'
        ? { w: width * l.share, h: height }
        : l.kind === 'top'
          ? { w: width, h: height * l.share }
          : { w: width * l.share, h: rowH };
    return { rowH, rowW, heroSize: Math.min(hero.h, hero.w / HERO_ASPECT) };
  };
  const baseFor = (l: Layout, wrap: boolean) => {
    const { rowH, rowW } = geometry(l);
    return Math.min(
      ...l.rows.flatMap((row, i) =>
        row.map((tile) =>
          Math.min(
            (rowH * FILL_H) / tileHeightEm(tile, wrap),
            ((rowW(i) / row.length) * FILL_W) / tileWidthEm(tile, wrap)
          )
        )
      )
    );
  };
  const candidates: Layout[] = [];
  for (let cols = 1; cols <= count; cols++) {
    for (const share of SIDE_SHARES)
      candidates.push({ kind: 'side', share, rows: chunk(tiles, cols) });
    for (const share of TOP_SHARES)
      candidates.push({ kind: 'top', share, rows: chunk(tiles, cols) });
  }
  // Inline sets the temperature in the first row beside the last few tiles, lined up with the columns below.
  for (let k = 1; k < count && k <= 3; k++) {
    const rest = tiles.slice(0, count - k);
    for (let below = 1; below <= 3; below++) {
      const cols = Math.ceil(rest.length / below);
      if (cols <= k) continue;
      candidates.push({
        kind: 'inline',
        share: (cols - k) / cols,
        rows: [tiles.slice(count - k), ...chunk(rest, cols)],
      });
    }
  }
  const heroFloor =
    MIN_HERO_KEEP * Math.max(0, ...candidates.map((l) => geometry(l).heroSize));
  // Readings never grow past a fraction of the temperature, so it stays the main thing.
  const capFor = (l: Layout) => geometry(l).heroSize / HERO_OVER_VALUE;
  const best = candidates
    .filter((l) => geometry(l).heroSize >= heroFloor - 0.01)
    .map((l) => {
      const oneLine = Math.min(capFor(l), baseFor(l, false));
      const wrapped = Math.min(capFor(l), baseFor(l, true));
      return wrapped > oneLine * 1.1
        ? { l, base: wrapped, wrap: true }
        : { l, base: oneLine, wrap: false };
    })
    .reduce<{ l: Layout; base: number; wrap: boolean }>(
      (a, c) => (c.base > a.base ? c : a),
      {
        l: { kind: 'top', share: STACKED_HERO_SHARE, rows: [] },
        base: 0,
        wrap: false,
      }
    );
  const { l: layout, base } = best;
  const layoutKey = `${layout.kind}:${layout.rows.map((r) => r.map((tile) => tile.row.field).join('+')).join('/')}`;
  const fitKey = `${width}x${height}|${layoutKey}|${best.wrap}|${tiles.map((tile) => `${tile.title}=${tile.row.value}${tile.row.unit ?? ''}`).join(',')}`;
  const scale = fit.key === fitKey ? fit.scale : 1;

  // The size estimate is close but not exact; measure, then grow or shrink until the tightest tile fills its cell.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || width === 0) return;
    const ratio = fitRatio(grid);
    if (!Number.isFinite(ratio)) return;
    const passes = fit.key === fitKey ? fit.passes : 0;
    if (passes >= MAX_FIT_PASSES) return;
    if (ratio < 0.995 || ratio > 1.03 || fit.key !== fitKey) {
      const next = scale * Math.min(MAX_GROW, ratio * 0.98);
      setFit({ key: fitKey, scale: next, passes: passes + 1 });
    }
  }, [fitKey, scale, fit.key, fit.passes, width]);

  const b = Math.min(base * scale, capFor(layout));
  const rule = hexToRgba(color, 0.16);
  const muted = { color: labelColor ?? color, opacity: labelColor ? 1 : 0.7 };

  const icon = (tile: Tile) =>
    tile.row.field === 'moon' ? (
      <MoonGlyph phase={tile.row.phase ?? 0} size={b * ICON_EM} />
    ) : tile.row.field === 'windAvg' && tile.row.direction !== undefined ? (
      <Compass
        direction={tile.row.direction}
        size={b * ICON_EM}
        color={color}
        rule={rule}
      />
    ) : null;

  const cell = (tile: Tile, i: number) => {
    const { row } = tile;
    const lines = valueLines(tile, best.wrap);
    return (
      <div
        key={row.field}
        data-cell
        data-testid={`weather-reading-${row.field}`}
        className="flex items-center justify-center text-center min-h-0 min-w-0 overflow-hidden"
        style={{ borderLeft: i ? `1px solid ${rule}` : undefined }}
      >
        <div
          className="flex flex-col items-center w-max"
          style={{ gap: `${LABEL_GAP_EM * b}px` }}
        >
          <div
            className="font-semibold whitespace-nowrap"
            style={{ ...muted, fontSize: b * LABEL_EM, lineHeight: 1.2 }}
          >
            {tile.title}
          </div>
          <div className="flex items-center" style={{ gap: `${0.2 * b}px` }}>
            {icon(tile)}
            <div
              className="font-black tabular-nums whitespace-nowrap"
              style={{ fontSize: b, lineHeight: VALUE_LINE }}
            >
              {lines.map((text, n) => (
                <div key={n}>
                  {text}
                  {n === lines.length - 1 && row.unit && (
                    <span
                      className="font-bold"
                      style={{
                        fontSize: NO_SPACE_UNITS.has(row.unit)
                          ? '1em'
                          : `${UNIT_EM}em`,
                        marginLeft: NO_SPACE_UNITS.has(row.unit) ? 0 : '0.15em',
                      }}
                    >
                      {row.unit}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };
  const rowOf = (row: Tile[]) => (
    <div
      className="grid flex-1 min-h-0 min-w-0"
      style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
    >
      {row.map(cell)}
    </div>
  );
  const hero = (style: React.CSSProperties) => (
    <div className="shrink-0 min-h-0 min-w-0 @container-size" style={style}>
      {children}
    </div>
  );
  const inline = layout.kind === 'inline';

  return (
    <div
      ref={ref}
      data-testid="weather-details"
      data-layout={layout.kind}
      className={`flex h-full w-full ${layout.kind === 'side' ? 'flex-row' : 'flex-col'} ${className}`}
    >
      {!inline &&
        hero(
          layout.kind === 'side'
            ? { width: `${layout.share * 100}%` }
            : { height: `${layout.share * 100}%` }
        )}
      {width > 0 && (
        <div
          ref={gridRef}
          className="flex-1 min-h-0 min-w-0 grid"
          style={{
            gridTemplateRows: `repeat(${layout.rows.length}, minmax(0, 1fr))`,
            ...(inline
              ? {}
              : {
                  [layout.kind === 'side' ? 'borderLeft' : 'borderTop']:
                    `1px solid ${rule}`,
                }),
            color,
          }}
        >
          {layout.rows.map((row, r) => (
            <div
              key={row.map((tile) => tile.row.field).join('-')}
              className="flex min-h-0 min-w-0"
              style={{ borderTop: r ? `1px solid ${rule}` : undefined }}
            >
              {inline && r === 0 ? (
                <>
                  {hero({ width: `${layout.share * 100}%` })}
                  <div
                    className="flex flex-1 min-w-0"
                    style={{ borderLeft: `1px solid ${rule}` }}
                  >
                    {rowOf(row)}
                  </div>
                </>
              ) : (
                rowOf(row)
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
