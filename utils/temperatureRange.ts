/** One admin temperature range, as Weather and Recess Gear store it. */
export interface TemperatureBand {
  min: number;
  max: number;
  type?: 'range' | 'above' | 'below';
}

const distance = (range: TemperatureBand, temp: number): number => {
  if (range.type === 'above') return temp > range.min ? 0 : range.min - temp;
  if (range.type === 'below') return temp < range.max ? 0 : temp - range.max;
  if (temp < range.min) return range.min - temp;
  if (temp > range.max) return temp - range.max;
  return 0;
};

// "above" and "below" exclude their bound, so "below 32" and "32 to 50" never both match 32°.
const isExact = (range: TemperatureBand, temp: number): boolean => {
  if (range.type === 'above') return temp > range.min;
  if (range.type === 'below') return temp < range.max;
  return temp >= range.min && temp <= range.max;
};

/** Ranges are typed in whole degrees, so a reading in the gap between two (24.3° between "below 24" and "25 to 43") takes the closer one. */
export function matchTemperatureRanges<T extends TemperatureBand>(
  ranges: readonly T[],
  temp: number
): T[] {
  const exact = ranges.filter((r) => isExact(r, temp));
  if (exact.length > 0) return exact;
  let best: T | undefined;
  let bestGap = 1;
  for (const r of ranges) {
    const gap = distance(r, temp);
    if (gap < bestGap) {
      best = r;
      bestGap = gap;
    }
  }
  return best ? [best] : [];
}
