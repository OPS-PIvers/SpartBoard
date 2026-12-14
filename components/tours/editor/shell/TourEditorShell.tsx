import React, { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Circle,
  GripVertical,
  Loader2,
  MessageSquarePlus,
  MousePointerClick,
  PenLine,
  Play,
  Plus,
  Redo2,
  ScanSearch,
  Send,
  Undo2,
  X,
} from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { secondaryBtn } from '@/components/tours/tourButtons';
import {
  chromeRing,
  focusRing,
  headerBar,
  headerIconBtn,
  headerMuted,
  headerMutedDot,
  warnChip,
} from '@/components/common/lightChrome';
import { TourShellMenu } from './TourShellMenu';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { TourBlocker, TourMainState } from './tourMainAction';
import type {
  TourShellAdapter,
  TourShellNotice,
  TourShellStep,
  TourShellStepMenuItem,
} from './types';
import { Spinner } from '@/components/common/Spinner';

const MAIN_ICON: Record<TourMainState, typeof Play> = {
  write: PenLine,
  check: ScanSearch,
  publish: Send,
  published: Check,
};

const blockerText = (
  blocker: TourBlocker,
  t: ReturnType<typeof useTranslation>['t']
): string => {
  switch (blocker.kind) {
    case 'no-steps':
      return t('tours.shell.blocker_noSteps');
    case 'needs-text':
      return t('tours.shell.blocker_needsText', { count: blocker.count });
    case 'check-needed':
      return t('tours.shell.blocker_checkNeeded');
    case 'checking':
      return t('tours.shell.blocker_checking');
    case 'other':
      return blocker.label;
  }
};

/** Saved state, Draft / Published / Changed since publish, and the one thing in the way. */
export const TourShellStatus: React.FC<{ adapter: TourShellAdapter }> = ({
  adapter,
}) => {
  const { t } = useTranslation();
  const { saveState, publish, main } = adapter;
  const parts: { text: string; warn: boolean }[] = [];
  if (publish)
    parts.push({ text: t(`tours.shell.status_${publish}`), warn: false });
  if (adapter.statusNote)
    parts.push({
      text: adapter.statusNote.text,
      warn: adapter.statusNote.tone === 'warn',
    });
  if (main.blocker)
    parts.push({ text: blockerText(main.blocker, t), warn: true });
  return (
    <p
      aria-live="polite"
      data-testid="tour-shell-status"
      className={`flex min-w-0 items-center gap-1.5 text-xs ${headerMuted}`}
    >
      {saveState === 'conflict' || saveState === 'error' ? null : (
        <>
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              saveState === 'saving' ? headerMutedDot : 'bg-green-400'
            }`}
          />
          <span className="shrink-0">
            {t(saveState === 'saving' ? 'common.saving' : 'common.saved')}
          </span>
        </>
      )}
      {parts.map((part) => (
        <span
          key={part.text}
          className={`min-w-0 truncate ${part.warn ? 'text-amber-200' : ''}`}
        >
          <span aria-hidden="true" className="mr-1.5">
            ·
          </span>
          {part.text}
        </span>
      ))}
    </p>
  );
};

/** The main button: Write text, Check tour, Publish, then Published. */
export const TourShellMainButton: React.FC<{ adapter: TourShellAdapter }> = ({
  adapter,
}) => {
  const { t } = useTranslation();
  const { main, publishing, publish } = adapter;
  const Icon = publishing ? Loader2 : MAIN_ICON[main.state];
  // Published reads as done: a quiet chip with a green tick, not a greyed-out button.
  const done = main.state === 'published' && !publishing;
  const label = publishing
    ? t('tours.shell.main_publishing')
    : main.state === 'publish' && publish === 'changed'
      ? t('tours.shell.main_republish')
      : t(`tours.shell.main_${main.state}`);
  return (
    <button
      type="button"
      data-testid="tour-shell-main"
      data-state={main.state}
      disabled={main.disabled || publishing}
      onClick={() => adapter.onMain(main.state)}
      className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 ${
        done
          ? 'cursor-default bg-white/10 text-white'
          : 'bg-white text-brand-blue-dark hover:bg-brand-blue-lighter disabled:cursor-not-allowed disabled:opacity-50'
      }`}
      {...(adapter.anchors?.main ?? tourAttr('tour-editor.main'))}
    >
      <Icon
        className={`h-4 w-4 shrink-0 ${
          publishing ? 'animate-spin motion-reduce:animate-none' : ''
        } ${done ? 'text-green-300' : ''}`}
        aria-hidden="true"
      />
      <span className="truncate">{label}</span>
    </button>
  );
};

