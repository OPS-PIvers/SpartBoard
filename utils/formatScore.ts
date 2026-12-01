/** A score kept to two decimal places. */
export const roundScore = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

/** A score as text: up to two decimals, trailing zeros dropped (17, 9.5, 12.75). */
export const formatScore = (n: number): string => String(roundScore(n));
