import React, {
  useState,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import {
  AlertTriangle,
  BarChart3,
  Ear,
  PartyPopper,
  RotateCcw,
} from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { followLeaderId, followerIds } from '@/utils/connectionEngine';
import { usesLegacyToggles } from '@/utils/legacyConnections';
import { playTimerAlert, resumeAudio } from '@/utils/timeToolAudio';
import {
  WidgetData,
  SoundConfig,
  TrafficConfig,
  ExpectationsConfig,
  ScoreboardConfig,
} from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { POSTER_LEVELS, getLevelData } from './constants';
import { ThermometerView } from './components/ThermometerView';
import { SpeedometerView } from './components/SpeedometerView';
import { PopcornBallsView } from './components/PopcornBallsView';
import { LevelNameView } from './components/LevelNameView';
import {
  ALERT_SOUND_COOLDOWN_MS,
  CALIBRATE_GIVE_UP_MS,
  CALIBRATE_MS,
  CALIBRATE_SAMPLE_MS,
  DEFAULT_ALERT_SOUND,
  isCalibrating,
  noiseFloorFrom,
  formatGoalTime,
  quietGoalMs,
  NOISE_METER_PRO,
  alertDelayMs,
  resolveTargetLevel,
  smoothVolume,
  targetLimit,
} from './noiseTarget';
import { useTooLoudAlert } from './useTooLoudAlert';
import { useQuietGoal } from './useQuietGoal';
import { useNoiseSession } from './useNoiseSession';
import { usePageVisible } from '@/hooks/usePageVisible';
import {
  awardPoint,
  connectedScoreboardIds,
  findTeamScoreboard,
} from './scoreboardAward';
import { SessionSummary } from './components/SessionSummary';

interface CustomWindow extends Window {
  webkitAudioContext: typeof AudioContext;
}

const RELEASE_AFTER_HIDDEN_MS = 2 * 60 * 1000;

const EMPTY_WIDGETS: WidgetData[] = [];

export const SoundWidget: React.FC<{
  widget: WidgetData;
  isActive?: boolean;
}> = ({ widget, isActive = true }) => {
  const { updateWidget, activeDashboard } = useDashboard();
  const { t } = useTranslation();
  const { canAccessFeature } = useAuth();
  const pro = canAccessFeature(NOISE_METER_PRO);
  const [volume, setVolume] = useState(0);
  const [history, setHistory] = useState<number[]>(new Array(50).fill(0));
  const [micReady, setMicReady] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const closeSummary = useCallback(() => setShowSummary(false), []);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyRef = useRef(history);
  const publishedLevelRef = useRef(getLevelData(0));
  const minimized = widget.minimized ?? false;
  const minimizedRef = useRef(minimized);

  const {
    sensitivity = 1,
    visual: savedVisual = 'thermometer',
    autoTrafficLight: legacyAutoTrafficLight,
    trafficLightThreshold = 4,
    syncExpectations: legacySyncExpectations = false,
    targetLevel,
    alertDelaySeconds,
    alertSoundEnabled = false,
    alertSound = DEFAULT_ALERT_SOUND,
    noiseFloor,
    quietGoalMinutes,
    quietGoalResetOnAlert = false,
    quietGoalTeamId,
    quietGoalScoreboardId,
  } = widget.config as SoundConfig;
  const visual = savedVisual === 'level' && !pro ? 'thermometer' : savedVisual;
  const floor = pro && typeof noiseFloor === 'number' ? noiseFloor : 0;
  const calibrating =
    pro && isActive && isCalibrating(widget.config as SoundConfig);

  const connectionsOn = useConnectionsEnabled();
  const useLegacy = usesLegacyToggles(connectionsOn, widget.config);
  const boardWidgets = activeDashboard?.widgets ?? EMPTY_WIDGETS;
  const followedExpectations = connectionsOn
    ? boardWidgets.find(
        (w) =>
          w.id ===
          followLeaderId(activeDashboard?.connections, boardWidgets, widget.id)
      )
    : undefined;
  const syncExpectations = followedExpectations
    ? true
    : useLegacy && legacySyncExpectations;
  const trafficTargets = useMemo(() => {
    const ids = connectionsOn
      ? followerIds(activeDashboard?.connections, boardWidgets, widget.id)
      : [];
    const targets = boardWidgets.filter(
      (w) => w.type === 'traffic' && ids.includes(w.id)
    );
    if (useLegacy && legacyAutoTrafficLight) {
      const first = boardWidgets.find((w) => w.type === 'traffic');
      if (first && !targets.includes(first)) targets.push(first);
    }
    return targets;
  }, [
    connectionsOn,
    useLegacy,
    activeDashboard?.connections,
    boardWidgets,
    widget.id,
    legacyAutoTrafficLight,
  ]);

  const sensitivityRef = useRef(sensitivity);
  const smoothRef = useRef(pro);
  const smoothedRef = useRef(0);
  const effectiveSensitivity = pro && syncExpectations ? 1 : sensitivity;
  const floorRef = useRef(floor);
  const rawAverageRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    sensitivityRef.current = effectiveSensitivity;
    smoothRef.current = pro;
    floorRef.current = floor;
    minimizedRef.current = minimized;
  }, [effectiveSensitivity, pro, floor, minimized]);

  const expectationsWidgets = boardWidgets.filter(
    (w) => w.type === 'expectations'
  );
  const expectationsVoiceLevel = (
    (
      followedExpectations ??
      expectationsWidgets.find(
        (w) => (w.config as ExpectationsConfig).syncSoundWidget
      ) ??
      expectationsWidgets[0]
    )?.config as ExpectationsConfig | undefined
  )?.voiceLevel;
  const targetInForce = pro
    ? resolveTargetLevel(targetLevel, syncExpectations, expectationsVoiceLevel)
    : null;
  const limit = targetLimit(targetInForce);

  useEffect(() => {
    if (pro || !syncExpectations || !activeDashboard) return;

    const expectationsWidget =
      followedExpectations ??
      activeDashboard.widgets.find((w) => w.type === 'expectations');
    if (!expectationsWidget) return;

    const expectationsConfig = expectationsWidget.config as ExpectationsConfig;
    const { voiceLevel } = expectationsConfig;
    if (voiceLevel === null || voiceLevel === undefined) return;

    const mapping: Record<number, number> = {
      0: 5.0,
      1: 3.5,
      2: 2.0,
      3: 1.0,
      4: 0.5,
    };

    const targetSensitivity = mapping[voiceLevel] ?? 1.0;

    if (sensitivity !== targetSensitivity) {
      updateWidget(widget.id, {
        config: {
          ...widget.config,
          sensitivity: targetSensitivity,
        },
      });
    }
  }, [
    pro,
    syncExpectations,
    followedExpectations,
    activeDashboard,
    sensitivity,
    widget.id,
    widget.config,
    updateWidget,
  ]);

  useEffect(() => {
    const measure = (
      analyser: AnalyserNode,
      dataArray: Uint8Array<ArrayBuffer>
    ) => {
      analyser.getByteFrequencyData(dataArray);
      const sum = dataArray.reduce((a, b) => a + b, 0);
      const average = sum / dataArray.length;
      rawAverageRef.current = average;
      const raw = Math.min(
        100,
        Math.max(0, average - floorRef.current) * (sensitivityRef.current * 2)
      );
      if (!smoothRef.current) return raw;
      smoothedRef.current = smoothVolume(smoothedRef.current, raw);
      return smoothedRef.current;
    };

    const publish = (value: number) => {
      historyRef.current = [...historyRef.current.slice(-49), value];
      const valueLevel = getLevelData(value);
      if (minimizedRef.current && valueLevel === publishedLevelRef.current) {
        return;
      }
      publishedLevelRef.current = valueLevel;
      setVolume(value);
      setHistory(historyRef.current);
    };

    if (!isActive) {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      void audioContextRef.current?.suspend();

      releaseTimerRef.current ??= setTimeout(() => {
        releaseTimerRef.current = null;
        streamRef.current?.getTracks().forEach((t) => t.stop());
        void audioContextRef.current?.close();
        audioContextRef.current = null;
        analyserRef.current = null;
        streamRef.current = null;
        rawAverageRef.current = null;
        setMicReady(false);
      }, RELEASE_AFTER_HIDDEN_MS);
      return undefined;
    }

    if (releaseTimerRef.current !== null) {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }

    if (audioContextRef.current && analyserRef.current) {
      void audioContextRef.current.resume();
      smoothedRef.current = 0;

      const bufferLength = analyserRef.current.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const resumeLoop = () => {
        if (!analyserRef.current) return;
        publish(measure(analyserRef.current, dataArray));
        animationRef.current = requestAnimationFrame(resumeLoop);
      };
      resumeLoop();
      return () => {
        if (animationRef.current !== null) {
          cancelAnimationFrame(animationRef.current);
          animationRef.current = null;
        }
      };
    }

    let cancelled = false;
    const startAudio = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as CustomWindow).webkitAudioContext;
        const audioContext = new AudioContextClass();
        audioContextRef.current = audioContext;
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyserRef.current = analyser;
        setMicReady(true);

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const update = () => {
          if (!analyserRef.current) return;
          publish(measure(analyserRef.current, dataArray));
          animationRef.current = requestAnimationFrame(update);
        };
        update();
      } catch (err) {
        console.error(err);
      }
    };
    void startAudio();
    return () => {
      cancelled = true;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      // NOTE: do NOT close the AudioContext or stop the stream here. Full
      // teardown lives in the mount-only effect below so the resume path
      // above stays reachable on hide→show toggles. If `getUserMedia`
      // rejected, both refs stayed null and the next activation re-tries.
    };
  }, [isActive]);

  useEffect(() => {
    return () => {
      if (releaseTimerRef.current !== null) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      void audioContextRef.current?.close();
      audioContextRef.current = null;
      analyserRef.current = null;
      streamRef.current = null;
      rawAverageRef.current = null;
    };
  }, []);

  const level = getLevelData(volume);

  const finishCalibration = useEffectEvent((samples: number[]) => {
    const config = widget.config as SoundConfig;
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          ...(samples.length > 0 && { noiseFloor: noiseFloorFrom(samples) }),
          calibratedAt: config.calibrateRequest ?? Date.now(),
        },
      },
      { skipHistory: true }
    );
  });

  useEffect(() => {
    if (!calibrating) return undefined;
    let sampler: ReturnType<typeof setInterval> | undefined;
    let done: ReturnType<typeof setTimeout> | undefined;
    const giveUp = setTimeout(() => {
      clearInterval(sampler);
      clearTimeout(done);
      finishCalibration([]);
    }, CALIBRATE_GIVE_UP_MS);
    const listen = () => {
      const samples: number[] = [];
      sampler = setInterval(() => {
        if (
          rawAverageRef.current !== null &&
          document.visibilityState !== 'hidden'
        )
          samples.push(rawAverageRef.current);
      }, CALIBRATE_SAMPLE_MS);
      done = setTimeout(() => {
        clearInterval(sampler);
        if (samples.length > 0) {
          clearTimeout(giveUp);
          finishCalibration(samples);
        } else listen();
      }, CALIBRATE_MS);
    };
    listen();
    return () => {
      clearInterval(sampler);
      clearTimeout(done);
      clearTimeout(giveUp);
    };
  }, [calibrating]);

  const goalMs = limit === null ? 0 : quietGoalMs(quietGoalMinutes);
  const pageVisible = usePageVisible();
  const isOver =
    pageVisible &&
    isActive &&
    !calibrating &&
    limit !== null &&
    volume >= limit;
  const quietGoal = useQuietGoal(
    isActive && micReady && !calibrating && goalMs > 0 && !isOver,
    goalMs,
    () => {
      if (!quietGoalTeamId || !activeDashboard) return;
      if (!activeDashboard.widgets.some((w) => w.id === widget.id)) return;
      const scoreboard = findTeamScoreboard(
        activeDashboard.widgets,
        quietGoalScoreboardId,
        quietGoalTeamId,
        connectionsOn
          ? connectedScoreboardIds(
              activeDashboard.connections,
              activeDashboard.widgets,
              widget.id
            )
          : []
      );
      if (!scoreboard) return;
      updateWidget(scoreboard.id, {
        config: awardPoint(
          scoreboard.config as ScoreboardConfig,
          quietGoalTeamId
        ),
      });
    }
  );

  const noiseSession = useNoiseSession(
    pro && isActive && micReady && !calibrating,
    POSTER_LEVELS.indexOf(level)
  );

  const lastChimeRef = useRef(0);
  const alerting = useTooLoudAlert(
    isOver,
    alertDelayMs(alertDelaySeconds),
    () => {
      noiseSession.addAlert();
      if (quietGoalResetOnAlert && !quietGoal.done) quietGoal.reset();
      if (!alertSoundEnabled) return;
      const now = Date.now();
      if (now - lastChimeRef.current < ALERT_SOUND_COOLDOWN_MS) return;
      lastChimeRef.current = now;
      void resumeAudio().then(() => playTimerAlert(alertSound));
    }
  );

  useEffect(() => {
    if (trafficTargets.length === 0) return;

    const levelIndex = POSTER_LEVELS.indexOf(level);
    const thresholdIndex = trafficLightThreshold ?? 4;

    const timer = setTimeout(() => {
      const desiredState = levelIndex >= thresholdIndex ? 'red' : 'green';
      for (const trafficLight of trafficTargets) {
        const trafficConfig = trafficLight.config as TrafficConfig;
        if (trafficConfig.active !== desiredState) {
          updateWidget(trafficLight.id, {
            config: { ...trafficConfig, active: desiredState },
          });
        }
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [level, trafficTargets, trafficLightThreshold, updateWidget]);

  const levelPill = (
    <span
      className="font-black uppercase tracking-widest rounded-full text-white shadow-md transition-all duration-300 inline-block border-2 border-white/20"
      style={{
        backgroundColor: level.color,
        fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
        paddingLeft: 'min(24px, 6cqmin)',
        paddingRight: 'min(24px, 6cqmin)',
        paddingTop: 'min(8px, 2cqmin)',
        paddingBottom: 'min(8px, 2cqmin)',
      }}
    >
      {pro ? (
        <span className="grid justify-items-center">
          {POSTER_LEVELS.map((l) => (
            <span
              key={l.label}
              className={l === level ? undefined : 'invisible'}
              style={{ gridArea: '1 / 1' }}
            >
              {l.label}
            </span>
          ))}
        </span>
      ) : (
        level.label
      )}
    </span>
  );

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className="flex-1 min-h-0 relative w-full h-full"
          style={{ padding: 'min(8px, 2cqmin)' }}
        >
          {visual === 'thermometer' && (
            <ThermometerView volume={volume} limit={limit} />
          )}
          {visual === 'speedometer' && (
            <SpeedometerView volume={volume} limit={limit} />
          )}
          {visual === 'level' && (
            <LevelNameView volume={volume} targetLevel={targetInForce} />
          )}
          {visual === 'balls' && (
            <PopcornBallsView volume={volume} limit={limit} />
          )}
          {visual === 'line' && (
            <div
              className="w-full h-full bg-black/20 rounded-2xl"
              style={{ padding: 'min(8px, 2cqmin)' }}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="w-full h-full overflow-visible"
              >
                <polyline
                  fill="none"
                  stroke={level.color}
                  strokeWidth="3"
                  points={history
                    .map((v, i) => `${(i / 49) * 100},${100 - v}`)
                    .join(' ')}
                  className="transition-colors duration-300"
                />
                {limit !== null && (
                  <line
                    data-testid="sound-target-line"
                    x1="0"
                    x2="100"
                    y1={100 - limit}
                    y2={100 - limit}
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    vectorEffect="non-scaling-stroke"
                    className="stroke-slate-800"
                  />
                )}
              </svg>
            </div>
          )}
          {pro && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-x-0 top-0"
            >
              {calibrating && (
                <div
                  className="flex items-center justify-center bg-slate-800 text-white font-bold shadow-md text-center"
                  style={{
                    margin: 'min(8px, 2cqmin)',
                    gap: 'min(8px, 2cqmin)',
                    padding: 'min(10px, 2.5cqmin)',
                    borderRadius: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(20px, 6cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <Ear
                    aria-hidden="true"
                    className="shrink-0"
                    style={{
                      width: 'min(22px, 6.5cqmin)',
                      height: 'min(22px, 6.5cqmin)',
                    }}
                  />
                  {t('widgets.sound.calibrating')}
                </div>
              )}
              {!calibrating && !alerting && quietGoal.done && (
                <div
                  className="flex items-center justify-center bg-emerald-700 text-white font-black uppercase tracking-wide shadow-md motion-safe:animate-in motion-safe:zoom-in-95"
                  style={{
                    margin: 'min(8px, 2cqmin)',
                    gap: 'min(10px, 2.5cqmin)',
                    padding: 'min(10px, 2.5cqmin)',
                    borderRadius: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(32px, 9cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <PartyPopper
                    aria-hidden="true"
                    style={{
                      width: 'min(32px, 9cqmin)',
                      height: 'min(32px, 9cqmin)',
                    }}
                  />
                  {t('widgets.sound.goalReached')}
                </div>
              )}
              {!calibrating && alerting && (
                <div
                  className="flex items-center justify-center bg-brand-red-primary text-white font-black uppercase tracking-wide shadow-md"
                  style={{
                    margin: 'min(8px, 2cqmin)',
                    gap: 'min(10px, 2.5cqmin)',
                    padding: 'min(10px, 2.5cqmin)',
                    borderRadius: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(40px, 11cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <AlertTriangle
                    aria-hidden="true"
                    style={{
                      width: 'min(40px, 11cqmin)',
                      height: 'min(40px, 11cqmin)',
                    }}
                  />
                  {t('widgets.sound.tooLoud')}
                </div>
              )}
            </div>
          )}
          {pro && showSummary && (
            <SessionSummary
              session={noiseSession.session}
              widgetId={widget.id}
              widgetType={widget.type}
              onClose={closeSummary}
              onClear={noiseSession.clear}
            />
          )}
        </div>
      }
      footer={
        <div
          className="text-center"
          style={{ paddingBottom: 'min(12px, 3cqmin)' }}
        >
          {goalMs > 0 && (
            <div
              className="flex items-center mx-auto"
              style={{
                gap: 'min(8px, 2cqmin)',
                paddingLeft: 'min(12px, 3cqmin)',
                paddingRight: 'min(12px, 3cqmin)',
                marginBottom: 'min(8px, 2cqmin)',
              }}
            >
              <div
                role="progressbar"
                aria-label={t('widgets.sound.quietGoal')}
                aria-valuemin={0}
                aria-valuemax={goalMs / 1000}
                aria-valuenow={Math.floor(quietGoal.elapsedMs / 1000)}
                aria-valuetext={`${formatGoalTime(quietGoal.elapsedMs)} / ${formatGoalTime(goalMs)}`}
                className="flex-1 rounded-full bg-slate-800/15 overflow-hidden"
                style={{ height: 'min(10px, 3cqmin)' }}
              >
                <div
                  className="h-full bg-emerald-600 transition-[width] duration-300"
                  style={{
                    width: `${(quietGoal.elapsedMs / goalMs) * 100}%`,
                  }}
                />
              </div>
              <span
                className="font-bold tabular-nums text-slate-700 whitespace-nowrap"
                style={{
                  fontSize:
                    'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {formatGoalTime(quietGoal.elapsedMs)} / {formatGoalTime(goalMs)}
              </span>
              <button
                type="button"
                onClick={quietGoal.reset}
                aria-label={t('widgets.sound.restartGoal')}
                title={t('widgets.sound.restartGoal')}
                className="relative touch-target-expand rounded-full text-slate-600 hover:bg-slate-800/10 flex items-center justify-center"
                style={{
                  width: 'min(32px, 8cqmin)',
                  height: 'min(32px, 8cqmin)',
                }}
                {...tourAttr('sound.restart-goal', widget.id, widget.type)}
              >
                <RotateCcw
                  aria-hidden="true"
                  style={{
                    width: 'min(16px, 4.5cqmin)',
                    height: 'min(16px, 4.5cqmin)',
                  }}
                />
              </button>
            </div>
          )}
          {pro ? (
            <span className="relative inline-block">
              {/* The level name view already shows the level in large type. */}
              {visual === 'level' ? (
                <span className="invisible" aria-hidden="true">
                  {levelPill}
                </span>
              ) : (
                levelPill
              )}
              <button
                type="button"
                onClick={() => setShowSummary((open) => !open)}
                aria-pressed={showSummary}
                aria-label={t('widgets.sound.summary')}
                title={t('widgets.sound.summary')}
                className="absolute left-full top-1/2 -translate-y-1/2 touch-target-expand rounded-full text-slate-600 hover:bg-slate-800/10 flex items-center justify-center"
                style={{
                  marginLeft: 'min(8px, 2cqmin)',
                  width: 'min(32px, 8cqmin)',
                  height: 'min(32px, 8cqmin)',
                }}
                {...tourAttr('sound.summary', widget.id, widget.type)}
              >
                <BarChart3
                  aria-hidden="true"
                  style={{
                    width: 'min(18px, 5cqmin)',
                    height: 'min(18px, 5cqmin)',
                  }}
                />
              </button>
            </span>
          ) : (
            levelPill
          )}
        </div>
      }
    />
  );
};
