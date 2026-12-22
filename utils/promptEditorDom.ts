import {
  classifyPromptLine,
  closedItalicText,
  markMayCloseBefore,
  markMayOpenAfter,
  parsePromptInline,
  PROMPT_MARK_JOINER,
  type PromptFormatNode,
  type PromptFormatTag,
} from './promptFormat';

const DOM_TAG: Record<PromptFormatTag, string> = { b: 'b', i: 'i', u: 'u' };
const MARK: Record<PromptFormatTag, string> = { b: '**', i: '*', u: '++' };

function appendInline(el: HTMLElement, nodes: PromptFormatNode[]): void {
  const doc = el.ownerDocument;
  for (const node of nodes) {
    if (typeof node === 'string') {
      const text = node.replaceAll(PROMPT_MARK_JOINER, '');
      if (text) el.appendChild(doc.createTextNode(text));
      continue;
    }
    const child = doc.createElement(DOM_TAG[node.tag]);
    appendInline(child, node.children);
    el.appendChild(child);
  }
}

function lineBlock(doc: Document, tag: 'p' | 'li', text: string): HTMLElement {
  const el = doc.createElement(tag);
  appendInline(el, parsePromptInline(text));
  if (!el.firstChild) el.appendChild(doc.createElement('br'));
  return el;
}

export function fillPromptEditor(root: HTMLElement, text: string): void {
  const doc = root.ownerDocument;
  root.replaceChildren();
  let list = null as HTMLElement | null;
  let next = 1;
  for (const raw of text.split('\n')) {
    const line = classifyPromptLine(raw);
    if (line.kind === 'text') {
      list = null;
      root.appendChild(lineBlock(doc, 'p', line.text));
      continue;
    }
    const tag = line.kind === 'bullet' ? 'UL' : 'OL';
    if (list?.tagName !== tag) {
      list = doc.createElement(tag.toLowerCase());
      if (line.kind === 'number' && line.n !== 1) {
        list.setAttribute('start', String(line.n));
      }
      next = line.kind === 'number' ? line.n : 1;
      root.appendChild(list);
    }
    const item = lineBlock(doc, 'li', line.text);
    if (line.kind === 'number' && line.n !== next) {
      item.setAttribute('value', String(line.n));
      next = line.n;
    }
    next += 1;
    list.appendChild(item);
  }
}

function formatOf(el: HTMLElement): PromptFormatTag[] {
  const tags: PromptFormatTag[] = [];
  const name = el.tagName;
  const style = el.style;
  const weight = style?.fontWeight ?? '';
  if (
    name === 'B' ||
    name === 'STRONG' ||
    weight === 'bold' ||
    weight === 'bolder' ||
    Number(weight) >= 600
  ) {
    tags.push('b');
  }
  if (name === 'I' || name === 'EM' || style?.fontStyle === 'italic') {
    tags.push('i');
  }
  if (
    name === 'U' ||
    (style?.textDecoration ?? '').includes('underline') ||
    (style?.textDecorationLine ?? '').includes('underline')
  ) {
    tags.push('u');
  }
  return tags;
}

function wrap(inner: string, mark: string): string {
  return inner
    .split('\n')
    .map((part) => {
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(part);
      if (!m || !m[2]) return part;
      return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
    })
    .join('\n');
}

const BLOCK = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'BLOCKQUOTE']);

interface Piece {
  text: string;
  formatted: boolean;
}

function joinPieces(pieces: Piece[]): string {
  let out = '';
  let prevFormatted = false;
  for (const { text, formatted } of pieces) {
    if (!text) continue;
    const last = out[out.length - 1];
    const first = text[0];
    const isMark = (ch: string | undefined) => ch === '*' || ch === '+';
    const needs =
      out !== '' &&
      ((prevFormatted && isMark(last) && !markMayCloseBefore(first)) ||
        (formatted && isMark(first) && !markMayOpenAfter(last)));
    out += (needs ? PROMPT_MARK_JOINER : '') + text;
    prevFormatted = formatted;
  }
  return out;
}

function childPieces(
  parent: Node,
  active: ReadonlySet<PromptFormatTag>
): Piece[] {
  return Array.from(parent.childNodes).map((child) => ({
    text: inlineText(child, active),
    formatted:
      child instanceof HTMLElement &&
      formatOf(child).some((t) => !active.has(t)),
  }));
}

function inlineText(node: Node, active: ReadonlySet<PromptFormatTag>): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '')
      .replace(/\u00a0/g, ' ')
      .replaceAll(PROMPT_MARK_JOINER, '');
  }
  if (!(node instanceof HTMLElement)) return '';
  if (node.tagName === 'BR') return '\n';
  if (node.tagName === 'UL' || node.tagName === 'OL') {
    return `\n${listLines(node).join('\n')}`;
  }
  const own = formatOf(node).filter((t) => !active.has(t));
  const next = new Set([...active, ...own]);
  let inner = joinPieces(childPieces(node, next));
  if (BLOCK.has(node.tagName) && inner && !inner.startsWith('\n')) {
    inner = `\n${inner}`;
  }
  for (const tag of ['i', 'u', 'b'] as const) {
    if (own.includes(tag)) inner = wrap(inner, MARK[tag]);
  }
  return inner;
}

