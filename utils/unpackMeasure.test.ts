import { afterEach, describe, expect, it } from 'vitest';
import {
  BOX_KEYS,
  TEXT_KEYS,
  createStyleProbe,
  measureStyle,
} from './unpackMeasure';
import { arbitraryCss, pieceStyleProps } from './pieceStyle';

const setup = (css: string, html: string): HTMLElement => {
  document.head.innerHTML = `<style>${css}</style>`;
  document.body.innerHTML = html;
  return document.querySelector('[data-el]') as HTMLElement;
};

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('measureStyle', () => {
  it('keeps a class that redraws the element', () => {
    const el = setup(
      '.bg-white{background-color:rgb(255,255,255)}',
      '<div data-el class="bg-white"></div>'
    );
    const probe = createStyleProbe(document);
    const out = measureStyle(
      { bg: 'bg-white' },
      getComputedStyle(el),
      ['bg'],
      probe,
      1
    );
    probe.dispose();
    expect(out.bg).toBe('bg-white');
    // The probe cleans up after itself.
    expect(document.body.children).toHaveLength(1);
  });

  it("keeps a selected card's outline and its offset", () => {
    const el = setup(
      '',
      '<div data-el style="outline:4px solid #FACC15;outline-offset:2px"></div>'
    );
    const probe = createStyleProbe(document);
    const out = measureStyle({}, getComputedStyle(el), BOX_KEYS, probe, 1);
    probe.dispose();
    expect(out.outline).toBe(
      'outline-[4px] outline-[rgb(250,204,21)] outline-offset-[2px]'
    );
    expect(pieceStyleProps({ outline: out.outline }).style).toEqual({
      outlineWidth: '4px',
      outlineStyle: 'solid',
      outlineColor: 'rgb(250,204,21)',
      outlineOffset: '2px',
    });
  });

  it('measures an inline accent border the classes never named', () => {
    const el = setup(
      '.border-b-4{border-bottom-width:4px;border-bottom-style:solid}',
      '<div data-el class="border-b-4" style="border-bottom-color:rgb(234, 88, 12)"></div>'
    );
    const probe = createStyleProbe(document);
    const out = measureStyle(
      { border: 'border-b-4' },
      getComputedStyle(el),
      BOX_KEYS,
      probe,
      1
    );
    expect(out.border).toBe('border-b-[4px] border-b-[rgb(234,88,12)]');
  });

  it('records a container-scaled font size and inherited text colour', () => {
    const el = setup(
      '.text-sm{font-size:14px} .wrap{color:rgb(51, 65, 85)}',
      '<div class="wrap"><span data-el class="text-sm" style="font-size:13.5px">Hi</span></div>'
    );
    const probe = createStyleProbe(document);
    const out = measureStyle(
      { textSize: 'text-sm' },
      getComputedStyle(el),
      TEXT_KEYS,
      probe,
      1
    );
    expect(out.textSize).toBe('text-[13.5px]');
    expect(out.textColor).toBe('text-[rgb(51,65,85)]');
  });

  it('names exact token sizes and weights', () => {
    const el = setup(
      '',
      '<span data-el style="font-size:14px;font-weight:600;text-transform:uppercase">Hi</span>'
    );
    const probe = createStyleProbe(document);
    const out = measureStyle({}, getComputedStyle(el), TEXT_KEYS, probe, 1);
    expect(out).toMatchObject({
      textSize: 'text-sm',
      weight: 'font-semibold',
      case: 'uppercase',
    });
  });

  it('scales measured pixels into design pixels', () => {
    const el = setup('', '<div data-el style="border-radius:12px"></div>');
    const probe = createStyleProbe(document);
    const out = measureStyle({}, getComputedStyle(el), ['radius'], probe, 2);
    expect(out.radius).toBe('rounded-[24px]');
  });
});

describe('arbitraryCss', () => {
  it('turns measured classes into inline CSS', () => {
    expect(arbitraryCss('border-b-[4px]')).toEqual({
      borderBottomWidth: '4px',
    });
    expect(arbitraryCss('border-b-[rgb(1,2,3)]')).toEqual({
      borderBottomColor: 'rgb(1,2,3)',
    });
    expect(arbitraryCss('text-[13.5px]')).toEqual({ fontSize: '13.5px' });
    expect(arbitraryCss('rounded-tl-[8px]')).toEqual({
      borderTopLeftRadius: '8px',
    });
    expect(arbitraryCss('p-[4px_8px]')).toEqual({ padding: '4px 8px' });
    expect(arbitraryCss('font-["Patrick_Hand",cursive]')).toEqual({
      fontFamily: '"Patrick Hand",cursive',
    });
    expect(arbitraryCss('text-[length:var(--x)]')).toBeNull();
    expect(arbitraryCss('bg-white')).toBeNull();
  });

  it('leaves token classes as classes', () => {
    expect(
      pieceStyleProps({
        bg: 'bg-white',
        border: 'border-l-[3px] border-l-[#f00]',
      })
    ).toEqual({
      className: 'bg-white',
      style: { borderLeftWidth: '3px', borderLeftColor: '#f00' },
    });
  });
});
