import React from 'react';
import { useTranslation } from 'react-i18next';
import { ScheduleItem } from '@/types';
import { Circle, CheckCircle2, Timer } from 'lucide-react';
import {
  EXPANDED_ROW_MAX_HEIGHT_CQH,
  formatCountdown,
  formatScheduleTime,
  scheduleSize,
} from '@/components/widgets/Schedule/utils';
import { hexToRgba } from '@/utils/styles';
import { tourFieldAttr } from '@/config/tourAnchors';

interface CountdownDisplayProps {
  /** Seconds remaining to display. Pass the full duration to render a frozen "waiting" state. */
  remainingSeconds: number;
  /** Full duration of the countdown in seconds (used for the progress bar). */
  totalSeconds: number;
  /** When true, the progress bar is shown at 100% and marked idle (no live tick). */
  isIdle?: boolean;
  color?: string;
}

/**
 * Pure countdown display – no internal timer, driven by parent-computed
 * `remainingSeconds`. When the parent passes the full duration (e.g. because
 * the event hasn't become active yet), the display stays frozen.
 *
 * NOTE: Cross-midnight events (e.g. startTime "23:00" → endTime "01:00") are
 * not supported. The Schedule widget is designed for same-day classroom
 * schedules where all times fall within a single calendar day.
 */
export const CountdownDisplay: React.FC<CountdownDisplayProps> = ({
  remainingSeconds,
  totalSeconds,
  isIdle = false,
  color,
}) => {
  const rem = Math.max(0, remainingSeconds);
  const total = Math.max(0, totalSeconds);
  const progress = total > 0 ? rem / total : 0;

  return (
    <div className="flex flex-col w-full" style={{ gap: scheduleSize(0.8, 4) }}>
      <span
        className={color ? undefined : 'text-indigo-400'}
        style={{
          color,
          fontSize: `calc(${scheduleSize(6, 24)} * var(--widget-text-scale, 1))`,
          fontVariantNumeric: 'tabular-nums',
          opacity: isIdle ? 0.6 : 1,
        }}
      >
        {formatCountdown(rem)}
      </span>
      <div
        className={`w-full rounded-full overflow-hidden ${color ? '' : 'bg-slate-200'}`}
        style={{
          height: scheduleSize(1.2, 5),
          backgroundColor: color
            ? `color-mix(in srgb, ${color} 20%, transparent)`
            : undefined,
        }}
      >
        <div
          className={`h-full rounded-full ${color ? '' : 'bg-indigo-400'}`}
          style={{
            backgroundColor: color,
            width: `${Math.max(0, Math.min(100, progress * 100))}%`,
            transition: 'width 1s linear',
            opacity: isIdle ? 0.5 : 1,
          }}
        />
      </div>
    </div>
  );
};

export interface ScheduleRowProps {
  item: ScheduleItem;
  index: number;
  onToggle: (idx: number) => void;
  onStartTimer?: (item: ScheduleItem) => void;
  cardOpacity: number;
  cardColor: string;
  /** Whether to display times in 24-hour format. Mirrors the linked Clock widget setting; defaults to false (12-hour). */
  format24: boolean;
  /** Seconds since midnight from the parent's shared ticker. */
  nowSeconds: number;
  /** Whether this is the currently active schedule item. */
  isActive: boolean;
  /** Computed effective start time (seconds since midnight); -1 if idle. */
  effectiveStartSec: number;
  /** Computed effective end time (seconds since midnight); -1 if idle. */
  effectiveEndSec: number;
  /** True when a timer-mode item has no anchor to chain from. */
  isIdle: boolean;
  /** Duration in seconds for timer-mode items (ignored for clock-mode items). */
  durationSeconds: number;
  /**
   * When true, this row renders its full title wrapped over multiple lines
   * instead of a single truncated line. Font size is unchanged — only the row's
   * height grows. Derived from `computeFocusIndex`, which is intentionally
   * distinct from `isActive`.
   */
  isExpanded?: boolean;
  textScale?: number;
  fontColor?: string;
  lines?: boolean;
}

