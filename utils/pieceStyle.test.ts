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

describe('measured looks Unpack keeps', () => {
  it('draws icon fill and line width, backdrop blur, outlines and normal line height', () => {
    expect(
      pieceStyleProps({
        fill: 'fill-[rgb(255,255,255)]',
        stroke: 'stroke-[2.5px]',
        backdrop: 'backdrop-blur-[4px]',
        outline: 'outline-[2px] outline-dashed outline-[rgb(1,2,3)]',
        leading: 'leading-[normal]',
      }).style
    ).toEqual({
      fill: 'rgb(255,255,255)',
      strokeWidth: '2.5px',
      backdropFilter: 'blur(4px)',
      outlineWidth: '2px',
      outlineStyle: 'dashed',
      outlineColor: 'rgb(1,2,3)',
      lineHeight: 'normal',
    });
  });
});
