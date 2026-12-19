import { describe, it, expect } from 'vitest';
import {
  stripTime,
  countWeekdaysBetween,
  computeCurrentDayNumber,
} from './first5';

describe('first5 utils', () => {
  describe('stripTime', () => {
    it('should strip time from a date', () => {
      const date = new Date(2023, 10, 15, 14, 30, 45);
      const stripped = stripTime(date);
      expect(stripped.getFullYear()).toBe(2023);
      expect(stripped.getMonth()).toBe(10);
      expect(stripped.getDate()).toBe(15);
      expect(stripped.getHours()).toBe(0);
      expect(stripped.getMinutes()).toBe(0);
      expect(stripped.getSeconds()).toBe(0);
      expect(stripped.getMilliseconds()).toBe(0);
    });

    it('should handle end of month correctly', () => {
      const date = new Date(2023, 0, 31, 23, 59, 59);
      const stripped = stripTime(date);
      expect(stripped.getFullYear()).toBe(2023);
      expect(stripped.getMonth()).toBe(0);
      expect(stripped.getDate()).toBe(31);
    });

    it('should handle leap year (Feb 29) correctly', () => {
      const date = new Date(2024, 1, 29, 10, 0, 0);
      const stripped = stripTime(date);
      expect(stripped.getFullYear()).toBe(2024);
      expect(stripped.getMonth()).toBe(1);
      expect(stripped.getDate()).toBe(29);
    });
  });

  describe('countWeekdaysBetween', () => {
    it('should return 0 for the same day', () => {
      const date = new Date(2023, 10, 15);
      expect(countWeekdaysBetween(date, date)).toBe(0);
    });

    it('should count weekdays between two dates (excluding start, including end)', () => {
      const start = new Date(2023, 10, 13);
      const end = new Date(2023, 10, 15);
      expect(countWeekdaysBetween(start, end)).toBe(2);
    });

    it('should exclude weekends', () => {
      const start = new Date(2023, 10, 10);
      const end = new Date(2023, 10, 13);
      expect(countWeekdaysBetween(start, end)).toBe(1);
    });

    it('should return positive value if end > start', () => {
      const start = new Date(2023, 10, 13);
      const end = new Date(2023, 10, 17);
      expect(countWeekdaysBetween(start, end)).toBe(4);
    });

    it('should return negative value if end < start', () => {
      const start = new Date(2023, 10, 17);
      const end = new Date(2023, 10, 13);
      expect(countWeekdaysBetween(start, end)).toBe(-4);
    });

    it('should handle ranges spanning multiple weeks', () => {
      const start = new Date(2023, 10, 6);
      const end = new Date(2023, 10, 20);
      expect(countWeekdaysBetween(start, end)).toBe(10);
    });
  });

  describe('computeCurrentDayNumber', () => {
    const referenceDate = '2023-11-13';
    const activeDayNumber = 10;

    it('should compute day number after rollover hour (6 AM) on the same day', () => {
      const now = new Date(2023, 10, 13, 7);
      expect(computeCurrentDayNumber(activeDayNumber, referenceDate, now)).toBe(
        10
      );
    });

    it('should compute day number before rollover hour (6 AM) uses previous day', () => {
      const now = new Date(2023, 10, 14, 5);
      expect(computeCurrentDayNumber(activeDayNumber, referenceDate, now)).toBe(
        10
      );
    });

    it('should compute day number after rollover hour (6 AM) next day', () => {
      const now = new Date(2023, 10, 14, 7);
      expect(computeCurrentDayNumber(activeDayNumber, referenceDate, now)).toBe(
        11
      );
    });

    it('should correctly handle weekends in day number computation', () => {
      const now = new Date(2023, 10, 20, 7);
      expect(computeCurrentDayNumber(activeDayNumber, referenceDate, now)).toBe(
        15
      );
    });

    describe('rollover boundary at 6:00 AM', () => {
      it('should treat 5:59 AM as the previous calendar day', () => {
        const now = new Date(2023, 10, 14, 5, 59);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(10);
      });

      it('should treat exactly 6:00 AM as the current calendar day', () => {
        const now = new Date(2023, 10, 14, 6, 0);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(11);
      });
    });

    describe('same-day pre-rollover relative to referenceDate', () => {
      it('should return activeDayNumber - 1 when called pre-rollover on the reference Monday', () => {
        const now = new Date(2023, 10, 13, 5);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(9);
      });
    });

    describe('weekend transitions stick to Friday value', () => {
      it('returns the Friday value on Saturday', () => {
        const now = new Date(2023, 10, 18, 12);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(14);
      });

      it('returns the Friday value on Sunday', () => {
        const now = new Date(2023, 10, 19, 12);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(14);
      });

      it('still returns the Friday value early Monday before 6 AM', () => {
        const now = new Date(2023, 10, 20, 5);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(14);
      });

      it('rolls over to the new Monday value at exactly 6 AM Monday', () => {
        const now = new Date(2023, 10, 20, 6);
        expect(
          computeCurrentDayNumber(activeDayNumber, referenceDate, now)
        ).toBe(15);
      });
    });
  });
});
