import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  looksLikeRichText,
  richTextToPlainText,
} from './richTextPlainText';

describe('richTextToPlainText', () => {
  it('turns &nbsp; into a plain space, with or without tags', () => {
    expect(richTextToPlainText('Here is my response.&nbsp;')).toBe(
      'Here is my response.'
    );
    expect(
      richTextToPlainText('Es marrón.&nbsp; Y también&nbsp;hay una planta.')
    ).toBe('Es marrón.  Y también hay una planta.');
    expect(richTextToPlainText('<p>a&nbsp;b</p>')).toBe('a b');
    expect(richTextToPlainText('a&#160;b&#xA0;c\u00a0d')).toBe('a b c d');
  });

  it('decodes &amp;, &lt; and &gt; once, never into markup', () => {
    expect(richTextToPlainText('Salt &amp; pepper')).toBe('Salt & pepper');
    expect(richTextToPlainText('3 &lt; 5 &gt; 1')).toBe('3 < 5 > 1');
    expect(richTextToPlainText('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
    expect(richTextToPlainText('&lt;b&gt;bold?&lt;/b&gt;')).toBe(
      '<b>bold?</b>'
    );
    expect(richTextToPlainText('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe(
      '<script>alert(1)</script>'
    );
    expect(richTextToPlainText('&ldquo;Hi&rdquo; &mdash; &eacute;')).toBe(
      '“Hi” — é'
    );
  });

  it('keeps unknown entities and bare ampersands as typed', () => {
    expect(richTextToPlainText('AT&T &foo; & co')).toBe('AT&T &foo; & co');
  });

  it('turns paragraphs, divs and <br> into line breaks', () => {
    expect(richTextToPlainText('<p>one</p><p>two</p>')).toBe('one\ntwo');
    expect(richTextToPlainText('line<br>two<br/>three')).toBe(
      'line\ntwo\nthree'
    );
    expect(richTextToPlainText('<div>a</div><div><br></div><div>b</div>')).toBe(
      'a\n\nb'
    );
    expect(richTextToPlainText('<p>a</p><p><br></p><p><br></p><p>b</p>')).toBe(
      'a\n\nb'
    );
    expect(richTextToPlainText('<p><br></p>')).toBe('');
  });

  it('writes bullet and numbered lists as lines', () => {
    expect(
      richTextToPlainText('<p>Steps:</p><ul><li>a</li><li>b</li></ul>')
    ).toBe('Steps:\n• a\n• b');
    expect(
      richTextToPlainText('<ol><li>first</li><li>second</li></ol><p>done</p>')
    ).toBe('1. first\n2. second\ndone');
    expect(
      richTextToPlainText(
        '<ul><li>a<ol><li>x</li><li>y</li></ol></li><li>b</li></ul>'
      )
    ).toBe('• a\n  1. x\n  2. y\n• b');
  });

  it('strips inline tags and their attributes, keeping the text', () => {
    expect(
      richTextToPlainText(
        '<p>My <b>bold</b> <i>and</i> <u>under</u> <span data-quote="1" data-quote-text="a > b">quote</span></p>'
      )
    ).toBe('My bold and under quote');
    expect(richTextToPlainText('<!-- c --><p>x</p>')).toBe('x');
    expect(
      richTextToPlainText('<style>p{}</style><script>x()</script>ok')
    ).toBe('ok');
  });

  it('leaves typed angle brackets that are not tags alone', () => {
    expect(richTextToPlainText('x <y and z> w')).toBe('x <y and z> w');
    expect(richTextToPlainText('if a<b then')).toBe('if a<b then');
    expect(richTextToPlainText('5 < 6 and 7 > 2')).toBe('5 < 6 and 7 > 2');
    expect(richTextToPlainText('<<p>>')).toBe('<\n>');
  });

  it('passes plain text through and handles empty input', () => {
    expect(richTextToPlainText('')).toBe('');
    expect(richTextToPlainText('Because gravity.')).toBe('Because gravity.');
    expect(richTextToPlainText('a\nb')).toBe('a\nb');
  });

  it('stays linear on hostile input', () => {
    const big = '<p '.repeat(20000) + '<'.repeat(20000) + '&'.repeat(20000);
    const start = Date.now();
    richTextToPlainText(big);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe('decodeHtmlEntities', () => {
  it('decodes named and numeric entities and rejects bad code points', () => {
    expect(decodeHtmlEntities('&NBSP;&#65;&#x42;&#0;&#xD800;')).toBe(
      ' AB&#0;&#xD800;'
    );
  });
});

describe('looksLikeRichText', () => {
  it('spots tags and entities only', () => {
    expect(looksLikeRichText('a&nbsp;b')).toBe(true);
    expect(looksLikeRichText('<p>a</p>')).toBe(true);
    expect(looksLikeRichText('AT&T, 3 < 5')).toBe(false);
  });
});
