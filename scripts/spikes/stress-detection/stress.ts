import nucleiData from './nuclei.json';

const NUCLEUS_TOKENS: ReadonlySet<string> = new Set(nucleiData.nuclei);

export interface TimedPhoneme {
  symbol: string;
  startFrame: number;
  endFrame: number;
}

export interface NucleusMeasurement {
  energy: number;
  f0Hz: number | null;
}

export interface Nucleus {
  phonemeIndex: number;
  symbol: string;
  durationFrames: number;
}

export type StressLanguage = 'en' | 'es' | 'de';

export interface StressDetectorConfig {
  cueWeights: {
    duration: number;
    energy: number;
    pitch: number;
  };
  minProminenceMargin: number;
  language: StressLanguage;
}

export interface StressEvidence {
  detected: number;
  accepted: readonly number[];
}

export const REDUCED_VOWELS: ReadonlySet<string> = new Set([
  'ə',
  'ɐ',
  'ɚ',
  'ᵻ',
]);

export function isNucleus(symbol: string): boolean {
  return NUCLEUS_TOKENS.has(symbol);
}

export function countSyllables(phonemes: readonly string[]): number {
  return phonemes.filter(isNucleus).length;
}

export function extractNuclei(phonemes: readonly TimedPhoneme[]): Nucleus[] {
  const nuclei: Nucleus[] = [];
  phonemes.forEach((p, phonemeIndex) => {
    if (!isNucleus(p.symbol)) return;
    nuclei.push({
      phonemeIndex,
      symbol: p.symbol,
      durationFrames: p.endFrame - p.startFrame,
    });
  });
  return nuclei;
}

function normalise(values: readonly number[]): number[] {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (hi === lo) return values.map(() => 0.5);
  return values.map((v) => (v - lo) / (hi - lo));
}

export function prominenceScores(
  nuclei: readonly Nucleus[],
  measurements: readonly NucleusMeasurement[],
  config: StressDetectorConfig
): number[] {
  const duration = normalise(nuclei.map((n) => n.durationFrames));
  const energy = normalise(measurements.map((m) => m.energy));

  const pitchTracked = measurements.every((m) => m.f0Hz !== null);
  const pitch = pitchTracked
    ? normalise(measurements.map((m) => m.f0Hz as number))
    : nuclei.map(() => 0);

  const w = config.cueWeights;
  const activeTotal = w.duration + w.energy + (pitchTracked ? w.pitch : 0) || 1;

  return nuclei.map((nucleus, i) => {
    let score =
      (w.duration * duration[i] +
        w.energy * energy[i] +
        (pitchTracked ? w.pitch * pitch[i] : 0)) /
      activeTotal;

    if (config.language === 'en' && REDUCED_VOWELS.has(nucleus.symbol)) {
      score = 0;
    }
    return score;
  });
}

export interface AlignmentEntryLike {
  position: number;
  targetIPA: string | null;
  spokenIPA: string | null;
  status: 'correct' | 'substituted' | 'omitted' | 'inserted';
}

export function mapToTargetSyllable(
  nucleus: Nucleus,
  alignment: readonly AlignmentEntryLike[],
  targetPhonemes: readonly string[]
): number | null {
  let spokenCursor = -1;
  let entry: AlignmentEntryLike | undefined;
  for (const candidate of alignment) {
    if (candidate.spokenIPA === null) continue;
    spokenCursor += 1;
    if (spokenCursor === nucleus.phonemeIndex) {
      entry = candidate;
      break;
    }
  }

  if (!entry || entry.status === 'inserted') return null;

  const targetSyllable = countSyllables(
    targetPhonemes.slice(0, entry.position)
  );
  return targetSyllable > 0 ? targetSyllable : null;
}

export function scoreStress(evidence: StressEvidence): number {
  return evidence.accepted.includes(evidence.detected) ? 100 : 0;
}

export function detectStress(input: {
  spokenPhonemes: readonly TimedPhoneme[];
  measurements: readonly NucleusMeasurement[];
  alignment: readonly AlignmentEntryLike[];
  targetPhonemes: readonly string[];
  accepted: readonly number[];
  config: StressDetectorConfig;
}): StressEvidence | null {
  const {
    spokenPhonemes,
    measurements,
    alignment,
    targetPhonemes,
    accepted,
    config,
  } = input;

  if (accepted.length === 0) return null;

  const nuclei = extractNuclei(spokenPhonemes);
  if (nuclei.length === 0) return null;
  if (measurements.length !== nuclei.length) return null;

  if (nuclei.length === 1) {
    const only = mapToTargetSyllable(nuclei[0], alignment, targetPhonemes);
    return only === null ? null : { detected: only, accepted };
  }

  const scores = prominenceScores(nuclei, measurements, config);
  const ranked = scores
    .map((score, i) => ({ score, i }))
    .sort((a, b) => b.score - a.score);

  if (ranked[0].score - ranked[1].score < config.minProminenceMargin)
    return null;

  const detected = mapToTargetSyllable(
    nuclei[ranked[0].i],
    alignment,
    targetPhonemes
  );
  return detected === null ? null : { detected, accepted };
}
