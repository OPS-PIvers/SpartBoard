import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { useTranslation } from 'react-i18next';
import { WidgetData, TimeToolConfig } from '@/types';
import { clockStateOf } from '@/utils/timeToolClock';
import {
  useDashboardCanvasStateGetter,
  useGlobalStyle,
} from '@/context/dashboardCanvasStore';
import { useTimeTool } from './useTimeTool';
import { useHoldAccelerate } from './useHoldAccelerate';
import {
  Play,
  Pause,
  RotateCcw,
  Check,
  Delete,
  Plus,
  Minus,
  Music,
} from 'lucide-react';
import { STANDARD_COLORS } from '@/config/colors';
import { TIME_TOOL_MAX_DURATION_SECONDS } from '@/config/timeTool';
import { WidgetLayout } from '../WidgetLayout';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { followerIds } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { LaunchLinkedWidgetButton } from '@/components/connections/LaunchLinkedWidgetButton';

// ─── Helpers ────────────────────────────────────────────────────────────────

const PRESETS = [60, 180, 300] as const;

const presetLabel = (s: number) => (s >= 60 ? `${s / 60}m` : `${s}s`);

const DEFAULT_ADJUST_STEP_SECONDS = 60;

const CORNER_BOTTOM_PX = 16;
// The window's corner resize grip covers the inner 24px, so the side inset keeps the button (and its 44px hit area) clear of it.
const cornerSideInset = (size: number): number => Math.max(26, 46 - size / 2);
const MIN_CTRL_PX = 24;
const MAX_CTRL_PX = 56;

// Largest square that fits in a bottom corner without touching the visual ring (outer radius 101/220 of 96% of the short side).
const ringCornerFit = (w: number, h: number): number => {
  const clearance = (101 / 220) * 0.96 * Math.min(w, h) + 4;
  let lo = 0;
  let hi = Math.min(w, h) / 2;
  for (let i = 0; i < 16; i++) {
    const s = (lo + hi) / 2;
    const dx = Math.max(0, w / 2 - cornerSideInset(s) - s);
    const dy = Math.max(0, h / 2 - CORNER_BOTTOM_PX - s);
    if (Math.hypot(dx, dy) >= clearance) lo = s;
    else hi = s;
  }
  return lo;
};

const ringCtrlSizes = (w: number, h: number) => {
  const center = Math.max(
    MIN_CTRL_PX,
    Math.min(0.12 * Math.min(w, h), MAX_CTRL_PX)
  );
  const fit = ringCornerFit(w, h);
  // Too small to clear the ring, the +/- buttons join play/reset inside it.
  const inCorners = fit >= MIN_CTRL_PX;
  const corner = inCorners ? Math.min(center, fit) : center;
  return {
    center: Math.round(center),
    corner: Math.round(corner),
    inCorners,
  };
};

// ─── Adjust Button ──────────────────────────────────────────────────────────

const AdjustButton: React.FC<{
  sign: 1 | -1;
  step: number;
  disabled?: boolean;
  ariaLabel: string;
  onAdjust: (deltaSeconds: number) => void;
  anchor?: ReturnType<typeof tourAttr>;
  size: string;
  expandHitArea: boolean;
}> = ({
  sign,
  step,
  disabled,
  ariaLabel,
  onAdjust,
  anchor,
  size,
  expandHitArea,
}) => {
  const handlers = useHoldAccelerate((multiplier) => {
    if (disabled) return;
    onAdjust(sign * step * multiplier);
  });

  const Icon = sign === 1 ? Plus : Minus;

  return (
    <button
      type="button"
      {...anchor}
      aria-label={ariaLabel}
      disabled={disabled}
      onPointerDown={handlers.onPointerDown}
      onPointerUp={handlers.onPointerUp}
      onPointerCancel={handlers.onPointerCancel}
      onPointerLeave={handlers.onPointerLeave}
      onKeyDown={handlers.onKeyDown}
      className={`flex flex-col items-center justify-center bg-slate-200/40 text-slate-500 transition-all select-none touch-none active:scale-95 hover:bg-slate-300/60 hover:text-slate-700 ${
        expandHitArea ? 'relative touch-target-expand' : ''
      } ${disabled ? 'opacity-30 cursor-not-allowed' : ''}`}
      style={{
        width: size,
        height: size,
        fontSize: size,
        borderRadius: '0.3em',
        padding: '0.08em',
        gap: '0.03em',
      }}
    >
      <Icon style={{ width: '0.42em', height: '0.42em' }} strokeWidth={3} />
      <span
        className="font-black tabular-nums leading-none"
        style={{ fontSize: 'max(7px, 0.22em)' }}
      >
        {presetLabel(step)}
      </span>
    </button>
  );
};

