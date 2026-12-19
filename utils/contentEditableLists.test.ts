import { describe, it, expect, afterEach } from 'vitest';
import { toggleList } from './contentEditableLists';

const mountedNodes: HTMLElement[] = [];

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  for (const node of mountedNodes.splice(0)) {
    if (node.parentNode) node.parentNode.removeChild(node);
  }
});

const buildEditor = (html: string) => {
  const editor = document.createElement('div');
  editor.contentEditable = 'true';
  editor.innerHTML = html;
  document.body.appendChild(editor);
  mountedNodes.push(editor);
  return { editor };
};

const mountStray = (node: HTMLElement) => {
  document.body.appendChild(node);
  mountedNodes.push(node);
  return node;
};

const selectAll = (editor: HTMLElement): void => {
  const range = document.createRange();
  range.selectNodeContents(editor);
  const sel = window.getSelection();
  if (!sel) throw new Error('window.getSelection() not available');
  sel.removeAllRanges();
  sel.addRange(range);
};

const selectChild = (editor: HTMLElement, index: number): void => {
  const child = editor.children[index];
  if (!(child instanceof HTMLElement)) {
    throw new Error(`no child at index ${index}`);
  }
  const range = document.createRange();
  range.selectNodeContents(child);
  const sel = window.getSelection();
  if (!sel) throw new Error('window.getSelection() not available');
  sel.removeAllRanges();
  sel.addRange(range);
};

describe('toggleList — wrap', () => {
  it('wraps three plain <p> blocks into a single <ul>', () => {
    const { editor } = buildEditor('<p>One</p><p>Two</p><p>Three</p>');
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    expect(editor.children.length).toBe(1);
    expect(editor.children[0].tagName).toBe('UL');
    expect(editor.children[0].children.length).toBe(3);
    expect(
      Array.from(editor.children[0].children).every((c) => c.tagName === 'LI')
    ).toBe(true);
    expect(editor.textContent).toBe('OneTwoThree');
  });

  it('wraps three plain <div> blocks into a single <ol>', () => {
    const { editor } = buildEditor(
      '<div>Alpha</div><div>Beta</div><div>Gamma</div>'
    );
    selectAll(editor);
    toggleList(editor, 'ol', 'div');

    expect(editor.children.length).toBe(1);
    expect(editor.children[0].tagName).toBe('OL');
    expect(editor.children[0].children.length).toBe(3);
  });

  it('preserves inline formatting inside the wrapped blocks', () => {
    const { editor } = buildEditor(
      '<p><b>Title</b></p><p>Plain</p><p><i>signed</i></p>'
    );
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    const lis = editor.querySelectorAll('li');
    expect(lis.length).toBe(3);
    expect(lis[0].innerHTML).toBe('<b>Title</b>');
    expect(lis[1].innerHTML).toBe('Plain');
    expect(lis[2].innerHTML).toBe('<i>signed</i>');
  });

  it('wraps a single paragraph when only one is selected', () => {
    const { editor } = buildEditor('<p>Keep</p><p>Wrap me</p><p>Keep</p>');
    selectChild(editor, 1);
    toggleList(editor, 'ul', 'p');

    expect(editor.children.length).toBe(3);
    expect(editor.children[0].tagName).toBe('P');
    expect(editor.children[1].tagName).toBe('UL');
    expect(editor.children[1].children.length).toBe(1);
    expect(editor.children[1].children[0].tagName).toBe('LI');
    expect(editor.children[2].tagName).toBe('P');
  });
});

describe('toggleList — unwrap (toggle off)', () => {
  it('unwraps a <ul> back into <p> blocks when every <li> is selected', () => {
    const { editor } = buildEditor(
      '<ul><li>One</li><li>Two</li><li>Three</li></ul>'
    );
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    expect(editor.querySelector('ul')).toBeNull();
    expect(editor.children.length).toBe(3);
    expect(Array.from(editor.children).every((c) => c.tagName === 'P')).toBe(
      true
    );
    expect(editor.textContent).toBe('OneTwoThree');
  });

  it('unwraps to <div> when paragraphTag is "div" (TextWidget shape)', () => {
    const { editor } = buildEditor('<ol><li>A</li><li>B</li></ol>');
    selectAll(editor);
    toggleList(editor, 'ol', 'div');

    expect(editor.querySelector('ol')).toBeNull();
    expect(editor.children.length).toBe(2);
    expect(Array.from(editor.children).every((c) => c.tagName === 'DIV')).toBe(
      true
    );
  });
});

