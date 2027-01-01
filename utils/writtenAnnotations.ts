import React from 'react';
import type { WrittenAnswerAnnotation } from '@/types';
import { QUOTE_ATTR, QUOTE_TEXT_ATTR, isQuoteEdited } from './quizQuotes';
import { sanitizeQuizResponse } from './security';

const BLOCK_TAGS = new Set([
  'P',
  'LI',
  'UL',
  'OL',
  'DIV',
  'H2',
  'H3',
  'BLOCKQUOTE',
]);

export const htmlToPlainText = (html: string): string => {
  if (!html) return '';
  const root = parseSnapshotRoot(html);
  if (!root) return '';
  let out = '';
  walkPlaintext(root, (chunk) => {
    out += chunk;
  });
  return out;
};

const walkPlaintext = (
  node: Node,
  emit: (chunk: string) => void,
  ctx: { atBlockStart: boolean } = { atBlockStart: true }
): void => {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.nodeValue ?? '';
      if (text.length > 0) {
        emit(text);
        ctx.atBlockStart = false;
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      emit('\n');
      ctx.atBlockStart = true;
      continue;
    }
    if (BLOCK_TAGS.has(tag)) {
      if (!ctx.atBlockStart) {
        emit('\n');
        ctx.atBlockStart = true;
      }
      walkPlaintext(el, emit, ctx);
      continue;
    }
    walkPlaintext(el, emit, ctx);
  }
};

export const renderAnnotatedSnapshot = ({
  html,
  root,
  annotations,
}: {
  html?: string;
  root?: Element | null;
  annotations: WrittenAnswerAnnotation[];
}): React.ReactNode => {
  let actualRoot = root ?? null;
  if (!actualRoot && html) {
    actualRoot = parseSnapshotRoot(html);
  }
  if (!actualRoot) return null;

  return segmentsToReact(annotatedSnapshotSegments(actualRoot, annotations), {
    keyCounter: 0,
  });
};

const PRINT_TAGS = new Set([
  'p',
  'li',
  'ul',
  'ol',
  'div',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'sub',
  'sup',
  'h2',
  'h3',
  'blockquote',
]);

const PRINT_COLORS = new Set(['yellow', 'green', 'pink', 'blue']);

const escapePrintText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface AnnotatedHtml {
  html: string;
  notes: { number: number; annotation: WrittenAnswerAnnotation }[];
}

export const annotatedSnapshotToHtml = (
  html: string,
  annotations: WrittenAnswerAnnotation[]
): AnnotatedHtml => {
  const root = parseSnapshotRoot(html);
  if (!root) return { html: '', notes: [] };
  const segments = annotatedSnapshotSegments(root, annotations);

  const numbers = new Map<string, number>();
  const notes: AnnotatedHtml['notes'] = [];
  for (const a of [...annotations].sort((x, y) => x.from - y.from)) {
    if (!a.comment?.trim()) continue;
    numbers.set(a.id, notes.length + 1);
    notes.push({ number: notes.length + 1, annotation: a });
  }

  const lastPiece = new Map<string, number>();
  let seq = 0;
  const index = (segs: AnnotatedSegment[]) => {
    for (const seg of segs) {
      if (seg.kind === 'element') index(seg.children);
      else if (seg.kind === 'text') {
        seq += 1;
        for (const a of seg.annotations) lastPiece.set(a.id, seq);
      }
    }
  };
  index(segments);

  seq = 0;
  const render = (segs: AnnotatedSegment[]): string =>
    segs
      .map((seg) => {
        if (seg.kind === 'br') return '<br>';
        if (seg.kind === 'element') {
          const inner = render(seg.children);
          return PRINT_TAGS.has(seg.tag)
            ? `<${seg.tag}>${inner}</${seg.tag}>`
            : inner;
        }
        seq += 1;
        const text = escapePrintText(seg.text);
        if (seg.annotations.length === 0) return text;
        const raw = seg.annotations[0].highlightColor;
        const color = raw && PRINT_COLORS.has(raw) ? raw : 'yellow';
        const sups = seg.annotations
          .filter((a) => lastPiece.get(a.id) === seq && numbers.has(a.id))
          .map((a) => `<sup class="fn">${numbers.get(a.id)}</sup>`)
          .join('');
        return `<mark class="hl hl-${color}">${text}</mark>${sups}`;
      })
      .join('');

  return { html: render(segments), notes };
};

