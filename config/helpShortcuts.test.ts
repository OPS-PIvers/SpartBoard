import { describe, it, expect } from 'vitest';
import { HELP_SHORTCUTS, HELP_GESTURES } from './helpShortcuts';

describe('helpShortcuts data', () => {
  it('has unique shortcut ids', () => {
    const ids = HELP_SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has unique gesture ids', () => {
    const ids = HELP_GESTURES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every shortcut labelKey starts with helpCenter.', () => {
    for (const s of HELP_SHORTCUTS) {
      expect(s.labelKey.startsWith('helpCenter.')).toBe(true);
    }
  });

  it('every gesture labelKey and descriptionKey starts with helpCenter.', () => {
    for (const g of HELP_GESTURES) {
      expect(g.labelKey.startsWith('helpCenter.')).toBe(true);
      expect(g.descriptionKey.startsWith('helpCenter.')).toBe(true);
    }
  });

  it('does not document background two-finger swipe-down (SWIPE_MINIMIZE_ENABLED is false)', () => {
    const bg = HELP_GESTURES.find((g) => g.id === 'two-finger-swipe-down');
    expect(bg).toBeUndefined();
  });
});
