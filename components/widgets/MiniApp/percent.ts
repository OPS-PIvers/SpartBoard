export const percent = (score: number, max: number): number =>
  max > 0 ? Math.round((score / max) * 100) : 0;
