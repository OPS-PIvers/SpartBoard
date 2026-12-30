import { describe, it, expect, vi } from 'vitest';
import * as mathlive from 'mathlive';
import { asciiMathToMarkup, latexToMarkup } from './mathConvert';
import { sanitizeMathMarkup } from './mathChips';

const textOf = (markup: string): string => {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  return (holder.textContent ?? '').replace(/[\s\u200b]/g, '');
};

describe('drawing math', () => {
  it('draws typed math as MathLive markup', () => {
    const drawn = asciiMathToMarkup(mathlive, '(x+1)/2');
    expect(drawn).toContain('ML__latex');
    expect(drawn).toContain('ML__mfrac');
    expect(textOf(drawn)).toContain('x+1');
  });

  it('draws the same thing from typed math and from LaTeX', () => {
    expect(asciiMathToMarkup(mathlive, '1/2')).toBe(
      latexToMarkup(mathlive, '\\frac{1}{2}')
    );
    expect(asciiMathToMarkup(mathlive, 'x^2')).toBe(
      latexToMarkup(mathlive, 'x^{2}')
    );
  });

  it('reads LaTeX, dollar and backtick delimiters inside math as math', () => {
    expect(textOf(latexToMarkup(mathlive, 'a\\$b'))).toBe('a$b');
    expect(textOf(asciiMathToMarkup(mathlive, '$5'))).toBe('$5');
    expect(textOf(asciiMathToMarkup(mathlive, 'a+b=c'))).toBe('a+b=c');
  });

  it('gives nothing back when there is nothing to draw', () => {
    expect(latexToMarkup(mathlive, '')).toBe('');
    expect(asciiMathToMarkup(mathlive, '{x')).toBe('');
  });

  it('never leaves typed markup live', () => {
    const drawn = latexToMarkup(mathlive, '</script><img src=x onerror=1>');
    const holder = document.createElement('div');
    holder.innerHTML = drawn;
    expect(holder.querySelector('img, script')).toBeNull();
  });

  it('hands markup back before the browser parses it', () => {
    const before = mathlive.MathfieldElement.createHTML;
    const parsed: string[] = [];
    const proto = Element.prototype;
    const inner = Object.getOwnPropertyDescriptor(proto, 'innerHTML');
    const spy = vi
      .spyOn(proto, 'innerHTML', 'set')
      .mockImplementation(function (this: Element, html: string) {
        parsed.push(html);
        inner?.set?.call(this, html);
      });
    const drawn = [
      latexToMarkup(mathlive, 'x^{2}'),
      asciiMathToMarkup(mathlive, 'x^2'),
    ];
    spy.mockRestore();
    for (const markup of drawn) expect(markup).toContain('ML__latex');
    expect(parsed.join('')).not.toContain('ML__latex');
    expect(mathlive.MathfieldElement.createHTML).toBe(before);
  });

  it('keeps a box in place around its math after the clean-up', () => {
    const drawn = latexToMarkup(mathlive, '\\enclose{box}{x+1}');
    expect(drawn).toMatch(/bottom:\s*calc/);
    expect(sanitizeMathMarkup(drawn)).toMatch(/bottom:\s*calc/);
  });
});
