import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WeatherDetailField } from '@/types';
import { hexToRgba } from '@/utils/styles';
import { sunTimes, type DetailRow } from './details';

const WIDE_HERO_SHARE = 0.36;
const STACKED_HERO_SHARE = 0.42;
// A layout may shrink the temperature to this share of the side or top layout's size, no more.
const MIN_HERO_KEEP = 0.85;
// The temperature face is about this many times wider than tall.
const HERO_ASPECT = 2.2;
const GAP_EM = 0.3;
const SUB_EM = 0.85;
const LINE_HEIGHT = 1.25;
// Stack label over value only when that makes the text clearly bigger.
const STACK_GAIN = 1.1;
const MAX_GROW = 1.6;
const MAX_FIT_PASSES = 4;
// Each instrument leaves this much of its cell clear around it.
const FILL_H = 0.84;
const FILL_W = 0.9;
const NO_SCALES: Record<string, number> = {};

type Group = 'sun' | 'wind' | 'wet' | 'air' | 'moon';

// Each instrument lists its headline reading first, then the readings shown as lines under it.
const GROUPS: {
  id: Group;
  headline?: WeatherDetailField;
  lines: WeatherDetailField[];
}[] = [
  { id: 'sun', lines: ['sunrise', 'sunset', 'uvIndex'] },
  { id: 'wind', headline: 'windAvg', lines: ['windGust'] },
  { id: 'wet', headline: 'humidity', lines: ['dewPoint'] },
  { id: 'air', headline: 'pressure', lines: ['highLow', 'feelsLike'] },
  { id: 'moon', headline: 'moon', lines: [] },
];

// Drawing heights in base-size units.
const SUN_PATH_EM = 1.7;
const COMPASS_EM = 2.2;
const MOON_EM = 2.6;
const DRAWING_EM: Partial<Record<Group, number>> = {
  sun: SUN_PATH_EM,
  wind: COMPASS_EM,
  moon: MOON_EM,
};
const HEADLINE_EM: Record<Group, number> = {
  sun: 0,
  wind: 1.3,
  wet: 1.9,
  air: 1.7,
  moon: 0.8,
};

// Sun times read big under a small label.
const SUN_LABEL_EM = 0.6;
const SUN_VALUE_EM = 1.05;

const NO_SPACE_UNITS = new Set(['%', '"']);
const displayValue = (row: DetailRow) =>
  row.unit
    ? `${row.value}${NO_SPACE_UNITS.has(row.unit) ? '' : ' '}${row.unit}`
    : row.value;

/** Wind as two lines: the direction, then the speed. */
const windLines = (row: DetailRow): DetailRow[] => {
  const cut = row.value.lastIndexOf(' ');
  if (row.direction === undefined || cut < 0) return [row];
  return [
    { field: row.field, value: row.value.slice(0, cut) },
    { ...row, value: row.value.slice(cut + 1) },
  ];
};

const SunPath: React.FC<{ progress: number; size: number; rule: string }> = ({
  progress,
  size,
  rule,
}) => {
  const angle = Math.PI * (1 - progress);
  const x = 50 + 40 * Math.cos(angle);
  const y = 46 - 40 * Math.sin(angle);
  return (
    <svg width={size * 2} height={size} viewBox="0 0 100 50" aria-hidden="true">
      <line x1="4" y1="46" x2="96" y2="46" stroke={rule} strokeWidth="1.2" />
      <path
        d="M10 46 A40 40 0 0 1 90 46"
        fill="none"
        strokeWidth="1.2"
        strokeDasharray="2.5 2.5"
        className="stroke-slate-400"
      />
      {progress > 0 && (
        <path
          d={`M10 46 A40 40 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`}
          fill="none"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="stroke-amber-400"
        />
      )}
      <circle cx={x} cy={y} r="5" className="fill-amber-400" />
    </svg>
  );
};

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

/** How much each instrument can grow (above 1) or must shrink (below 1) to fill its own cell. */
const fitRatios = (grid: HTMLElement) => {
  const ratios: Record<string, number> = {};
  grid.querySelectorAll<HTMLElement>('[data-cell]').forEach((cell) => {
    const inner = cell.firstElementChild as HTMLElement | null;
    if (!inner || !inner.offsetWidth || !inner.offsetHeight) return;
    const style = getComputedStyle(cell);
    const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    ratios[cell.dataset.cell ?? ''] = Math.min(
      (cell.clientHeight * FILL_H) / inner.offsetHeight,
      ((cell.clientWidth - padX) * FILL_W) / inner.offsetWidth
    );
  });
  return ratios;
};

