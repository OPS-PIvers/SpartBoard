import React, { useState } from 'react';
import type { ProficiencyScale } from '@/utils/gradebook/gradebookCore';
import type { LevelSharePoint } from '@/utils/analysis/progress';
import { tourFieldAttr } from '@/config/tourAnchors';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { Private } from '@/components/gradebook/Private';
import { LevelGlyph, LevelLegend } from './LevelLegend';
import { levelColors, type StandardsTarget } from './levels';

interface LevelProgressProps {
  scale: ProficiencyScale;
  targets: StandardsTarget[];
  progress: ReadonlyMap<string, LevelSharePoint[]>;
  onSelectTarget?: (id: string) => void;
}

const W = 300;
const H = 100;
const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
const pct = (part: number, n: number) =>
  n ? `${Math.round((part / n) * 100)}%` : '0%';

/** x per point, 0 to W by date; a single date spans the whole width. */
function xsFor(points: LevelSharePoint[]): number[] {
  const first = points[0].at;
  const span = points[points.length - 1].at - first;
  return points.map((p, i) =>
    span > 0 ? ((p.at - first) / span) * W : i === 0 ? 0 : W
  );
}

/** Stacked bands with the top level at the bottom, so growth reads as the bottom band widening. */
function bands(points: LevelSharePoint[], levels: number): string[] {
  const shown = points.length === 1 ? [points[0], points[0]] : points;
  const xs = points.length === 1 ? [0, W] : xsFor(points);
  const lineAt = (below: number) =>
    shown.map((p, i) => {
      let sum = 0;
      for (let l = 0; l < below; l++) sum += p.counts[l];
      const y = H - (p.n ? (sum / p.n) * H : 0);
      return `${xs[i].toFixed(1)} ${y.toFixed(1)}`;
    });
  return Array.from({ length: levels }, (_, level) => {
    const top = lineAt(level + 1);
    const bottom = lineAt(level).reverse();
    return `M${top.join(' L')} L${bottom.join(' L')} Z`;
  });
}

/** One small stacked area per standard: the share of students at each level after each assessment date. */
export const LevelProgress: React.FC<LevelProgressProps> = ({
  scale,
  targets,
  progress,
  onSelectTarget,
}) => {
  const shown = targets.filter((t) => (progress.get(t.id)?.length ?? 0) > 0);
  if (shown.length === 0) {
    return (
      <div className="text-xs text-slate-500">No tagged evidence yet.</div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <LevelLegend scale={scale} />
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] gap-x-8 gap-y-6 p-0">
        {shown.map((t) => (
          <ProgressChart
            key={t.id}
            target={t}
            scale={scale}
            points={progress.get(t.id) ?? []}
            onSelectTarget={onSelectTarget}
          />
        ))}
      </ul>
    </div>
  );
};

