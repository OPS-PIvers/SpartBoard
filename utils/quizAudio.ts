interface CustomWindow extends Window {
  webkitAudioContext: typeof AudioContext;
}

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (audioCtx) return audioCtx;

  if (typeof window === 'undefined') return null;

  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as CustomWindow).webkitAudioContext;
  if (!AudioContextClass) return null;

  try {
    audioCtx = new AudioContextClass();
  } catch {
    return null;
  }
  return audioCtx;
}

function ensureResumed(): AudioContext | null {
  const ctx = getCtx();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  return ctx;
}

interface Tone {
  type: OscillatorType;
  pitch: (frequency: AudioParam, start: number) => void;
  volume: number;
  fade: number;
  length: number;
}

function playTone(
  ctx: AudioContext,
  start: number,
  { type, pitch, volume, fade, length }: Tone
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  pitch(osc.frequency, start);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.01, start + fade);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length);
}

function playSound(tone: Tone) {
  const ctx = ensureResumed();
  if (ctx) playTone(ctx, ctx.currentTime, tone);
}

function playMelody(
  notes: readonly number[],
  gap: number,
  tone: Omit<Tone, 'pitch'>
) {
  const ctx = ensureResumed();
  if (!ctx) return;
  const now = ctx.currentTime;
  notes.forEach((note, i) =>
    playTone(ctx, now + i * gap, {
      ...tone,
      pitch: (frequency, start) => frequency.setValueAtTime(note, start),
    })
  );
}

export function playCorrectChime() {
  playSound({
    type: 'sine',
    pitch: (frequency, start) => {
      frequency.setValueAtTime(523.25, start);
      frequency.setValueAtTime(659.25, start + 0.1);
      frequency.setValueAtTime(783.99, start + 0.2);
    },
    volume: 0.3,
    fade: 0.4,
    length: 0.4,
  });
}

export function playIncorrectBuzz() {
  playSound({
    type: 'sawtooth',
    pitch: (frequency, start) => {
      frequency.setValueAtTime(300, start);
      frequency.exponentialRampToValueAtTime(150, start + 0.25);
    },
    volume: 0.15,
    fade: 0.3,
    length: 0.3,
  });
}

export function playCountdownTick() {
  playSound({
    type: 'sine',
    pitch: (frequency, start) => frequency.setValueAtTime(880, start),
    volume: 0.15,
    fade: 0.08,
    length: 0.1,
  });
}

export function playPodiumFanfare() {
  playMelody([523.25, 659.25, 783.99, 1046.5], 0.15, {
    type: 'triangle',
    volume: 0.25,
    fade: 0.3,
    length: 0.35,
  });
}

export function playQuizCompleteCelebration() {
  playMelody([523.25, 587.33, 659.25, 783.99, 1046.5], 0.12, {
    type: 'sine',
    volume: 0.2,
    fade: 0.5,
    length: 0.55,
  });
}

export function playStreakSound() {
  playSound({
    type: 'sine',
    pitch: (frequency, start) => {
      frequency.setValueAtTime(400, start);
      frequency.exponentialRampToValueAtTime(1200, start + 0.2);
    },
    volume: 0.2,
    fade: 0.3,
    length: 0.3,
  });
}
