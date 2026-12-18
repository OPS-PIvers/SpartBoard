import { useState, useEffect, useCallback, useRef } from 'react';

import type { BreathingConfig } from '@/types';

type BreathingPattern = BreathingConfig['pattern'];

interface PatternData {
  inhale: number;
  hold1: number;
  exhale: number;
  hold2: number;
}

const PATTERNS: Record<BreathingPattern, PatternData> = {
  '4-4-4-4': { inhale: 4, hold1: 4, exhale: 4, hold2: 4 }, // Box breathing
  '4-7-8': { inhale: 4, hold1: 7, exhale: 8, hold2: 0 }, // Relaxing breath
  '5-5': { inhale: 5, hold1: 0, exhale: 5, hold2: 0 }, // Coherent breathing
};

export type BreathingPhase = 'ready' | 'inhale' | 'hold1' | 'exhale' | 'hold2';

export const useBreathing = (patternId: BreathingPattern) => {
  const pattern = PATTERNS[patternId];

  const [isActive, setIsActive] = useState(false);
  const [phase, setPhase] = useState<BreathingPhase>('ready');
  const [timeLeft, setTimeLeft] = useState(0);
  const [progress, setProgress] = useState(0);

  const stateRef = useRef({
    isActive,
    phase,
    timeLeft,
    progress,
    startTime: 0,
    phaseDuration: 0,
  });

  useEffect(() => {
    stateRef.current.isActive = isActive;
    stateRef.current.phase = phase;
    stateRef.current.timeLeft = timeLeft;
    stateRef.current.progress = progress;
  }, [isActive, phase, timeLeft, progress]);

  const reset = useCallback(() => {
    setIsActive(false);
    setPhase('ready');
    setTimeLeft(0);
    setProgress(0);
  }, []);

  const patternRef = useRef(pattern);
  useEffect(() => {
    const newPattern = PATTERNS[patternId];
    patternRef.current = newPattern;

    const currentPhase = stateRef.current.phase;
    if (currentPhase !== 'ready') {
      const newPhaseDuration = newPattern[currentPhase] * 1000;
      stateRef.current.phaseDuration = newPhaseDuration;
      if (stateRef.current.isActive) {
        stateRef.current.startTime =
          newPhaseDuration > 0
            ? performance.now() - stateRef.current.progress * newPhaseDuration
            : performance.now();
      }
    }
  }, [patternId]);

  const toggleActive = useCallback(() => {
    setIsActive((prev) => {
      if (!prev) {
        const now = performance.now();
        const currentPhase = stateRef.current.phase;

        if (currentPhase === 'ready') {
          const newPhase = 'inhale';
          setPhase(newPhase);
          const duration = patternRef.current[newPhase];
          setTimeLeft(duration);
          setProgress(0);
          stateRef.current.startTime = now;
          stateRef.current.phaseDuration = duration * 1000;
        } else {
          const { phaseDuration, progress } = stateRef.current;
          const elapsedAlready = progress * phaseDuration;
          stateRef.current.startTime = now - elapsedAlready;
        }
        return true;
      } else {
        return false;
      }
    });
  }, []);

  useEffect(() => {
    if (!isActive) return;

    let animationFrameId: number;

    const tick = (now: number) => {
      const { phase, startTime, phaseDuration } = stateRef.current;
      const p = patternRef.current;

      const elapsed = now - startTime;

      if (elapsed >= phaseDuration) {
        let nextPhase: BreathingPhase;

        switch (phase) {
          case 'inhale':
            nextPhase = p.hold1 > 0 ? 'hold1' : 'exhale';
            break;
          case 'hold1':
            nextPhase = 'exhale';
            break;
          case 'exhale':
            nextPhase = p.hold2 > 0 ? 'hold2' : 'inhale';
            break;
          case 'hold2':
            nextPhase = 'inhale';
            break;
          default:
            nextPhase = 'ready';
        }

        const nextDuration = nextPhase !== 'ready' ? p[nextPhase] : 0;

        setPhase(nextPhase);
        setTimeLeft(nextDuration);
        setProgress(0);

        stateRef.current.startTime = now;
        stateRef.current.phaseDuration = nextDuration * 1000;
      } else {
        const currentProgress = elapsed / phaseDuration;
        const currentSecondsLeft = Math.ceil((phaseDuration - elapsed) / 1000);

        setProgress(currentProgress);
        setTimeLeft(currentSecondsLeft);
      }

      animationFrameId = requestAnimationFrame(tick);
    };

    animationFrameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [isActive]);

  return {
    isActive,
    phase,
    timeLeft,
    progress,
    toggleActive,
    reset,
  };
};
