import { describe, expect, it } from 'vitest';
import { isRealError, parseShotArgs } from './shot.mjs';

describe('shot arguments', () => {
  it('reads the page, widgets, flags and sizes', () => {
    const options = parseShotArgs([
      '/library',
      '--widget',
      'clock',
      '--flag',
      'library-page=on',
      '--flag',
      'dice-modes=off',
      '--sizes',
      'phone,800x600',
    ]);
    expect(options.path).toBe('/library');
    expect(options.widget).toEqual(['clock']);
    expect(options.flags).toEqual({
      'library-page': true,
      'dice-modes': false,
    });
    expect(options.sizes).toEqual([
      { name: 'phone', width: 390, height: 844 },
      { name: '800x600', width: 800, height: 600 },
    ]);
  });

  it('refuses what it cannot do instead of taking a wrong picture', () => {
    expect(() => parseShotArgs(['--sizes', 'watch'])).toThrow(/watch/);
    expect(() => parseShotArgs(['--flag', 'library-page'])).toThrow(/=on/);
    expect(() => parseShotArgs(['--settings'])).toThrow(/--widget/);
  });

  it('hides only errors the missing backend causes', () => {
    expect(isRealError('Failed to load resource: 401')).toBe(false);
    expect(
      isRealError("Cannot read properties of undefined (reading 'x')")
    ).toBe(true);
  });
});
