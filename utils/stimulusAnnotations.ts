// Student highlights and notes on passage and PDF text; kept on the device, never sent to the server.

import {
  ANNOTATION_COLORS,
  type AnnotationColor,
} from '@/utils/annotationColors';

export const HIGHLIGHT_COLORS = ANNOTATION_COLORS;
export type HighlightColor = AnnotationColor;

/** Marks an element whose text offsets anchor highlights: `text` for a passage, `p<n>` for a PDF page. */
export const ANNOTATE_ROOT_ATTR = 'data-annotate-root';
/** Fired (bubbling) when an annotate root's text is in place, so highlights repaint. */
export const ANNOTATE_ROOT_READY_EVENT = 'sb-annotate-root-ready';
export const NOTE_MAX_LENGTH = 300;

export interface StimulusAnnotation {
  id: string;
  stimulusId: string;
  part: string;
  start: number;
  end: number;
  color: HighlightColor;
  note?: string;
}

export type AnnotationSpan = Pick<
  StimulusAnnotation,
  'stimulusId' | 'part' | 'start' | 'end'
>;

const isColor = (v: unknown): v is HighlightColor =>
  typeof v === 'string' && (HIGHLIGHT_COLORS as readonly string[]).includes(v);

/** Drops anything malformed from a stored list. */
export function parseAnnotations(raw: unknown): StimulusAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const out: StimulusAnnotation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    if (
      typeof a.id !== 'string' ||
      typeof a.stimulusId !== 'string' ||
      typeof a.part !== 'string' ||
      typeof a.start !== 'number' ||
      typeof a.end !== 'number' ||
      !Number.isInteger(a.start) ||
      !Number.isInteger(a.end) ||
      a.start < 0 ||
      a.end <= a.start ||
      !isColor(a.color)
    )
      continue;
    out.push({
      id: a.id,
      stimulusId: a.stimulusId,
      part: a.part,
      start: a.start,
      end: a.end,
      color: a.color,
      ...(typeof a.note === 'string' && a.note.trim()
        ? { note: a.note.slice(0, NOTE_MAX_LENGTH) }
        : {}),
    });
  }
  return out;
}

const samePart = (a: AnnotationSpan, b: AnnotationSpan) =>
  a.stimulusId === b.stimulusId && a.part === b.part;

/** Adds a highlight; older highlights it covers are trimmed or split so marks never stack. */
export function addAnnotation(
  list: readonly StimulusAnnotation[],
  next: StimulusAnnotation
): StimulusAnnotation[] {
  const out: StimulusAnnotation[] = [];
  let inheritedNote: string | undefined;
  for (const a of list) {
    if (!samePart(a, next) || a.end <= next.start || a.start >= next.end) {
      out.push(a);
      continue;
    }
    const left = a.start < next.start ? { ...a, end: next.start } : undefined;
    const right =
      a.end > next.end
        ? { ...a, id: left ? `${a.id}-r` : a.id, start: next.end }
        : undefined;
    // A note stays on whichever piece of the old highlight survives, or moves to the new one.
    if (left) out.push(left);
    if (right)
      out.push(left && right.note ? { ...right, note: undefined } : right);
    if (!left && !right && a.note && !inheritedNote) inheritedNote = a.note;
  }
  out.push(
    !next.note && inheritedNote ? { ...next, note: inheritedNote } : next
  );
  return out.map((a) => {
    if (a.note !== undefined) return a;
    const { note: _note, ...rest } = a;
    return rest;
  });
}

/** The highlight under a text offset, newest first. */
export function annotationAt(
  list: readonly StimulusAnnotation[],
  stimulusId: string,
  part: string,
  offset: number
): StimulusAnnotation | undefined {
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i];
    if (
      a.stimulusId === stimulusId &&
      a.part === part &&
      offset >= a.start &&
      offset < a.end
    )
      return a;
  }
  return undefined;
}

/** Character offset of a DOM point within `root`'s text. */
export function textOffsetIn(root: Node, node: Node, offset: number): number {
  const range = root.ownerDocument?.createRange() ?? document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** A live Range for character offsets in `root`, or null when the text no longer reaches them. */
export function rangeFromOffsets(
  root: Node,
  start: number,
  end: number
): Range | null {
  const doc = root.ownerDocument ?? document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let seen = 0;
  let started = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = (n as Text).data.length;
    if (!started && start < seen + len) {
      range.setStart(n, start - seen);
      started = true;
    }
    if (started && end <= seen + len) {
      range.setEnd(n, end - seen);
      return range;
    }
    seen += len;
  }
  return null;
}

/** Splits a selection into one span per annotate root it touches inside a stimulus. */
export function spansFromRange(
  range: Range,
  host: Element,
  stimulusId: string
): AnnotationSpan[] {
  const spans: AnnotationSpan[] = [];
  for (const root of host.querySelectorAll<HTMLElement>(
    `[${ANNOTATE_ROOT_ATTR}]`
  )) {
    const part = root.getAttribute(ANNOTATE_ROOT_ATTR);
    if (!part || !range.intersectsNode(root)) continue;
    const total = textOffsetIn(root, root, root.childNodes.length);
    const start = root.contains(range.startContainer)
      ? textOffsetIn(root, range.startContainer, range.startOffset)
      : 0;
    const end = root.contains(range.endContainer)
      ? textOffsetIn(root, range.endContainer, range.endOffset)
      : total;
    if (end > start) spans.push({ stimulusId, part, start, end });
  }
  return spans;
}

/** The annotate root for a highlight, if that stimulus part is on screen. */
export function findAnnotateRoot(
  doc: Document,
  stimulusId: string,
  part: string
): HTMLElement | null {
  const esc = (v: string) =>
    typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v;
  return doc.querySelector<HTMLElement>(
    `[data-stimulus-id="${esc(stimulusId)}"] [${ANNOTATE_ROOT_ATTR}="${esc(part)}"]`
  );
}

export const highlightStorageKey = (
  sessionId: string,
  studentUid: string,
  attempt: string
): string => `sb_quiz_highlights:${sessionId}:${studentUid}:${attempt}`;
