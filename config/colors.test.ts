import { describe, it, expect } from 'vitest';
import { COLOR_HEX_TO_NAME, WIDGET_PALETTE } from './colors';

describe('COLOR_HEX_TO_NAME', () => {
  it('maps white to a human-readable name instead of falling through to the raw hex', () => {
    expect(COLOR_HEX_TO_NAME['#ffffff']).toBe('white');
  });

  it('does not add white to WIDGET_PALETTE itself', () => {
    expect(WIDGET_PALETTE).not.toContain('#ffffff');
  });
});
