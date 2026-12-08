import { describe, expect, it } from 'vitest';
import { rewrapTextStyle } from './textBoxResize';

describe('rewrapTextStyle', () => {
  it('lets one-line text wrap and stop spilling past its box', () => {
    expect(
      rewrapTextStyle({
        textSize: 'text-sm',
        wrap: 'whitespace-nowrap',
        overflow: 'overflow-visible',
      })
    ).toEqual({ textSize: 'text-sm' });
  });

  it('keeps line breaks the text already had', () => {
    expect(rewrapTextStyle({ wrap: 'whitespace-pre' })).toEqual({
      wrap: 'whitespace-pre-wrap',
    });
  });

  it('leaves a truncated or clamped look alone', () => {
    expect(rewrapTextStyle({ wrap: 'truncate' })).toEqual({ wrap: 'truncate' });
    expect(rewrapTextStyle({ wrap: 'line-clamp-2' })).toEqual({
      wrap: 'line-clamp-2',
    });
  });

  it('works with no style', () => {
    expect(rewrapTextStyle(undefined)).toEqual({});
  });
});
