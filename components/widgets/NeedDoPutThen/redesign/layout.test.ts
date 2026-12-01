import { describe, expect, it } from 'vitest';
import {
  longestWord,
  nextVisibleSections,
  rowFontSize,
  widthAfterToggle,
} from './layout';
import { resolveSectionStyle, resolveVisibleSections } from './sections';

describe('need do put then columns', () => {
  it('defaults to Need and Do and keeps display order', () => {
    expect(resolveVisibleSections({})).toEqual(['need', 'do']);
    expect(
      resolveVisibleSections({ visibleSections: ['then', 'need', 'then'] })
    ).toEqual(['need', 'then']);
    expect(nextVisibleSections(['need', 'do'], 'put', true)).toEqual([
      'need',
      'do',
      'put',
    ]);
    expect(nextVisibleSections(['need', 'do', 'put'], 'do', false)).toEqual([
      'need',
      'put',
    ]);
  });

  it('grows and shrinks the widget so the other columns keep their size', () => {
    // Need 1 + Do 1.5 = 2.5 weights over 500px: 200px per weight.
    expect(widthAfterToggle(500, ['need', 'do'], 'put', true)).toBe(700);
    expect(widthAfterToggle(700, ['need', 'do', 'put'], 'put', false)).toBe(
      500
    );
    expect(widthAfterToggle(200, ['need'], 'need', false)).toBe(180);
  });

  it('sizes text from the container with the window text scale and no px cap', () => {
    const size = rowFontSize(['need', 'do'], 5, 1.2, { need: 10 });
    expect(size).toContain('var(--widget-text-scale, 1)');
    expect(size).toContain('* 1.2 *');
    expect(size).not.toMatch(/\dpx/);
    expect(longestWord(['Google Classroom', 'Chromebook'])).toBe(10);
  });

  it('uses custom titles and colors, else the defaults', () => {
    expect(resolveSectionStyle({}, 'then')).toMatchObject({
      title: 'Next',
      showTitle: true,
    });
    expect(
      resolveSectionStyle(
        {
          sections: {
            put: { title: 'Submit', showTitle: false, color: '#123456' },
          },
        },
        'put'
      )
    ).toEqual({
      title: 'Submit',
      showTitle: false,
      color: '#123456',
      accent: '#123456',
    });
  });
});
