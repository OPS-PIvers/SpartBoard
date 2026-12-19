import React, {
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  GuidedLearningSet,
  GuidedLearningStep,
  GuidedLearningPublicStep,
  GuidedLearningMode,
  StudentOverride,
} from '@/types';
import { toPublicStep } from '@/hooks/useGuidedLearningSession';
import type { QuestionAnswerKey } from './interactions/QuestionInteraction';
import { isGuidedLearningSetV2 } from '../utils/setMigration';
import { stepDurationMs } from '../utils/motion';
import {
  GuidedLearningStage,
  type StageCursorCue,
} from './GuidedLearningStage';
import { SpeedControl } from './player/SpeedControl';
import { useLearnerSpeed } from './player/useLearnerSpeed';
import { WatchScrubber } from './player/WatchScrubber';
import {
  TRY_HINT_MS,
  defaultPlayback,
  hasStepTarget,
  holdsForMedia,
} from './player/playback';
import { StepOutline } from './player/StepOutline';
import { FooterOverflow } from './player/FooterOverflow';
import { TouchHitBox } from './player/TouchHitBox';
import { ResumePrompt } from './player/ResumePrompt';
import { useResumeOffer, writeResume } from './player/useResume';
import { speechAvailable, useReadAloud } from './player/useReadAloud';
import { spokenStepText } from '../utils/stepText';
import type { PctPoint, PlaybackMode, StepEvent } from '../types/stage';
import { PlayerShell, PlayerTopBar } from './player/PlayerShell';
import { focusRing } from '@/components/common/lightChrome';
import {
  FOOTER_BUTTON_SIZE,
  FOOTER_COMPACT_PX,
  FOOTER_ICON_SIZE,
  playerShowsFooter,
} from './player/playerLayout';
import { tourAttr } from '@/config/tourAnchors';

const nowMs = (): number => performance.now();

function answerKeysOf(
  steps: readonly GuidedLearningStep[]
): ReadonlyMap<string, QuestionAnswerKey> {
  const keys = new Map<string, QuestionAnswerKey>();
  for (const s of steps) {
    if (s.interactionType !== 'question' || !s.question) continue;
    keys.set(s.id, {
      correctAnswer: s.question.correctAnswer,
      matchingPairs: s.question.matchingPairs,
      sortingItems: s.question.sortingItems,
    });
  }
  return keys;
}

const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'];

interface StepRun {
  idx: number;
  seq: number;
  prevIdx: number | null;
  cursorDone: boolean;
  misclicks: number;
  hinted: boolean;
  lastMiss: PctPoint | null;
  mediaEnded: boolean;
}

interface Props {
  set: GuidedLearningSet;
  onClose?: () => void;
  onAnswer?: (
    stepId: string,
    answer: string | string[],
    isCorrect: boolean | null
  ) => void;
  teacherMode?: boolean;
  timeMultiplier?: StudentOverride['timeMultiplier'];
  onStepEvent?: (e: StepEvent) => void;
  startStepId?: string;
  initialAnsweredStepIds?: readonly string[];
  initialAnswers?: readonly {
    stepId: string;
    answer: string | string[];
  }[];
  resumeServerIdx?: number | null;
  autoPlay?: boolean;
  onReachedEnd?: () => void;
  revealAnswers?: boolean;
  held?: boolean;
}