// ─── Progress Ring ──────────────────────────────────────────────────────────

const ProgressRing: React.FC<{
  progress: number; // 0 to 1
  ringColor: string;
}> = ({ progress, ringColor }) => {
  const CIRCUMFERENCE = 2 * Math.PI * 95;
  const offset = CIRCUMFERENCE - progress * CIRCUMFERENCE;

  return (
    <svg
      className="absolute inset-0 w-full h-full"
      viewBox="0 0 220 220"
      preserveAspectRatio="xMidYMid meet"
    >
      <circle
        className="opacity-5"
        stroke="currentColor"
        strokeWidth="12"
        fill="transparent"
        r="95"
        cx="110"
        cy="110"
      />
      <circle
        className="transition-colors duration-300 ease-linear"
        stroke={ringColor}
        strokeWidth="12"
        strokeLinecap="round"
        fill="transparent"
        r="95"
        cx="110"
        cy="110"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        style={{ transform: 'rotate(-90deg)', transformOrigin: '50% 50%' }}
      />
    </svg>
  );
};

// ─── Keypad ─────────────────────────────────────────────────────────────────

const Keypad: React.FC<{
  onConfirm: (totalSeconds: number) => void;
  onCancel: () => void;
  initialSeconds: number;
  widget: WidgetData;
}> = ({ onConfirm, onCancel, initialSeconds, widget }) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeField, setActiveField] = useState<'min' | 'sec'>('min');
  const [editValues, setEditValues] = useState({
    min: Math.floor(initialSeconds / 60)
      .toString()
      .padStart(3, '0'),
    sec: Math.floor(initialSeconds % 60)
      .toString()
      .padStart(2, '0'),
  });

  const handleInput = (num: string) => {
    setEditValues((prev) => {
      const current = prev[activeField];
      const limit = activeField === 'min' ? 3 : 2;
      let next = (current + num).slice(-limit).padStart(limit, '0');
      if (activeField === 'sec' && parseInt(next) > 59) next = '59';
      return { ...prev, [activeField]: next };
    });
  };

  const handleBackspace = () => {
    setEditValues((prev) => {
      const limit = activeField === 'min' ? 3 : 2;
      return {
        ...prev,
        [activeField]: prev[activeField].slice(0, -1).padStart(limit, '0'),
      };
    });
  };

  // Take focus on open so the keys below reach this handler even before the
  // teacher taps a digit button.
  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  // Claim the keys the keypad owns natively, or they reach DashboardView's global handler.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter on a focused keypad button must activate that button, not confirm.
    if (
      e.key === 'Enter' &&
      (e.target as HTMLElement | null)?.tagName === 'BUTTON'
    )
      return;
    const owned =
      e.key === 'Escape' ||
      e.key === 'Enter' ||
      e.key === 'Backspace' ||
      e.key === 'Delete' ||
      /^[0-9]$/.test(e.key);
    if (!owned || e.ctrlKey || e.metaKey || e.altKey) return;

    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();

    if (e.key === 'Escape') {
      onCancel();
    } else if (e.key === 'Enter') {
      onConfirm(parseInt(editValues.min) * 60 + parseInt(editValues.sec));
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      handleBackspace();
    } else {
      handleInput(e.key);
    }
  };

  const handlePreset = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    setEditValues({
      min: mins.toString().padStart(3, '0'),
      sec: secs.toString().padStart(2, '0'),
    });
  };

  const btnBase =
    'flex items-center justify-center font-black transition-all active:scale-95 w-full h-full';

  const btnColor =
    'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';

  const presetBtnColor =
    'bg-slate-200 text-slate-600 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-400 dark:hover:bg-slate-600';

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="flex flex-col items-center justify-center w-full h-full animate-in fade-in zoom-in-95 duration-200 overflow-hidden focus:outline-hidden"
    >
      <div
        className="flex flex-col items-center w-full h-full"
        style={{
          gap: 'min(12px, 2.5cqmin)',

          maxWidth: 'min(400px, 90cqw, 75cqh)',

          padding: 'min(12px, 3cqmin)',
        }}
      >
        {/* Time display row - Unified styling */}

        <div
          className="flex items-center font-mono font-black tabular-nums shrink-0"
          style={{
            fontSize:
              'min(min(16cqh, 12cqw), calc(min(16cqh, 12cqw) * var(--widget-text-scale, 1)))',

            gap: 'min(8px, 2cqmin)',
          }}
        >
          <button
            {...tourAttr('time-tool.field-minutes', widget.id, widget.type)}
            onClick={() => setActiveField('min')}
            className={`border-2 transition-all ${
              activeField === 'min'
                ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary scale-105 shadow-md'
                : 'border-transparent bg-slate-100 text-slate-400 opacity-60 hover:opacity-100'
            }`}
            style={{
              padding: 'min(4px, 1.5cqh) min(16px, 4cqw)',

              borderRadius: 'min(12px, 3cqmin)',
            }}
          >
            {editValues.min}
          </button>

          <span className="text-slate-300 opacity-30">:</span>

          <button
            {...tourAttr('time-tool.field-seconds', widget.id, widget.type)}
            onClick={() => setActiveField('sec')}
            className={`border-2 transition-all ${
              activeField === 'sec'
                ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary scale-105 shadow-md'
                : 'border-transparent bg-slate-100 text-slate-400 opacity-60 hover:opacity-100'
            }`}
            style={{
              padding: 'min(4px, 1.5cqh) min(16px, 4cqw)',

              borderRadius: 'min(12px, 3cqmin)',
            }}
          >
            {editValues.sec}
          </button>
        </div>

        {/* Preset buttons row */}

        <div
          className="grid grid-cols-3 w-full shrink-0"
          style={{
            gap: 'min(8px, 1.5cqmin)',

            fontSize: 'calc(min(4cqh, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {PRESETS.map((s) => (
            <button
              key={s}
              {...tourFieldAttr('time-tool.preset', widget.type, String(s))}
              onClick={() => handlePreset(s)}
              className={`rounded-xl font-black transition-all active:scale-95 ${presetBtnColor}`}
              style={{ padding: 'min(8px, 2cqmin)' }}
            >
              {presetLabel(s)}
            </button>
          ))}
        </div>

        {/* Numpad grid - The flexible centerpiece */}

        <div
          className="grid grid-cols-3 w-full flex-1 min-h-0"
          style={{
            gap: 'min(8px, 1.5cqmin)',

            fontSize: 'calc(min(6cqh, 6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
            <button
              key={n}
              {...tourFieldAttr(
                'time-tool.keypad-digit',
                widget.type,
                String(n)
              )}
              onClick={() => handleInput(n.toString())}
              className={`${btnBase} ${btnColor}`}
              style={{ borderRadius: 'min(16px, 3cqmin)' }}
            >
              {n}
            </button>
          ))}

          <button
            {...tourAttr('time-tool.keypad-backspace', widget.id, widget.type)}
            onClick={handleBackspace}
            className={`${btnBase} ${btnColor}`}
            style={{ borderRadius: 'min(16px, 3cqmin)' }}
            aria-label={t('widgets.timeTool.backspace')}
          >
            <Delete style={{ width: '1.2em', height: '1.2em' }} />
          </button>

          <button
            {...tourAttr('time-tool.keypad-zero', widget.id, widget.type)}
            onClick={() => handleInput('0')}
            className={`${btnBase} ${btnColor}`}
            style={{ borderRadius: 'min(16px, 3cqmin)' }}
          >
            0
          </button>

          <button
            {...tourAttr('time-tool.confirm', widget.id, widget.type)}
            onClick={() =>
              onConfirm(
                parseInt(editValues.min) * 60 + parseInt(editValues.sec)
              )
            }
            className={`${btnBase} bg-brand-blue-primary text-white shadow-xl hover:bg-brand-blue-light`}
            style={{ borderRadius: 'min(16px, 3cqmin)' }}
            aria-label={t('widgets.timeTool.confirmTime')}
          >
            <Check
              style={{ width: '1.4em', height: '1.4em' }}
              strokeWidth={4}
            />
          </button>
        </div>

        <button
          {...tourAttr('time-tool.cancel-edit', widget.id, widget.type)}
          onClick={onCancel}
          className="shrink-0 font-black uppercase tracking-widest text-slate-400 hover:text-brand-red-primary hover:bg-brand-red-lighter/20 transition-all"
          style={{
            fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',

            padding: 'min(4px, 1cqh) min(16px, 4cqw)',

            borderRadius: '999px',
          }}
          aria-label={t('widgets.timeTool.closeKeypad')}
        >
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
};

