import { MAX_INDENT } from '@/utils/security';

export type WritingHeading = 'h2' | 'h3';
export type WritingLineKind = 'p' | 'ul' | 'ol' | WritingHeading;

export type WritingBlockOp =
  | { type: 'toggle'; kind: Exclude<WritingLineKind, 'p'> }
  | { type: 'indent'; by: 1 | -1 };

interface Line {
  kind: WritingLineKind;
  depth: number;
  nodes: Node[];
  source: Element | null;
}

interface Point {
  node: Node;
  offset: number;
  line: Line | null;
}

const isList = (kind: WritingLineKind): kind is 'ul' | 'ol' =>
  kind === 'ul' || kind === 'ol';

interface BlockContext {
  kind: WritingLineKind;
  depth: number;
  ownsLine: boolean;
}

const TEXT_BLOCKS: Partial<Record<string, WritingLineKind>> = {
  P: 'p',
  DIV: 'p',
  H2: 'h2',
  H3: 'h3',
};

function blockContext(
  tag: string,
  kind: WritingLineKind,
  depth: number
): BlockContext | null {
  if (tag === 'LI') return { kind, depth, ownsLine: true };
  if (tag === 'BLOCKQUOTE') return { kind, depth: depth + 1, ownsLine: false };
  if (tag === 'UL' || tag === 'OL')
    return {
      kind: tag === 'UL' ? 'ul' : 'ol',
      depth: isList(kind) ? depth + 1 : depth,
      ownsLine: false,
    };
  const text = TEXT_BLOCKS[tag];
  return text
    ? { kind: isList(kind) ? kind : text, depth, ownsLine: true }
    : null;
}

const hasContent = (node: Node): boolean =>
  node.nodeName === 'BR' || !!node.textContent?.trim();

function readLines(editor: HTMLElement): Line[] {
  const lines: Line[] = [];
  const walk = (
    parent: Node,
    { kind, depth, ownsLine }: BlockContext
  ): void => {
    const source = ownsLine ? (parent as Element) : null;
    const startLine = (): Line => {
      const next: Line = { kind, depth, nodes: [], source };
      lines.push(next);
      return next;
    };
    let line = ownsLine ? startLine() : null;
    for (const child of Array.from(parent.childNodes)) {
      const block = blockContext(child.nodeName, kind, depth);
      if (block) {
        if (line?.nodes.length === 0) lines.pop();
        line = null;
        walk(child, block);
      } else if (line || hasContent(child)) {
        line ??= startLine();
        line.nodes.push(child);
        if (child.nodeName === 'BR' && !source) line = null;
      }
    }
  };
  walk(editor, { kind: 'p', depth: 0, ownsLine: false });
  return lines;
}

function lineRange(line: Line): Range {
  const range = document.createRange();
  if (line.nodes.length > 0) {
    range.setStartBefore(line.nodes[0]);
    range.setEndAfter(line.nodes[line.nodes.length - 1]);
  } else if (line.source) {
    range.setStart(line.source, 0);
    range.collapse(true);
  }
  return range;
}

function pointOf(
  editor: HTMLElement,
  lines: readonly Line[],
  node: Node,
  offset: number
): Point {
  if (lines.some((l) => l.nodes.some((n) => n.contains(node))))
    return { node, offset, line: null };
  const own = lines.find((l) => l.source === node);
  if (own) {
    const before = Array.from(node.childNodes).slice(0, offset);
    const at = own.nodes.filter((n) => before.includes(n as ChildNode)).length;
    return { node, offset: at, line: own };
  }
  const inside = (root: Node | undefined) =>
    root
      ? lines.filter((l) => root.contains(l.source ?? l.nodes[0] ?? null))
      : [];
  const host = editor.contains(node) ? node : editor;
  const next = inside(host.childNodes[offset]);
  if (next.length > 0) return { node, offset: 0, line: next[0] };
  const last = inside(host).at(-1) ?? lines[lines.length - 1];
  return { node, offset: last.nodes.length, line: last };
}

