import { describe, expect, it, vi } from 'vitest';
import { fitCardText } from './useFitCardText';

// Fakes layout: the text needs `chars * 0.6em` of width and wraps to more lines when it runs out.
const makeCard = (
  faceW: number,
  faceH: number,
  chars: number,
  word = chars
) => {
  const face = document.createElement('div');
  const text = document.createElement('span');
  face.appendChild(text);
  const size = () => parseFloat(text.style.fontSize) || 16;
  const wordOverflows = () => word * size() * 0.6 > faceW;
  const lines = () => Math.ceil((chars * size() * 0.6) / faceW);
  Object.defineProperty(face, 'clientHeight', { get: () => faceH });
  Object.defineProperty(face, 'scrollHeight', {
    get: () => Math.max(faceH, lines() * size() * 1.25),
  });
  Object.defineProperty(text, 'clientWidth', { get: () => faceW });
  Object.defineProperty(text, 'scrollWidth', {
    get: () =>
      wordOverflows() && text.style.overflowWrap !== 'anywhere'
        ? word * size() * 0.6
        : faceW,
  });
  return { face, text, size };
};

describe('fitCardText', () => {
  it('grows a short term to the height cap on a big card', () => {
    const { face, text, size } = makeCard(1800, 900, 4);
    fitCardText(face, text);
    expect(size()).toBeCloseTo(270, 0);
  });

  it('shrinks long text until it fits the card', () => {
    const { face, text, size } = makeCard(400, 200, 300);
    fitCardText(face, text);
    expect(face.scrollHeight).toBeLessThanOrEqual(201);
    expect(size()).toBeGreaterThanOrEqual(14);
    expect(size()).toBeLessThan(60);
  });

  it('keeps a long word on one line when it fits', () => {
    const { face, text, size } = makeCard(400, 200, 45);
    fitCardText(face, text);
    expect(45 * size() * 0.6).toBeLessThanOrEqual(401);
    expect(text.style.overflowWrap).toBe('normal');
  });

  it('wraps a word too long for the card at the smallest size', () => {
    const { face, text } = makeCard(100, 200, 45);
    fitCardText(face, text);
    expect(text.style.overflowWrap).toBe('anywhere');
  });

  it('shrinks card-limited text when the text size setting is smaller', () => {
    const normal = makeCard(600, 300, 60);
    fitCardText(normal.face, normal.text);
    const small = makeCard(600, 300, 60);
    const spy = vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      getPropertyValue: () => '0.75',
    } as unknown as CSSStyleDeclaration);
    fitCardText(small.face, small.text);
    spy.mockRestore();
    expect(small.size()).toBeLessThan(normal.size());
  });

  it('scales the fitted size by the teacher text size step', () => {
    const fitted = makeCard(1200, 600, 20);
    fitCardText(fitted.face, fitted.text);
    const smaller = makeCard(1200, 600, 20);
    fitCardText(smaller.face, smaller.text, 0.5);
    expect(smaller.size()).toBeCloseTo(fitted.size() / 2, 1);
  });

  it('lets a larger step grow short text but never past the card', () => {
    const fitted = makeCard(1800, 900, 4);
    fitCardText(fitted.face, fitted.text);
    const larger = makeCard(1800, 900, 4);
    fitCardText(larger.face, larger.text, 1.5);
    expect(larger.size()).toBeGreaterThan(fitted.size());
    const long = makeCard(400, 200, 300);
    fitCardText(long.face, long.text, 2);
    expect(long.face.scrollHeight).toBeLessThanOrEqual(201);
  });
});