const areScheduleRowPropsEqual = (
  prev: ScheduleRowProps,
  next: ScheduleRowProps
) => {
  // Check primitive/stable props equality
  if (prev.index !== next.index) return false;
  if (prev.isActive !== next.isActive) return false;
  if (prev.isExpanded !== next.isExpanded) return false;
  if (prev.onToggle !== next.onToggle) return false;
  if (prev.onStartTimer !== next.onStartTimer) return false;
  if (prev.cardOpacity !== next.cardOpacity) return false;
  if (prev.cardColor !== next.cardColor) return false;
  if (prev.format24 !== next.format24) return false;
  if (prev.textScale !== next.textScale) return false;
  if (prev.fontColor !== next.fontColor) return false;
  if (prev.lines !== next.lines) return false;
  if (prev.effectiveStartSec !== next.effectiveStartSec) return false;
  if (prev.effectiveEndSec !== next.effectiveEndSec) return false;
  if (prev.isIdle !== next.isIdle) return false;
  if (prev.durationSeconds !== next.durationSeconds) return false;

  // Optimized manual comparison for `item` object (ScheduleItem) instead of JSON.stringify
  // to avoid serialization overhead on every tick.
  const prevItem = prev.item;
  const nextItem = next.item;

  if (prevItem.id !== nextItem.id) return false;
  if (prevItem.time !== nextItem.time) return false;
  if (prevItem.task !== nextItem.task) return false;
  if (prevItem.done !== nextItem.done) return false;
  if (prevItem.mode !== nextItem.mode) return false;
  if (prevItem.startTime !== nextItem.startTime) return false;
  if (prevItem.endTime !== nextItem.endTime) return false;
  if (prevItem.durationSeconds !== nextItem.durationSeconds) return false;

  // Compare linkedWidgets array shallowly
  if (prevItem.linkedWidgets !== nextItem.linkedWidgets) {
    if (!prevItem.linkedWidgets || !nextItem.linkedWidgets) return false;
    if (prevItem.linkedWidgets.length !== nextItem.linkedWidgets.length)
      return false;
    for (let i = 0; i < prevItem.linkedWidgets.length; i++) {
      if (prevItem.linkedWidgets[i] !== nextItem.linkedWidgets[i]) return false;
    }
  }

  // Optimized check for `nowSeconds`:
  // Only re-render if the item is actively ticking (timer mode, within its
  // chained window, not idle, not done). Otherwise `nowSeconds` changes
  // have no visual effect and can be safely ignored.
  //
  // We allow one extra second past `effectiveEndSec` so a browser-throttled
  // tick can still drive the final "0:00" frame: if the previous render
  // landed at `effectiveEndSec - 1` (showing "0:01") and the next tick
  // arrives at `effectiveEndSec + 1`, we still need to re-render to clear
  // the stale countdown.
  const isActivelyTicking =
    next.item.mode === 'timer' &&
    !next.item.done &&
    !next.isIdle &&
    next.effectiveStartSec !== -1 &&
    next.effectiveEndSec !== -1 &&
    next.nowSeconds >= next.effectiveStartSec &&
    next.nowSeconds <= next.effectiveEndSec + 1;

  if (isActivelyTicking) {
    return prev.nowSeconds === next.nowSeconds;
  }

  return true;
};