// ─── Main Widget ────────────────────────────────────────────────────────────

// Mounted only with Connections on, so other Timers never subscribe to the full dashboard.
const TimerMusicLauncher: React.FC<{
  widget: WidgetData;
  isEditing: boolean;
  themeColor: string;
}> = ({ widget, isEditing, themeColor }) => {
  const { t } = useTranslation();
  const { activeDashboard, addWidget, updateDashboard, isActiveBoardReadOnly } =
    useDashboard();
  const getCanvasState = useDashboardCanvasStateGetter();
  const { canAccessWidget } = useAuth();
  const widgets = activeDashboard?.widgets ?? [];
  const connections = activeDashboard?.connections;
  const hasLinkedMusic = followerIds(connections, widgets, widget.id).some(
    (id) => widgets.find((w) => w.id === id)?.type === 'music'
  );
  // Only a Timer that sits on the board itself, not a student or announcement copy.
  const isOnBoard = widgets.some((w) => w.id === widget.id);
  const canLaunchMusic =
    isOnBoard &&
    !isActiveBoardReadOnly &&
    canAccessWidget('music') &&
    !isEditing &&
    !hasLinkedMusic;
  if (!canLaunchMusic) return null;
  const showsConnectionTab = hasConnectionTab(connections, widgets, widget.id);

  const launchLinkedMusic = () => {
    const musicId = crypto.randomUUID();
    addWidget('music', {
      id: musicId,
      x: widget.x + widget.w + 20,
      y: widget.y,
    });
    updateDashboard({
      connections: [
        ...(getCanvasState().activeDashboard?.connections ?? []),
        {
          id: crypto.randomUUID(),
          kind: 'follow',
          leaderId: widget.id,
          followerId: musicId,
        },
      ],
    });
  };

  return (
    <LaunchLinkedWidgetButton
      icon={Music}
      label={t('widgets.timeTool.launchMusic')}
      anchor={tourAttr('time-tool.launch-music', widget.id, widget.type)}
      onClick={launchLinkedMusic}
      size="min(18px, 14cqmin)"
      color={themeColor}
      inCorner
      className={`absolute ${showsConnectionTab ? 'top-8 right-1.5' : 'top-1.5 right-1.5'}`}
    />
  );
};

