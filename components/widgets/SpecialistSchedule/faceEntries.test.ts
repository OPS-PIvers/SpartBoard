import { describe, expect, it } from 'vitest';
import { cycleEntry, readEntries, writeEntries } from './faceEntries';

const at = (id: string, startTime: string) => ({
  id,
  startTime,
  endTime: '',
  task: id,
});
const saved = {
  cycleDays: [
    { dayNumber: 1, items: [at('a', '09:00')] },
    { dayNumber: 3, items: [] },
  ],
  recurringItems: [{ ...at('r', '12:00'), type: 'daily' as const }],
};

describe('specialist schedule entries', () => {
  it('writes back exactly what it read', () => {
    expect(writeEntries(readEntries(saved), saved)).toEqual(saved);
  });

  it('adds to a rotation day that has no list yet, in time order', () => {
    const entries = [
      ...readEntries(saved),
      cycleEntry(2, at('late', '10:00')),
      cycleEntry(2, at('early', '08:00')),
    ];
    const { cycleDays } = writeEntries(entries, saved);
    expect(cycleDays.map((d) => d.dayNumber)).toEqual([1, 2, 3]);
    expect(cycleDays[1].items.map((i) => i.id)).toEqual(['early', 'late']);
  });
});
