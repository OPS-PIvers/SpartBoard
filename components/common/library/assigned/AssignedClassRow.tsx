import React from 'react';
import { Pause } from 'lucide-react';
import { Button, type ButtonVariant } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import type { LibraryMenuAction } from '../types';
import type { ClassMainTone, ClassProgress } from './assignedSplitModel';

/** The status pill beside a class or assignment name; not-yet-open classes have none. */
export type RowPill = 'open' | 'paused' | 'closed' | null;

export interface AssignedClassRowProps {
  /** The class in the Quiz view, the assignment in the Class view. */
  title: string;
  pill: RowPill;
  progress: ClassProgress;
  /** The row's one button; tapping the row does the same. */
  main: { label: string; onClick: () => void; tone: ClassMainTone } | null;
  menuActions: LibraryMenuAction[];
  busy?: boolean;
  /** Extra items beside the pill, such as the scheduled students count. */
  meta?: React.ReactNode;
  tourIndex: number;
  tourWidgetType: string;
}

const PILL: Record<Exclude<RowPill, null>, { label: string; cls: string }> = {
  open: {
    label: 'Open',
    cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  paused: {
    label: 'Paused',
    cls: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  closed: {
    label: 'Closed',
    cls: 'bg-slate-100 text-slate-600 ring-slate-200',
  },
};
const VARIANT: Record<ClassMainTone, ButtonVariant> = {
  warn: 'warning',
  primary: 'primary',
  outline: 'outline',
};
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
const SMALL: React.CSSProperties = {
  fontSize: 'calc(min(11.5px, 3.3cqmin) * var(--widget-text-scale, 1))',
};
// Wide: one line with fixed bar and button columns. Narrow: the bar drops to its own line.
const GRID =
  "grid items-center [grid-template-areas:'name_bar_btn_menu'] [grid-template-columns:minmax(0,1fr)_min(240px,30cqw)_minmax(min(112px,26cqmin),auto)_auto] [@container(max-width:560px)]:[grid-template-areas:'name_btn_menu'_'bar_bar_bar'] [@container(max-width:560px)]:[grid-template-columns:minmax(0,1fr)_minmax(min(112px,26cqmin),auto)_auto]";

const Pill: React.FC<{ pill: Exclude<RowPill, null> }> = ({ pill }) => (
  <span
    className={`inline-flex shrink-0 items-center rounded-full font-semibold ring-1 ring-inset ${PILL[pill].cls}`}
    style={{
      ...SMALL,
      gap: 'min(4px, 1cqmin)',
      padding: 'min(1px, 0.3cqmin) min(8px, 2cqmin)',
    }}
  >
    {pill === 'open' && (
      <span
        aria-hidden="true"
        className="shrink-0 rounded-full bg-current"
        style={{ width: 'min(6px, 1.6cqmin)', height: 'min(6px, 1.6cqmin)' }}
      />
    )}
    {pill === 'paused' && (
      <Pause
        aria-hidden="true"
        strokeWidth={2.5}
        style={{ width: 'min(11px, 3cqmin)', height: 'min(11px, 3cqmin)' }}
      />
    )}
    {PILL[pill].label}
  </span>
);

const pct = (n: number, of: number) => `${of > 0 ? (n / of) * 100 : 0}%`;

/** Submitted, working and not started as one bar, or the class's timing before it opens. */
export const ProgressColumn: React.FC<{ progress: ClassProgress }> = ({
  progress: p,
}) => {
  if (p.kind === 'none') return null;
  if (p.kind === 'text')
    return (
      <span className="block text-slate-500" style={TEXT}>
        {p.text}
      </span>
    );
  const whole = p.total ?? Math.max(p.submitted + p.working, 1);
  const labels: string[] = p.closed
    ? [
        p.toGrade ? `${p.toGrade} to grade` : null,
        p.avgPct != null ? `Avg ${p.avgPct}%` : null,
      ].filter((x): x is string => !!x)
    : [];
  const words =
    labels.length > 0
      ? labels
      : p.closed
        ? [
            p.total != null
              ? `${p.submitted} of ${p.total} submitted`
              : `${p.submitted} submitted`,
          ]
        : [
            `${p.submitted} submitted`,
            `${p.working} working`,
            ...(p.notStarted != null ? [`${p.notStarted} not started`] : []),
          ];
  return (
    <span className="flex flex-col" style={{ gap: 'min(4px, 1cqmin)' }}>
      <span
        aria-hidden="true"
        className="flex overflow-hidden rounded-full bg-slate-200"
        style={{ height: 'min(8px, 2cqmin)' }}
      >
        <span
          className={p.closed ? 'bg-slate-400' : 'bg-emerald-500'}
          style={{ width: pct(p.submitted, whole) }}
        />
        {!p.closed && (
          <span
            className="bg-sky-300"
            style={{ width: pct(p.working, whole) }}
          />
        )}
      </span>
      <span
        className="flex flex-wrap justify-between text-slate-500 tabular-nums"
        style={{ ...SMALL, columnGap: 'min(8px, 2cqmin)' }}
      >
        {words.map((w) => (
          <span key={w} className="whitespace-nowrap">
            {w}
          </span>
        ))}
      </span>
    </span>
  );
};

/** One class of one assignment: name and pill, a fixed progress column, one button and a menu. */
export const AssignedClassRow: React.FC<AssignedClassRowProps> = ({
  title,
  pill,
  progress,
  main,
  menuActions,
  busy = false,
  meta,
  tourIndex,
  tourWidgetType,
}) => {
  const rowKey = `row-${tourIndex + 1}`;
  return (
    <div
      className="group relative border-b border-slate-200/60 last:border-b-0"
      style={{ padding: 'min(10px, 2.2cqmin) min(4px, 1cqmin)' }}
      aria-busy={busy || undefined}
    >
      {main && (
        // no-tour-anchor: a row-wide tap area that repeats the main button, which tours point at.
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={main.onClick}
          disabled={busy}
          className="absolute inset-0 cursor-pointer disabled:cursor-default"
        />
      )}
      <div
        className={GRID}
        style={{
          columnGap: 'min(12px, 2.6cqmin)',
          rowGap: 'min(6px, 1.4cqmin)',
        }}
      >
        <span
          className="flex min-w-0 flex-wrap items-center [grid-area:name]"
          style={{
            columnGap: 'min(8px, 1.8cqmin)',
            rowGap: 'min(2px, 0.5cqmin)',
          }}
        >
          <span
            className={`font-bold text-slate-800 [overflow-wrap:anywhere] ${main ? 'group-hover:text-brand-blue-primary' : ''}`}
            style={{
              fontSize:
                'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
              lineHeight: 1.3,
            }}
          >
            {title}
          </span>
          {pill && <Pill pill={pill} />}
          {meta && (
            // Hides itself when the meta renders nothing.
            <span
              className="relative z-[1] inline-flex items-center text-slate-500 empty:hidden"
              style={{ ...TEXT, gap: '0.3em' }}
            >
              {meta}
            </span>
          )}
        </span>
        <span className="min-w-0 [grid-area:bar]">
          <ProgressColumn progress={progress} />
        </span>
        <span className="relative z-[1] flex justify-end [grid-area:btn]">
          {main && (
            <Button
              type="button"
              onClick={main.onClick}
              disabled={busy}
              aria-label={`${main.label} ${title}`}
              variant={VARIANT[main.tone]}
              {...tourFieldAttr(
                'library-shell.assigned-class-main',
                tourWidgetType,
                rowKey
              )}
              textCase="sentence"
              size="sm"
              className="whitespace-nowrap"
              style={{
                ...TEXT,
                padding: 'min(8px, 1.8cqmin) min(14px, 3cqmin)',
              }}
            >
              {main.label}
            </Button>
          )}
        </span>
        {menuActions.length > 0 ? (
          <span className="relative z-[1] [grid-area:menu]">
            <OverflowMenu
              items={menuActions}
              {...libraryMenuProps({
                rowKey,
                widgetType: tourWidgetType,
                archive: true,
              })}
            />
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="[grid-area:menu]"
            style={{ width: 'min(30px, 8cqmin)' }}
          />
        )}
      </div>
    </div>
  );
};
