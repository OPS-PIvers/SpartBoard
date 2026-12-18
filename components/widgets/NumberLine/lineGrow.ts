export const lineGrow = (height: number): number =>
  Math.round(Math.min(1, Math.max(0, (height - 400) / 100)) * 20) / 20;
