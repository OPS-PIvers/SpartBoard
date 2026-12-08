import { describe, it, expect } from 'vitest';
import { isVideoEmbed } from './isVideoEmbed';

describe('isVideoEmbed', () => {
  it.each([
    'https://www.youtube.com/embed/aqz-KE-bpKQ',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    'https://player.vimeo.com/video/76979871',
  ])('treats %s as a video player', (url) => {
    expect(isVideoEmbed('url', url, '')).toBe(true);
  });

  it.each([
    'https://example.com',
    'https://docs.google.com/presentation/d/x/embed',
    'not a url',
    'https://youtube.com.evil.example/embed/x',
  ])('leaves %s zoomable', (url) => {
    expect(isVideoEmbed('url', url, '')).toBe(false);
  });

  it('detects player iframes in pasted code only', () => {
    expect(
      isVideoEmbed(
        'code',
        '',
        '<iframe src="https://player.vimeo.com/video/1"></iframe>'
      )
    ).toBe(true);
    expect(
      isVideoEmbed(
        'code',
        '',
        '<a href="https://www.youtube.com/embed/x">x</a>'
      )
    ).toBe(false);
  });
});

describe('isVideoEmbed on hostile code', () => {
  it('stays fast on many unterminated iframe openers', () => {
    const html = '<iframe '.repeat(200_000);
    const start = performance.now();
    expect(isVideoEmbed('code', '', html)).toBe(false);
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('matches the old pattern on real embed snippets', () => {
    expect(
      isVideoEmbed(
        'code',
        '',
        '<p>x</p><IFRAME width="560" SRC=\'//www.youtube-nocookie.com/embed/abc\'></IFRAME>'
      )
    ).toBe(true);
    expect(
      isVideoEmbed(
        'code',
        '',
        '<iframe src="https://example.com"></iframe><iframe title="v" src="https://www.youtube.com/embed/abc"></iframe>'
      )
    ).toBe(true);
    expect(
      isVideoEmbed('code', '', '<iframesrc="https://www.youtube.com/embed/a">')
    ).toBe(false);
  });
});

describe('isVideoEmbed code-mode src matching', () => {
  it('ignores data-src lazy-load attributes', () => {
    expect(
      isVideoEmbed(
        'code',
        '',
        '<iframe data-src="https://www.youtube.com/embed/x" src="about:blank"></iframe>'
      )
    ).toBe(false);
  });

  it('detects m.youtube.com embeds like the url mode does', () => {
    expect(
      isVideoEmbed(
        'code',
        '',
        '<iframe src="https://m.youtube.com/embed/x"></iframe>'
      )
    ).toBe(true);
  });
});