describe('toggleList — switch list type', () => {
  it('converts a <ul> into an <ol> when the user clicks the numbered button on a bulleted list', () => {
    const { editor } = buildEditor(
      '<ul><li>One</li><li>Two</li><li>Three</li></ul>'
    );
    selectAll(editor);
    toggleList(editor, 'ol', 'p');

    expect(editor.querySelector('ul')).toBeNull();
    expect(editor.children.length).toBe(1);
    expect(editor.children[0].tagName).toBe('OL');
    expect(editor.children[0].children.length).toBe(3);
    expect(editor.textContent).toBe('OneTwoThree');
  });

  it('converts a <ol> into a <ul> symmetrically', () => {
    const { editor } = buildEditor('<ol><li>First</li><li>Second</li></ol>');
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    expect(editor.querySelector('ol')).toBeNull();
    expect(editor.children[0].tagName).toBe('UL');
    expect(editor.children[0].children.length).toBe(2);
  });

  it('preserves document order when converting a mid-list <li> to a different list type', () => {
    const { editor } = buildEditor('<ul><li>A</li><li>B</li><li>C</li></ul>');
    selectChild(editor.children[0] as HTMLElement, 1);
    toggleList(editor, 'ol', 'p');

    expect(editor.children.length).toBe(3);
    expect(editor.children[0].tagName).toBe('UL');
    expect(editor.children[0].textContent).toBe('A');
    expect(editor.children[1].tagName).toBe('OL');
    expect(editor.children[1].textContent).toBe('B');
    expect(editor.children[2].tagName).toBe('UL');
    expect(editor.children[2].textContent).toBe('C');
    expect(editor.textContent).toBe('ABC');
  });

  it('preserves document order when converting a tail-of-list selection', () => {
    const { editor } = buildEditor('<ul><li>A</li><li>B</li><li>C</li></ul>');
    const sourceList = editor.children[0] as HTMLElement;
    const bText = sourceList.children[1].firstChild;
    const cText = sourceList.children[2].firstChild;
    if (!bText || !cText) throw new Error('expected text nodes inside <li>');
    const range = document.createRange();
    range.setStart(bText, 0);
    range.setEnd(cText, cText.nodeValue?.length ?? 0);
    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() not available');
    sel.removeAllRanges();
    sel.addRange(range);
    toggleList(editor, 'ol', 'p');

    expect(editor.textContent).toBe('ABC');
    expect(editor.children[0].tagName).toBe('UL');
    expect(editor.children[0].textContent).toBe('A');
    expect(editor.children[1].tagName).toBe('OL');
    expect(editor.children[1].textContent).toBe('BC');
  });
});

describe('toggleList — selection edge cases', () => {
  it('is a no-op when there is no selection', () => {
    const { editor } = buildEditor('<p>Nothing selected</p>');
    window.getSelection()?.removeAllRanges();
    toggleList(editor, 'ul', 'p');
    expect(editor.innerHTML).toBe('<p>Nothing selected</p>');
  });

  it('is a no-op when the selection is outside the editor', () => {
    const { editor } = buildEditor('<p>Editor content</p>');
    const stray = mountStray(document.createElement('div'));
    stray.textContent = 'Outside';
    const range = document.createRange();
    range.selectNodeContents(stray);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    toggleList(editor, 'ul', 'p');
    expect(editor.innerHTML).toBe('<p>Editor content</p>');
  });

  it('wraps a mixed paragraph + existing-list selection into a single list', () => {
    const { editor } = buildEditor('<ul><li>One</li></ul><p>Two</p>');
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    expect(editor.children.length).toBe(1);
    expect(editor.children[0].tagName).toBe('UL');
    expect(editor.children[0].children.length).toBe(2);
    expect(editor.textContent).toBe('OneTwo');
  });
});

describe('toggleList — selection preservation', () => {
  it('keeps the selection alive across the mutation', () => {
    const { editor } = buildEditor('<p>One</p><p>Two</p><p>Three</p>');
    selectAll(editor);
    toggleList(editor, 'ul', 'p');

    const sel = window.getSelection();
    if (!sel) throw new Error('window.getSelection() not available');
    expect(sel.rangeCount).toBeGreaterThan(0);
    const selectedText = sel.toString();
    expect(selectedText.length).toBeGreaterThan(0);
  });
});
