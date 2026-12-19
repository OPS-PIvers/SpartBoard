import { describe, it, expect } from 'vitest';
import { COLOR_HEX_TO_NAME, STANDARD_COLORS, WIDGET_PALETTE } from './colors';

describe('COLOR_HEX_TO_NAME', () => {
  it('maps every STANDARD_COLORS entry to its name', () => {
    for (const [name, hex] of Object.entries(STANDARD_COLORS)) {
      expect(COLOR_HEX_TO_NAME[hex]).toBe(name);
    }
  });

  it('maps white to a human-readable name instead of falling through to the raw hex', () => {
    expect(COLOR_HEX_TO_NAME['#ffffff']).toBe('white');
  });

  it('does not add white to WIDGET_PALETTE itself', () => {
    expect(WIDGET_PALETTE).not.toContain('#ffffff');
  });
});
