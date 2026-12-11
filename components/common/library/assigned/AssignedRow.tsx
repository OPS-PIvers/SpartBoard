import React, { useContext, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, Eye, Pause, Play } from 'lucide-react';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import type { LibraryMenuAction } from '../types';
import {
  CLASS_ACTION_LABEL,
  accessBadge,
  classActions,
  classBadge,
  classDetailText,
  detailText,
  type AccessBadge,
  type ClassActionKind,
} from './assignedWording';
import { AssignedCheckbox } from './AssignedBulk';
import { AssignedChip } from './AssignedChip';
import { publishChipOptions, statusChipOptions } from './assignedChips';
import { useAssignedRowSelect } from './assignedBulkContext';
import { AssignedFocusClassContext } from './assignedFilterContext';
import { useCountsWhenShown } from './assignedCounts';
import {
  namesByClassKey,
  hasWholeClasses,
  studentCountLabel,
  unnamedLabel,
  unplacedGroups,
  type PickedStudents,
} from '@/utils/assignedStudents';
import { PANEL_GRID } from './assignedGrid';
import { StudentNameList } from '@/components/common/StudentNameList';
import type { PeriodAccess } from '@/types';
import { StatusBadge } from '@/components/common/StatusBadge';

export interface AssignedRowProps {
  title: string;
  /** From `deriveAssignedStatus`; any assignment kind. */
  status: AssignedStatus;
  nowMs: number;
  /** The next-step button; `choose-class` rows show none, since the expanded row lists each class. */
  mainLabel: string | null;
  onMain: () => void;
  mainBadgeCount?: number;
  mainBadgeAriaLabel?: string;
  /** Replaces the derived grey text, e.g. for paper quizzes. */
  detail?: string;
  /** Colours the main button as this action; defaults to the derived one. */
  mainTone?: MainKind;
  /** False hides the per-class actions, e.g. for a paper quiz. */
  classControls?: boolean;
  /** False drops per-class turned-in counts, for kinds whose responses carry no class. */
  classCounts?: boolean;
  /** False where the kind has no pause, or for a view-only share. */
  canPause?: boolean;
  /** A null key acts on the whole single-line assignment (D15). */
  onClassAction: (kind: ClassActionKind, classKey: string | null) => void;
  /** Opens Results from the expanded row. */
  onResults?: () => void;
  /** Today's bell time for a Ready class, e.g. "9:55 to 10:40". */
  bellLabel?: (c: AssignedClass) => string | null;
  /** Shown under the classes: how it closes, the assigned date and join code. */
  footer?: string[];
  /** Extra inline items after the grey text (sync pill, skipped marker). */
  meta?: React.ReactNode;
  menuActions: LibraryMenuAction[];
  busy?: boolean;
  tourIndex: number;
  tourWidgetType: string;
  /** The Assignments hub marks the row its detail pane shows. */
  selected?: boolean;
  /** Clicking the row also picks it, as in the hub. */
  onSelect?: () => void;
  /** Tour anchor for the title when it picks the row. */
  selectAnchor?: TourAnchorAttrs;
  /** Drops turned-in counts the caller can't place in a class. */
  hideCounts?: boolean;
  /** A run that went to picked students names them under each class. */
  picked?: PickedStudents | null;
  /** The run's classes, to place each picked student. */
  periodAccess?: Record<string, Pick<PeriodAccess, 'rosterId'>>;
  /** The "N scheduled for later" count in the status line, given its tour anchor. */
  held?: ((anchor: TourAnchorAttrs) => React.ReactNode) | null;
  /** One class's scheduled students, with the names they replace in its assigned-student list. */
  heldIn?: (classKey: string) => {
    /** Rows under the class, one per scheduled student. */
    list?: React.ReactNode;
    /** Or a count in the class's status line that opens them. */
    count?: (anchor: TourAnchorAttrs) => React.ReactNode;
    names: readonly string[];
  } | null;
  /** How many are scheduled, so the line drops a student count that only repeats it. */
  heldCount?: number;
  /** Scheduled students no class of the run lists. */
  heldElsewhere?: React.ReactNode;
}