function touches(range: Range, line: Line): boolean {
  const own = lineRange(line);
  const endToStart = range.compareBoundaryPoints(Range.START_TO_END, own);
  const startToEnd = range.compareBoundaryPoints(Range.END_TO_START, own);
  return range.collapsed
    ? endToStart >= 0 && startToEnd <= 0
    : endToStart > 0 && startToEnd < 0;
}

function elementFor(line: Line, tag: string, reused: Set<Element>): Element {
  const { source, nodes } = line;
  const el =
    source?.localName === tag && !reused.has(source)
      ? source
      : document.createElement(tag);
  reused.add(el);
  const same =
    el.childNodes.length === nodes.length &&
    nodes.every((n, i) => el.childNodes[i] === n);
  if (!same) el.replaceChildren(...nodes);
  return el;
}

function writeLines(
  editor: HTMLElement,
  lines: readonly Line[]
): Map<Line, Element> {
  const made = new Map<Line, Element>();
  const reused = new Set<Element>();
  const root = document.createDocumentFragment();
  let quotes: Element[] = [];
  let levels: { list: Element; item: Element }[] = [];
  let base = 0;

  const containerAt = (depth: number): Node => {
    quotes = quotes.slice(0, depth);
    while (quotes.length < depth) {
      const quote = document.createElement('blockquote');
      (quotes[quotes.length - 1] ?? root).appendChild(quote);
      quotes.push(quote);
    }
    return quotes[depth - 1] ?? root;
  };

  for (const line of lines) {
    if (line.nodes.length === 0) line.nodes.push(document.createElement('br'));
    const el = elementFor(line, isList(line.kind) ? 'li' : line.kind, reused);
    made.set(line, el);
    if (!isList(line.kind)) {
      levels = [];
      containerAt(line.depth).appendChild(el);
      continue;
    }
    if (levels.length === 0 || line.depth < base) {
      levels = [];
      base = line.depth;
    }
    const nest = Math.min(line.depth - base, levels.length);
    const open = levels[nest] as { list: Element; item: Element } | undefined;
    let list = open?.list;
    if (list?.tagName.toLowerCase() !== line.kind) {
      list = document.createElement(line.kind);
      (nest === 0 ? containerAt(base) : levels[nest - 1].item).appendChild(
        list
      );
    }
    list.appendChild(el);
    levels = [...levels.slice(0, nest), { list, item: el }];
  }
  editor.replaceChildren(root);
  return made;
}

export function applyWritingBlockOp(
  editor: HTMLElement,
  op: WritingBlockOp
): void {
  const lines = readLines(editor);
  if (lines.length === 0)
    lines.push({ kind: 'p', depth: 0, nodes: [], source: null });

  const sel = document.getSelection();
  const current = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
  const range =
    current && editor.contains(current.commonAncestorContainer)
      ? current
      : null;
  const start = range
    ? pointOf(editor, lines, range.startContainer, range.startOffset)
    : pointOf(editor, lines, editor, editor.childNodes.length);
  const end = range
    ? pointOf(editor, lines, range.endContainer, range.endOffset)
    : start;
  let picked = range ? lines.filter((l) => touches(range, l)) : [];
  if (picked.length === 0) picked = [start.line ?? lines[lines.length - 1]];

  if (op.type === 'toggle') {
    const off = picked.every((l) => l.kind === op.kind);
    for (const line of picked) line.kind = off ? 'p' : op.kind;
  } else {
    for (const line of picked)
      line.depth = Math.max(0, Math.min(MAX_INDENT, line.depth + op.by));
  }

  const made = writeLines(editor, lines);
  const place = (p: Point): [Node, number] =>
    p.line ? [made.get(p.line) ?? editor, p.offset] : [p.node, p.offset];
  const next = document.createRange();
  next.setStart(...place(start));
  next.setEnd(...place(end));
  sel?.removeAllRanges();
  sel?.addRange(next);
}
