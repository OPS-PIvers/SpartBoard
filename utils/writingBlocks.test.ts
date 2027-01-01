// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { editorPlainText } from '@/hooks/useInputSignals';
import { sanitizeQuizResponse } from '@/utils/security';
import { countWords } from '@/utils/wordCount';
import { annotatedSnapshotToHtml, htmlToPlainText } from './writtenAnnotations';
import { applyWritingBlockOp, type WritingBlockOp } from './writingBlocks';

const IN: WritingBlockOp = { type: 'indent', by: 1 };
const OUT: WritingBlockOp = { type: 'indent', by: -1 };
const toggle = (kind: 'h2' | 'h3' | 'ul' | 'ol'): WritingBlockOp => ({
  type: 'toggle',
  kind,
});

const mount = (html: string): HTMLDivElement => {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.replaceChildren(el);
  return el;
};

const textNode = (root: Node, text: string): Text => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && node.nodeValue !== text) node = walker.nextNode();
  if (!node) throw new Error(`no text ${text}`);
  return node as Text;
};

const select = (root: Node, from: string, to = from, collapsed = false) => {
  const range = document.createRange();
  range.setStart(textNode(root, from), 1);
  range.setEnd(textNode(root, to), collapsed ? 1 : to.length);
  const sel = document.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
};

const caret = (root: Node, text: string) => select(root, text, text, true);

afterEach(() => document.getSelection()?.removeAllRanges());

describe('applyWritingBlockOp', () => {
  it('turns the paragraph with the caret into a heading and back', () => {
    const el = mount('<p>one</p><p>t<b>wo</b></p>');
    caret(el, 'wo');
    applyWritingBlockOp(el, toggle('h2'));
    expect(el.innerHTML).toBe('<p>one</p><h2>t<b>wo</b></h2>');
    applyWritingBlockOp(el, toggle('h3'));
    expect(el.innerHTML).toBe('<p>one</p><h3>t<b>wo</b></h3>');
    applyWritingBlockOp(el, toggle('h3'));
    expect(el.innerHTML).toBe('<p>one</p><p>t<b>wo</b></p>');
  });

  it('keeps the selection on the same words', () => {
    const el = mount('<p>alpha</p><p>bravo</p>');
    select(el, 'alpha', 'bravo');
    applyWritingBlockOp(el, IN);
    applyWritingBlockOp(el, toggle('ul'));
    expect(document.getSelection()?.getRangeAt(0).startContainer).toBe(
      textNode(el, 'alpha')
    );
    expect(document.getSelection()?.getRangeAt(0).endOffset).toBe(5);
    expect(el.innerHTML).toBe(
      '<blockquote><ul><li>alpha</li><li>bravo</li></ul></blockquote>'
    );
  });

  it('indents up to five steps and comes back out', () => {
    const el = mount('<p>one</p><p>two</p>');
    caret(el, 'two');
    for (let i = 0; i < 8; i++) applyWritingBlockOp(el, IN);
    expect(el.querySelectorAll('blockquote')).toHaveLength(5);
    expect(sanitizeQuizResponse(el.innerHTML)).toBe(el.innerHTML);
    for (let i = 0; i < 8; i++) applyWritingBlockOp(el, OUT);
    expect(el.innerHTML).toBe('<p>one</p><p>two</p>');
  });

  it('nests a list item under the one above it', () => {
    const el = mount('<ol><li>one</li><li>two</li><li>three</li></ol>');
    caret(el, 'two');
    applyWritingBlockOp(el, IN);
    expect(el.innerHTML).toBe(
      '<ol><li>one<ol><li>two</li></ol></li><li>three</li></ol>'
    );
    applyWritingBlockOp(el, toggle('ul'));
    expect(el.innerHTML).toBe(
      '<ol><li>one<ul><li>two</li></ul></li><li>three</li></ol>'
    );
    applyWritingBlockOp(el, OUT);
    expect(el.innerHTML).toBe(
      '<ol><li>one</li></ol><ul><li>two</li></ul><ol><li>three</li></ol>'
    );
  });

  it('puts the caret in a new heading when nothing is written yet', () => {
    const el = mount('');
    applyWritingBlockOp(el, toggle('h2'));
    expect(el.innerHTML).toBe('<h2><br></h2>');
    expect(document.getSelection()?.anchorNode).toBe(el.firstChild);
  });

  it('works from a caret in an empty line', () => {
    const el = mount('<p>one</p><p><br></p><p>three</p>');
    document.getSelection()?.collapse(el.children[1], 0);
    applyWritingBlockOp(el, toggle('h3'));
    expect(el.innerHTML).toBe('<p>one</p><h3><br></h3><p>three</p>');
    expect(document.getSelection()?.anchorNode).toBe(el.children[1]);
  });

  it('leaves the next paragraph alone when a selection ends at its start', () => {
    const el = mount('<p>one</p><p>two</p>');
    document
      .getSelection()
      ?.setBaseAndExtent(textNode(el, 'one'), 0, el.children[1], 0);
    applyWritingBlockOp(el, toggle('h2'));
    expect(el.innerHTML).toBe('<h2>one</h2><p>two</p>');
  });

  it('never changes the text, the word count or what the log sees', () => {
    const el = mount(
      '<h2>Title here</h2><p>one</p><p><br></p><ul><li>two</li><li>three</li></ul><p>four</p>'
    );
    const text = editorPlainText(el);
    const words = countWords(el.innerHTML);
    const ops = [IN, toggle('ul'), IN, toggle('h2'), toggle('ol'), OUT, IN];
    const spots: [string, string][] = [
      ['one', 'three'],
      ['three', 'three'],
      ['Title here', 'four'],
      ['two', 'four'],
      ['four', 'four'],
    ];
    for (const [from, to] of spots)
      for (const op of ops) {
        select(el, from, to);
        applyWritingBlockOp(el, op);
        expect(editorPlainText(el).trimEnd()).toBe(text.trimEnd());
        expect(countWords(el.innerHTML)).toBe(words);
        expect(sanitizeQuizResponse(el.innerHTML)).toBe(el.innerHTML);
      }
  });
});

describe('headings and indent after saving', () => {
  const HTML =
    '<h2>Title</h2><blockquote><p>one</p></blockquote><h3>Part</h3><p>two</p>';

  it('keeps every block on its own line for the grader', () => {
    expect(htmlToPlainText(HTML)).toBe('Title\none\nPart\ntwo');
    expect(annotatedSnapshotToHtml(HTML, []).html).toBe(HTML);
  });

  it('drops styles and attributes, and caps the indent', () => {
    const styled =
      '<h2 style="font-size:90px" class="x">T</h2><blockquote style="margin-left:900px" cite="https://x.test"><p>a</p></blockquote>';
    expect(sanitizeQuizResponse(styled)).toBe(
      '<h2>T</h2><blockquote><p>a</p></blockquote>'
    );
    const deep = `${'<blockquote>'.repeat(40)}<p>a</p>${'</blockquote>'.repeat(40)}`;
    expect(sanitizeQuizResponse(deep).match(/<blockquote>/g)).toHaveLength(5);
  });

  it('leaves both out where the editor does not offer them', () => {
    expect(sanitizeQuizResponse(HTML, { headingsAndIndent: false })).toBe(
      'Title<p>one</p>Part<p>two</p>'
    );
  });
});
