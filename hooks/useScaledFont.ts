import { useMemo } from 'react';

export const useScaledFont = (
  widgetWidth: number,
  widgetHeight: number,
  baseFactor: number = 1,
  minSize: number = 12,
  maxSize: number = 120
) => {
  return useMemo(() => {
    const minDim = Math.min(widgetWidth, widgetHeight);

    const scaledSize = minDim * 0.1 * baseFactor;

    return Math.max(minSize, Math.min(maxSize, scaledSize));
  }, [widgetWidth, widgetHeight, baseFactor, minSize, maxSize]);
};