const ProgressChart: React.FC<{
  target: StandardsTarget;
  scale: ProficiencyScale;
  points: LevelSharePoint[];
  onSelectTarget?: (id: string) => void;
}> = ({ target, scale, points, onSelectTarget }) => {
  const [rawHover, setHover] = useState<number | null>(null);
  const hover = rawHover !== null && rawHover < points.length ? rawHover : null;
  const colors = levelColors(scale);
  const paths = bands(points, scale.levels.length);
  const xs = points.length === 1 ? [W / 2] : xsFor(points);
  const last = points[points.length - 1];
  const top = scale.levels[0].name;
  const active = hover === null ? null : points[hover];
  // The tooltip stays inside the chart: pinned left, centered or pinned right by where the crosshair is.
  const tipX = hover === null ? 0 : xs[hover] / W;
  const tipAt =
    tipX < 1 / 3
      ? { cls: 'left-0', style: undefined }
      : tipX > 2 / 3
        ? { cls: 'right-0', style: undefined }
        : { cls: '-translate-x-1/2', style: { left: `${tipX * 100}%` } };

  const nearest = (clientX: number, box: DOMRect) => {
    const x = ((clientX - box.left) / box.width) * W;
    let best = 0;
    xs.forEach((v, i) => {
      if (Math.abs(v - x) < Math.abs(xs[best] - x)) best = i;
    });
    return best;
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const from = hover ?? points.length - 1;
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    setHover(Math.min(points.length - 1, Math.max(0, from + step)));
  };

  return (
    <li className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1" title={target.label}>
          {onSelectTarget ? (
            <TextLinkButton
              anchor={tourFieldAttr(
                'analysis.progress-standard',
                'analysis',
                target.id
              )}
              onClick={() => onSelectTarget(target.id)}
              size="sm"
              underline
              className="block! max-w-full truncate text-left text-slate-900!"
            >
              {target.code}
            </TextLinkButton>
          ) : (
            <b className="block truncate text-sm text-slate-900">
              {target.code}
            </b>
          )}
        </span>
        <span className="whitespace-nowrap text-xs tabular-nums text-slate-600">
          <Private>
            <b className="text-sm text-slate-900">
              {pct(last.counts[0], last.n)}
            </b>
          </Private>{' '}
          {top}
        </span>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div
          aria-hidden
          className="flex h-28 flex-col justify-between text-right text-[11px] tabular-nums leading-none text-slate-500"
        >
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div
          role="img"
          tabIndex={0}
          aria-label={`${target.code}: ${pct(last.counts[0], last.n)} ${top} after ${points.length} ${points.length === 1 ? 'date' : 'dates'}`}
          className="relative h-28 touch-pan-y rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary"
          onPointerMove={(e) =>
            setHover(
              nearest(e.clientX, e.currentTarget.getBoundingClientRect())
            )
          }
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(points.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={onKey}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full overflow-visible rounded animate-chart-reveal motion-reduce:animate-none"
            aria-hidden
          >
            <line
              x1="0"
              x2={W}
              y1={H / 2}
              y2={H / 2}
              className="stroke-slate-200"
              vectorEffect="non-scaling-stroke"
            />
            {paths.map((d, level) => (
              <path
                key={level}
                d={d}
                fill={colors[level]}
                stroke="white"
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="[transition:d_250ms_cubic-bezier(0.77,0,0.175,1)] motion-reduce:transition-none"
              />
            ))}
          </svg>
          {active && hover !== null && (
            <>
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 w-px bg-slate-900"
                style={{ left: `${(xs[hover] / W) * 100}%` }}
              />
              <div
                className={`pointer-events-none absolute top-2 z-10 w-max max-w-[min(220px,100%)] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-lg ${tipAt.cls}`}
                style={tipAt.style}
              >
                <div className="font-semibold text-slate-900">
                  {day(active.at)}
                </div>
                <div className="truncate text-slate-500">
                  {active.titles.join(', ')}
                </div>
                <div className="text-slate-500">
                  <Private>
                    {active.n} of {active.total}
                  </Private>{' '}
                  assessed
                </div>
                <ul className="m-0 mt-1.5 flex list-none flex-col gap-0.5 p-0">
                  {scale.levels.map((l, i) => (
                    <li key={l.name} className="flex items-center gap-1.5">
                      <LevelGlyph
                        level={i}
                        count={scale.levels.length}
                        color={colors[i]}
                      />
                      <span className="flex-1">{l.name}</span>
                      <Private>
                        <b className="tabular-nums text-slate-900">
                          {active.counts[i]}
                        </b>
                      </Private>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
        <span />
        <div
          aria-hidden
          className="mt-1 flex justify-between text-[11px] text-slate-500"
        >
          <span>{day(points[0].at)}</span>
          {points.length > 1 && <span>{day(last.at)}</span>}
        </div>
      </div>
      <table className="sr-only">
        <caption>{target.code} levels by date</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Assessed</th>
            {scale.levels.map((l) => (
              <th key={l.name} scope="col">
                {l.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.at}>
              <th scope="row">{day(p.at)}</th>
              <td>
                <Private>
                  {p.n} of {p.total}
                </Private>
              </td>
              {p.counts.map((c, i) => (
                <td key={i}>
                  <Private>{c}</Private>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </li>
  );
};
