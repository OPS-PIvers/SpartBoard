import { describe, expect, it } from 'vitest';
import { STANDARD_COLORS } from '@/config/colors';
import { getDialAngles, getMinuteHandColor } from './AnalogDial';

const at = (h: number, m: number, s: number) =>
  getDialAngles(new Date(2026, 0, 5, h, m, s));

describe('getDialAngles', () => {
  it('points every hand at 12 at midnight', () => {
    expect(at(0, 0, 0)).toEqual({ hour: 0, minute: 0, second: 0 });
  });

  it('points every hand at 12 at noon', () => {
    expect(at(12, 0, 0)).toEqual({ hour: 0, minute: 0, second: 0 });
  });

  it('wraps the 24-hour clock onto the 12-hour dial', () => {
    expect(at(15, 0, 0).hour).toBe(at(3, 0, 0).hour);
    expect(at(23, 0, 0).hour).toBe(330);
  });

  it('moves the hour hand halfway between numbers at half past', () => {
    expect(at(3, 30, 0).hour).toBe(105);
    expect(at(3, 30, 0).minute).toBe(180);
  });

  it('moves the minute hand with the seconds', () => {
    expect(at(1, 10, 30)).toEqual({ hour: 35, minute: 63, second: 180 });
  });

  it('puts the second hand at 354 degrees on second 59', () => {
    expect(at(1, 0, 59).second).toBe(354);
  });
});

describe('getMinuteHandColor', () => {
  it('is red on the default slate theme', () => {
    expect(getMinuteHandColor(STANDARD_COLORS.slate)).toBe(STANDARD_COLORS.red);
  });

  it('is blue when the theme color is red', () => {
    expect(getMinuteHandColor(STANDARD_COLORS.red)).toBe(STANDARD_COLORS.blue);
    expect(getMinuteHandColor('#ad2122')).toBe(STANDARD_COLORS.blue);
  });

  it('is red for a blue theme and for a non-hex value', () => {
    expect(getMinuteHandColor(STANDARD_COLORS.blue)).toBe(STANDARD_COLORS.red);
    expect(getMinuteHandColor('rebeccapurple')).toBe(STANDARD_COLORS.red);
  });
});

describe('getMinuteHandColor formats', () => {
  it('reads 3-digit hex and rgb() theme colors', () => {
    expect(getMinuteHandColor('#f00')).toBe(STANDARD_COLORS.blue);
    expect(getMinuteHandColor('rgb(255, 0, 0)')).toBe(STANDARD_COLORS.blue);
    expect(getMinuteHandColor('#00f')).toBe(STANDARD_COLORS.red);
  });
});