export const TimeToolWidget: React.FC<{
  widget: WidgetData;
  isActive?: boolean;
}> = ({ widget, isActive = true }) => {
  const { t } = useTranslation();
  const globalStyle = useGlobalStyle();
  const {
    displayTime,
    isRunning,
    mode,
    config,
    handleStart,
    handleStop,
    handleReset,
    setTime,
    adjustTime,
  } = useTimeTool(widget, { isBoardActive: isActive }) as ReturnType<
    typeof useTimeTool
  > & {
    config: TimeToolConfig;
  };

  const [isEditing, setIsEditing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [isCompact, setIsCompact] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [ringSizes, setRingSizes] = useState({
    center: MIN_CTRL_PX,
    corner: MIN_CTRL_PX,
    inCorners: true,
  });

  const isVisual = config.visualType === 'visual';

  // The control row is horizontal, so only a narrow widget drops the +/- steppers.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setIsCompact(Math.min(width, height) < 180);
      setIsNarrow(width < 180);
      if (!isVisual) return;
      const next = ringCtrlSizes(width, height);
      setRingSizes((prev) =>
        prev.center === next.center &&
        prev.corner === next.corner &&
        prev.inCorners === next.inCorners
          ? prev
          : next
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isVisual]);

  const {
    themeColor = STANDARD_COLORS.slate,
    glow = false,
    fontFamily = 'global',
    clockStyle = 'modern',
    adjustStepSeconds = DEFAULT_ADJUST_STEP_SECONDS,
  } = config;

  const effectiveAdjustStep = Math.max(5, Math.min(60, adjustStepSeconds));

  const connectionsOn = useConnectionsEnabled();

  const showAdjustControls = mode === 'timer' && !isEditing && !isNarrow;
  const isExpired = clockStateOf(config).phase === 'expired';

  // ─── Parse time into parts ───────────────────────────────────────

  const timeParts = useMemo(() => {
    const mins = Math.floor(displayTime / 60)
      .toString()
      .padStart(2, '0');
    const secs = Math.floor(displayTime % 60)
      .toString()
      .padStart(2, '0');
    const tenths = Math.floor((displayTime % 1) * 10).toString();
    return { mins, secs, tenths };
  }, [displayTime]);

  // ─── Derived styles ──────────────────────────────────────────────

  const getTimeColor = () => {
    if (mode === 'timer') {
      if (displayTime <= 60) return STANDARD_COLORS.red;
      if (displayTime / config.duration <= 0.25) return STANDARD_COLORS.amber;
    }
    return themeColor;
  };

  const getRingColor = () => {
    if (mode === 'timer') {
      if (displayTime <= 60) return STANDARD_COLORS.red;
      if (config.duration > 0 && displayTime / config.duration <= 0.25) {
        return STANDARD_COLORS.amber;
      }
    }
    return themeColor;
  };

  const getStyleClasses = () => {
    switch (clockStyle) {
      case 'lcd':
        return 'tracking-widest opacity-90';
      case 'minimal':
        return 'tracking-tighter';
      default:
        return '';
    }
  };

  const getFontClass = () => {
    if (fontFamily === 'global') {
      return `font-${globalStyle.fontFamily}`;
    }
    return fontFamily;
  };

  const progress =
    mode === 'timer' && config.duration > 0 ? displayTime / config.duration : 1;

  const timeColor = getTimeColor();
  const timeFontSize = isVisual
    ? 'min(22cqmin, 12rem)'
    : mode === 'stopwatch'
      ? 'min(60cqh, 22cqw)'
      : 'min(60cqh, 30cqw)';
  // Digital: fill the band under the time; ring: play/reset inside the ring, +/- in the bottom corners.
  const ctrlSize = isVisual
    ? `${ringSizes.center}px`
    : `max(20px, min((50cqh - ${timeFontSize} / 2) * 0.65, 20cqw, ${timeFontSize} * 0.4, ${MAX_CTRL_PX}px))`;
  const adjustSize = isVisual ? `${ringSizes.corner}px` : ctrlSize;
  const cornerSide = `${cornerSideInset(ringSizes.corner)}px`;

  const expandHitArea = isCompact;
  // Compact buttons get 44px hit areas, so space them far enough apart that the areas never overlap.
  const ctrlGap = expandHitArea
    ? `max(${ctrlSize} * 0.15, 44px - ${ctrlSize})`
    : `calc(${ctrlSize} * 0.15)`;

  const subtractButton = showAdjustControls ? (
    <AdjustButton
      sign={-1}
      step={effectiveAdjustStep}
      disabled={displayTime <= 0}
      anchor={tourAttr('time-tool.subtract-time', widget.id, widget.type)}
      ariaLabel={t('widgets.timeTool.subtractTime')}
      onAdjust={adjustTime}
      size={adjustSize}
      expandHitArea={expandHitArea}
    />
  ) : null;

  const addButton = showAdjustControls ? (
    <AdjustButton
      sign={1}
      step={effectiveAdjustStep}
      disabled={displayTime >= TIME_TOOL_MAX_DURATION_SECONDS}
      anchor={tourAttr('time-tool.add-time', widget.id, widget.type)}
      ariaLabel={t('widgets.timeTool.addTime')}
      onAdjust={adjustTime}
      size={adjustSize}
      expandHitArea={expandHitArea}
    />
  ) : null;

  const startPauseButton = (
    <button
      {...tourAttr('time-tool.start-pause', widget.id, widget.type)}
      onClick={isRunning ? () => handleStop() : () => void handleStart()}
      disabled={isExpired}
      aria-label={t(
        isRunning ? 'widgets.timeTool.pause' : 'widgets.timeTool.play'
      )}
      className={`${expandHitArea ? 'relative touch-target-expand ' : ''}flex items-center justify-center transition-all select-none active:scale-95 shadow-lg disabled:opacity-30 disabled:cursor-not-allowed ${
        isRunning
          ? 'bg-slate-200/60 text-slate-500'
          : 'bg-brand-blue-primary text-white shadow-brand-blue-primary/20'
      }`}
      style={{
        width: ctrlSize,
        height: ctrlSize,
        fontSize: ctrlSize,
        borderRadius: '0.3em',
      }}
    >
      {isRunning ? (
        <Pause style={{ width: '50%', height: '50%' }} fill="currentColor" />
      ) : (
        <Play
          style={{ width: '50%', height: '50%', marginLeft: '10%' }}
          fill="currentColor"
        />
      )}
    </button>
  );

  const resetButton = (
    <button
      {...tourAttr('time-tool.reset', widget.id, widget.type)}
      onClick={handleReset}
      className={`${expandHitArea ? 'relative touch-target-expand ' : ''}flex items-center justify-center bg-slate-200/60 text-slate-400 hover:bg-slate-300/70 hover:text-brand-blue-primary transition-all select-none active:scale-95 shadow-xs`}
      style={{
        width: ctrlSize,
        height: ctrlSize,
        fontSize: ctrlSize,
        borderRadius: '0.3em',
      }}
      aria-label={t('widgets.timeTool.reset')}
    >
      <RotateCcw style={{ width: '50%', height: '50%' }} />
    </button>
  );

  // ─── Render ───────────────────────────────────────────────────────

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          ref={rootRef}
          className={`relative h-full w-full flex flex-col items-center justify-center transition-all duration-500 ${
            clockStyle === 'lcd' ? 'bg-black/5' : ''
          }`}
        >
          {connectionsOn && (
            <TimerMusicLauncher
              widget={widget}
              isEditing={isEditing}
              themeColor={themeColor}
            />
          )}
          {isEditing ? (
            <Keypad
              widget={widget}
              initialSeconds={config.elapsedTime}
              onConfirm={(s) => {
                setTime(s);
                setIsEditing(false);
              }}
              onCancel={() => setIsEditing(false)}
            />
          ) : (
            <>
              {/* Main centering container for the time */}
              <div className="flex-1 min-h-0 w-full flex items-center justify-center relative">
                {/* Visual Ring (Absolute to widget, behind everything) */}
                {isVisual && (
                  <div
                    className="absolute pointer-events-none"
                    style={{
                      width: 'min(96%, 96cqmin)',
                      height: 'min(96%, 96cqmin)',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                    }}
                  >
                    <ProgressRing
                      progress={progress}
                      ringColor={getRingColor()}
                    />
                  </div>
                )}

                {/* The core centering unit: Time + Absolute Controls */}
                <div className="relative flex flex-col items-center justify-center">
                  <button
                    {...tourAttr('time-tool.edit-time', widget.id, widget.type)}
                    onClick={() => {
                      if (!isRunning && mode === 'timer') setIsEditing(true);
                    }}
                    disabled={isRunning || mode !== 'timer'}
                    className={`relative z-10 flex items-baseline leading-none transition-all ${getFontClass()} ${getStyleClasses()} ${
                      !isRunning && mode === 'timer'
                        ? 'cursor-pointer hover:scale-105 active:scale-95'
                        : 'cursor-default'
                    }`}
                    style={{
                      fontSize: timeFontSize,
                      color: timeColor,
                      textShadow: glow
                        ? `0 0 0.1em ${timeColor}, 0 0 0.25em ${timeColor}66`
                        : 'none',
                    }}
                  >
                    {clockStyle === 'lcd' && !isVisual && (
                      <div
                        className="absolute opacity-5 pointer-events-none select-none flex"
                        aria-hidden="true"
                        role="presentation"
                      >
                        <span>88</span>
                        <span className="mx-[0.25em]">:</span>
                        <span>88</span>
                        {mode === 'stopwatch' && (
                          <>
                            <span className="opacity-30 mx-[0.05em]">.</span>
                            <span>8</span>
                          </>
                        )}
                      </div>
                    )}

                    {/* Minutes and colon (shared between timer/stopwatch) */}
                    <span>{timeParts.mins}</span>
                    <span
                      className={`${clockStyle === 'minimal' ? '' : 'animate-pulse'} mx-[0.1em] opacity-30`}
                    >
                      :
                    </span>
                    <span>{timeParts.secs}</span>
                    {/* Tenths digit (stopwatch only) */}
                    {mode === 'stopwatch' && (
                      <>
                        <span
                          className="opacity-30 mx-[0.05em]"
                          style={{ fontSize: '0.5em' }}
                        >
                          .
                        </span>
                        <span
                          className="opacity-60"
                          style={{ fontSize: '0.5em' }}
                        >
                          {timeParts.tenths}
                        </span>
                      </>
                    )}
                  </button>

                  {isVisual && (
                    <div
                      className="absolute z-10 flex items-center justify-center"
                      style={{ top: '115%', gap: ctrlGap }}
                    >
                      {!ringSizes.inCorners && subtractButton}
                      {startPauseButton}
                      {resetButton}
                      {!ringSizes.inCorners && addButton}
                    </div>
                  )}
                </div>

                {!isVisual && (
                  <div
                    className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center"
                    style={{
                      top: `calc(50% + ${timeFontSize} / 2)`,
                      gap: ctrlGap,
                    }}
                  >
                    {subtractButton}
                    {startPauseButton}
                    {resetButton}
                    {addButton}
                  </div>
                )}
              </div>

              {isVisual && ringSizes.inCorners && subtractButton && (
                <div
                  className="absolute z-10 flex"
                  style={{ bottom: CORNER_BOTTOM_PX, left: cornerSide }}
                >
                  {subtractButton}
                </div>
              )}
              {isVisual && ringSizes.inCorners && addButton && (
                <div
                  className="absolute z-10 flex"
                  style={{ bottom: CORNER_BOTTOM_PX, right: cornerSide }}
                >
                  {addButton}
                </div>
              )}
            </>
          )}
        </div>
      }
    />
  );
};
