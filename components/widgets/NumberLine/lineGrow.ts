// 0 below 400px tall to 1 at 500px, in 0.05 steps, so the line grows smoothly instead of jumping at 500.
export const lineGrow = (height: number): number =>
  Math.round(Math.min(1, Math.max(0, (height - 400) / 100)) * 20) / 20;
