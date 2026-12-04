import { describe, expect, it } from 'vitest';
import { pieceStyleProps } from './pieceStyle';

describe('pieceStyleProps', () => {
  it('keeps token classes and inlines arbitrary colours', () => {
    expect(
      pieceStyleProps({
        bg: 'bg-[rgb(4,120,87)]',
        textColor: 'text-[oklch(0.5_0.1_150)]',
        textSize: 'text-[length:calc(1rem*2)]',
        padding: 'px-3 py-1',
      })
    ).toEqual({
      className: 'text-[length:calc(1rem*2)] px-3 py-1',
      style: { backgroundColor: 'rgb(4,120,87)', color: 'oklch(0.5 0.1 150)' },
    });
    expect(pieceStyleProps(undefined)).toEqual({ className: '', style: {} });
  });
});
