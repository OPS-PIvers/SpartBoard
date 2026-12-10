// Which text Piece is being typed on the canvas, and the caret and word helpers it uses.
import { createContext, useContext } from 'react';

export interface TextEdit {
  id: string;
  /** Where the double-click landed, so the word there is selected; absent selects all the text. */
  at?: { x: number; y: number };
  /** The canvas zoom, so the outline stays one width on screen. */
  zoom: number;
  /** `text` is null when nothing changed; `size` is the drawn box in design pixels. */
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

/** The caret position under a screen point, in any browser. */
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

/** Selects the word under the point, as a double-click does in Slides; otherwise all the text. */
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

/** The start and end of the word around `offset`; an empty span between words. */
export function wordBounds(text: string, offset: number): [number, number] {
  const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}_'’-]/u.test(c);
  let start = offset;
  let end = offset;
  while (start > 0 && isWord(text[start - 1])) start--;
  while (end < text.length && isWord(text[end])) end++;
  return [start, end];
}

/** The words typed into the box, without the line break a browser adds after a trailing newline. */
export function typedText(el: HTMLElement): string {
  // jsdom has no innerText.
  const text = el.innerText ?? el.textContent ?? '';
  return el.lastChild?.nodeName === 'BR' && text.endsWith('\n')
    ? text.slice(0, -1)
    : text;
}

/** True when the text keeps to one line, so typing widens the box instead of wrapping. */
export const isOneLineText = (wrap: string | undefined): boolean =>
  /(^|\s)(whitespace-nowrap|whitespace-pre|truncate)(\s|$)/.test(wrap ?? '');