type MainKind = AssignedStatus['action']['kind'];
type Tint = MainKind | ClassActionKind;
const RING = 'ring-1 ring-inset';
const GREEN = `bg-emerald-50 text-emerald-700 ${RING} ring-emerald-200 hover:bg-emerald-100`;
const AMBER = `bg-amber-50 text-amber-800 ${RING} ring-amber-200 hover:bg-amber-100`;
const OUTLINE_BLUE = `bg-white text-brand-blue-primary ${RING} ring-brand-blue-light/40 hover:bg-brand-blue-lighter`;
const SOLID_BLUE = `bg-brand-blue-primary text-white ${RING} ring-brand-blue-primary hover:bg-brand-blue-dark`;
const RED = `bg-red-50 text-brand-red-primary ${RING} ring-red-200 hover:bg-red-100`;
// Monitor and Results both show the class's work, so they share a look.
const MONITOR = `bg-brand-blue-lighter text-brand-blue-primary ${RING} ring-brand-blue-light/30 hover:bg-brand-blue-lighter/60`;
// Publish is the one solid button, so it never reads as the amber Paused word.
const TINT: Record<Tint, string> = {
  open: GREEN,
  resume: GREEN,
  pause: AMBER,
  publish: SOLID_BLUE,
  close: `bg-slate-100 text-slate-700 ${RING} ring-slate-300 hover:bg-slate-200`,
  monitor: MONITOR,
  grade: RED,
  results: MONITOR,
  reopen: OUTLINE_BLUE,
  'choose-class': OUTLINE_BLUE,
};
const WORD: Record<AccessBadge['tone'], string> = {
  success: 'text-emerald-700',
  warn: 'text-amber-700',
  info: 'text-brand-blue-primary',
  scheduled: 'text-slate-600',
  neutral: 'text-slate-500',
};
// A closed chip reads slate-600 so it still looks tappable.
const CHIP_WORD: Record<AccessBadge['tone'], string> = {
  ...WORD,
  neutral: 'text-slate-600',
};
const TONE_ICON: Partial<Record<AccessBadge['tone'], typeof Clock>> = {
  warn: Pause,
  info: Play,
  scheduled: Clock,
};