/** Title, status line, Play, the main button and ⋯; `chrome` holds the window's own buttons. */
export const TourShellHeader: React.FC<{
  adapter: TourShellAdapter;
  chrome?: React.ReactNode;
  alert?: React.ReactNode;
}> = ({ adapter, chrome, alert }) => {
  const { t } = useTranslation();
  const { undo } = adapter;
  const title = adapter.title.trim() || t('tours.welcomeTitle');
  return (
    <header
      data-testid="tour-shell-header"
      className={`flex flex-col gap-1 px-3 pb-2.5 pt-2 ${headerBar}`}
    >
      <div className="flex items-start gap-1">
        <h2
          title={title}
          className="line-clamp-2 min-w-0 flex-1 pt-1 wrap-break-word text-sm font-semibold text-white"
        >
          {title}
        </h2>
        {chrome}
      </div>
      <div className="flex min-h-6 items-center gap-1">
        <div className="min-w-0 flex-1">
          <TourShellStatus adapter={adapter} />
        </div>
        {undo && (
          <>
            <button
              type="button"
              onClick={undo.onUndo}
              disabled={!undo.canUndo}
              aria-label={t('glStudio.undo')}
              title={t('glStudio.undo')}
              className={`${headerIconBtn} -my-1 disabled:opacity-40`}
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={undo.onRedo}
              disabled={!undo.canRedo}
              aria-label={t('glStudio.redo')}
              title={t('glStudio.redo')}
              className={`${headerIconBtn} -my-1 disabled:opacity-40`}
            >
              <Redo2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {alert}
      <div className="mt-1 flex items-center gap-1.5">
        {adapter.onPlay && (
          <button
            type="button"
            onClick={adapter.onPlay}
            disabled={adapter.playDisabled}
            aria-label={t('tours.shell.play')}
            title={adapter.playHint ?? t('tours.shell.play')}
            data-testid="tour-shell-play"
            className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40"
            {...(adapter.anchors?.play ?? tourAttr('tour-editor.play'))}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        {adapter.onCheck && adapter.main.state !== 'check' && (
          <button
            type="button"
            onClick={adapter.onCheck}
            disabled={adapter.checkDisabled}
            aria-label={t('tours.shell.main_check')}
            title={adapter.checkHint ?? t('tours.shell.main_check')}
            data-testid="tour-shell-check"
            className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-40"
            {...(adapter.anchors?.check ?? tourAttr('tour-editor.check-again'))}
          >
            <ScanSearch className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <TourShellMainButton adapter={adapter} />
        <TourShellMenu
          items={adapter.menu}
          footer={adapter.menuFooter}
          anchor={adapter.anchors?.menu}
        />
      </div>
    </header>
  );
};

/** Where steps are added: Add step and Record steps, plus a kind's extra (Live: Pause). */
export const TourShellOutlineFoot: React.FC<{
  adapter: TourShellAdapter;
  extra?: React.ReactNode;
}> = ({ adapter, extra }) => {
  const { t } = useTranslation();
  if (
    !adapter.onAddStep &&
    !adapter.onAddMessage &&
    !adapter.onRecord &&
    !adapter.notice &&
    !extra
  )
    return null;
  return (
    <>
      {adapter.notice && (
        <ShellNotice key={adapter.notice.key} notice={adapter.notice} />
      )}
      <div
        data-testid="tour-shell-outline-foot"
        className="flex flex-wrap items-center gap-0.5 border-t border-slate-200 bg-slate-50 px-1 py-1"
      >
        {adapter.onAddStep && (
          <button
            type="button"
            onClick={adapter.onAddStep}
            className={`${secondaryBtn} flex items-center gap-1 whitespace-nowrap px-2`}
            {...(adapter.anchors?.['add-step'] ??
              tourAttr('tour-editor.add-step'))}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('tourPicker.addStep')}
          </button>
        )}
        {adapter.onAddMessage && (
          <button
            type="button"
            onClick={() => adapter.onAddMessage?.(adapter.steps.length)}
            className={`${secondaryBtn} flex items-center gap-1 whitespace-nowrap px-2`}
            {...adapter.anchors?.['add-message']}
          >
            <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            {adapter.addMessageLabel}
          </button>
        )}
        {adapter.onRecord && (
          <button
            type="button"
            onClick={adapter.onRecord}
            aria-pressed={adapter.recording}
            className={`${secondaryBtn} flex items-center gap-1 whitespace-nowrap px-2`}
            {...(adapter.anchors?.record ?? tourAttr('tour-editor.record'))}
          >
            <Circle className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            {adapter.recordLabel ?? t('tourPicker.recordFromHere')}
          </button>
        )}
        {extra}
      </div>
    </>
  );
};

const NOTICE_MS = 10_000;

/** A line that goes away by itself, with one action such as Undo. */
const ShellNotice: React.FC<{ notice: TourShellNotice }> = ({ notice }) => {
  const { t } = useTranslation();
  const dismiss = useEffectEvent(() => notice.onDismiss());
  useEffect(() => {
    const timer = window.setTimeout(dismiss, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      role="status"
      data-testid="tour-shell-notice"
      className="flex items-center gap-2 border-t border-slate-200 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
    >
      <span className="min-w-0 flex-1 truncate">{notice.text}</span>
      {notice.actionLabel && notice.onAction && (
        // no-tour-anchor: shows for a few seconds after a step is deleted
        <button
          type="button"
          onClick={notice.onAction}
          className="rounded-md px-2 py-0.5 text-brand-blue-lighter underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
        >
          {notice.actionLabel}
        </button>
      )}
      {/* no-tour-anchor: shows for a few seconds after a step is deleted */}
      <button
        type="button"
        onClick={notice.onDismiss}
        aria-label={t('common.close')}
        className="rounded-md p-0.5 text-slate-300 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};

/** Every step, the selected one open as its card; rows drag to reorder when the kind allows. */
export const TourShellOutline: React.FC<{ adapter: TourShellAdapter }> = ({
  adapter,
}) => {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const { steps, onMove } = adapter;
  const list = useRef<HTMLOListElement>(null);
  const dragging = useRef(false);
  const selectedId = steps[adapter.selected]?.id;
  // Keeps the selected row in view inside the outline, never while a row drags or a field has focus.
  useEffect(() => {
    const ol = list.current;
    if (!ol || !selectedId || dragging.current) return;
    const active = document.activeElement;
    if (
      active &&
      ol.contains(active) &&
      active.matches('input, textarea, select')
    )
      return;
    const row = Array.from(ol.children).find(
      (el) => el.getAttribute('data-step-id') === selectedId
    );
    if (!row) return;
    const box = ol.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const top = r.top - box.top;
    const below = r.bottom - box.bottom;
    const by = top < 0 ? top : below > 0 ? Math.min(below, top) : 0;
    if (by === 0) return;
    const still =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ol.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
  }, [selectedId]);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    dragging.current = false;
    if (!over || active.id === over.id || !onMove) return;
    const to = steps.findIndex((s) => s.id === over.id);
    if (to >= 0) onMove(String(active.id), to);
  };
  if (steps.length === 0) {
    return (
      <p className="flex-1 px-3 py-4 text-sm text-slate-500">
        {t('tours.editor.empty')}
      </p>
    );
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragStart={() => {
        dragging.current = true;
      }}
      onDragCancel={() => {
        dragging.current = false;
      }}
      onDragEnd={onDragEnd}
    >
      <SortableContext
        items={steps.map((s) => s.id)}
        strategy={verticalListSortingStrategy}
      >
        <ol
          ref={list}
          data-testid="tour-editor-outline"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1.5 pb-3 pt-1.5"
        >
          {steps.map((step, i) => (
            <React.Fragment key={step.id}>
              {i === 0 && <MessageGap index={0} adapter={adapter} />}
              <OutlineRow
                step={step}
                index={i}
                selected={i === adapter.selected}
                adapter={adapter}
              />
              {i < steps.length - 1 && (
                <MessageGap index={i + 1} adapter={adapter} />
              )}
            </React.Fragment>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
};

/** A thin strip between rows that adds a message there; its label shows on hover, focus and touch and never takes clicks from the rows. */
const MessageGap: React.FC<{ index: number; adapter: TourShellAdapter }> = ({
  index,
  adapter,
}) => {
  if (!adapter.onAddMessage) return null;
  return (
    <li
      data-testid="tour-editor-add-message-gap"
      className="relative h-1.5 shrink-0 touch:h-4"
    >
      {/* no-tour-anchor: repeats between every step; the Add a message button is the anchor */}
      <button
        type="button"
        onClick={() => adapter.onAddMessage?.(index)}
        aria-label={adapter.addMessageLabel}
        className={`group/gap absolute inset-x-1.5 inset-y-0 rounded-sm ${focusRing}`}
      >
        <span className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex h-4 -translate-y-1/2 items-center gap-2 bg-white/90 text-[11px] font-semibold text-brand-blue-primary opacity-0 group-hover/gap:opacity-100 group-focus-visible/gap:opacity-100 touch:opacity-100">
          <span className="h-px flex-1 bg-brand-blue-primary/30" />
          {adapter.addMessageLabel}
          <span className="h-px flex-1 bg-brand-blue-primary/30" />
        </span>
      </button>
    </li>
  );
};

const SUBTITLE_TONE: Record<
  NonNullable<TourShellStep['subtitle']>['tone'],
  string
> = {
  muted: 'text-slate-500',
  action: 'font-semibold text-brand-blue-primary',
  error: 'font-semibold text-brand-red-primary',
  warn: `mt-0.5 self-start py-0.5 font-semibold ${warnChip}`,
  busy: 'text-slate-500',
};

const OutlineRow: React.FC<{
  step: TourShellStep;
  index: number;
  selected: boolean;
  adapter: TourShellAdapter;
}> = ({ step, index, selected, adapter }) => {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.id, disabled: !adapter.onMove });
  const sub = step.subtitle;
  const { onMove } = adapter;
  const menu: TourShellStepMenuItem[] = [
    ...(onMove
      ? [
          {
            id: 'move-up',
            label: t('tours.editor.moveUp'),
            icon: ArrowUp,
            disabled: index === 0,
            onSelect: () => onMove(step.id, index - 1),
          },
          {
            id: 'move-down',
            label: t('tours.editor.moveDown'),
            icon: ArrowDown,
            disabled: index === adapter.steps.length - 1,
            onSelect: () => onMove(step.id, index + 1),
          },
        ]
      : []),
    ...(adapter.stepMenu?.(step.id, index) ?? []),
  ];
  return (
    <li
      ref={setNodeRef}
      data-testid="tour-editor-step"
      data-step-id={step.id}
      data-status={step.status}
      aria-current={selected ? 'step' : undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group rounded-xl ${
        selected ? `bg-brand-blue-lighter ring-1 ring-inset ${chromeRing}` : ''
      } ${isDragging ? 'relative z-10 bg-white shadow-lg' : ''}`}
    >
      <div className="flex items-start">
        <button
          type="button"
          onClick={() => adapter.onSelect(index)}
          className={`flex min-w-0 flex-1 items-start gap-2.5 rounded-xl px-1.5 py-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary/50 ${
            selected ? '' : 'hover:bg-slate-50'
          }`}
        >
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
              selected ? 'bg-brand-blue-primary text-white' : 'text-slate-400'
            }`}
          >
            {index + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              data-fallback={step.titleIsFallback ? '' : undefined}
              className={`wrap-break-word text-sm ${
                step.titleIsFallback
                  ? 'italic text-slate-500'
                  : selected
                    ? 'font-semibold text-slate-900'
                    : 'text-slate-700'
              }`}
            >
              {step.title}
            </span>
            {sub && (
              <span
                className={`flex items-start gap-1 text-xs ${SUBTITLE_TONE[sub.tone]}`}
              >
                {sub.tone === 'action' && (
                  <MousePointerClick
                    className="mt-0.5 h-3 w-3 shrink-0"
                    aria-hidden="true"
                  />
                )}
                {sub.tone === 'busy' && (
                  <Spinner
                    size="xxs"
                    className="mt-0.5 shrink-0 motion-reduce:animate-none"
                  />
                )}
                {(sub.tone === 'error' || sub.tone === 'warn') && (
                  <AlertTriangle
                    className="mt-0.5 h-3 w-3 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 wrap-break-word">{sub.text}</span>
              </span>
            )}
          </span>
        </button>
        {selected && adapter.rowAction?.(step.id)}
        {menu.length > 0 && (
          // no-tour-anchor: repeats on every step
          <OverflowMenu
            ariaLabel={t('tours.editor.stepMenu', { n: index + 1 })}
            triggerTestId="tour-step-menu"
            triggerClassName={`mt-1.5 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 ${focusRing}`}
            triggerStyle={{ width: 24, height: 24 }}
            iconStyle={{ width: 16, height: 16 }}
            items={menu.map((item) => ({
              id: item.id,
              label: item.label,
              icon: item.icon,
              onClick: item.onSelect,
              disabled: item.disabled,
              destructive: item.danger,
            }))}
          />
        )}
        {adapter.onMove && (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t('tours.editor.reorder', { n: index + 1 })}
            title={t('tours.editor.reorder', { n: index + 1 })}
            className={`mr-1 mt-1.5 cursor-grab touch-none rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing ${focusRing}`}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {selected && adapter.renderCard(step.id, index)}
    </li>
  );
};
