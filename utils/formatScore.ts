export const roundScore = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

export const formatScore = (n: number): string => String(roundScore(n));
