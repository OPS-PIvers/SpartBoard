import React, { useEffect, useRef } from 'react';
import { ScheduleItem, WidgetType } from '@/types';
import {
  GripVertical,
  Trash2,
  Timer,
  Link,
  CheckCircle2,
  Bell,
} from 'lucide-react';
import {
  DEFAULT_WARNING,
  WARNING_MINUTES,
  WARNING_SOUNDS,
} from '@/components/widgets/Schedule/blockWarning';
import { playTimerAlert, resumeAudio } from '@/utils/timeToolAudio';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  getTodayStr,
  getItemDurationSeconds,
  parseScheduleTimeSeconds,
} from '@/components/widgets/Schedule/utils';
import { Z_INDEX } from '@/config/zIndex';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';

/** Upper bound for the minutes field on a timer-mode duration input. */
const MAX_TIMER_MINUTES = 180;
/** Upper bound for the seconds field on a timer-mode duration input. */
const MAX_TIMER_SECONDS = 59;

const AVAILABLE_WIDGETS: { type: WidgetType; label: string }[] = [
  { type: 'time-tool', label: 'Timer' },
  { type: 'clock', label: 'Clock' },
  { type: 'poll', label: 'Poll' },
  { type: 'text', label: 'Text' },
  { type: 'traffic', label: 'Traffic Light' },
  { type: 'sound', label: 'Sound Level' },
  { type: 'checklist', label: 'Checklist' },
  { type: 'random', label: 'Randomizer' },
  { type: 'dice', label: 'Dice' },
  { type: 'drawing', label: 'Drawing' },
  { type: 'qr', label: 'QR Code' },
  { type: 'embed', label: 'Embed' },
  { type: 'webcam', label: 'Webcam' },
  { type: 'scoreboard', label: 'Scoreboard' },
  { type: 'weather', label: 'Weather' },
  { type: 'lunchCount', label: 'Lunch Count' },
];
// ── SortableScheduleItem ─────────────────────────────────────────────────────

interface SortableScheduleItemProps {
  item: ScheduleItem & { id: string };
  rowIndex?: number;
  widgetId?: string;
  widgetType?: string;
  onUpdate: (itemId: string, updates: Partial<ScheduleItem>) => void;
  onDelete: (itemId: string) => void;
  isExpanded: boolean;
  onToggleExpand: (itemId: string) => void;
  /** Focus this row's task field on mount — set for a just-added event. */
  autoFocus?: boolean;
  /** Show the block-warning controls (the Connections preview is on). */
  showWarning?: boolean;
}