/** Puts drawn readings beside the weather face on wide widgets and under it otherwise. */
export const WeatherDetailsLayout: React.FC<{
  rows: DetailRow[];
  lat: number;
  now: number;
  lon: number;
  color: string;
  labelColor?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ rows, lat, lon, now, color, labelColor, className = '', children }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [fit, setFit] = useState<{
    key: string;
    scales: Record<string, number>;
    passes: number;
  }>({ key: '', scales: {}, passes: 0 });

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

  const byField = new Map(rows.map((row) => [row.field, row]));
  const label = (field: WeatherDetailField) =>
    t(`widgets.weather.details.${field}`);
  const groups = GROUPS.filter(
    (g) =>
      (g.headline !== undefined && byField.has(g.headline)) ||
      g.lines.some((f) => byField.has(f))
  ).map((g) => ({
    ...g,
    headlineRow: g.headline ? byField.get(g.headline) : undefined,
    lineRows: g.lines.flatMap((f) => byField.get(f) ?? []),
  }));

  const { width, height } = size;
  const count = groups.length;
  type G = (typeof groups)[number];
  const chunk = (list: G[], cols: number) =>
    Array.from({ length: Math.ceil(list.length / cols) }, (_, i) =>
      list.slice(i * cols, i * cols + cols)
    );
  // Stacked puts each reading's label above its value, trading height for width.
  const lineHeightEm = (g: Group, stacked: boolean) =>
    g === 'sun'
      ? (stacked ? SUN_LABEL_EM + SUN_VALUE_EM : SUN_VALUE_EM) * LINE_HEIGHT
      : SUB_EM * LINE_HEIGHT * (stacked ? 2 : 1);
  const lineWidthEm = (g: Group, r: DetailRow, stacked: boolean) => {
    const labelLen = label(r.field).length;
    const valueLen = displayValue(r).length;
    if (g === 'sun')
      return stacked
        ? Math.max(
            labelLen * 0.6 * SUN_LABEL_EM,
            valueLen * 0.62 * SUN_VALUE_EM
          )
        : labelLen * 0.6 * SUN_LABEL_EM + 0.3 + valueLen * 0.62 * SUN_VALUE_EM;
    return (
      (stacked ? Math.max(labelLen, valueLen) : labelLen + 1 + valueLen) *
      0.6 *
      SUB_EM
    );
  };
  const headlineLines = (g: G) =>
    !g.headlineRow
      ? []
      : g.id === 'wind'
        ? windLines(g.headlineRow)
        : [g.headlineRow];
  const heightEm = (g: G, stacked: boolean) => {
    const items = [
      DRAWING_EM[g.id] ?? 0,
      ...headlineLines(g).map(() => HEADLINE_EM[g.id]),
      g.headlineRow && (g.id === 'wet' || g.id === 'air')
        ? SUB_EM * LINE_HEIGHT
        : 0,
      ...g.lineRows.map(() => lineHeightEm(g.id, stacked)),
    ].filter((h) => h > 0);
    return items.reduce((a, b) => a + b, 0) + GAP_EM * (items.length - 1) + 0.6;
  };
  const widestEm = (g: G, stacked: boolean) =>
    Math.max(
      2.6,
      ...g.lineRows.map((r) => lineWidthEm(g.id, r, stacked)),
      ...headlineLines(g).map(
        (r) =>
          displayValue(r).length *
          0.62 *
          (HEADLINE_EM[g.id] > 0 ? HEADLINE_EM[g.id] : 1)
      )
    ) + 0.8;
  // Each layout is the temperature's spot plus rows of instruments; the one with the biggest text wins.
  type Layout = {
    kind: 'side' | 'top' | 'inline';
    share: number;
    rows: G[][];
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
  // Each instrument fills its own cell, stacking label over value when that makes it clearly bigger.
  const fitGroup = (g: G, cellH: number, cellW: number) => {
    const at = (stacked: boolean) =>
      Math.min(
        (cellH * 0.9) / heightEm(g, stacked),
        cellW / widestEm(g, stacked)
      );
    const inlineBase = at(false);
    const stackedBase = at(true);
    const stacked = stackedBase > inlineBase * STACK_GAIN;
    return { stacked, base: stacked ? stackedBase : inlineBase };
  };
  const fitLayout = (l: Layout) => {
    const { rowH, rowW } = geometry(l);
    return new Map(
      l.rows.flatMap((row, i) =>
        row.map((g) => [g.id, fitGroup(g, rowH, rowW(i) / row.length)] as const)
      )
    );
  };
  const candidates: Layout[] = [];
  for (let cols = 1; cols <= count; cols++) {
    candidates.push({
      kind: 'side',
      share: WIDE_HERO_SHARE,
      rows: chunk(groups, cols),
    });
    candidates.push({
      kind: 'top',
      share: STACKED_HERO_SHARE,
      rows: chunk(groups, cols),
    });
  }
  // Inline sets the temperature in the first row beside the last few instruments, lined up with the columns below.
  for (let k = 1; k < count && k <= 2; k++) {
    const rest = groups.slice(0, count - k);
    for (let below = 1; below <= 2; below++) {
      const cols = Math.ceil(rest.length / below);
      if (cols <= k) continue;
      candidates.push({
        kind: 'inline',
        share: (cols - k) / cols,
        rows: [groups.slice(count - k), ...chunk(rest, cols)],
      });
    }
  }
  const heroFloor =
    MIN_HERO_KEEP *
    Math.max(
      ...candidates
        .filter((l) => l.kind !== 'inline')
        .map((l) => geometry(l).heroSize)
    );
  // The layout whose smallest instrument is biggest wins.
  const scored = candidates
    .filter((l) => geometry(l).heroSize >= heroFloor - 0.01)
    .map((l) => {
      const fits = fitLayout(l);
      return {
        l,
        fits,
        score: Math.min(...[...fits.values()].map((f) => f.base)),
      };
    });
  const best = scored.reduce(
    (a, c) => (c.score > a.score ? c : a),
    scored[0] ?? {
      l: { kind: 'top', share: STACKED_HERO_SHARE, rows: [] },
      fits: new Map<Group, { stacked: boolean; base: number }>(),
      score: 0,
    }
  );
  const { l: layout, fits } = best;
  const layoutKey = `${layout.kind}:${layout.rows.map((r) => r.map((g) => `${g.id}${fits.get(g.id)?.stacked ? 's' : ''}`).join('+')).join('/')}`;

  const fitKey = `${width}x${height}|${layoutKey}|${rows.map((r) => `${r.field}=${displayValue(r)}`).join(',')}`;
  const scales = fit.key === fitKey ? fit.scales : NO_SCALES;

  // The size estimate is close but not exact; measure, then grow or shrink each instrument until it fills its cell.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || width === 0) return;
    const ratios = fitRatios(grid);
    const passes = fit.key === fitKey ? fit.passes : 0;
    if (passes >= MAX_FIT_PASSES) return;
    const off = Object.values(ratios).some((r) => r < 0.995 || r > 1.03);
    if (!off && fit.key === fitKey) return;
    const next = Object.fromEntries(
      Object.entries(ratios).map(([id, r]) => [
        id,
        (scales[id] ?? 1) *
          (r < 0.995 || r > 1.03 ? Math.min(MAX_GROW, r * 0.98) : 1),
      ])
    );
    setFit({ key: fitKey, scales: next, passes: passes + 1 });
  }, [fitKey, scales, fit.key, fit.passes, width]);

  const rule = hexToRgba(color, 0.16);
  const muted = { color: labelColor ?? color, opacity: labelColor ? 1 : 0.7 };

  const sun = sunTimes(new Date(now), lat, lon);
  const rise = byField.get('sunrise')?.time ?? sun?.sunrise;
  const set = byField.get('sunset')?.time ?? sun?.sunset;
  const progress =
    rise !== undefined && set !== undefined && set > rise
      ? Math.min(1, Math.max(0, (now - rise) / (set - rise)))
      : 0;

  // Each instrument draws at its own size.
  const parts = (b: number, stacked: boolean) => {
    const unitSpan = (unit: string) => (
      <span
        className="font-bold"
        style={{
          fontSize: NO_SPACE_UNITS.has(unit) ? '1em' : '0.7em',
          marginLeft: NO_SPACE_UNITS.has(unit) ? 0 : '0.15em',
        }}
      >
        {unit}
      </span>
    );
    const sunLine = (row: DetailRow) => (
      <div
        key={row.field}
        className={`whitespace-nowrap ${stacked ? '' : 'flex items-baseline'}`}
        style={{ lineHeight: LINE_HEIGHT, gap: `${0.3 * b}px` }}
      >
        <div
          className="font-medium"
          style={{ ...muted, fontSize: b * SUN_LABEL_EM }}
        >
          {label(row.field)}
        </div>
        <div
          className="font-bold tabular-nums"
          style={{ fontSize: b * SUN_VALUE_EM }}
        >
          {row.value}
          {row.unit && unitSpan(row.unit)}
        </div>
      </div>
    );
    const line = (row: DetailRow) =>
      stacked ? (
        <div
          key={row.field}
          className="whitespace-nowrap"
          style={{ fontSize: b * SUB_EM, lineHeight: LINE_HEIGHT }}
        >
          <div className="font-medium" style={muted}>
            {label(row.field)}
          </div>
          <div className="font-bold tabular-nums">{displayValue(row)}</div>
        </div>
      ) : (
        <div
          key={row.field}
          className="whitespace-nowrap"
          style={{ fontSize: b * SUB_EM, lineHeight: LINE_HEIGHT }}
        >
          <span className="font-medium" style={muted}>
            {label(row.field)}
          </span>{' '}
          <span className="font-bold tabular-nums">{displayValue(row)}</span>
        </div>
      );
    const headline = (row: DetailRow, em: number) => (
      <div
        className="font-black tabular-nums leading-none whitespace-nowrap"
        style={{ fontSize: b * em }}
      >
        {row.value}
        {row.unit && unitSpan(row.unit)}
      </div>
    );
    const caption = (field: WeatherDetailField) => (
      <div
        className="font-medium whitespace-nowrap"
        style={{ ...muted, fontSize: b * SUB_EM, lineHeight: LINE_HEIGHT }}
      >
        {label(field)}
      </div>
    );

    const instrument = (g: (typeof groups)[number]) => {
      const h = g.headlineRow;
      switch (g.id) {
        case 'sun':
          return (
            <SunPath progress={progress} size={b * SUN_PATH_EM} rule={rule} />
          );
        case 'wind':
          return (
            <>
              <Compass
                direction={h?.direction}
                size={b * COMPASS_EM}
                color={color}
                rule={rule}
              />
              {h &&
                windLines(h).map((r) => (
                  <React.Fragment key={r.value}>
                    {headline(r, HEADLINE_EM.wind)}
                  </React.Fragment>
                ))}
            </>
          );
        case 'wet':
        case 'air':
          return h ? (
            <>
              {headline(h, HEADLINE_EM[g.id])}
              {caption(h.field)}
            </>
          ) : null;
        case 'moon':
          return (
            <>
              <MoonGlyph phase={h?.phase ?? 0} size={b * MOON_EM} />
              {h && (
                <div
                  className="font-bold whitespace-nowrap"
                  style={{ fontSize: b * HEADLINE_EM.moon }}
                >
                  {h.value}
                </div>
              )}
            </>
          );
      }
    };
    return { instrument, line, sunLine };
  };

  const cell = (g: G, i: number) => {
    const own = fits.get(g.id) ?? { stacked: false, base: 0 };
    const b = own.base * (scales[g.id] ?? 1);
    const { instrument, line, sunLine } = parts(b, own.stacked);
    return (
      <div
        key={g.id}
        data-cell={g.id}
        data-testid={`weather-instrument-${g.id}`}
        className="flex flex-col items-center justify-center text-center min-h-0 min-w-0 overflow-hidden"
        style={{
          padding: `0 ${0.5 * b}px`,
          borderLeft: i ? `1px solid ${rule}` : undefined,
        }}
      >
        <div
          className="flex flex-col items-center w-max"
          style={{ gap: `${GAP_EM * b}px` }}
        >
          {instrument(g)}
          {g.lineRows.map(g.id === 'sun' ? sunLine : line)}
        </div>
      </div>
    );
  };
  const rowOf = (row: G[]) => (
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
              key={row.map((g) => g.id).join('-')}
              className="flex min-h-0 min-w-0"
              style={{ borderTop: r ? `1px solid ${rule}` : undefined }}
            >
              {inline && r === 0 && (
                <>
                  {hero({ width: `${layout.share * 100}%`, color: 'inherit' })}
                  <div
                    className="flex flex-1 min-w-0"
                    style={{ borderLeft: `1px solid ${rule}` }}
                  >
                    {rowOf(row)}
                  </div>
                </>
              )}
              {!(inline && r === 0) && rowOf(row)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