const ICON = { width: 'min(14px, 4cqmin)', height: 'min(14px, 4cqmin)' };
const BTN =
  'whitespace-nowrap rounded-lg font-bold transition-colors active:scale-95 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_STYLE: React.CSSProperties = {
  paddingInline: 'min(6px, 1.4cqmin)',
  paddingBlock: 'min(6px, 1.4cqmin)',
  fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
};
const GREY_TEXT: React.CSSProperties = {
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
// Title, status word and grey text share the first three tracks in the row and in its panel.
const ROW_GRID = `grid items-center grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)_var(--asg-btn)_var(--asg-ic)_var(--asg-ic)] [@container(max-width:600px)]:grid-cols-[minmax(0,1fr)_var(--asg-btn)_var(--asg-ic)_var(--asg-ic)]`;
// The status word and grey text are two cells when wide and one wrapped line when narrow.
const STATUS_CELLS = `contents [@container(max-width:600px)]:col-span-full [@container(max-width:600px)]:row-start-2 [@container(max-width:600px)]:flex [@container(max-width:600px)]:flex-wrap [@container(max-width:600px)]:items-center`;

const StatusWord: React.FC<{ badge: AccessBadge }> = ({ badge }) => {
  const Icon = TONE_ICON[badge.tone];
  return (
    <span
      className={`flex min-w-0 items-center font-semibold ${WORD[badge.tone]}`}
      style={{ ...GREY_TEXT, gap: 'min(5px, 1.2cqmin)' }}
    >
      {badge.dot && (
        <span
          aria-hidden="true"
          className="shrink-0 rounded-full bg-current"
          style={{ width: 'min(6px, 1.5cqmin)', height: 'min(6px, 1.5cqmin)' }}
        />
      )}
      {Icon && (
        <Icon
          aria-hidden="true"
          className="shrink-0"
          strokeWidth={2.5}
          style={{
            width: 'min(12px, 3.4cqmin)',
            height: 'min(12px, 3.4cqmin)',
          }}
        />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{badge.label}</span>
    </span>
  );
};

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** One assignment on the Assigned tab: title, status word, grey text and the next step. */
export const AssignedRow: React.FC<AssignedRowProps> = ({
  title,
  status,
  nowMs,
  mainLabel,
  onMain,
  mainBadgeCount,
  mainBadgeAriaLabel,
  detail,
  onClassAction,
  onResults,
  classControls = true,
  classCounts = true,
  canPause = true,
  mainTone,
  bellLabel,
  footer,
  meta,
  menuActions,
  busy = false,
  tourIndex,
  tourWidgetType,
  selected = false,
  onSelect,
  selectAnchor,
  hideCounts = false,
  picked = null,
  periodAccess,
  held,
  heldIn,
  heldCount = 0,
  heldElsewhere,
}) => {
  const [expanded, setExpanded] = useState(false);
  const namesBy = picked ? namesByClassKey(picked, periodAccess) : {};
  const unplaced = picked ? unplacedGroups(picked, periodAccess) : [];
  const heldFor = (key: string) => heldIn?.(key) ?? null;
  // A scheduled student shows once, on their scheduled row, not again in the assigned list.
  const classNames = (key: string): string[] => {
    const left = [...(heldFor(key)?.names ?? [])];
    return (namesBy[key] ?? []).filter((n) => {
      const i = left.indexOf(n);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    });
  };
  const select = useAssignedRowSelect();
  const focusLabel = useContext(AssignedFocusClassContext);
  const rowKey = `row-${tourIndex + 1}`;
  const done = status.bucket === 'done';
  // A class filter makes the row describe that class.
  const focus =
    focusLabel && !status.singleLine
      ? status.classes.find((c) => c.label === focusLabel)
      : undefined;
  const wantsCounts = classCounts && !hideCounts;
  useCountsWhenShown(
    status.id,
    wantsCounts && (expanded || !!focus),
    status.countsKnown
  );
  const counts = wantsCounts && status.countsKnown;
  const badge = focus ? classBadge(focus) : accessBadge(status);
  const grey = focus
    ? classDetailText(focus, nowMs, bellLabel?.(focus) ?? null, counts)
    : (detail ?? detailText(status, nowMs, counts));
  const toggle = () => setExpanded((v) => !v);
  const pick = () => {
    if (select) return select.toggle();
    onSelect?.();
    toggle();
  };
  const focusKind: ClassActionKind | null = !focus
    ? null
    : focus.status === 'open'
      ? 'monitor'
      : focus.status === 'paused'
        ? 'resume'
        : focus.status === 'closed'
          ? null
          : 'open';
  // A closed class keeps the assignment's own next step: Grade, Publish or nothing.
  const hostMain =
    !focus ||
    (focus.status === 'closed' &&
      ['grade', 'publish'].includes(status.action.kind));
  // Expanding the row already lists each class with its Open button.
  const chooseClass = status.action.kind === 'choose-class' && !mainTone;
  const label = focusKind
    ? CLASS_ACTION_LABEL[focusKind]
    : hostMain && !chooseClass
      ? mainLabel
      : null;
  // The main button already opens Results, so the panel doesn't repeat it.
  const mainIsResults =
    !focusKind && !!label && !mainTone && status.action.kind === 'results';
  const tint: Tint = focusKind ?? mainTone ?? status.action.kind;
  const main = focusKind
    ? () => onClassAction(focusKind, focus?.key ?? null)
    : onMain;
  const vars = {
    '--asg-ic': 'min(30px, 8cqmin)',
    '--asg-gap': 'min(10px, 2.2cqmin)',
    '--asg-split': 'min(6px, 1.4cqmin)',
    '--asg-px': 'min(8px, 1.8cqmin)',
    '--asg-py': 'min(10px, 2.2cqmin)',
  } as React.CSSProperties;
  const open = expanded && !select;
  const chipInputs = {
    status,
    menuActions,
    onClassAction,
    classControls,
    canPause,
    rowKey,
    tourWidgetType,
  };
  const statusOptions = focus || select ? [] : statusChipOptions(chipInputs);
  const showStatusChip = statusOptions.some((x) => !x.selected);
  // Items stay in the ⋯ menu wherever their chip isn't shown, e.g. under a class filter.
  const kebab = menuActions.filter(
    (m) =>
      !(m.chip === 'status' && showStatusChip) &&
      !(m.chip === 'publish' && !select)
  );
  const publishChip = select
    ? null
    : publishChipOptions(menuActions, rowKey, tourWidgetType);
  // The publish chip says it, so the grey text doesn't repeat it.
  const greyText = publishChip
    ? grey
        ?.split(' · ')
        .filter((part) => part !== 'Scores published')
        .join(' · ')
    : grey;

  return (
    <div
      className={`border-b border-slate-200/60 last:border-b-0 [--asg-btn:min(144px,40cqmin)] [@container(max-width:600px)]:[--asg-btn:min(124px,36cqmin)] ${selected || select?.selected ? 'bg-brand-blue-lighter/40' : ''}`}
      aria-current={selected || undefined}
      style={{ ...vars, padding: 'var(--asg-py) var(--asg-px)' }}
      aria-busy={busy || undefined}
    >
      <div className="flex items-center" style={{ gap: 'var(--asg-gap)' }}>
        {select && (
          <AssignedCheckbox
            state={select.selected ? 'on' : 'off'}
            onToggle={select.toggle}
            label={`Select ${title}`}
            anchor={tourFieldAttr(
              'library-shell.assigned-select-row',
              tourWidgetType,
              rowKey
            )}
          />
        )}
        {/* no-tour-anchor: same toggle as the classes button at the end of the row */}
        <div
          className={`min-w-0 flex-1 cursor-pointer ${ROW_GRID}`}
          style={{ columnGap: 'var(--asg-gap)', rowGap: 'min(4px, 1cqmin)' }}
          onClick={pick}
        >
          <div
            className={`min-w-0 [overflow-wrap:anywhere] ${done ? 'font-semibold text-slate-500' : 'font-bold text-brand-blue-dark'}`}
            style={{
              fontSize:
                'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
              lineHeight: 1.3,
            }}
            {...(onSelect
              ? {
                  ...selectAnchor,
                  role: 'button',
                  tabIndex: 0,
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    pick();
                  },
                }
              : {})}
          >
            {title}
          </div>
          <div className={STATUS_CELLS} style={{ gap: 'min(8px, 2cqmin)' }}>
            {showStatusChip ? (
              <div className="flex min-w-0" onClick={stop}>
                <AssignedChip
                  label={badge.label}
                  textClass={CHIP_WORD[badge.tone]}
                  icon={TONE_ICON[badge.tone] ?? null}
                  dot={badge.dot}
                  options={statusOptions}
                  ariaLabel={`Status of ${title}`}
                  anchor={tourFieldAttr(
                    'library-shell.assigned-status',
                    tourWidgetType,
                    rowKey
                  )}
                  disabled={busy}
                />
              </div>
            ) : (
              <StatusWord badge={badge} />
            )}
            <div
              className="flex min-w-0 flex-wrap items-center text-slate-500 tabular-nums [&>*+*]:before:mr-[min(8px,2cqmin)] [&>*+*]:before:content-['·']"
              style={{
                ...GREY_TEXT,
                columnGap: 'min(8px, 2cqmin)',
                rowGap: 'min(4px, 1cqmin)',
              }}
            >
              {publishChip && (
                <div className="flex min-w-0" onClick={stop}>
                  <AssignedChip
                    label={
                      publishChip.published
                        ? 'Scores published'
                        : 'Not published'
                    }
                    textClass={
                      publishChip.published
                        ? 'text-brand-blue-primary'
                        : 'text-slate-600'
                    }
                    icon={publishChip.published ? Eye : null}
                    options={publishChip.options}
                    footer={publishChip.footer}
                    ariaLabel={`Scores for ${title}`}
                    anchor={tourFieldAttr(
                      'library-shell.assigned-publish',
                      tourWidgetType,
                      rowKey
                    )}
                    disabled={busy}
                  />
                </div>
              )}
              {greyText && <span className="min-w-0">{greyText}</span>}
              {picked &&
                !hasWholeClasses(picked) &&
                !(held && heldCount === picked.count) && (
                  <span>{studentCountLabel(picked.count)}</span>
                )}
              {held && (
                <span className="inline-flex min-w-0" onClick={stop}>
                  {held(
                    tourFieldAttr(
                      'library-shell.assigned-held-toggle',
                      tourWidgetType,
                      rowKey
                    )
                  )}
                </span>
              )}
              {meta}
            </div>
          </div>
          <div
            className={`relative flex justify-end [@container(max-width:600px)]:col-start-2 [@container(max-width:600px)]:row-start-1`}
            onClick={stop}
          >
            {label && !select && (
              <>
                <button
                  type="button"
                  onClick={main}
                  disabled={busy}
                  {...tourFieldAttr(
                    'library-shell.archive-primary-action',
                    tourWidgetType,
                    rowKey
                  )}
                  className={`w-full ${BTN} ${TINT[tint]}`}
                  style={BTN_STYLE}
                >
                  {label}
                  {!focusKind &&
                    mainBadgeCount != null &&
                    mainBadgeCount > 0 && (
                      <span className="sr-only">, {mainBadgeAriaLabel}</span>
                    )}
                </button>
                {!focusKind && mainBadgeCount != null && mainBadgeCount > 0 && (
                  <StatusBadge
                    tone="danger"
                    solid
                    count
                    aria-hidden
                    className="pointer-events-none absolute -right-1.5 -top-1.5 ring-1 ring-white"
                  >
                    {mainBadgeCount}
                  </StatusBadge>
                )}
              </>
            )}
          </div>
          <div
            className={`flex justify-center [@container(max-width:600px)]:col-start-3 [@container(max-width:600px)]:row-start-1`}
            onClick={stop}
          >
            {!select && (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={expanded}
                aria-label={`Details for ${title}`}
                title="Details"
                {...tourFieldAttr(
                  'library-shell.assigned-classes',
                  tourWidgetType,
                  rowKey
                )}
                className="touch-target-expand relative flex shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-blue-primary"
                style={{ width: 'var(--asg-ic)', height: 'var(--asg-ic)' }}
              >
                {expanded ? (
                  <ChevronUp style={ICON} />
                ) : (
                  <ChevronDown style={ICON} />
                )}
              </button>
            )}
          </div>
          <div
            className={`flex justify-center [@container(max-width:600px)]:col-start-4 [@container(max-width:600px)]:row-start-1`}
            onClick={stop}
          >
            {!select && kebab.length > 0 && (
              <OverflowMenu
                items={kebab}
                {...libraryMenuProps({
                  rowKey,
                  widgetType: tourWidgetType,
                  archive: true,
                })}
              />
            )}
          </div>
        </div>
      </div>

      {open && (
        <div
          className="border-t border-slate-200 bg-slate-50"
          style={{
            margin:
              'var(--asg-py) calc(-1 * var(--asg-px)) calc(-1 * var(--asg-py))',
            padding: 'min(4px, 1cqmin) var(--asg-px) min(6px, 1.4cqmin)',
          }}
        >
          {status.classes.map((c, ci) => {
            const text = classDetailText(
              c,
              nowMs,
              bellLabel?.(c) ?? null,
              counts
            );
            const actions = classControls
              ? classActions(c.status).filter((k) => k !== 'pause' || canPause)
              : [];
            return (
              <div
                key={c.key}
                className={`border-b border-slate-200/70 ${PANEL_GRID}`}
                style={{
                  columnGap: 'var(--asg-gap)',
                  rowGap: 'min(4px, 1cqmin)',
                  padding: 'min(7px, 1.6cqmin) 0',
                }}
              >
                <div
                  className="min-w-0 font-semibold text-brand-blue-dark [overflow-wrap:anywhere]"
                  style={{
                    fontSize:
                      'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    paddingLeft: 'min(14px, 3.2cqmin)',
                  }}
                >
                  {c.label ||
                    (picked && !hasWholeClasses(picked)
                      ? studentCountLabel(picked.count)
                      : 'All students')}
                </div>
                <div
                  className={STATUS_CELLS}
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingLeft: 'min(14px, 3.2cqmin)',
                  }}
                >
                  <StatusWord badge={classBadge(c)} />
                  <div
                    className="flex min-w-0 flex-wrap items-center text-slate-500 tabular-nums [&>*+*]:before:mr-[min(8px,2cqmin)] [&>*+*]:before:content-['·']"
                    style={{ ...GREY_TEXT, columnGap: 'min(8px, 2cqmin)' }}
                  >
                    {text && <span>{text}</span>}
                    {heldFor(c.key)?.count && (
                      <span className="inline-flex min-w-0">
                        {heldFor(c.key)?.count?.(
                          tourFieldAttr(
                            'library-shell.assigned-held-toggle',
                            tourWidgetType,
                            `${rowKey}-class-${ci + 1}`
                          )
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`flex items-center [@container(max-width:600px)]:col-start-2 [@container(max-width:600px)]:row-start-1`}
                  style={{ gap: 'var(--asg-split)', width: 'var(--asg-btn)' }}
                >
                  {actions.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onClassAction(kind, status.singleLine ? null : c.key)
                      }
                      {...tourFieldAttr(
                        'library-shell.assigned-class-action',
                        tourWidgetType,
                        `${kind}-${ci + 1}`
                      )}
                      className={`min-w-0 flex-1 ${BTN} ${TINT[kind]}`}
                      style={{ ...BTN_STYLE, paddingInline: 0 }}
                    >
                      {CLASS_ACTION_LABEL[kind]}
                    </button>
                  ))}
                </div>
                {classNames(c.key).length > 0 && (
                  <StudentNameList
                    names={classNames(c.key)}
                    aria-label={c.label || undefined}
                    className="col-span-full"
                    style={{
                      ...GREY_TEXT,
                      marginLeft: 'min(14px, 3.2cqmin)',
                    }}
                  />
                )}
                {heldFor(c.key)?.list && (
                  <div className="col-span-full">{heldFor(c.key)?.list}</div>
                )}
              </div>
            );
          })}
          {heldElsewhere && (
            <div
              className="border-b border-slate-200/70"
              style={{ padding: 'min(7px, 1.6cqmin) 0' }}
            >
              {heldElsewhere}
            </div>
          )}
          {picked && (unplaced.length > 0 || picked.unnamed > 0) && (
            <div
              className="flex flex-col border-b border-slate-200/70"
              style={{
                ...GREY_TEXT,
                gap: 'min(6px, 1.4cqmin)',
                padding:
                  'min(7px, 1.6cqmin) 0 min(7px, 1.6cqmin) min(14px, 3.2cqmin)',
              }}
            >
              {unplaced.map((g, gi) => (
                <div key={`${gi}-${g.label}`}>
                  <div
                    className="font-semibold text-brand-blue-dark [overflow-wrap:anywhere]"
                    style={{
                      fontSize:
                        'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {g.label}
                  </div>
                  <StudentNameList
                    names={g.names}
                    aria-label={g.label}
                    style={GREY_TEXT}
                  />
                </div>
              ))}
              {picked.unnamed > 0 && (
                <p className="text-slate-500">{unnamedLabel(picked.unnamed)}</p>
              )}
            </div>
          )}
          <div
            className={PANEL_GRID}
            style={{
              columnGap: 'var(--asg-gap)',
              padding: 'min(7px, 1.6cqmin) 0',
            }}
          >
            <p
              className={`col-span-3 min-w-0 text-slate-500 [@container(max-width:600px)]:col-span-full`}
              style={{ ...GREY_TEXT, paddingLeft: 'min(14px, 3.2cqmin)' }}
            >
              {footer?.join(' · ')}
            </p>
            <div
              className="flex [@container(max-width:600px)]:col-start-2"
              style={{ width: 'var(--asg-btn)' }}
            >
              {onResults && !mainIsResults && (
                <button
                  type="button"
                  onClick={onResults}
                  {...tourFieldAttr(
                    'library-shell.assigned-results',
                    tourWidgetType,
                    rowKey
                  )}
                  className={`w-full ${BTN} ${TINT.results}`}
                  style={BTN_STYLE}
                >
                  Results
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