export const SortableScheduleItem: React.FC<SortableScheduleItemProps> =
  React.memo((props) => {
    const {
      item,
      rowIndex,
      widgetId,
      widgetType,
      onUpdate,
      onDelete,
      isExpanded,
      onToggleExpand,
    } = props;
    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging,
    } = useSortable({ id: item.id });

    // Move keyboard focus into a freshly added row and pull it into view, so a
    // just-added event is immediately typeable. Focusing an element is DOM
    // synchronization, so an effect is the right tool; it runs on the mount of
    // a newly added item.
    const autoFocus = props.autoFocus ?? false;
    const taskInputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
      if (!autoFocus) return;
      const el = taskInputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest' });
    }, [autoFocus]);

    const style = {
      transform: CSS.Transform.toString(transform),
      transition,
      zIndex: isDragging ? Z_INDEX.itemDragging : undefined,
    };

    const showWarning = props.showWarning ?? false;
    const warning = item.warning;
    const hasLinked = (item.linkedWidgets ?? []).length > 0;
    const todayStr = getTodayStr();
    const isOneOff = !!item.oneOffDate;
    const isExpiredOneOff = isOneOff && (item.oneOffDate ?? '') < todayStr;
    const isTodayOneOff = isOneOff && item.oneOffDate === todayStr;
    const isUpcomingOneOff = isOneOff && !isExpiredOneOff && !isTodayOneOff;

    return (
      <div
        ref={setNodeRef}
        style={style}
        className={`bg-white border rounded-lg shadow-xs overflow-hidden ${
          isDragging
            ? 'border-blue-300 shadow-lg opacity-60'
            : 'border-slate-200'
        }`}
      >
        {/* Row 1: grip + task name + delete */}
        <div className="flex items-center gap-1.5 px-2 pt-2 pb-1">
          <div
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing p-1 text-slate-300 hover:text-slate-600 transition-colors shrink-0"
          >
            <GripVertical className="w-4 h-4" />
          </div>
          <input
            ref={taskInputRef}
            type="text"
            value={item.task}
            onChange={(e) => onUpdate(item.id, { task: e.target.value })}
            placeholder="Task name"
            {...(widgetType
              ? tourFieldAttr(
                  'widget-settings.schedule.event-name',
                  widgetType,
                  `event-${(rowIndex ?? 0) + 1}`
                )
              : {})}
            data-tour-widget={widgetId}
            className="flex-1 px-2 py-1.5 text-sm border border-slate-200 rounded-sm focus:border-blue-400 outline-hidden min-w-0"
          />
          {isOneOff && (
            <span
              className={`text-xxs px-1.5 py-0.5 rounded-full font-bold shrink-0 ${
                isExpiredOneOff
                  ? 'bg-slate-100 text-slate-400'
                  : isUpcomingOneOff
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-amber-100 text-amber-700'
              }`}
              title={
                isExpiredOneOff
                  ? `One-off: ${item.oneOffDate}`
                  : isUpcomingOneOff
                    ? `Upcoming: ${item.oneOffDate}`
                    : 'Today only'
              }
            >
              {isExpiredOneOff
                ? 'Expired'
                : isUpcomingOneOff
                  ? 'Upcoming'
                  : 'Today'}
            </span>
          )}
          <IconButton
            icon={<Trash2 className="w-3.5 h-3.5" />}
            label="Delete event"
            variant="danger-hover"
            size="sm"
            shape="tight"
            className="shrink-0"
            onClick={() => onDelete(item.id)}
            {...(widgetType
              ? tourFieldAttr(
                  'widget-settings.schedule.delete-event',
                  widgetType,
                  `event-${(rowIndex ?? 0) + 1}`
                )
              : {})}
            data-tour-widget={widgetId}
          />
        </div>
        {/* Row 2: times (clock) OR duration (timer) + toggles */}
        <div className="flex items-center gap-1.5 px-2 pb-2 pl-9">
          {item.mode === 'timer' ? (
            (() => {
              const total = getItemDurationSeconds(item);
              const minutes = Math.floor(total / 60);
              const seconds = total % 60;
              const writeDuration = (mins: number, secs: number) => {
                const safeMins = Math.max(
                  0,
                  Math.min(MAX_TIMER_MINUTES, Math.floor(mins) || 0)
                );
                const safeSecs = Math.max(
                  0,
                  Math.min(MAX_TIMER_SECONDS, Math.floor(secs) || 0)
                );
                onUpdate(item.id, {
                  durationSeconds: safeMins * 60 + safeSecs,
                });
              };
              return (
                <div
                  className="flex-1 min-w-0 flex items-center gap-1"
                  title="Timer duration (minutes : seconds)"
                >
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_TIMER_MINUTES}
                    value={minutes}
                    onChange={(e) =>
                      writeDuration(Number(e.target.value), seconds)
                    }
                    aria-label="Timer minutes"
                    {...(widgetType
                      ? tourFieldAttr(
                          'widget-settings.schedule.event-timer-minutes',
                          widgetType,
                          `event-${(rowIndex ?? 0) + 1}`
                        )
                      : {})}
                    data-tour-widget={widgetId}
                    className="w-14 min-w-0 px-1.5 py-1 text-xs text-center border border-slate-200 rounded-sm outline-hidden tabular-nums"
                  />
                  <span className="text-xs text-slate-400 font-semibold select-none">
                    :
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_TIMER_SECONDS}
                    value={seconds.toString().padStart(2, '0')}
                    onChange={(e) =>
                      writeDuration(minutes, Number(e.target.value))
                    }
                    aria-label="Timer seconds"
                    {...(widgetType
                      ? tourFieldAttr(
                          'widget-settings.schedule.event-timer-seconds',
                          widgetType,
                          `event-${(rowIndex ?? 0) + 1}`
                        )
                      : {})}
                    data-tour-widget={widgetId}
                    className="w-14 min-w-0 px-1.5 py-1 text-xs text-center border border-slate-200 rounded-sm outline-hidden tabular-nums"
                  />
                  <span className="text-xxs text-slate-400 uppercase tracking-wide ml-1">
                    min:sec
                  </span>
                </div>
              );
            })()
          ) : (
            <>
              <input
                type="time"
                {...(widgetType
                  ? tourFieldAttr(
                      'widget-settings.schedule.event-start-time',
                      widgetType,
                      `event-${(rowIndex ?? 0) + 1}`
                    )
                  : {})}
                data-tour-widget={widgetId}
                value={item.startTime ?? item.time ?? ''}
                onChange={(e) =>
                  onUpdate(item.id, {
                    startTime: e.target.value,
                    time: e.target.value,
                  })
                }
                className="flex-1 min-w-0 px-1.5 py-1 text-xs border border-slate-200 rounded-sm outline-hidden"
              />
              <input
                type="time"
                {...(widgetType
                  ? tourFieldAttr(
                      'widget-settings.schedule.event-end-time',
                      widgetType,
                      `event-${(rowIndex ?? 0) + 1}`
                    )
                  : {})}
                data-tour-widget={widgetId}
                value={item.endTime ?? ''}
                onChange={(e) => onUpdate(item.id, { endTime: e.target.value })}
                className="flex-1 min-w-0 px-1.5 py-1 text-xs border border-slate-200 rounded-sm outline-hidden"
              />
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (item.mode === 'timer') {
                // Timer → Clock: preserve existing startTime/endTime if present.
                onUpdate(item.id, { mode: 'clock' });
              } else {
                // Clock → Timer: seed durationSeconds from endTime-startTime if
                // unset so switching doesn't lose the user's prior window.
                const updates: Partial<ScheduleItem> = { mode: 'timer' };
                if (
                  typeof item.durationSeconds !== 'number' ||
                  item.durationSeconds <= 0
                ) {
                  const startSec = parseScheduleTimeSeconds(
                    item.startTime ?? item.time
                  );
                  const endSec = parseScheduleTimeSeconds(item.endTime);
                  if (startSec !== -1 && endSec !== -1 && endSec > startSec) {
                    updates.durationSeconds = endSec - startSec;
                  } else {
                    updates.durationSeconds = 0;
                  }
                }
                onUpdate(item.id, updates);
              }
            }}
            className={`p-1.5 rounded transition-colors shrink-0 ${
              item.mode === 'timer'
                ? 'text-indigo-500 bg-indigo-50'
                : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'
            }`}
            title={
              item.mode === 'timer'
                ? 'Timer mode — click for clock'
                : 'Clock mode — click for timer'
            }
            aria-pressed={item.mode === 'timer'}
            {...(widgetType
              ? tourFieldAttr(
                  'widget-settings.schedule.event-mode',
                  widgetType,
                  `event-${(rowIndex ?? 0) + 1}`
                )
              : {})}
            data-tour-widget={widgetId}
          >
            <Timer className="w-3.5 h-3.5" />
          </button>
          {showWarning && (
            <button
              type="button"
              onClick={() =>
                onUpdate(item.id, {
                  warning: warning ? undefined : { ...DEFAULT_WARNING },
                })
              }
              className={`p-1.5 rounded transition-colors shrink-0 ${
                warning
                  ? 'text-amber-600 bg-amber-50'
                  : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'
              }`}
              title="Warn before this ends"
              aria-label="Warn before this ends"
              aria-pressed={!!warning}
              {...(widgetType
                ? tourFieldAttr(
                    'widget-settings.schedule.event-warning',
                    widgetType,
                    `event-${(rowIndex ?? 0) + 1}`
                  )
                : {})}
              data-tour-widget={widgetId}
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleExpand(item.id)}
            className={`p-1.5 mr-1 rounded transition-colors shrink-0 ${
              hasLinked || isExpanded
                ? 'text-blue-500 bg-blue-50'
                : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100'
            }`}
            title="Auto-launch widget"
            aria-pressed={isExpanded}
            {...(widgetType
              ? tourFieldAttr(
                  'widget-settings.schedule.event-auto-launch',
                  widgetType,
                  `event-${(rowIndex ?? 0) + 1}`
                )
              : {})}
            data-tour-widget={widgetId}
          >
            <Link className="w-3.5 h-3.5" />
          </button>
        </div>

        {showWarning && warning && (
          <div className="flex items-center gap-1.5 px-2 pb-2 pl-9 text-xs text-slate-600">
            <select
              value={warning.minutes}
              onChange={(e) =>
                onUpdate(item.id, {
                  warning: { ...warning, minutes: Number(e.target.value) },
                })
              }
              aria-label="Minutes before the end"
              {...(widgetType
                ? tourFieldAttr(
                    'widget-settings.schedule.event-warning-minutes',
                    widgetType,
                    `event-${(rowIndex ?? 0) + 1}`
                  )
                : {})}
              data-tour-widget={widgetId}
              className="min-w-0 flex-1 px-1.5 py-1 border border-slate-200 rounded-sm outline-hidden"
            >
              {WARNING_MINUTES.map((m) => (
                <option key={m} value={m}>
                  {m} min before end
                </option>
              ))}
            </select>
            <select
              value={warning.sound ?? DEFAULT_WARNING.sound}
              onChange={(e) => {
                const sound = e.target.value;
                onUpdate(item.id, { warning: { ...warning, sound } });
                void resumeAudio().then(() => playTimerAlert(sound));
              }}
              aria-label="Warning sound"
              {...(widgetType
                ? tourFieldAttr(
                    'widget-settings.schedule.event-warning-sound',
                    widgetType,
                    `event-${(rowIndex ?? 0) + 1}`
                  )
                : {})}
              data-tour-widget={widgetId}
              className="min-w-0 flex-1 px-1.5 py-1 border border-slate-200 rounded-sm outline-hidden"
            >
              {WARNING_SOUNDS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Auto-launch expanded section */}
        {isExpanded && (
          <div className="border-t border-slate-100 px-3 py-2.5 bg-slate-50">
            <SectionLabel
              as="p"
              weight="semibold"
              tracking="wide"
              block={false}
              className="flex items-center gap-1 mb-2"
            >
              <Link className="w-3 h-3" /> Auto-Launch Widget
            </SectionLabel>
            <div className="grid grid-cols-3 gap-1.5">
              {AVAILABLE_WIDGETS.map((w) => {
                const linked = item.linkedWidgets ?? [];
                const isSelected = linked.includes(w.type);
                return (
                  <button
                    key={w.type}
                    type="button"
                    onClick={() => {
                      const newLinked = isSelected
                        ? linked.filter((t) => t !== w.type)
                        : [...linked, w.type];
                      onUpdate(item.id, { linkedWidgets: newLinked });
                    }}
                    className={`text-xxs px-2 py-1.5 rounded border flex items-center gap-1 transition-colors ${
                      isSelected
                        ? 'bg-blue-100 border-blue-300 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                    aria-pressed={isSelected}
                    {...(widgetType
                      ? tourFieldAttr(
                          'widget-settings.schedule.event-auto-launch-widget',
                          widgetType,
                          `event-${(rowIndex ?? 0) + 1}-${w.type}`
                        )
                      : {})}
                    data-tour-widget={widgetId}
                  >
                    {isSelected && (
                      <CheckCircle2 className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                    )}
                    {w.label}
                  </button>
                );
              })}
            </div>
            {hasLinked && (
              <p className="text-xxs text-slate-400 mt-2">
                Selected widgets launch automatically when this event starts.
              </p>
            )}
          </div>
        )}
      </div>
    );
  });

SortableScheduleItem.displayName = 'SortableScheduleItem';