function blockText(el: HTMLElement): string {
  const text = joinPieces(childPieces(el, new Set()));
  return text.replace(/\n$/, '').replace(/^\n/, '');
}

function listLines(list: HTMLElement): string[] {
  const ordered = list.tagName === 'OL';
  let n = Number(list.getAttribute('start') ?? '1') || 1;
  const lines: string[] = [];
  for (const li of Array.from(list.children)) {
    if (!(li instanceof HTMLElement)) continue;
    const typed = Number(li.getAttribute('value'));
    if (ordered && typed > 0 && typed !== n - 1) n = typed;
    const [first = '', ...rest] = blockText(li).split('\n');
    lines.push(`${ordered ? `${n}. ` : '• '}${first}`, ...rest);
    n += 1;
  }
  return lines;
}

function mergeRuns(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll('b, strong, i, em, u'))) {
    const prev = el.previousSibling;
    if (
      prev instanceof HTMLElement &&
      prev.tagName === el.tagName &&
      prev.attributes.length === 0 &&
      el.attributes.length === 0
    ) {
      while (el.firstChild) prev.appendChild(el.firstChild);
      el.remove();
    }
  }
}

export function readPromptEditor(root: HTMLElement): string {
  const copy = root.cloneNode(true) as HTMLElement;
  mergeRuns(copy);
  const lines: string[] = [];
  let loose = '';
  const flush = () => {
    if (loose) lines.push(...loose.split('\n'));
    loose = '';
  };
  copy.childNodes.forEach((child) => {
    if (
      child instanceof HTMLElement &&
      (child.tagName === 'UL' || child.tagName === 'OL')
    ) {
      flush();
      lines.push(...listLines(child));
    } else if (child instanceof HTMLElement && BLOCK.has(child.tagName)) {
      flush();
      lines.push(...blockText(child).split('\n'));
    } else {
      loose += inlineText(child, new Set());
    }
  });
  flush();
  return lines.join('\n');
}

function lineText(range: Range): string {
  const fragment = range.cloneContents();
  fragment.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return fragment.textContent ?? '';
}

function isInFormat(node: Node, line: Element): boolean {
  for (let el = node.parentElement; el && el !== line; el = el.parentElement) {
    if (formatOf(el).length > 0) return true;
  }
  return false;
}

export function italicizeTypedMark(root: HTMLElement): string | null {
  const doc = root.ownerDocument;
  const sel = doc.getSelection();
  const node = sel?.anchorNode;
  if (!sel?.isCollapsed || !node || !root.contains(node)) return null;
  if (node.nodeType !== Node.TEXT_NODE) return null;
  const caret = sel.anchorOffset;
  const block = node.parentElement?.closest('p, div, li');
  const line = block && root.contains(block) ? block : root;
  if (isInFormat(node, line)) return null;
  const before = doc.createRange();
  before.selectNodeContents(line);
  before.setEnd(node, caret);
  const after = doc.createRange();
  after.selectNodeContents(line);
  after.setStart(node, caret);
  const inner = closedItalicText(
    lineText(before).split('\n').at(-1) ?? '',
    lineText(after)[0]
  );
  if (inner === null) return null;
  const start = caret - inner.length - 2;
  if (start < 0) return null;
  const marked = doc.createRange();
  marked.setStart(node, start);
  marked.setEnd(node, caret);
  sel.removeAllRanges();
  sel.addRange(marked);
  const italic = doc.createElement('i');
  italic.textContent = inner;
  doc.execCommand('insertHTML', false, italic.outerHTML);
  endTypingItalic(doc);
  return inner;
}

function endTypingItalic(doc: Document): void {
  if (doc.queryCommandState('italic')) doc.execCommand('italic');
}

function caretEndsItalic(root: HTMLElement, inner: string): boolean {
  const doc = root.ownerDocument;
  const sel = doc.getSelection();
  const node = sel?.anchorNode;
  if (!sel?.isCollapsed || !node || !root.contains(node)) return false;
  return Array.from(root.querySelectorAll('i')).some((italic) => {
    if (italic.textContent !== inner) return false;
    const range = doc.createRange();
    range.setStartBefore(italic);
    range.setEnd(node, sel.anchorOffset);
    return range.toString() === inner;
  });
}

export function restoreMarkBefore(
  root: HTMLElement,
  inner: string,
  typed: string
): boolean {
  const next = typed[0];
  if (markMayCloseBefore(next) || !caretEndsItalic(root, inner)) return false;
  const doc = root.ownerDocument;
  doc.execCommand('undo');
  const sel = doc.getSelection();
  if (sel && !sel.isCollapsed) sel.collapseToEnd();
  doc.execCommand('insertText', false, typed);
  return true;
}

export function endRedoneItalic(root: HTMLElement, inner: string): void {
  if (caretEndsItalic(root, inner)) endTypingItalic(root.ownerDocument);
}

export function collapseRestoredMark(root: HTMLElement): void {
  const sel = root.ownerDocument.getSelection();
  if (!sel || sel.isCollapsed || !/^\*[\s\S]*\*$/.test(sel.toString())) return;
  if (sel.anchorNode && root.contains(sel.anchorNode)) sel.collapseToEnd();
}
