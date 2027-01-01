type CaretPath = number[];

interface Caret {
  start: CaretPath;
  end: CaretPath;
}

interface Entry {
  html: string;
  caret: Caret | null;
  kind: string;
  at: number;
}

const MAX_ENTRIES = 200;
const SAME_TYPING_MS = 1000;
const MERGED_KINDS = new Set([
  'insertText',
  'insertCompositionText',
  'deleteContentBackward',
  'deleteContentForward',
]);

function pathTo(root: Node, node: Node, offset: number): CaretPath {
  const path = [offset];
  let at = node;
  while (at !== root && at.parentNode) {
    path.unshift(Array.from(at.parentNode.childNodes).indexOf(at as ChildNode));
    at = at.parentNode;
  }
  return path;
}

function pointAt(root: Node, path: CaretPath): [Node, number] {
  let node = root;
  for (const index of path.slice(0, -1)) {
    const next = node.childNodes[index] as ChildNode | undefined;
    if (!next) break;
    node = next;
  }
  const size =
    node.nodeType === Node.TEXT_NODE
      ? (node.nodeValue ?? '').length
      : node.childNodes.length;
  return [node, Math.min(path[path.length - 1], size)];
}

function readCaret(root: HTMLElement): Caret | null {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  return {
    start: pathTo(root, range.startContainer, range.startOffset),
    end: pathTo(root, range.endContainer, range.endOffset),
  };
}

function placeCaret(root: HTMLElement, caret: Caret | null): void {
  const range = document.createRange();
  if (caret) {
    range.setStart(...pointAt(root, caret.start));
    range.setEnd(...pointAt(root, caret.end));
  } else {
    range.selectNodeContents(root);
    range.collapse(false);
  }
  const sel = document.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

export type HistoryStep = 'historyUndo' | 'historyRedo';

export function historyStepOf(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): HistoryStep | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'historyRedo' : 'historyUndo';
  return key === 'y' && e.ctrlKey ? 'historyRedo' : null;
}

export class WritingHistory {
  private entries: Entry[] = [];
  private index = -1;
  private stepped = false;

  reset(html: string): void {
    this.entries = [{ html, caret: null, kind: 'start', at: 0 }];
    this.index = 0;
  }

  noteCaret(root: HTMLElement): void {
    const entry = this.entries[this.index] as Entry | undefined;
    const caret = readCaret(root);
    if (entry && caret) entry.caret = caret;
  }

  record(root: HTMLElement, html: string, kind: string, now: number): void {
    const last = this.entries[this.index] as Entry | undefined;
    if (last?.html === html) return;
    const entry = { html, caret: readCaret(root), kind, at: now };
    const merge =
      !this.stepped &&
      last?.kind === kind &&
      MERGED_KINDS.has(kind) &&
      now - last.at < SAME_TYPING_MS;
    this.entries = [
      ...this.entries.slice(0, merge ? this.index : this.index + 1),
      entry,
    ].slice(-MAX_ENTRIES);
    this.index = this.entries.length - 1;
    this.stepped = false;
  }

  step(
    root: HTMLElement,
    step: HistoryStep,
    draw: (html: string) => void
  ): boolean {
    const to = this.index + (step === 'historyUndo' ? -1 : 1);
    const entry = this.entries[to] as Entry | undefined;
    if (!entry) return false;
    this.index = to;
    this.stepped = true;
    draw(entry.html);
    placeCaret(root, entry.caret);
    return true;
  }
}
