import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getLocalIsoDate,
  getLocalTimestampForFilename,
  combineDateAndTime,
  splitDueAtToInputs,
  dueInputsToEpoch,
  DEFAULT_DUE_TIME,
} from '@/utils/localDate';

describe('getLocalIsoDate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats a date as YYYY-MM-DD', () => {
    const date = new Date(2023, 4, 15);
    expect(getLocalIsoDate(date)).toBe('2023-05-15');
  });

  it('pads months with leading zeros', () => {
    const date = new Date(2023, 0, 5);
    expect(getLocalIsoDate(date)).toBe('2023-01-05');
  });

  it('pads days with leading zeros', () => {
    const date = new Date(2023, 10, 9);
    expect(getLocalIsoDate(date)).toBe('2023-11-09');
  });

  it('handles year-end dates correctly', () => {
    const date = new Date(2023, 11, 31);
    expect(getLocalIsoDate(date)).toBe('2023-12-31');
  });

  it('handles leap years correctly', () => {
    const date = new Date(2024, 1, 29);
    expect(getLocalIsoDate(date)).toBe('2024-02-29');
  });

  it('uses the current date if no argument is provided', () => {
    const mockDate = new Date(2025, 2, 10);
    vi.useFakeTimers();
    vi.setSystemTime(mockDate);

    expect(getLocalIsoDate()).toBe('2025-03-10');
  });
});

describe('getLocalTimestampForFilename', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats as YYYY-MM-DDTHH-mm-ss using local getters', () => {
    const date = new Date(2023, 4, 15, 9, 5, 3);
    expect(getLocalTimestampForFilename(date)).toBe('2023-05-15T09-05-03');
  });

  it('pads single-digit hours, minutes, and seconds', () => {
    const date = new Date(2023, 0, 5, 1, 2, 3);
    expect(getLocalTimestampForFilename(date)).toBe('2023-01-05T01-02-03');
  });

  it('contains no colons or periods (filename-safe on all OSes)', () => {
    const date = new Date(2023, 4, 15, 23, 59, 59);
    const result = getLocalTimestampForFilename(date);
    expect(result).not.toMatch(/[:.]/);
  });

  it('uses the current time if no argument is provided', () => {
    const mockDate = new Date(2025, 2, 10, 14, 30, 45);
    vi.useFakeTimers();
    vi.setSystemTime(mockDate);

    expect(getLocalTimestampForFilename()).toBe('2025-03-10T14-30-45');
  });
});

describe('splitDueAtToInputs', () => {
  it('returns an empty date (and the default time) for no due date', () => {
    expect(splitDueAtToInputs(null)).toEqual({
      date: '',
      time: DEFAULT_DUE_TIME,
    });
    expect(splitDueAtToInputs(undefined)).toEqual({
      date: '',
      time: DEFAULT_DUE_TIME,
    });
    expect(splitDueAtToInputs(0)).toEqual({ date: '', time: DEFAULT_DUE_TIME });
    expect(splitDueAtToInputs(Number.NaN)).toEqual({
      date: '',
      time: DEFAULT_DUE_TIME,
    });
  });

  it('surfaces a date-only value (no time flag) as its UTC calendar date + default time', () => {
    const legacy = Date.UTC(2026, 5, 10, 0, 0, 0);
    expect(splitDueAtToInputs(legacy)).toEqual({
      date: '2026-06-10',
      time: DEFAULT_DUE_TIME,
    });
  });

  it('round-trips a date+time pick back to the same input strings (hasTime)', () => {
    const epoch = dueInputsToEpoch('2026-06-10', '18:30');
    expect(epoch).not.toBeNull();
    expect(splitDueAtToInputs(epoch, true)).toEqual({
      date: '2026-06-10',
      time: '18:30',
    });
  });

  it('the hasTime FLAG (not the epoch value) governs at UTC midnight — the evening-pick regression', () => {
    const epoch = combineDateAndTime('2026-06-10', '00:00');
    expect(epoch).not.toBeNull();
    expect(splitDueAtToInputs(epoch, false)).toEqual({
      date: '2026-06-10',
      time: DEFAULT_DUE_TIME,
    });
    expect(splitDueAtToInputs(epoch, true)).toEqual({
      date: '2026-06-10',
      time: '00:00',
    });
  });
});

describe('AssignBehaviorSummary due-date UTC regression', () => {
  it('dueInputsToEpoch produces a LOCAL end-of-day epoch, not UTC midnight', () => {
    const utcMidnight = new Date('2026-07-04').getTime();
    const localEndOfDay = dueInputsToEpoch('2026-07-04', DEFAULT_DUE_TIME);

    expect(localEndOfDay).not.toBeNull();
    expect(localEndOfDay as number).toBeGreaterThan(utcMidnight);

    const expectedEndOfDay = new Date(2026, 6, 4, 23, 59, 0, 0).getTime();
    expect(localEndOfDay).toBe(expectedEndOfDay);
  });

  it('splitDueAtToInputs(hasTime=true) round-trips the picker value with no timezone shift', () => {
    const stored = dueInputsToEpoch('2026-07-04', DEFAULT_DUE_TIME);
    expect(stored).not.toBeNull();
    const { date: displayed } = splitDueAtToInputs(stored, true);
    expect(displayed).toBe('2026-07-04');
  });

  it('new Date(dateString).getTime() produces UTC midnight, not local end-of-day', () => {
    const buggyEpoch = new Date('2026-07-04').getTime();
    expect(buggyEpoch).not.toBe(
      dueInputsToEpoch('2026-07-04', DEFAULT_DUE_TIME)
    );
  });
});

describe('dueInputsToEpoch', () => {
  it('returns null when there is no date (no due date)', () => {
    expect(dueInputsToEpoch('', '12:00')).toBeNull();
    expect(dueInputsToEpoch('', '')).toBeNull();
  });

  it('defaults an empty time to end-of-day', () => {
    expect(dueInputsToEpoch('2026-06-10', '')).toBe(
      combineDateAndTime('2026-06-10', DEFAULT_DUE_TIME)
    );
  });

  it('combines a date + time into a local-datetime epoch (number)', () => {
    expect(dueInputsToEpoch('2026-06-10', '18:30')).toBe(
      combineDateAndTime('2026-06-10', '18:30')
    );
  });

  it('returns null for a malformed date/time', () => {
    expect(dueInputsToEpoch('not-a-date', '18:30')).toBeNull();
  });
});
