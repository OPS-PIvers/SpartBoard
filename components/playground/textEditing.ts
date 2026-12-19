import { createContext, useContext } from 'react';

export interface TextEdit {
  id: string;
  at?: { x: number; y: number };
  zoom: number;
  onDone: (
    id: string,
    text: string | null,
    size: { w: number; h: number }
  ) => void;
}

export const TextEditContext = createContext<TextEdit | null>(null);

export const useTextEdit = (id: string): TextEdit | null => {
  const edit = useContext(TextEditContext);
  return edit?.id === id ? edit : null;
};

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if (typeof document.caretPositionFromPoint === 'function') {
    const pos = document.caretPositionFromPoint(x, y);
    return pos ? { node: pos.offsetNode, offset: pos.offset } : null;
  }
  const range = document.caretRangeFromPoint?.(x, y);
  return range
    ? { node: range.startContainer, offset: range.startOffset }
    : null;
}

export function selectWordAt(el: HTMLElement, at?: { x: number; y: number }) {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  const hit = at ? caretAt(at.x, at.y) : null;
  if (hit && hit.node.nodeType === Node.TEXT_NODE && el.contains(hit.node)) {
    const text = hit.node.textContent ?? '';
    const [start, end] = wordBounds(text, hit.offset);
    range.setStart(hit.node, start);
    range.setEnd(hit.node, end);
  } else {
    range.selectNodeContents(el);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

export function wordBounds(text: string, offset: number): [number, number] {
  const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}_'’-]/u.test(c);
  let start = offset;
  let end = offset;
  while (start > 0 && isWord(text[start - 1])) start--;
  while (end < text.length && isWord(text[end])) end++;
  return [start, end];
}

export function typedText(el: HTMLElement): string {
  const text = el.innerText ?? el.textContent ?? '';
  return el.lastChild?.nodeName === 'BR' && text.endsWith('\n')
    ? text.slice(0, -1)
    : text;
}

export const isOneLineText = (wrap: string | undefined): boolean =>
  /(^|\s)(whitespace-nowrap|whitespace-pre|truncate)(\s|$)/.test(wrap ?? '');
