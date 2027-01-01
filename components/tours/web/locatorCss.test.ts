import { describe, expect, it } from 'vitest';
import { isAllowedLocatorCss } from '@/functions/src/shared/tour/webTourLocatorCss';
import { shortCssPath } from '@/extension/src/recorder/captureTarget';

describe('isAllowedLocatorCss', () => {
  it('accepts the paths the recorder writes and Spartboard anchors', () => {
    for (const css of [
      'button',
      '#main-nav > a',
      'main > div.toolbar.dark > button:nth-of-type(2)',
      'ul > li:nth-of-type(12) > button',
      '#\\31 23 > span',
      '#a\\:b > my-element',
      '[data-tour="library-shell.new-menu-item:quiz#item-1"]',
    ])
      expect(isAllowedLocatorCss(css), css).toBe(true);
  });

  it('refuses attribute, functional and state selectors', () => {
    for (const css of [
      '',
      'a[href^="/student/1"]',
      '[href^="/x"]',
      'tr:has(td.flag)',
      'a:is(.x)',
      'a:not(.x)',
      'input:checked',
      'a:nth-child(2)',
      'div a',
      'div ~ a',
      'div + a',
      'a, b',
      '*',
      '[data-tour^="grades"]',
      '[data-tour="a"] > button',
      '[data-tour="a"][href^="/x"]',
      '#x\\',
      'a\nb',
      'div > ',
      '> div',
      'a'.repeat(501),
      Array.from({ length: 9 }, () => 'div').join(' > '),
    ])
      expect(isAllowedLocatorCss(css), css).toBe(false);
  });

  it('accepts every path the recorder builds, odd ids included', () => {
    document.body.innerHTML = [
      '<div id="12ab"><button>One</button></div>',
      '<div id="a b"><span><button>Two</button></span></div>',
      '<div id="x[y]"><button>Three</button></div>',
      '<section><ul class="list é"><li>a</li><li><a class="go">b</a></li></ul></section>',
      '<my-el><button>Four</button><button>Five</button></my-el>',
    ].join('');
    for (const el of Array.from(document.querySelectorAll('button, a'))) {
      const css = shortCssPath(el);
      expect(isAllowedLocatorCss(css), css).toBe(true);
      expect(document.querySelector(css)).toBe(el);
    }
    document.body.innerHTML = '';
  });
});
