export type SpeechEndEvent = 'ended' | 'no-speech';

export interface SpeechEndOptions {
  endSilenceMs: number;
  noSpeechMs: number;
  minSpeechMs: number;
}

export const SPEECH_END_DEFAULTS: SpeechEndOptions = {
  endSilenceMs: 1000,
  noSpeechMs: 5000,
  minSpeechMs: 150,
};

const OVER_FLOOR = 3.2;
const ABSOLUTE_FLOOR = 0.008;
const FLOOR_SMOOTHING = 3;
const DIGITAL_SILENCE = 0.0001;
const FLOOR_PERCENTILE = 0.1;
const MAX_FRAME_MS = 100;

interface Frame {
  rms: number;
  at: number;
  ms: number;
}

export function createSpeechEndDetector(
  options: SpeechEndOptions = SPEECH_END_DEFAULTS
) {
  const frames: Frame[] = [];
  const levels: number[] = [];
  let startedAt: number | null = null;
  let heardSound = false;

  return {
    push(rms: number, at: number): SpeechEndEvent | null {
      startedAt ??= at;
      const previous = frames[frames.length - 1];
      frames.push({
        rms,
        at,
        ms: previous ? Math.min(at - previous.at, MAX_FRAME_MS) : 0,
      });
      if (rms >= DIGITAL_SILENCE) heardSound = true;
      if (frames.length >= FLOOR_SMOOTHING) {
        let sum = 0;
        for (let i = frames.length - FLOOR_SMOOTHING; i < frames.length; i++)
          sum += frames[i].rms;
        const level = sum / FLOOR_SMOOTHING;
        if (level >= DIGITAL_SILENCE) levels.push(level);
      }
      const sorted = [...levels].sort((a, b) => a - b);
      const floor = sorted.length
        ? sorted[Math.floor(sorted.length * FLOOR_PERCENTILE)]
        : 0;
      const threshold = Math.max(floor * OVER_FLOOR, ABSOLUTE_FLOOR);
      let voicedMs = 0;
      let lastVoicedAt: number | null = null;
      for (const frame of frames) {
        if (frame.rms < threshold) continue;
        voicedMs += frame.ms;
        lastVoicedAt = frame.at;
      }
      if (voicedMs >= options.minSpeechMs && lastVoicedAt !== null) {
        return at - lastVoicedAt >= options.endSilenceMs ? 'ended' : null;
      }
      return heardSound && at - startedAt >= options.noSpeechMs
        ? 'no-speech'
        : null;
    },
  };
}
