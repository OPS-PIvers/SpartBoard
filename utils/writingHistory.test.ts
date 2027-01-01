// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { WritingHistory, historyStepOf } from './writingHistory';

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

let root: HTMLDivElement;
let history: WritingHistory;
let now: number;

const textNode = (): Text => {
  const p = root.querySelector('p') as HTMLElement;
  if (!p.firstChild) p.append('');
  return p.firstChild as Text;
};

const caret = (from: number, to = from) =>
  document.getSelection()?.setBaseAndExtent(textNode(), from, textNode(), to);

const input = (
  inputType: string,
  data: string | null,
  gap = 50,
  isComposing = false
) => {
  history.beforeInput(root);
  const range = document.getSelection()?.getRangeAt(0) as Range;
  const from = range.startOffset;
  const node = textNode();
  const to = range.collapsed ? from : range.endOffset;
  const cut = inputType === 'deleteContentBackward' && range.collapsed ? 1 : 0;
  node.data =
    node.data.slice(0, from - cut) + (data ?? '') + node.data.slice(to);
  caret(from - cut + (data ?? '').length);
  now += gap;
  history.record(root, root.innerHTML, { inputType, data, isComposing }, now);
};

const type = (text: string, gap?: number) => {
  for (const key of text) input('insertText', key, gap);
};

const undo = () =>
  history.step(root, 'historyUndo', (html) => {
    root.innerHTML = html;
  });
const redo = () =>
  history.step(root, 'historyRedo', (html) => {
    root.innerHTML = html;
  });

const start = (text: string) => {
  root = document.createElement('div');
  root.innerHTML = `<p>${text}</p>`;
  document.body.replaceChildren(root);
  history = new WritingHistory();
  history.reset(root.innerHTML);
  now = 10_000;
  caret(text.length);
};

describe('WritingHistory', () => {
  beforeEach(() => start('one'));

  it('undoes and redoes a burst of typing as one step', () => {
    type(' two');
    expect(undo()).toBe(true);
    expect(root.textContent).toBe('one');
    expect(undo()).toBe(false);
    expect(redo()).toBe(true);
    expect(root.textContent).toBe('one two');
    expect(redo()).toBe(false);
  });

  it('brings back everything after select all and a letter', () => {
    type(' two');
    caret(0, 7);
    type('x');
    expect(root.textContent).toBe('x');
    undo();
    expect(root.textContent).toBe('one two');
  });

  it('brings back a replaced word and keeps typing after it in one step', () => {
    type(' two');
    caret(4, 7);
    type('six');
    undo();
    expect(root.textContent).toBe('one two');
    redo();
    expect(root.textContent).toBe('one six');
  });

  it('starts a new step when the caret jumps', () => {
    type(' two');
    caret(0);
    type('A');
    undo();
    expect(root.textContent).toBe('one two');
  });

  it('keeps a paste, a drop and a long insert apart from typing', () => {
    for (const kind of ['insertFromPaste', 'insertFromDrop', 'insertText']) {
      start('one');
      type(' two');
      input(kind, ' pasted');
      type('!');
      undo();
      expect(root.textContent).toBe('one two pasted');
      undo();
      expect(root.textContent).toBe('one two');
      undo();
      expect(root.textContent).toBe('one');
    }
  });

  it('keeps a deleted selection apart from backspaces', () => {
    type(' two');
    input('deleteContentBackward', null);
    input('deleteContentBackward', null);
    caret(0, 3);
    input('deleteContentBackward', null);
    expect(root.textContent).toBe(' t');
    undo();
    expect(root.textContent).toBe('one t');
    undo();
    expect(root.textContent).toBe('one two');
  });

  it('ends a burst after a pause or five seconds', () => {
    type('abc', 1500);
    undo();
    expect(root.textContent).toBe('oneab');
    start('');
    type('x'.repeat(100), 100);
    undo();
    expect(root.textContent).toBe('x'.repeat(50));
  });

  it('starts a new step for typing after an undo', () => {
    type('a');
    input('insertText', ' long');
    undo();
    type('b');
    undo();
    expect(root.textContent).toBe('onea');
  });

  it('puts the caret back at the edit on undo and redo', () => {
    type(' two');
    caret(0);
    history.noteCaret(root);
    undo();
    expect(document.getSelection()?.focusOffset).toBe(3);
    caret(0);
    history.noteCaret(root);
    redo();
    expect(document.getSelection()?.focusOffset).toBe(7);
    caret(0);
    history.noteCaret(root);
    undo();
    expect(document.getSelection()?.focusOffset).toBe(3);
  });

  const composeKeys = (text: string) => {
    for (const key of text) input('insertCompositionText', key, 2000, true);
  };

  it('keeps a composition apart from typing on both sides', () => {
    type(' ');
    history.startComposition();
    composeKeys('hello');
    history.endComposition();
    type('!');
    undo();
    expect(root.textContent).toBe('one hello');
    undo();
    expect(root.textContent).toBe('one ');
    undo();
    expect(root.textContent).toBe('one');
  });

  it('brings back a selection that a composition replaced', () => {
    caret(0, 3);
    history.startComposition();
    composeKeys('bye');
    history.endComposition();
    undo();
    expect(root.textContent).toBe('one');
  });

  it('leaves no step behind for a cancelled composition', () => {
    type('!');
    history.startComposition();
    composeKeys('h');
    input('deleteContentBackward', null, 50, true);
    history.endComposition();
    undo();
    expect(root.textContent).toBe('one');
  });

  it('goes back to normal steps when a composition never ends', () => {
    history.startComposition();
    composeKeys('ab');
    type('c');
    caret(0);
    type('d');
    undo();
    expect(root.textContent).toBe('oneabc');
    undo();
    expect(root.textContent).toBe('oneab');
    undo();
    expect(root.textContent).toBe('one');
  });

  it('drops the oldest steps once the history is too big', () => {
    for (let i = 0; i < 10; i++) input('insertFromPaste', 'x'.repeat(300_000));
    let steps = 0;
    while (undo()) steps += 1;
    expect(steps).toBeGreaterThan(0);
    expect(steps).toBeLessThan(5);
  });
});

describe('historyStepOf', () => {
  const key = (k: string, mods = {}) =>
    historyStepOf({
      key: k,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...mods,
    });

  it('reads the undo and redo keys', () => {
    expect(key('z', { ctrlKey: true })).toBe('historyUndo');
    expect(key('z', { metaKey: true })).toBe('historyUndo');
    expect(key('Z', { ctrlKey: true, shiftKey: true })).toBe('historyRedo');
    expect(key('y', { ctrlKey: true })).toBe('historyRedo');
    expect(key('z')).toBeNull();
    expect(key('z', { ctrlKey: true, altKey: true })).toBeNull();
  });
});
