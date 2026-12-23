import {
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  useLayoutEffect,
  useCallback,
} from 'react';
import { TimeToolConfig, WidgetData } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { playTimerAlert, resumeAudio } from '@/utils/timeToolAudio';
import {
  clockStateOf,
  rendersSameTimerDigits,
  secondsAt,
  timeToolClockPatch,
  type TimeToolClockEvent,
} from '@/utils/timeToolClock';
import { reportHandAction } from '@/utils/connectionSignals';
import { usesLegacyToggles } from '@/utils/legacyConnections';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';

const HIDDEN_EXPIRY_GRACE_MS = 10_000;

export const useTimeTool = (
  widget: WidgetData,
  { isBoardActive = true }: { isBoardActive?: boolean } = {}
) => {
  const { updateWidget, activeDashboard, dashboards, applyConnectionChanges } =
    useDashboard();
  const connectionsOn = useConnectionsEnabled();
  const config = widget.config as TimeToolConfig;
  const useLegacy = usesLegacyToggles(connectionsOn, config);

  const [runningDisplayTime, setRunningDisplayTime] = useState(
    config.elapsedTime
  );
  const runningDisplayTimeRef = useRef(runningDisplayTime);
  const rafRef = useRef<number | null>(null);

  const showRunningTime = useCallback((seconds: number) => {
    runningDisplayTimeRef.current = seconds;
    setRunningDisplayTime(seconds);
  }, []);

  const displayTime = config.isRunning
    ? runningDisplayTime
    : config.elapsedTime;

  const cancelRaf = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const handleStop = useCallback(
    (finalTime?: number, opts?: { skipHistory?: boolean }) => {
      const timeToSave = finalTime ?? runningDisplayTimeRef.current;
      updateWidget(
        widget.id,
        {
          config: {
            isRunning: false,
            elapsedTime: timeToSave,
            startTime: null,
          },
        },
        opts
      );
      cancelRaf();
    },
    [updateWidget, widget.id, cancelRaf]
  );

  const configRef = useRef(config);
  useLayoutEffect(() => {
    configRef.current = config;
  });

  const handleStart = useCallback(async () => {
    await resumeAudio();
    const latest = configRef.current;
    const patch = timeToolClockPatch(latest, {
      type: 'start',
      now: Date.now(),
    });
    if (!patch) return;
    updateWidget(widget.id, { config: patch });
    showRunningTime(latest.elapsedTime);
    reportHandAction(widget.id, 'start');
  }, [updateWidget, widget.id, showRunningTime]);

  const applySpread = useCallback(
    (event: TimeToolClockEvent) => {
      const patch = timeToolClockPatch(config, event);
      if (!patch) return null;
      updateWidget(widget.id, { config: { ...config, ...patch } });
      return patch;
    },
    [config, updateWidget, widget.id]
  );

  const handleReset = useCallback(() => {
    const patch = applySpread({ type: 'reset' });
    if (patch?.elapsedTime != null) showRunningTime(patch.elapsedTime);
    cancelRaf();
  }, [applySpread, cancelRaf, showRunningTime]);

  const setTime = useCallback(
    (s: number) => {
      applySpread({ type: 'setTime', seconds: s });
      showRunningTime(s);
    },
    [applySpread, showRunningTime]
  );

  const adjustTime = useCallback(
    (deltaSeconds: number) => {
      const fromSeconds = config.isRunning
        ? runningDisplayTimeRef.current
        : config.elapsedTime;
      const patch = applySpread({
        type: 'adjust',
        deltaSeconds,
        fromSeconds,
        now: Date.now(),
      });
      if (patch?.elapsedTime == null) return;
      showRunningTime(patch.elapsedTime);
    },
    [config.isRunning, config.elapsedTime, applySpread, showRunningTime]
  );

  const [expirySignal, setExpirySignal] = useState<{
    endAt: number;
  } | null>(null);

  const saveHiddenExpiry = useEffectEvent(
    (startTime: number | null, patch: Partial<TimeToolConfig>) => {
      const board = dashboards?.find((d) =>
        d.widgets.some((w) => w.id === widget.id)
      );
      const live = board?.widgets.find((w) => w.id === widget.id);
      const liveConfig = live?.config as TimeToolConfig | undefined;
      if (
        !board ||
        (board.linkedShareRole === 'viewer' && !board.linkedShareEnded) ||
        !liveConfig?.isRunning ||
        liveConfig.startTime !== startTime
      ) {
        return;
      }
      applyConnectionChanges?.(board.id, { [widget.id]: patch });
    }
  );
  const hiddenExpiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  useEffect(
    () => () => {
      if (hiddenExpiryTimerRef.current) {
        clearTimeout(hiddenExpiryTimerRef.current);
      }
    },
    []
  );
  const writeExpiry = useEffectEvent(
    (startTime: number | null, patch: Partial<TimeToolConfig>) => {
      if (isBoardActive) {
        updateWidget(widget.id, { config: patch }, { skipHistory: true });
        return;
      }
      if (hiddenExpiryTimerRef.current) {
        clearTimeout(hiddenExpiryTimerRef.current);
      }
      hiddenExpiryTimerRef.current = setTimeout(() => {
        hiddenExpiryTimerRef.current = null;
        saveHiddenExpiry(startTime, patch);
      }, HIDDEN_EXPIRY_GRACE_MS);
    }
  );

  useEffect(() => {
    const clock = {
      mode: config.mode,
      duration: 0,
      elapsedTime: config.elapsedTime,
      isRunning: config.isRunning,
      startTime: config.startTime,
    };
    const state = clockStateOf(clock);
    if (state.phase !== 'running') {
      cancelRaf();
      return;
    }

    const tick = () => {
      const nextTime = secondsAt(clock, Date.now());
      const { visualType, duration } = configRef.current;
      const digitsOnly = state.mode === 'timer' && visualType !== 'visual';
      runningDisplayTimeRef.current = nextTime;
      setRunningDisplayTime((shown) =>
        digitsOnly && rendersSameTimerDigits(shown, nextTime, duration)
          ? shown
          : nextTime
      );

      if (state.mode === 'timer' && nextTime === 0) {
        const patch = timeToolClockPatch(clock, { type: 'expire' });
        if (patch) writeExpiry(clock.startTime ?? null, patch);
        cancelRaf();
        setExpirySignal({
          endAt: Math.round((clock.startTime ?? 0) + clock.elapsedTime * 1000),
        });
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return cancelRaf;
  }, [
    config.isRunning,
    config.startTime,
    config.elapsedTime,
    config.mode,
    cancelRaf,
  ]);

  const lastFiredSignalRef = useRef<{ endAt: number } | null>(null);

  useEffect(() => {
    if (expirySignal === null) return;
    if (expirySignal === lastFiredSignalRef.current) return;
    lastFiredSignalRef.current = expirySignal;

    playTimerAlert(config.selectedSound);

    const triggerValue = (target: WidgetData, field: string) => {
      const prev = (target.config as Record<string, unknown>)[field];
      return typeof prev === 'number' && prev >= expirySignal.endAt
        ? null
        : expirySignal.endAt;
    };

    const board = isBoardActive && useLegacy ? activeDashboard : null;

    if (config.timerEndVoiceLevel != null && board) {
      const expWidget = board.widgets.find((w) => w.type === 'expectations');
      if (expWidget) {
        updateWidget(
          expWidget.id,
          {
            config: {
              voiceLevel: config.timerEndVoiceLevel,
            },
          },
          { skipHistory: true }
        );
      }
    }

    if (config.timerEndTrafficColor != null && board) {
      const trafficWidget = board.widgets.find((w) => w.type === 'traffic');
      if (trafficWidget) {
        updateWidget(
          trafficWidget.id,
          {
            config: {
              active: config.timerEndTrafficColor,
            },
          },
          { skipHistory: true }
        );
      }
    }

    const bumps: [boolean | undefined, WidgetData['type'], string][] = [
      [config.timerEndTriggerRandom, 'random', 'externalTrigger'],
      [config.timerEndTriggerNextUp, 'nextUp', 'externalTrigger'],
      [config.timerEndTriggerStationsRotate, 'stations', 'rotationTrigger'],
    ];
    for (const [on, type, field] of bumps) {
      if (!on || !board || config.duration <= 0) continue;
      const target = board.widgets.find((w) => w.type === type);
      const value = target ? triggerValue(target, field) : null;
      if (!target || value === null) continue;
      updateWidget(
        target.id,
        { config: { [field]: value } },
        { skipHistory: true }
      );
    }
  }, [
    expirySignal,
    config.selectedSound,
    config.timerEndVoiceLevel,
    config.timerEndTrafficColor,
    config.timerEndTriggerRandom,
    config.timerEndTriggerNextUp,
    config.timerEndTriggerStationsRotate,
    config.duration,
    activeDashboard,
    isBoardActive,
    useLegacy,
    updateWidget,
  ]);

  return {
    displayTime,
    isRunning: config.isRunning,
    mode: config.mode,
    config,
    handleStart,
    handleStop,
    handleReset,
    setTime,
    adjustTime,
  };
};