export const ScheduleRow = React.memo<ScheduleRowProps>(function ScheduleRow({
  item,
  index,
  onToggle,
  onStartTimer,
  cardOpacity,
  cardColor,
  format24,
  nowSeconds,
  isActive,
  effectiveStartSec,
  effectiveEndSec,
  isIdle,
  durationSeconds,
  isExpanded = false,
  textScale = 1,
  fontColor: fontColorProp = '#334155',
  lines = false,
}) {
  // Lines style shows the active row as a solid brand-blue band with white text.
  const solid = lines && isActive;
  const fontColor = solid ? '#ffffff' : fontColorProp;
  const { t } = useTranslation();

  // Use the user-selected card color. Done items get a neutral gray tint.
  const bgColor = item.done
    ? hexToRgba('#cbd5e1', cardOpacity) // slate-300
    : hexToRgba(cardColor, cardOpacity);

  // Timer-mode: show a countdown-style display whenever the item is a timer
  // and not yet marked done. We display the duration frozen until the chain
  // reaches this item, then tick live until the chain moves past it.
  const isTimerMode = item.mode === 'timer' && !item.done;
  const hasAnchor =
    !isIdle && effectiveStartSec !== -1 && effectiveEndSec !== -1;
  const isBeforeActive = hasAnchor && nowSeconds < effectiveStartSec;
  const isAfterEnd = hasAnchor && nowSeconds >= effectiveEndSec;

  let countdownRemaining = durationSeconds;
  let countdownIsIdle = true;
  if (isTimerMode && hasAnchor) {
    if (isBeforeActive) {
      countdownRemaining = durationSeconds;
      countdownIsIdle = true;
    } else if (isAfterEnd) {
      countdownRemaining = 0;
      countdownIsIdle = false;
    } else {
      countdownRemaining = Math.max(0, effectiveEndSec - nowSeconds);
      countdownIsIdle = false;
    }
  } else if (isTimerMode && !hasAnchor) {
    // Idle timer-mode (no anchor): show full duration frozen.
    countdownRemaining = durationSeconds;
    countdownIsIdle = true;
  }

  const showCountdown = isTimerMode && durationSeconds > 0;

  // Rows size to their content so all events are visible when the widget is
  // tall enough. Auto-scroll keeps the active item in view.
  const rowStyle =
    lines && !isActive
      ? {
          flex: '1 0 auto',
          minHeight: scheduleSize(18, 72),
          backgroundColor: 'transparent',
          borderTop:
            index === 0
              ? undefined
              : `1px solid color-mix(in srgb, ${fontColor} 14%, transparent)`,
        }
      : {
          flex: '1 0 auto',
          minHeight: scheduleSize(18, 72),
          backgroundColor: bgColor,
          // Active rows get a thicker accent border; width set inline so it can use
          // the same clamp()-based sizing (Tailwind arbitrary values can't hold the
          // commas/spaces a clamp() expression needs). border-style:solid comes from
          // Tailwind's preflight, so only the width + color need setting here.
          borderWidth: isActive ? scheduleSize(1.5, 6) : '1px',
        };
  const activeLinesStyle = {
    flex: '1 0 auto',
    minHeight: scheduleSize(18, 72),
    // Thin white rules keep the band visible on cards close to brand blue.
    borderTopWidth: '2px',
    borderBottomWidth: '2px',
    // Sit over the next row's hairline so the band edge stays clean.
    marginBottom: '-1px',
  };

  // Timer-start icon: strictly mode-aware so the button only appears when
  // handleStartTimer can actually launch something. Clock-mode needs a valid
  // endTime (remaining = endTime - now). Timer-mode needs a positive
  // duration. Without this check a stale `durationSeconds` left on a
  // clock-mode item would render a clickable button that does nothing.
  const canLaunchStandaloneTimer =
    !!onStartTimer &&
    (item.mode === 'timer' ? durationSeconds > 0 : !!item.endTime);
  const timerLaunchLabel =
    item.mode === 'timer'
      ? t('widgets.schedule.startTimerUntil', {
          time: formatCountdown(durationSeconds),
        })
      : t('widgets.schedule.startTimerUntil', {
          time: item.endTime ?? '',
        });

  return (
    <div
      className={`w-full flex items-center transition-all relative snap-start overflow-hidden ${
        lines
          ? isActive
            ? 'bg-brand-blue-primary border-white z-10'
            : ''
          : `rounded-2xl ${
              isActive
                ? 'border-brand-blue-primary shadow-md z-10'
                : 'border-slate-200 shadow-xs'
            }`
      }`}
      style={lines && isActive ? activeLinesStyle : rowStyle}
    >
      {isActive && (
        <div
          className={`absolute top-0 right-0 font-black uppercase tracking-widest z-20 ${solid ? 'bg-white text-brand-blue-primary' : 'bg-brand-blue-primary text-white'}`}
          style={{
            fontSize: `calc(${scheduleSize(2.5 * textScale, 10 * textScale)} * var(--widget-text-scale, 1))`,
            padding: `${scheduleSize(1, 4)} ${scheduleSize(2, 8)}`,
            borderBottomLeftRadius: lines ? undefined : scheduleSize(3, 12),
          }}
        >
          Now
        </div>
      )}
      <button
        onClick={() => onToggle(index)}
        {...tourFieldAttr(
          'schedule.toggle-item',
          'schedule',
          isActive ? 'active' : `row-${index + 1}`
        )}
        className="flex items-center flex-1 min-w-0 h-full"
        style={{ gap: scheduleSize(3, 16), padding: scheduleSize(3, 16) }}
      >
        {item.done ? (
          <CheckCircle2
            className="text-green-500 shrink-0"
            style={{
              width: scheduleSize(8, 32),
              height: scheduleSize(8, 32),
            }}
          />
        ) : (
          <Circle
            className="shrink-0 opacity-50"
            style={{
              color: fontColor,
              width: scheduleSize(8, 32),
              height: scheduleSize(8, 32),
            }}
          />
        )}
        <div
          className="flex flex-row flex-wrap items-baseline content-center justify-start min-w-0 flex-1 min-h-0"
          style={{ columnGap: scheduleSize(3, 16) }}
        >
          {showCountdown ? (
            <CountdownDisplay
              remainingSeconds={countdownRemaining}
              totalSeconds={durationSeconds}
              isIdle={countdownIsIdle}
              color={fontColor}
            />
          ) : (
            <span
              className={`font-black leading-none whitespace-nowrap shrink-0 ${item.done ? 'text-slate-400' : 'text-indigo-400'}`}
              style={{
                fontSize: `calc(${scheduleSize(6 * textScale, 24 * textScale)} * var(--widget-text-scale, 1))`,
                color: !item.done || solid ? fontColor : undefined,
              }}
            >
              {formatScheduleTime(item.startTime ?? item.time, format24)}
            </span>
          )}
          <span
            className={`font-black leading-tight text-left min-w-0 ${
              isExpanded
                ? 'wrap-break-word overflow-y-auto no-scrollbar'
                : 'truncate'
            } ${item.done ? 'text-slate-400 line-through' : 'text-slate-700'}`}
            style={{
              fontSize: `calc(${scheduleSize(10 * textScale, 36 * textScale)} * var(--widget-text-scale, 1))`,
              flex: '1 1 8em',
              color: !item.done || solid ? fontColor : undefined,
              // Cap the expanded row so a pathologically long title scrolls
              // inside the row rather than pushing every other event off-screen.
              maxHeight: isExpanded
                ? `${EXPANDED_ROW_MAX_HEIGHT_CQH}cqh`
                : undefined,
            }}
          >
            {item.task}
          </span>
        </div>
      </button>
      {canLaunchStandaloneTimer && (
        <button
          onClick={() => onStartTimer?.(item)}
          className={`shrink-0 ${item.done ? '' : 'opacity-50'} hover:opacity-100 hover:bg-black/5 rounded-lg transition`}
          style={{
            color: item.done ? '#64748b' : fontColor,
            padding: scheduleSize(1, 4),
            marginRight: scheduleSize(2.5, 12),
          }}
          title={timerLaunchLabel}
          aria-label={timerLaunchLabel}
          {...tourFieldAttr(
            'schedule.start-timer',
            'schedule',
            isActive ? 'active' : `row-${index + 1}`
          )}
        >
          <Timer
            className="shrink-0"
            style={{
              width: scheduleSize(7, 28),
              height: scheduleSize(7, 28),
            }}
          />
        </button>
      )}
    </div>
  );
}, areScheduleRowPropsEqual);

ScheduleRow.displayName = 'ScheduleRow';