export const parseSnapshotRoot = (html: string): Element | null => {
  if (!html) return null;
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(
    `<div>${sanitizeQuizResponse(html)}</div>`,
    'text/html'
  );
  return (doc.body.firstChild as Element | null) ?? null;
};

export type AnnotatedSegment =
  | {
      kind: 'text';
      text: string;
      annotations: WrittenAnswerAnnotation[];
    }
  | { kind: 'br' }
  | {
      kind: 'element';
      tag: string;
      block: boolean;
      children: AnnotatedSegment[];
      quote?: 'exact' | 'edited';
    };

export const annotatedSnapshotSegments = (
  root: Element,
  annotations: WrittenAnswerAnnotation[]
): AnnotatedSegment[] => {
  const sorted = [...annotations].sort((a, b) => a.from - b.from);
  return segmentChildren(root, sorted, { offset: 0, atBlockStart: true });
};

interface SegmentCtx {
  offset: number;
  atBlockStart: boolean;
}

const segmentChildren = (
  node: Node,
  annotations: WrittenAnswerAnnotation[],
  ctx: SegmentCtx
): AnnotatedSegment[] => {
  const out: AnnotatedSegment[] = [];
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.nodeValue ?? '';
      if (text.length === 0) continue;
      const start = ctx.offset;
      const end = start + text.length;
      ctx.offset = end;
      ctx.atBlockStart = false;
      out.push(...sliceTextWithAnnotations(text, start, end, annotations));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      ctx.offset += 1;
      ctx.atBlockStart = true;
      out.push({ kind: 'br' });
      continue;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) {
      if (!ctx.atBlockStart) {
        ctx.offset += 1;
      }
      ctx.atBlockStart = true;
    }
    const quote =
      tag === 'SPAN' && el.hasAttribute(QUOTE_ATTR)
        ? isQuoteEdited(
            el.textContent ?? '',
            el.getAttribute(QUOTE_TEXT_ATTR) ?? ''
          )
          ? ('edited' as const)
          : ('exact' as const)
        : undefined;
    out.push({
      kind: 'element',
      tag: tag.toLowerCase(),
      block,
      children: segmentChildren(el, annotations, ctx),
      ...(quote ? { quote } : {}),
    });
  }
  return out;
};

const sliceTextWithAnnotations = (
  text: string,
  start: number,
  end: number,
  annotations: WrittenAnswerAnnotation[]
): AnnotatedSegment[] => {
  const local: WrittenAnswerAnnotation[] = [];
  for (const a of annotations) {
    if (a.to <= start || a.from >= end) continue;
    local.push(a);
  }
  const boundaries = new Set<number>([start, end]);
  for (const a of local) {
    boundaries.add(Math.max(start, a.from));
    boundaries.add(Math.min(end, a.to));
  }
  const sorted = Array.from(boundaries).sort((a, b) => a - b);

  const out: AnnotatedSegment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const segFrom = sorted[i];
    const segTo = sorted[i + 1];
    if (segFrom === segTo) continue;
    out.push({
      kind: 'text',
      text: text.slice(segFrom - start, segTo - start),
      annotations: local.filter((a) => a.from < segTo && a.to > segFrom),
    });
  }
  return out;
};

const RENDER_TAGS = new Set([
  'p',
  'li',
  'ul',
  'ol',
  'div',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'span',
  'h2',
  'h3',
  'blockquote',
]);