export const GuidedLearningPlayer: React.FC<Props> = ({
  set,
  onClose,
  onAnswer,
  teacherMode = false,
  timeMultiplier,
  onStepEvent,
  startStepId,
  initialAnsweredStepIds,
  initialAnswers,
  resumeServerIdx,
  autoPlay = false,
  onReachedEnd,
  revealAnswers = false,
  held = false,
}) => {
  const { t } = useTranslation();
  const mode: GuidedLearningMode = set.mode;
  const revealMode = revealAnswers && !teacherMode;
  const publicSteps = useMemo(
    () => (revealMode ? set.steps.map(toPublicStep) : null),
    [revealMode, set.steps]
  );
  const revealKeys = useMemo(
    () => (revealMode ? answerKeysOf(set.steps) : undefined),
    [revealMode, set.steps]
  );
  const steps: GuidedLearningPublicStep[] = publicSteps ?? set.steps;
  const startIdx = Math.max(
    0,
    steps.findIndex((s) => s.id === startStepId)
  );
  const [currentIdx, setCurrentIdx] = useState(startIdx);
  const [activeStepId, setActiveStepId] = useState<string | null>(
    mode !== 'explore' || startStepId ? (steps[startIdx]?.id ?? null) : null
  );
  const [exploreImageIndex, setExploreImageIndex] = useState(
    steps[startIdx]?.imageIndex ?? 0
  );
  const [playing, setPlaying] = useState(autoPlay && mode === 'guided');
  const [progress, setProgress] = useState(0);
  const [answeredSteps, setAnsweredSteps] = useState<Set<string>>(
    () =>
      new Set([
        ...(initialAnsweredStepIds ?? []),
        ...(initialAnswers ?? []).map((a) => a.stepId),
      ])
  );
  const [answerMap, setAnswerMap] = useState<
    ReadonlyMap<string, string | string[]>
  >(() => new Map((initialAnswers ?? []).map((a) => [a.stepId, a.answer])));
  const answeredStepsRef = useRef(answeredSteps);
  // Keep the ref in sync directly in the render body (not a useEffect) so the
  // setInterval callback in startTimer always reads the latest value
  // synchronously — without needing answeredSteps in startTimer's dependency
  // array (which would restart the timer on every answer). A post-paint effect
  // would leave the callback reading a stale set until the effect commits.
  // CLAUDE.md-endorsed render-body ref sync; react-hooks/refs v7 false-positives
  // here because this component also adjusts state during render (the prevMode
  // latch below).
  // eslint-disable-next-line react-hooks/refs
  answeredStepsRef.current = answeredSteps;

  const playback: PlaybackMode = defaultPlayback(mode);

  const [prevMode, setPrevMode] = useState(mode);
  if (prevMode !== mode) {
    setPrevMode(mode);
    if (mode !== 'explore' && steps.length > 0) {
      setCurrentIdx(0);
      setActiveStepId(steps[0].id);
    } else if (mode === 'explore') {
      setActiveStepId(null);
      setExploreImageIndex(0);
    }
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const [rootWidth, setRootWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number') setRootWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compactFooter = rootWidth !== null && rootWidth < FOOTER_COMPACT_PX;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const progressRef = useRef(0);
  const [speed, setSpeed] = useLearnerSpeed();

  const schemaV2 = isGuidedLearningSetV2(set);

  const currentStep = steps[currentIdx] ?? null;
  const stepDuration = currentStep
    ? stepDurationMs(currentStep, {
        timeMultiplier,
        speed,
        watchPace: set.watchPace,
      })
    : 0;
  const stepDurationRef = useRef(stepDuration);
  // eslint-disable-next-line react-hooks/refs
  stepDurationRef.current = stepDuration;
  const activeStep = steps.find((s) => s.id === activeStepId) ?? null;

  const stepPlayback = mode !== 'explore';
  const [moved, setMoved] = useState(false);
  if (!moved && currentIdx !== startIdx) setMoved(true);
  const [resumeOffer, dismissResume] = useResumeOffer(
    set.id,
    steps.length,
    stepPlayback,
    resumeServerIdx,
    !moved && currentIdx === startIdx
  );
  const [readAloud, setReadAloud] = useState(false);
  const readAloudAvailable =
    stepPlayback &&
    (speechAvailable() || steps.some((s) => Boolean(s.narration?.url)));
  const isWatch = stepPlayback && playback === 'watch';
  const isTry = stepPlayback && playback === 'try';
  const autoAdvance = isWatch;
  const isHeld = held;

  const [run, setRun] = useState<StepRun>({
    idx: currentIdx,
    seq: 0,
    prevIdx: null,
    cursorDone: false,
    misclicks: 0,
    hinted: false,
    lastMiss: null,
    mediaEnded: false,
  });
  let stepRun = run;
  if (run.idx !== currentIdx) {
    stepRun = {
      idx: currentIdx,
      seq: run.seq + 1,
      prevIdx: run.idx,
      cursorDone: false,
      misclicks: 0,
      hinted: false,
      lastMiss: null,
      mediaEnded: false,
    };
    setRun(stepRun);
  }
  const currentTargeted = hasStepTarget(currentStep);
  const cursorAllowed = currentTargeted && !currentStep?.cursor?.hide;
  const prevStep =
    stepRun.prevIdx !== null ? (steps[stepRun.prevIdx] ?? null) : null;
  const prevOnSameImage =
    prevStep !== null &&
    currentStep !== null &&
    (prevStep.imageIndex ?? 0) === (currentStep.imageIndex ?? 0);
  const watchGlide = isWatch && cursorAllowed && !stepRun.cursorDone;
  const cameraStep = watchGlide && prevOnSameImage ? prevStep : currentStep;
  const markCursorDone = (seq: number) =>
    setRun((r) => (r.seq === seq ? { ...r, cursorDone: true } : r));
  const cursorCue: StageCursorCue | null =
    currentStep && watchGlide
      ? {
          key: `watch-${stepRun.seq}`,
          from:
            prevOnSameImage && prevStep && hasStepTarget(prevStep)
              ? { xPct: prevStep.xPct, yPct: prevStep.yPct }
              : null,
          to: { xPct: currentStep.xPct, yPct: currentStep.yPct },
          ripple: true,
          onDone: () => markCursorDone(stepRun.seq),
        }
      : currentStep && isTry && cursorAllowed && stepRun.hinted
        ? {
            key: `hint-${stepRun.seq}`,
            from: stepRun.lastMiss,
            to: { xPct: currentStep.xPct, yPct: currentStep.yPct },
            ripple: false,
          }
        : null;

  const voiceHeldRef = useRef(false);
  const handleVoiceDone = () => {
    if (!voiceHeldRef.current) return;
    voiceHeldRef.current = false;
    if (currentStep) emitRef.current('complete', currentStep.id);
    goNextRef.current();
  };
  const { speaking } = useReadAloud({
    enabled: readAloud && readAloudAvailable && !resumeOffer && !isHeld,
    step: currentStep,
    stepKey: currentStep && !watchGlide ? `${stepRun.seq}` : null,
    onDone: handleVoiceDone,
  });
  const speakingRef = useRef(speaking);
  // eslint-disable-next-line react-hooks/refs
  speakingRef.current = speaking;
  const mediaHeldRef = useRef(false);
  // eslint-disable-next-line react-hooks/refs
  mediaHeldRef.current =
    stepPlayback && holdsForMedia(currentStep) && !stepRun.mediaEnded;
  const releaseMedia = () => {
    if (!stepPlayback) return;
    setRun((r) => (r.seq === stepRun.seq ? { ...r, mediaEnded: true } : r));
  };
  const dismissActive = () => {
    if (activeStepId !== null && activeStepId === currentStep?.id) {
      releaseMedia();
    }
    setActiveStepId(null);
  };

  const enteredAtRef = useRef(0);
  const eventMode: PlaybackMode | null = mode === 'explore' ? null : playback;
  const completedSeqRef = useRef<number | null>(null);
  const seqRef = useRef(stepRun.seq);
  // eslint-disable-next-line react-hooks/refs
  seqRef.current = stepRun.seq;
  const emitStepEvent = (
    type: StepEvent['type'],
    stepId: string,
    at?: PctPoint
  ) => {
    if (type === 'complete') completedSeqRef.current = stepRun.seq;
    onStepEvent?.({
      stepId,
      type,
      mode: eventMode,
      ms: Math.max(0, Math.round(nowMs() - enteredAtRef.current)),
      ...(at ? { xPct: at.xPct, yPct: at.yPct } : {}),
    });
  };
  const emitRef = useRef(emitStepEvent);
  // eslint-disable-next-line react-hooks/refs
  emitRef.current = emitStepEvent;
  const eventStepId =
    mode === 'explore' ? activeStepId : (currentStep?.id ?? null);
  useEffect(() => {
    if (!eventStepId) return;
    enteredAtRef.current = nowMs();
    emitRef.current('enter', eventStepId);
    return () => emitRef.current('leave', eventStepId);
  }, [eventStepId]);

  const hintArmed =
    isTry &&
    cursorAllowed &&
    !stepRun.hinted &&
    currentStep !== null &&
    !resumeOffer;
  const hintStepId = currentStep?.id;
  const hintSeq = stepRun.seq;
  useEffect(() => {
    if (!hintArmed || !hintStepId) return;
    const id = setTimeout(() => {
      setRun((r) => (r.seq === hintSeq ? { ...r, hinted: true } : r));
      emitRef.current('hint', hintStepId);
    }, TRY_HINT_MS);
    return () => clearTimeout(id);
  }, [hintArmed, hintStepId, hintSeq]);

  const rawCurrentImageIndex =
    mode === 'explore' ? exploreImageIndex : (currentStep?.imageIndex ?? 0);
  const currentImageIndex =
    set.imageUrls.length === 0
      ? 0
      : Math.min(
          Math.max(rawCurrentImageIndex, 0),
          Math.max(set.imageUrls.length - 1, 0)
        );

  const panZoomTargetStep = mode === 'explore' ? activeStep : cameraStep;
  const panZoomActive =
    panZoomTargetStep?.interactionType === 'pan-zoom' ||
    panZoomTargetStep?.interactionType === 'pan-zoom-spotlight'
      ? panZoomTargetStep.id
      : null;

  const [zoomScale, setZoomScale] = useState(1);
  const [prevPanZoomId, setPrevPanZoomId] = useState<string | null>(null);
  if (schemaV2 && panZoomActive !== prevPanZoomId) {
    setPrevPanZoomId(panZoomActive);
    setZoomScale(
      panZoomActive
        ? (steps.find((s) => s.id === panZoomActive)?.panZoomScale ?? 2.5)
        : 1
    );
  }

  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(new Set());
  const markDone = useCallback((id: string) => {
    setDoneIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, []);

  const onReachedEndRef = useRef(onReachedEnd);
  // eslint-disable-next-line react-hooks/refs
  onReachedEndRef.current = onReachedEnd;
  const goNext = useCallback(() => {
    if (steps.length === 0) return;
    const leaving = steps[currentIdx];
    if (leaving) markDone(leaving.id);
    if (currentIdx >= steps.length - 1) {
      if (leaving && completedSeqRef.current !== seqRef.current) {
        emitRef.current('complete', leaving.id);
      }
      onReachedEndRef.current?.();
      return;
    }
    progressRef.current = 0;
    setProgress(0);
    setCurrentIdx((prev) => {
      const next = Math.min(prev + 1, steps.length - 1);
      setActiveStepId(steps[next]?.id ?? null);
      return next;
    });
  }, [steps, currentIdx, markDone]);

  const goNextRef = useRef(goNext);
  // eslint-disable-next-line react-hooks/refs
  goNextRef.current = goNext;

  const goPrev = useCallback(() => {
    if (steps.length === 0) return;
    progressRef.current = 0;
    setProgress(0);
    setCurrentIdx((prev) => {
      const prevIdx = Math.max(prev - 1, 0);
      setActiveStepId(steps[prevIdx]?.id ?? null);
      return prevIdx;
    });
  }, [steps]);

  const completeTryStep = (at: PctPoint) => {
    if (!currentStep) return;
    emitStepEvent('complete', currentStep.id, at);
    goNext();
  };

  const handleTargetClick = (hit: boolean, at: PctPoint) => {
    if (!currentStep) return;
    if (hit) {
      completeTryStep(at);
      return;
    }
    emitStepEvent('misclick', currentStep.id, at);
    const misclicks = stepRun.misclicks + 1;
    const hint = misclicks >= 2 && !stepRun.hinted && cursorAllowed;
    setRun((r) =>
      r.seq === stepRun.seq
        ? { ...r, misclicks, lastMiss: at, hinted: r.hinted || hint }
        : r
    );
    if (hint) emitStepEvent('hint', currentStep.id);
  };

  const startTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    progressRef.current = 0;
    voiceHeldRef.current = false;
    setProgress(0);

    if (stepDurationRef.current <= 0) return;

    const interval = 100;
    timerRef.current = setInterval(() => {
      const duration = stepDurationRef.current;
      if (duration <= 0) return;
      progressRef.current += interval / duration;
      setProgress(Math.min(progressRef.current, 1));
      if (progressRef.current >= 1) {
        if (mediaHeldRef.current) return;
        if (timerRef.current) clearInterval(timerRef.current);
        if (
          currentStep?.interactionType === 'question' &&
          currentStep.id &&
          !answeredStepsRef.current.has(currentStep.id)
        ) {
          return;
        }
        if (speakingRef.current) {
          voiceHeldRef.current = true;
          return;
        }
        if (currentStep) emitRef.current('complete', currentStep.id);
        goNext();
      }
    }, interval);
  }, [currentStep, answeredStepsRef, goNext]);

  const timerRuns =
    autoAdvance && playing && !watchGlide && !resumeOffer && !isHeld;
  useEffect(() => {
    if (timerRuns) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- starts an interval timer
      startTimer();
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [timerRuns, currentIdx, startTimer]);

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isHeld) return;
    const scope = rootRef.current;
    const activeElement = document.activeElement;
    const hasKeyboardFocus = Boolean(
      scope && activeElement && scope.contains(activeElement)
    );
    const isHovered = Boolean(scope?.matches(':hover'));
    if (!hasKeyboardFocus && !isHovered) return;

    const target = event.target as HTMLElement | null;
    const navKey = NAV_KEYS.includes(event.key);
    const footerButton =
      navKey &&
      Boolean(scope && target && scope.contains(target)) &&
      Boolean(target?.closest('[data-gl-footer]')) &&
      !target?.closest('[role="dialog"]');
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable ||
        ((target.tagName === 'BUTTON' || target.tagName === 'A') &&
          !footerButton))
    ) {
      return;
    }

    if (event.key === 'Escape') {
      dismissActive();
      return;
    }

    if ((mode === 'structured' || mode === 'guided') && navKey) {
      event.preventDefault();
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') goPrev();
      else goNext();
      return;
    }

    const onStage = Boolean(target?.hasAttribute('data-gl-stage'));
    if (
      isTry &&
      onStage &&
      currentStep &&
      currentTargeted &&
      (event.key === 'Enter' || event.code === 'Space')
    ) {
      event.preventDefault();
      completeTryStep({ xPct: currentStep.xPct, yPct: currentStep.yPct });
      return;
    }

    if (autoAdvance && event.code === 'Space' && onStage) {
      event.preventDefault();
      setPlaying((prev) => !prev);
    }
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => handleKeyDown(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!stepPlayback || resumeOffer) return;
    writeResume({
      id: set.id,
      idx: currentIdx,
      mode: playback,
      updatedAt: Date.now(),
    });
  }, [stepPlayback, resumeOffer, set.id, currentIdx, playback]);

  const resumeAt = (idx: number) => {
    dismissResume();
    jumpTo(Math.min(Math.max(idx, 0), steps.length - 1));
  };

  const handlePinClick = (step: GuidedLearningPublicStep) => {
    if (mode === 'explore') {
      setExploreImageIndex(step.imageIndex ?? 0);
      setActiveStepId((prev) => (prev === step.id ? null : step.id));
      return;
    }
    if (step.id === currentStep?.id) setActiveStepId(step.id);
  };

  const handleAnswer = (
    stepId: string,
    answer: string | string[],
    isCorrect: boolean | null
  ) => {
    setAnsweredSteps((prev) => new Set([...prev, stepId]));
    setAnswerMap((prev) => new Map(prev).set(stepId, answer));
    onAnswer?.(stepId, answer, isCorrect);
  };

  const readAloudToggle = (
    <button
      type="button"
      {...tourAttr('gl-player.read-aloud')}
      aria-pressed={readAloud}
      aria-label={t('glPlayer.readAloud')}
      title={t('glPlayer.readAloud')}
      onClick={() => {
        if (readAloud) handleVoiceDone();
        setReadAloud(!readAloud);
      }}
      className={`relative flex items-center justify-center rounded-full border transition-colors shrink-0 ${focusRing} ${
        readAloud
          ? 'bg-brand-blue-primary text-white border-brand-blue-primary'
          : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
      }`}
      style={{ width: 'min(36px, 5.5cqmin)', height: 'min(36px, 5.5cqmin)' }}
    >
      <TouchHitBox round />
      {readAloud ? (
        <Volume2
          aria-hidden="true"
          style={{ width: 'min(18px, 3cqmin)', height: 'min(18px, 3cqmin)' }}
        />
      ) : (
        <VolumeX
          aria-hidden="true"
          style={{ width: 'min(18px, 3cqmin)', height: 'min(18px, 3cqmin)' }}
        />
      )}
    </button>
  );

  const announcedStep = mode === 'explore' ? activeStep : currentStep;
  const announcedIdx = announcedStep ? steps.indexOf(announcedStep) : -1;
  const liveText =
    announcedStep && !watchGlide
      ? t('glPlayer.live', {
          current: announcedIdx + 1,
          total: steps.length,
          text: spokenStepText(announcedStep),
        })
      : '';

  const footerKind: 'structured' | 'guided' = isWatch ? 'guided' : 'structured';

  const footerButtonClass = `relative flex items-center justify-center rounded-full bg-slate-100 border border-slate-200 hover:bg-slate-200 text-slate-700 transition-all duration-200 active:scale-95 ${focusRing}`;
  const nextButtonClass = `relative flex items-center justify-center rounded-full bg-brand-blue-primary hover:bg-brand-blue-dark text-white transition-all duration-200 active:scale-95 ${focusRing}`;

  const nextDisabled = currentIdx === steps.length - 1 && !onReachedEnd;

  const jumpTo = (i: number) => {
    progressRef.current = 0;
    setProgress(0);
    setCurrentIdx(i);
    setActiveStepId(steps[i]?.id ?? null);
  };

  const handleStageAdvance = () => {
    const type = activeStep?.interactionType;
    const blocked = resumeOffer !== null || isHeld;
    if (type === 'audio' || type === 'video') {
      if (stepPlayback) {
        releaseMedia();
        if (autoAdvance && playing && currentStep && !blocked) {
          emitStepEvent('complete', currentStep.id);
        }
      }
      if (autoAdvance && playing && !blocked) goNext();
      return;
    }
    if (mode !== 'explore') {
      if (!blocked) goNext();
    } else setActiveStepId(null);
  };

  return (
    <PlayerShell
      rootRef={rootRef}
      topBar={
        <PlayerTopBar
          title={set.title}
          mode={mode}
          onClose={onClose}
          imageCount={set.imageUrls.length}
          currentImageIndex={currentImageIndex}
          onSelectImage={(imageIndex) => {
            setExploreImageIndex(imageIndex);
            setActiveStepId(null);
          }}
        />
      }
      footer={
        playerShowsFooter(mode, steps.length) ? (
          <>
            <button
              {...tourAttr('gl-player.prev')}
              onClick={goPrev}
              disabled={currentIdx === 0}
              aria-label={t('glPlayer.prev')}
              className={`${footerButtonClass} disabled:opacity-40`}
              style={FOOTER_BUTTON_SIZE}
            >
              <TouchHitBox round />
              <ChevronLeft style={FOOTER_ICON_SIZE} />
            </button>
            {footerKind === 'guided' && (
              <button
                {...tourAttr('gl-player.play-pause')}
                onClick={() => setPlaying((v) => !v)}
                aria-label={playing ? t('glPlayer.pause') : t('glPlayer.play')}
                className={footerButtonClass}
                style={FOOTER_BUTTON_SIZE}
              >
                <TouchHitBox round />
                {playing ? (
                  <Pause style={FOOTER_ICON_SIZE} />
                ) : (
                  <Play style={FOOTER_ICON_SIZE} />
                )}
              </button>
            )}
            {footerKind === 'guided' ? (
              <WatchScrubber
                count={steps.length}
                index={currentIdx}
                progress={progress}
                onSeek={jumpTo}
              />
            ) : steps.length > 20 ? (
              <div
                role="progressbar"
                aria-label={t('glPlayer.stepProgress')}
                aria-valuemin={1}
                aria-valuemax={steps.length}
                aria-valuenow={currentIdx + 1}
                className="flex-1 rounded-full bg-slate-200 overflow-hidden"
                style={{ height: 'clamp(6px, 1.5cqmin, 10px)' }}
              >
                <div
                  className="h-full rounded-full bg-brand-blue-primary transition-[width] duration-200"
                  style={{
                    width: `${((currentIdx + 1) / steps.length) * 100}%`,
                  }}
                />
              </div>
            ) : steps.length === 1 ? (
              <div className="flex-1" />
            ) : (
              <div
                className="flex-1 flex items-center justify-center flex-wrap"
                style={{ gap: 'min(4px, 1cqmin)' }}
              >
                {steps.map((s, i) => (
                  <button
                    key={s.id}
                    {...tourAttr('gl-player.step-dot')}
                    onClick={() => jumpTo(i)}
                    className={`relative rounded-full transition-all ${focusRing} ${
                      i === currentIdx
                        ? 'bg-brand-blue-primary'
                        : 'bg-slate-300 hover:bg-slate-400'
                    }`}
                    style={{
                      width:
                        i === currentIdx
                          ? 'clamp(20px, 5cqmin, 36px)'
                          : 'clamp(8px, 2cqmin, 14px)',
                      height: 'clamp(8px, 2cqmin, 14px)',
                    }}
                    aria-label={t('glPlayer.goToStep', { n: i + 1 })}
                    aria-current={i === currentIdx ? 'step' : undefined}
                  >
                    <TouchHitBox width="calc(100% + min(4px, 1cqmin))" />
                  </button>
                ))}
              </div>
            )}
            {compactFooter ? (
              <FooterOverflow>
                {readAloudAvailable && readAloudToggle}
                <SpeedControl speed={speed} onChange={setSpeed} />
              </FooterOverflow>
            ) : (
              <>
                {readAloudAvailable && readAloudToggle}
                <SpeedControl speed={speed} onChange={setSpeed} />
              </>
            )}
            <StepOutline
              steps={steps}
              currentIdx={currentIdx}
              doneIds={doneIds}
              showSlides={set.imageUrls.length > 1}
              canJump={(i) => !isTry || i <= currentIdx}
              onJump={jumpTo}
            />
            <button
              {...tourAttr('gl-player.next')}
              onClick={goNext}
              disabled={nextDisabled}
              aria-label={t('glPlayer.next')}
              className={`${nextButtonClass} disabled:opacity-40`}
              style={FOOTER_BUTTON_SIZE}
            >
              <TouchHitBox round />
              <ChevronRight style={FOOTER_ICON_SIZE} />
            </button>
          </>
        ) : undefined
      }
    >
      <GuidedLearningStage
        set={set}
        steps={steps}
        imageIndex={currentImageIndex}
        activeStepId={watchGlide ? null : activeStepId}
        currentStepId={cameraStep?.id ?? null}
        authorMode={mode}
        answeredStepIds={answeredSteps}
        teacherMode={teacherMode}
        zoomScale={zoomScale}
        onPinClick={(stepId) => {
          const step = steps.find((st) => st.id === stepId);
          if (step) handlePinClick(step);
        }}
        onAnswer={handleAnswer}
        onAdvance={handleStageAdvance}
        onDismiss={dismissActive}
        onMediaError={releaseMedia}
        mediaPaused={isHeld}
        onResetZoom={() => setZoomScale(1)}
        motionSpeed={speed}
        cursor={cursorCue}
        onTargetClick={isTry && currentTargeted ? handleTargetClick : undefined}
        misclickCount={stepRun.misclicks}
        accessibleOverlays
        youtubeEndEvents
        revealKeys={revealKeys}
        touchTargets
        slideLoading
        priorAnswers={!teacherMode ? answerMap : undefined}
      />
      {resumeOffer && (
        <ResumePrompt
          stepNumber={resumeOffer.idx + 1}
          onResume={() => resumeAt(resumeOffer.idx)}
          onStartOver={dismissResume}
        />
      )}
      <div aria-live="polite" className="sr-only" data-testid="gl-live">
        {liveText}
      </div>
      {isTry && (
        <div aria-live="polite" className="sr-only" data-testid="gl-miss-live">
          {stepRun.misclicks > 0 && (
            <span key={`${stepRun.seq}-${stepRun.misclicks}`}>
              {t('glPlayer.miss')}
            </span>
          )}
        </div>
      )}
    </PlayerShell>
  );
};
