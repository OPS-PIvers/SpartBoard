import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  ClipboardCheck,
  Eye,
  Lock,
  Pause,
  Play,
  PowerOff,
  RotateCcw,
  ChartColumn,
  DoorClosed,
  type LucideIcon,
} from 'lucide-react';
import { Button, type ButtonVariant } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { ClassProgress, ClassSlotKind } from './assignedSplitModel';

/** The status pill beside a class or assignment name; not-yet-open classes have none. */
export type RowPill = 'open' | 'paused' | 'closed' | null;

export interface AssignedClassRowProps {
  /** The class in the Quiz view, the assignment in the Class view. */
  title: string;
  pill: RowPill;
  progress: ClassProgress;
  /** The three fixed action slots; null leaves the slot empty so columns line up. */
  actions: readonly (RowAction | null)[];
  /** One text button in place of the slots, e.g. a share's Copy link. */
  single?: { label: string; onClick: () => void } | null;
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
export interface RowAction {
  kind: ClassSlotKind;
  label: string;
  onClick: () => void;
}

/** Close looks nothing like Pause: its own icon and color. */
type CloseStyle = 'power' | 'lock' | 'door';
const CLOSE_STYLE: Record<
  CloseStyle,
  { icon: LucideIcon; variant: ButtonVariant }
> = {
  power: { icon: PowerOff, variant: 'dark' },
  lock: { icon: Lock, variant: 'danger' },
  door: { icon: DoorClosed, variant: 'secondary' },
};
const CLOSE_OPTION: CloseStyle = 'lock';

// Paul's Assigned colors (#6236) on shared Button variants: go green, look blue, grade red.
const LOOK: Record<
  ClassSlotKind,
  { icon: LucideIcon; variant: ButtonVariant }
> = {
  open: { icon: Play, variant: 'success' },
  resume: { icon: Play, variant: 'success' },
  pause: { icon: Pause, variant: 'outline' },
  reopen: { icon: RotateCcw, variant: 'outline' },
  monitor: { icon: Eye, variant: 'primary' },
  results: { icon: ChartColumn, variant: 'primary' },
  grade: { icon: ClipboardCheck, variant: 'danger-solid' },
  close: CLOSE_STYLE[CLOSE_OPTION],
};
// Literal anchor calls so the tour anchor scan finds each one.
const anchorFor = (kind: ClassSlotKind, widgetType: string, rowKey: string) =>
  kind === 'close'
    ? tourFieldAttr('library-shell.assigned-class-close', widgetType, rowKey)
    : kind === 'monitor' || kind === 'results' || kind === 'grade'
      ? tourFieldAttr('library-shell.assigned-class-main', widgetType, rowKey)
      : tourFieldAttr('library-shell.assigned-class-start', widgetType, rowKey);
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
const SMALL: React.CSSProperties = {
  fontSize: 'calc(min(11.5px, 3.3cqmin) * var(--widget-text-scale, 1))',
};
// Name and buttons on one line, the meter on its own line under them at every size.
const GRID =
  "grid items-center [grid-template-areas:'name_btn'_'bar_bar'] [grid-template-columns:minmax(0,1fr)_auto]";
const WORDS = '[text-box:trim-both_cap_alphabetic]';
const NAME_GAP = 'min(8px, 1.8cqmin)';
const COL_GAP = 'min(12px, 2.6cqmin)';
const TITLE: React.CSSProperties = {
  fontSize: 'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
  lineHeight: 1.3,
};

/** True when the class name and pill would not fit on one line beside the labeled buttons. */
const useIconOnly = (
  row: React.RefObject<HTMLDivElement | null>,
  probe: React.RefObject<HTMLDivElement | null>,
  measured: boolean
): boolean => {
  const [iconOnly, setIconOnly] = useState(false);
  useLayoutEffect(() => {
    const rowEl = row.current;
    const probeEl = probe.current;
    if (!rowEl || !probeEl) return;
    const check = () => {
      const [name, gap, btns] = Array.from(probeEl.children) as HTMLElement[];
      const need = name.offsetWidth + gap.offsetWidth + btns.offsetWidth;
      setIconOnly(need > rowEl.clientWidth);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(rowEl);
    ro.observe(probeEl);
    return () => ro.disconnect();
  }, [row, probe, measured]);
  return iconOnly;
};
const ICON: React.CSSProperties = {
  width: 'min(13px, 3.5cqmin)',
  height: 'min(13px, 3.5cqmin)',
  flexShrink: 0,
};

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

/** Not started, working and submitted as one bar in the monitor's order, or the class's timing before it opens. */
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
            ...(p.notStarted != null ? [`${p.notStarted} not started`] : []),
            `${p.working} working`,
            `${p.submitted} submitted`,
          ];
  return (
    <span className="flex flex-col" style={{ gap: 'min(4px, 1cqmin)' }}>
      {/* Open bars fill from the right so each color sits over its label. */}
      <span
        aria-hidden="true"
        className={`flex overflow-hidden ${p.closed ? '' : 'justify-end'} rounded-full bg-slate-200`}
        style={{ height: 'min(8px, 2cqmin)' }}
      >
        {!p.closed && (
          <span
            className="bg-sky-300"
            style={{ width: pct(p.working, whole) }}
          />
        )}
        <span
          className={p.closed ? 'bg-slate-400' : 'bg-emerald-500'}
          style={{ width: pct(p.submitted, whole) }}
        />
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

/** One class of one assignment: name and pill, a fixed progress column and its action slots. */
export const AssignedClassRow: React.FC<AssignedClassRowProps> = ({
  title,
  pill,
  progress,
  actions,
  single,
  busy = false,
  meta,
  tourIndex,
  tourWidgetType,
}) => {
  const rowKey = `row-${tourIndex + 1}`;
  const grid = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const iconOnly = useIconOnly(grid, probe, !single);
  // Tapping the row opens the class's work; it never opens, pauses or reopens a class.
  const tap =
    single ??
    actions.find(
      (a) =>
        a?.kind === 'monitor' || a?.kind === 'results' || a?.kind === 'grade'
    ) ??
    null;
  return (
    <div
      className="group relative [container:arow/inline-size] border-b border-slate-200/60 last:border-b-0"
      style={{ padding: 'min(10px, 2.2cqmin) min(4px, 1cqmin)' }}
      aria-busy={busy || undefined}
    >
      {tap && (
        // no-tour-anchor: a row-wide tap area that repeats a slot button, which tours point at.
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={tap.onClick}
          disabled={busy}
          className="absolute inset-0 cursor-pointer disabled:cursor-default"
        />
      )}
      {!single && (
        // Unseen copy of the name and the labeled buttons, measured to decide when the words must go.
        <div
          aria-hidden="true"
          inert
          className="invisible pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            ref={probe}
            className="flex w-max items-center whitespace-nowrap"
          >
            <span
              className="flex items-center font-bold"
              style={{ ...TITLE, gap: NAME_GAP }}
            >
              {title}
              {pill && <Pill pill={pill} />}
            </span>
            <span style={{ width: COL_GAP }} />
            <span className="flex" style={{ gap: 'min(6px, 1.4cqmin)' }}>
              {actions.map((a) =>
                a ? (
                  <SlotButton
                    key={a.kind}
                    action={a}
                    title={title}
                    busy={busy}
                    iconOnly={false}
                  />
                ) : null
              )}
            </span>
          </div>
        </div>
      )}
      <div
        ref={grid}
        className={GRID}
        style={{
          columnGap: COL_GAP,
          rowGap: 'min(6px, 1.4cqmin)',
        }}
      >
        <span
          className="flex min-w-0 flex-wrap items-center [grid-area:name]"
          style={{
            columnGap: NAME_GAP,
            rowGap: 'min(2px, 0.5cqmin)',
          }}
        >
          <span
            className={`font-bold text-slate-800 [overflow-wrap:anywhere] ${tap ? 'group-hover:text-brand-blue-primary' : ''}`}
            style={TITLE}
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
        <span
          className="relative z-[1] flex justify-end [grid-area:btn]"
          style={{ gap: 'min(6px, 1.4cqmin)' }}
        >
          {single ? (
            <Button
              type="button"
              onClick={single.onClick}
              disabled={busy}
              aria-label={`${single.label} ${title}`}
              variant="outline"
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
              <span className="[text-box:trim-both_cap_alphabetic]">
                {single.label}
              </span>
            </Button>
          ) : (
            actions.map((a) =>
              a ? (
                <SlotButton
                  key={a.kind}
                  action={a}
                  title={title}
                  busy={busy}
                  iconOnly={iconOnly}
                  anchor={anchorFor(a.kind, tourWidgetType, rowKey)}
                />
              ) : null
            )
          )}
        </span>
      </div>
    </div>
  );
};

const SlotButton: React.FC<{
  action: RowAction;
  title: string;
  busy: boolean;
  iconOnly: boolean;
  anchor?: ReturnType<typeof tourFieldAttr>;
}> = ({ action, title, busy, iconOnly, anchor }) => {
  const { icon: Icon, variant } = LOOK[action.kind];
  return (
    <Button
      type="button"
      onClick={action.onClick}
      disabled={busy}
      aria-label={`${action.label} ${title}`}
      title={action.label}
      variant={variant}
      {...anchor}
      textCase="sentence"
      size="sm"
      icon={<Icon aria-hidden="true" strokeWidth={2.25} style={ICON} />}
      className="whitespace-nowrap"
      style={{
        ...SMALL,
        gap: 'min(5px, 1.2cqmin)',
        padding: iconOnly
          ? 'min(5px, 1.2cqmin)'
          : 'min(5px, 1.2cqmin) min(8px, 1.8cqmin)',
      }}
    >
      <span className={iconOnly ? 'sr-only' : WORDS}>{action.label}</span>
    </Button>
  );
};
