import React, { useState } from 'react';
import type { ProficiencyScale } from '@/utils/gradebook/gradebookCore';
import { tourFieldAttr } from '@/config/tourAnchors';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { Private } from '@/components/gradebook/Private';
import { LevelLegend } from './LevelLegend';
import {
  leveledScores,
  shownScore,
  levelColors,
  textOnFill,
  type StandardsStudent,
  type StandardsTarget,
} from './levels';

interface LevelBarsProps {
  scale: ProficiencyScale;
  targets: StandardsTarget[];
  students: StandardsStudent[];
  value: (uid: string, targetId: string) => number | null;
  onSelectTarget?: (id: string) => void;
  onSelectStudent?: (uid: string) => void;
  empty?: string;
}

/** One bar per standard split by level; selecting a segment lists its students, lowest first. */
export const LevelBars: React.FC<LevelBarsProps> = ({
  scale,
  targets,
  students,
  value,
  onSelectTarget,
  onSelectStudent,
  empty = 'No tagged evidence yet.',
}) => {
  const [open, setOpen] = useState<{ target: string; level: number } | null>(
    null
  );
  if (targets.length === 0 || students.length === 0) {
    return <div className="text-xs text-slate-500">{empty}</div>;
  }
  const ramp = levelColors(scale);
  const top = scale.levels[0].name;
  return (
    <div className="flex flex-col gap-4">
      <LevelLegend scale={scale} />
      <ul className="m-0 flex list-none flex-col p-0">
        {targets.map((t) => {
          const list = leveledScores(students, t.id, value, scale);
          const counts = scale.levels.map(
            (_, i) => list.filter((x) => x.level === i).length
          );
          const picked = open?.target === t.id ? open.level : null;
          const firstShown = counts.findIndex((c) => c > 0);
          const names =
            picked === null
              ? []
              : list
                  .filter((x) => x.level === picked)
                  .sort((a, b) => a.value - b.value);
          return (
            <li
              key={t.id}
              className="border-t border-slate-100 py-3 first:border-t-0"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(64px,140px)_minmax(0,1fr)_auto]">
                <span className="min-w-0" title={t.label}>
                  {onSelectTarget ? (
                    <TextLinkButton
                      anchor={tourFieldAttr(
                        'analysis.level-standard',
                        'analysis',
                        t.id
                      )}
                      onClick={() => onSelectTarget(t.id)}
                      size="sm"
                      underline
                      className="block! max-w-full truncate text-left text-slate-900!"
                    >
                      {t.code}
                    </TextLinkButton>
                  ) : (
                    <b className="block truncate text-sm text-slate-900">
                      {t.code}
                    </b>
                  )}
                  {t.label !== t.code && (
                    <span className="block truncate text-xs text-slate-500">
                      {t.label}
                    </span>
                  )}
                </span>
                <div className="order-3 col-span-2 flex h-8 overflow-hidden rounded animate-chart-reveal motion-reduce:animate-none sm:order-none sm:col-span-1">
                  {list.length === 0 ? (
                    <span className="flex-1 bg-slate-100" />
                  ) : (
                    counts.map((c, i) => (
                      // Every level keeps its segment, so a filter change grows and shrinks it in place.
                      <button
                        key={i}
                        type="button"
                        {...(c > 0
                          ? tourFieldAttr(
                              'analysis.level-segment',
                              'analysis',
                              `${t.id}:${i}`
                            )
                          : {})}
                        disabled={c === 0}
                        aria-hidden={c === 0 || undefined}
                        tabIndex={c === 0 ? -1 : undefined}
                        aria-expanded={c === 0 ? undefined : picked === i}
                        aria-label={`${t.code} ${scale.levels[i].name}: ${c} of ${list.length}`}
                        title={`${scale.levels[i].name}: ${c} of ${list.length}`}
                        onClick={() =>
                          setOpen(
                            picked === i ? null : { target: t.id, level: i }
                          )
                        }
                        className={`grid place-items-center overflow-hidden text-xs font-semibold tabular-nums transition-[flex-grow,min-width,opacity] duration-250 ease-[cubic-bezier(0.77,0,0.175,1)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue-primary motion-reduce:transition-none ${textOnFill(ramp[i])} ${picked !== null && picked !== i ? 'opacity-35' : ''}`}
                        style={{
                          flexGrow: c,
                          flexBasis: 0,
                          minWidth: c === 0 ? 0 : 28,
                          background: ramp[i],
                          borderLeft:
                            c === 0 || i === firstShown
                              ? undefined
                              : '2px solid white',
                        }}
                      >
                        {c > 0 && <Private>{c}</Private>}
                      </button>
                    ))
                  )}
                </div>
                <span className="whitespace-nowrap text-right text-xs tabular-nums text-slate-600">
                  <Private>
                    <b className="text-sm text-slate-900">{counts[0]}</b> of{' '}
                    {list.length}
                  </Private>{' '}
                  {top}
                </span>
              </div>
              {picked !== null && (
                <ul className="m-0 mt-3 grid list-none grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-6 p-0 sm:pl-[156px]">
                  {names.map((x) => (
                    <li
                      key={x.uid}
                      className="flex min-w-0 items-center justify-between gap-3 border-b border-slate-100 py-1.5 text-sm"
                    >
                      <button
                        type="button"
                        {...tourFieldAttr(
                          'analysis.level-student',
                          'analysis',
                          x.uid
                        )}
                        onClick={() => onSelectStudent?.(x.uid)}
                        className="min-w-0 truncate text-left text-slate-800 hover:text-brand-blue-primary hover:underline"
                      >
                        <Private>{x.name}</Private>
                      </button>
                      <span className="tabular-nums text-slate-500">
                        <Private>{shownScore(x.value, scale)}</Private>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
