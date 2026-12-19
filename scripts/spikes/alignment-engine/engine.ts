export type AlignmentStatus =
  'correct' | 'substituted' | 'omitted' | 'inserted';

export interface AlignmentEntry {
  position: number;
  targetIPA: string | null;
  spokenIPA: string | null;
  status: AlignmentStatus;
}

export interface StressInput {
  detected: number[];
  accepted: number[][];
}

export interface EvaluateInput {
  targetPhonemes: string[];
  spokenPhonemes: string[];
  matchLevel: string;
  thresholds: Record<string, number>;
  stress?: StressInput;
  stressWeight?: number;
}

export interface EvaluateMetrics {
  targetPhonemeCount: number;
  correctCount: number;
  substitutionCount: number;
  omissionCount: number;
  insertionCount: number;
  per: number;
}

export interface EvaluateResult {
  score: number;
  segmentScore: number;
  stressScore: number | null;
  appliedStressWeight: number;
  passed: boolean;
  matchLevel: string;
  requiredScore: number;
  metrics: EvaluateMetrics;
  alignment: AlignmentEntry[];
}

export class InvalidMatchLevelError extends Error {
  public readonly matchLevel: string;
  public readonly availableLevels: string[];

  constructor(matchLevel: string, availableLevels: string[]) {
    super(
      `Unknown matchLevel "${matchLevel}". Configured levels: ${
        availableLevels.length > 0 ? availableLevels.join(', ') : '(none)'
      }`
    );
    this.name = 'InvalidMatchLevelError';
    this.matchLevel = matchLevel;
    this.availableLevels = availableLevels;
  }
}

export class EmptyReferenceError extends Error {
  constructor() {
    super(
      'targetPhonemes is empty — a question with no reference phonemes cannot be graded'
    );
    this.name = 'EmptyReferenceError';
  }
}

export class InvalidStressWeightError extends Error {
  constructor(weight: number) {
    super(`stressWeight must be between 0 and 1, received ${weight}`);
    this.name = 'InvalidStressWeightError';
  }
}

function scoreStress(stress: StressInput): number | null {
  if (stress.accepted.length === 0) return null;

  let best = 0;
  for (const variant of stress.accepted) {
    const span = Math.max(variant.length, stress.detected.length);
    if (span === 0) {
      best = Math.max(best, 100);
      continue;
    }
    let matched = 0;
    for (let k = 0; k < span; k++) {
      if (variant[k] !== undefined && variant[k] === stress.detected[k])
        matched++;
    }
    best = Math.max(best, (matched / span) * 100);
  }
  return best;
}

export function evaluatePronunciation(input: EvaluateInput): EvaluateResult {
  const { targetPhonemes, spokenPhonemes, matchLevel, thresholds, stress } =
    input;

  if (!Object.prototype.hasOwnProperty.call(thresholds, matchLevel)) {
    throw new InvalidMatchLevelError(matchLevel, Object.keys(thresholds));
  }
  const requiredScore = thresholds[matchLevel];

  const stressWeight = input.stressWeight ?? 0;
  if (!Number.isFinite(stressWeight) || stressWeight < 0 || stressWeight > 1) {
    throw new InvalidStressWeightError(stressWeight);
  }

  if (targetPhonemes.length === 0) {
    throw new EmptyReferenceError();
  }

  const n = targetPhonemes.length;
  const m = spokenPhonemes.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  );
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] =
        targetPhonemes[i - 1] === spokenPhonemes[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }

  let i = n;
  let j = m;
  const alignment: AlignmentEntry[] = [];
  let substitutions = 0;
  let omissions = 0;
  let insertions = 0;
  let correct = 0;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && targetPhonemes[i - 1] === spokenPhonemes[j - 1]) {
      alignment.unshift({
        position: i,
        targetIPA: targetPhonemes[i - 1],
        spokenIPA: spokenPhonemes[j - 1],
        status: 'correct',
      });
      correct++;
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      alignment.unshift({
        position: i,
        targetIPA: targetPhonemes[i - 1],
        spokenIPA: spokenPhonemes[j - 1],
        status: 'substituted',
      });
      substitutions++;
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      alignment.unshift({
        position: i,
        targetIPA: targetPhonemes[i - 1],
        spokenIPA: null,
        status: 'omitted',
      });
      omissions++;
      i--;
    } else {
      alignment.unshift({
        position: i,
        targetIPA: null,
        spokenIPA: spokenPhonemes[j - 1],
        status: 'inserted',
      });
      insertions++;
      j--;
    }
  }

  const totalEdits = substitutions + omissions + insertions;
  const per = totalEdits / n;
  const segmentScore = Math.max(0, Math.round((1 - per) * 100));

  const stressScore = stress ? scoreStress(stress) : null;
  const appliedStressWeight = stressScore === null ? 0 : stressWeight;
  const score =
    stressScore === null
      ? segmentScore
      : Math.round(
          (1 - appliedStressWeight) * segmentScore +
            appliedStressWeight * stressScore
        );

  return {
    score,
    segmentScore,
    stressScore,
    appliedStressWeight,
    passed: score >= requiredScore,
    matchLevel,
    requiredScore,
    metrics: {
      targetPhonemeCount: n,
      correctCount: correct,
      substitutionCount: substitutions,
      omissionCount: omissions,
      insertionCount: insertions,
      per: Number(per.toFixed(3)),
    },
    alignment,
  };
}
