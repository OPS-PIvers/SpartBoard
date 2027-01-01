type CaretPath = number[];

interface Caret {
  start: CaretPath;
  end: CaretPath;
}

interface Entry {
  html: string;
  caretBefore: Caret | null;
  caretAfter: Caret | null;
  composition: number | null;
  kind: string;
  at: number;
  burstFrom: number;
  typedTo: string | null;
}

export interface WritingInput {
  inputType: string;
  data: string | null;
  isComposing?: boolean;
}

const MAX_ENTRIES = 200;
const MAX_CHARS = 2_000_000;
const SAME_TYPING_MS = 1000;
const MAX_BURST_MS = 5000;
const MERGED_KINDS = new Set([
  'insertText',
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

const CARET_ROOM_PX = 16;

function showCaret(root: HTMLElement): void {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const caret = sel.getRangeAt(0).cloneRange();
  caret.collapse(false);
  const line =
    caret.endContainer instanceof Element
      ? caret.endContainer
      : caret.endContainer.parentElement;
  const own = [...caret.getClientRects()].at(0);
  const box = own ?? line?.getBoundingClientRect();
  if (!box || line === root) return;
  const view = root.getBoundingClientRect();
  const above = box.top - CARET_ROOM_PX - view.top;
  const below = box.bottom + CARET_ROOM_PX - view.bottom;
  if (above < 0) root.scrollTop += above;
  else if (below > 0) root.scrollTop += below;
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

const caretKey = (caret: Caret | null): string | null =>
  caret && caret.start.join() === caret.end.join() ? caret.end.join() : null;

const isOneKey = ({ inputType, data }: WritingInput): boolean =>
  MERGED_KINDS.has(inputType) &&
  (inputType !== 'insertText' || [...(data ?? '')].length === 1);

function trimmed(entries: Entry[]): Entry[] {
  let chars = 0;
  let from = entries.length;
  while (from > 0 && entries.length - from < MAX_ENTRIES) {
    chars += entries[from - 1].html.length;
    if (chars > MAX_CHARS && entries.length - from >= 2) break;
    from -= 1;
  }
  return entries.slice(from);
}

const newEntry = (html: string): Entry => ({
  html,
  caretBefore: null,
  caretAfter: null,
  composition: null,
  kind: 'start',
  at: 0,
  burstFrom: 0,
  typedTo: null,
});

const continuesTyping = (last: Entry, next: Entry): boolean =>
  next.typedTo !== null &&
  last.kind === next.kind &&
  last.typedTo !== null &&
  last.typedTo === caretKey(next.caretBefore) &&
  next.at - last.at < SAME_TYPING_MS &&
  next.at - last.burstFrom < MAX_BURST_MS;

const continuesComposition = (last: Entry, next: Entry): boolean =>
  next.composition !== null && last.composition === next.composition;

const continues = (last: Entry, next: Entry): boolean =>
  continuesComposition(last, next) || continuesTyping(last, next);

export class WritingHistory {
  private entries: Entry[] = [];
  private index = -1;
  private stepped = false;
  private caretNow: Caret | null = null;
  private inputFrom: Caret | null = null;
  private compositions = 0;
  private composing = false;

  reset(html: string): void {
    this.entries = [newEntry(html)];
    this.index = 0;
  }

  startComposition(): void {
    this.compositions += 1;
    this.composing = true;
  }

  endComposition(): void {
    this.composing = false;
  }

  noteCaret(root: HTMLElement): void {
    this.caretNow = readCaret(root) ?? this.caretNow;
  }

  beforeInput(root: HTMLElement): void {
    this.inputFrom = readCaret(root);
  }

  record(
    root: HTMLElement,
    html: string,
    input: WritingInput | null,
    now: number
  ): void {
    const from = input ? this.inputFrom : null;
    this.inputFrom = null;
    const last = this.entries[this.index] as Entry | undefined;
    if (!last || last.html === html) return;
    const caret = readCaret(root);
    const composed = this.composing && input?.isComposing === true;
    const typed = !composed && !!input && !!from && isOneKey(input);
    const entry: Entry = {
      html,
      caretBefore: from ?? this.caretNow,
      caretAfter: caret,
      composition: composed ? this.compositions : null,
      kind: input?.inputType ?? 'format',
      at: now,
      burstFrom: now,
      typedTo: typed ? caretKey(caret) : null,
    };
    const merge = !this.stepped && continues(last, entry);
    if (merge) {
      entry.caretBefore = last.caretBefore;
      entry.burstFrom = last.burstFrom;
    }
    const kept = this.entries.slice(0, merge ? this.index : this.index + 1);
    const undone = merge && kept.at(-1)?.html === html;
    this.entries = undone ? kept : trimmed([...kept, entry]);
    this.index = this.entries.length - 1;
    this.stepped = undone;
    this.caretNow = caret;
  }

  step(
    root: HTMLElement,
    step: HistoryStep,
    draw: (html: string) => void
  ): boolean {
    const undo = step === 'historyUndo';
    const to = this.index + (undo ? -1 : 1);
    const entry = this.entries[to] as Entry | undefined;
    if (!entry) return false;
    const caret = undo
      ? this.entries[this.index].caretBefore
      : entry.caretAfter;
    this.index = to;
    this.stepped = true;
    draw(entry.html);
    placeCaret(root, caret);
    this.caretNow = caret;
    showCaret(root);
    return true;
  }
}
