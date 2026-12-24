export type ScoreTone = 'success' | 'warn' | 'danger';

export interface ScoreColorClasses {
  text: string;
  bar: string;
  band: string;
}

const TONE_CLASSES: Record<ScoreTone, ScoreColorClasses> = {
  success: {
    text: 'text-emerald-700',
    bar: 'bg-emerald-500',
    band: 'bg-emerald-50 border-emerald-200',
  },
  warn: {
    text: 'text-amber-700',
    bar: 'bg-amber-500',
    band: 'bg-amber-50 border-amber-200',
  },
  danger: {
    text: 'text-brand-red-primary',
    bar: 'bg-brand-red-primary',
    band: 'bg-rose-50 border-rose-200',
  },
};

export function scoreTone(score: number): ScoreTone {
  if (score >= 80) return 'success';
  if (score >= 60) return 'warn';
  return 'danger';
}

export function scoreColorClasses(score: number): ScoreColorClasses {
  return TONE_CLASSES[scoreTone(score)];
}

export interface ScoreDistributionBand {
  label: string;
  min: number;
  max: number;
  color: string;
}

export const SCORE_DISTRIBUTION_BANDS: readonly ScoreDistributionBand[] = [
  { label: '90–100%', min: 90, max: Infinity, color: 'bg-emerald-500' },
  { label: '80–89%', min: 80, max: 89, color: 'bg-brand-blue-light' },
  { label: '60–79%', min: 60, max: 79, color: 'bg-amber-400' },
  { label: '0–59%', min: 0, max: 59, color: 'bg-brand-red-light' },
];

export function scoreBandOf(score: number): ScoreDistributionBand {
  return (
    SCORE_DISTRIBUTION_BANDS.find((b) => score >= b.min) ??
    SCORE_DISTRIBUTION_BANDS[SCORE_DISTRIBUTION_BANDS.length - 1]
  );
}

export function bucketScores(
  scores: readonly number[]
): { band: ScoreDistributionBand; count: number }[] {
  return SCORE_DISTRIBUTION_BANDS.map((band) => ({
    band,
    count: scores.filter((s) => scoreBandOf(s) === band).length,
  }));
}
