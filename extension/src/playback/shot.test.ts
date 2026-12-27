import { afterEach, describe, expect, it, vi } from 'vitest';
import { BLUR_DEFAULTS } from '../recorder/blurSettings';
import { BLUR_ATTR } from '../recorder/pageBlur';
import { OVERLAY_HOST_SELECTOR } from '../overlay/loaded';
import { createFrameShot, isShotMessage } from './shot';

const blurred = () =>
  Array.from(document.querySelectorAll(`[${BLUR_ATTR}]`)).filter(
    (el) => el.tagName !== 'STYLE'
  );

const overlayHost = () => {
  const host = document.createElement('div');
  host.setAttribute('data-spartboard-tour-overlay', '');
  document.documentElement.appendChild(host);
  return host;
};

afterEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll(OVERLAY_HOST_SELECTOR).forEach((h) => h.remove());
  vi.restoreAllMocks();
});

describe('frame shot for a suggested fix picture (C15)', () => {
  it('reads only shoot, cover and shot messages it can trust', () => {
    expect(isShotMessage({ type: 'wt:shoot', blur: BLUR_DEFAULTS })).toBe(true);
    expect(isShotMessage({ type: 'wt:shoot', blur: { emails: 'yes' } })).toBe(
      false
    );
    expect(isShotMessage({ type: 'wt:shot' })).toBe(true);
    expect(
      isShotMessage({ type: 'wt:cover', frames: [{ url: 'x', index: 0 }] })
    ).toBe(true);
    expect(isShotMessage({ type: 'wt:cover', frames: [{ url: 1 }] })).toBe(
      false
    );
    expect(isShotMessage({ type: 'wt:seek' })).toBe(false);
    expect(isShotMessage(null)).toBe(false);
  });

  it('blurs the page and hides the tour bubble for the picture, then puts both back', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    document.body.innerHTML =
      '<p>Write to jordan.avery@school.org</p><iframe src="https://ads.example/x"></iframe>';
    const host = overlayHost();
    const shot = createFrameShot(document);
    const size = await shot({ type: 'wt:shoot', blur: BLUR_DEFAULTS });
    expect(size).toEqual({ w: window.innerWidth, h: window.innerHeight });
    expect(blurred().length).toBeGreaterThan(0);
    expect(host.style.getPropertyValue('visibility')).toBe('hidden');
    expect(
      await shot({
        type: 'wt:cover',
        frames: [{ url: 'https://ads.example/x', index: 0 }],
      })
    ).toBe(true);
    expect(document.querySelector('iframe')?.hasAttribute(BLUR_ATTR)).toBe(
      true
    );
    expect(await shot({ type: 'wt:shot' })).toBe(true);
    expect(blurred()).toEqual([]);
    expect(host.style.getPropertyValue('visibility')).toBe('');
  });

  it('refuses to cover a frame it cannot find', async () => {
    const shot = createFrameShot(document);
    expect(
      await shot({ type: 'wt:cover', frames: [{ url: 'https://x', index: 3 }] })
    ).toBe(false);
  });
});
