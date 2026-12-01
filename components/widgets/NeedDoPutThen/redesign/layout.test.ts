import { describe, expect, it } from 'vitest';
import {
  dragBorder,
  longestWord,
  nextVisibleSections,
  rowFontSize,
  widthAfterToggle,
} from './layout';
import { resolveSectionStyle, resolveVisibleSections } from './sections';

describe('need do put then columns', () => {
  it('keeps all four columns when unset and keeps display order', () => {
    expect(resolveVisibleSections({})).toEqual(['need', 'do', 'put', 'then']);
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
    expect(widthAfterToggle(500, ['need', 'do'], 'put', true).w).toBe(700);
    expect(widthAfterToggle(700, ['need', 'do', 'put'], 'put', false).w).toBe(
      500
    );
    expect(widthAfterToggle(200, ['need'], 'need', false).w).toBe(180);
  });

  it('returns to the same width after hiding and showing a column', () => {
    const hidden = widthAfterToggle(250, ['need', 'do'], 'do', false);
    expect(hidden.w).toBe(180);
    const shown = widthAfterToggle(180, ['need'], 'do', true, hidden.unit);
    expect(shown.w).toBe(250);
  });

  it('ignores a stale unit after a manual resize and caps growth', () => {
    const unit = { px: 100, w: 180 };
    expect(widthAfterToggle(300, ['need'], 'do', true, unit).w).toBe(750);
    expect(
      widthAfterToggle(500, ['need', 'do'], 'put', true, undefined, 600).w
    ).toBe(600);
    expect(
      widthAfterToggle(500, ['need', 'do'], 'put', true, undefined, 300).w
    ).toBe(500);
  });

  it('moves width between the two columns beside a dragged border', () => {
    // Need 1 + Do 1.5 = 2.5; dragging right by 10% moves 0.25 weight to Need.
    expect(dragBorder(['need', 'do'], 'need', 'do', 0.1)).toEqual({
      need: 1.25,
      do: 1.25,
    });
    expect(dragBorder(['need', 'do'], 'need', 'do', -1)).toEqual({
      need: 0.4,
      do: 2.1,
    });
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
      resolveSectionStyle({ sections: { do: { title: '' } } }, 'do').title
    ).toBe('Do');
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
      rawTitle: 'Submit',
      showTitle: false,
      color: '#123456',
      accent: '#123456',
    });
  });
});