const segmentsToReact = (
  segments: AnnotatedSegment[],
  ctx: { keyCounter: number }
): React.ReactNode[] =>
  segments.map((seg) => {
    if (seg.kind === 'br') {
      return React.createElement('br', { key: `n${ctx.keyCounter++}` });
    }
    if (seg.kind === 'element') {
      const key = `n${ctx.keyCounter++}`;
      if (!RENDER_TAGS.has(seg.tag)) {
        return React.createElement(
          React.Fragment,
          { key },
          ...segmentsToReact(seg.children, ctx)
        );
      }
      return React.createElement(
        seg.tag,
        seg.quote ? { key, 'data-quote-state': seg.quote } : { key },
        ...segmentsToReact(seg.children, ctx)
      );
    }
    if (seg.annotations.length === 0) return seg.text;
    const primary = seg.annotations[0];
    const isPreview = primary.id === PREVIEW_ANNOTATION_ID;
    return React.createElement(
      'mark',
      {
        key: `m${ctx.keyCounter++}`,
        'data-annotation-id': primary.id,
        'data-overlap-ids': seg.annotations.map((a) => a.id).join(','),
        'data-color': isPreview
          ? 'preview'
          : (primary.highlightColor ?? 'yellow'),
        className: isPreview
          ? PREVIEW_HIGHLIGHT_CLASS
          : highlightClass(primary.highlightColor),
      },
      seg.text
    );
  });

export const PREVIEW_ANNOTATION_ID = '__preview__';

export const PREVIEW_HIGHLIGHT_CLASS =
  'bg-violet-200/50 outline-dashed outline-1 outline-violet-400 text-inherit rounded-xs px-0.5';

export const HIGHLIGHT_BG_CLASSES = [
  'bg-amber-300/60',
  'bg-emerald-300/60',
  'bg-pink-300/60',
  'bg-sky-300/60',
  'bg-violet-200/50',
  'outline-violet-400',
] as const;

export const highlightClass = (
  color: WrittenAnswerAnnotation['highlightColor']
): string => {
  const base = 'text-inherit rounded-xs px-0.5 cursor-pointer';
  switch (color) {
    case 'green':
      return `bg-emerald-300/60 ${base}`;
    case 'pink':
      return `bg-pink-300/60 ${base}`;
    case 'blue':
      return `bg-sky-300/60 ${base}`;
    case 'yellow':
    default:
      return `bg-amber-300/60 ${base}`;
  }
};

export const getPlainTextOffsetFromRange = (
  root: Element,
  range: Range
): { from: number; to: number } | null => {
  if (range.collapsed) return null;
  if (
    !root.contains(range.startContainer) ||
    !root.contains(range.endContainer)
  ) {
    return null;
  }
  const result: { from: number | null; to: number | null } = {
    from: null,
    to: null,
  };

  let offset = 0;
  let atBlockStart = true;

  const visit = (node: Node): void => {
    if (result.from != null && result.to != null) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? '';
      if (node === range.startContainer && result.from == null) {
        result.from = offset + range.startOffset;
      }
      if (node === range.endContainer && result.to == null) {
        result.to = offset + range.endOffset;
      }
      offset += text.length;
      if (text.length > 0) atBlockStart = false;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      if (node === range.startContainer && result.from == null) {
        result.from = offset;
      }
      if (node === range.endContainer && result.to == null) {
        result.to = offset;
      }
      offset += 1;
      atBlockStart = true;
      return;
    }
    if (BLOCK_TAGS.has(tag)) {
      if (!atBlockStart) {
        offset += 1;
      }
      atBlockStart = true;
    }
    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      if (
        node === range.startContainer &&
        result.from == null &&
        range.startOffset === i
      ) {
        result.from = offset;
      }
      if (
        node === range.endContainer &&
        result.to == null &&
        range.endOffset === i
      ) {
        result.to = offset;
      }
      visit(children[i]);
      if (result.from != null && result.to != null) return;
    }
    if (
      node === range.startContainer &&
      result.from == null &&
      range.startOffset === children.length
    ) {
      result.from = offset;
    }
    if (
      node === range.endContainer &&
      result.to == null &&
      range.endOffset === children.length
    ) {
      result.to = offset;
    }
  };
  visit(root);

  if (result.from == null || result.to == null) return null;
  if (result.from === result.to) return null;
  return result.from < result.to
    ? { from: result.from, to: result.to }
    : { from: result.to, to: result.from };
};
