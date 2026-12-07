// What an admin changed on an unpacked widget Frame, piece by piece, for Claude; functions/src/mcp/sketchChanges.gen.ts is a generated copy.
import type {
  PieceStyle,
  Sketch,
  SketchFrame,
  SketchPiece,
} from '@/types/sketch';

/** A baseline bigger than this is not kept, so a Sketch stays well under its document limit. */
export const MAX_BASE_BYTES = 150_000;

/** Most changes listed for one Frame; the rest are counted. */
export const MAX_LISTED_CHANGES = 80;

export interface ChangeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PieceChange {
  type: 'changed' | 'added' | 'removed';
  id: string;
  /** What the Piece is, e.g. `Text "Hot lunch"`. */
  what: string;
  /** Repo file the Piece was unpacked from, when known. */
  file?: string;
  /** In the Frame's pixels: where it is now, or where it was for a removed Piece. */
  at: ChangeRect;
  details: string[];
}

/** Key-sorted JSON, so a reloaded Sketch fingerprints the same as the one Unpack made. */
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  }
  return JSON.stringify(v);
};

/** A short hash of a Frame's Pieces, to tell whether anything changed since Unpack. */
export function piecesFingerprint(pieces: readonly SketchPiece[]): string {
  const text = canonical(
    [...pieces].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  );
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/** The Pieces as Unpack left them, without pictures; undefined when too large to keep. */
export function unpackBase(
  pieces: readonly SketchPiece[]
): SketchPiece[] | undefined {
  const base = pieces.map((p) => {
    if (p.kind !== 'box' || !p.picture) return p;
    const { picture: _picture, ...rest } = p;
    void _picture;
    return rest;
  });
  return utf8Bytes(JSON.stringify(base)) > MAX_BASE_BYTES ? undefined : base;
}

/** All baselines one Sketch keeps; later Frames past it lose theirs first. */
export const MAX_TOTAL_BASE_BYTES = 200_000;

/** UTF-8 size of a string, as Firestore counts it. */
export function utf8Bytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** Drops baselines past the Sketch-wide budget, or all of them, so a Sketch never grows past its limit for them. */
export function capBases<T extends SketchFrame>(
  frames: readonly T[],
  keep = true
): T[] {
  let left = keep ? MAX_TOTAL_BASE_BYTES : 0;
  return frames.map((f) => {
    if (f.content.kind !== 'widget' || !f.content.unpack?.base) return f;
    const size = utf8Bytes(JSON.stringify(f.content.unpack.base));
    if (size <= left) {
      left -= size;
      return f;
    }
    const { base: _base, ...unpack } = f.content.unpack;
    void _base;
    return { ...f, content: { ...f.content, unpack } };
  });
}

const STYLE_LABELS: Record<keyof PieceStyle, string> = {
  bg: 'fill',
  textColor: 'text color',
  border: 'border',
  radius: 'corners',
  shadow: 'shadow',
  padding: 'padding',
  font: 'font',
  textSize: 'text size',
  weight: 'weight',
  align: 'alignment',
  case: 'case',
  tracking: 'letter spacing',
  leading: 'line height',
  overflow: 'overflow',
  wrap: 'wrap',
  decoration: 'decoration',
  opacity: 'opacity',
  outline: 'outline',
  fill: 'icon fill',
  stroke: 'line width',
  backdrop: 'backdrop',
  turn: 'turn',
};

const orNone = (v: string | undefined) =>
  v === undefined || v === '' ? 'none' : v;
const round = (n: number) => Math.round(n * 10) / 10;
const quote = (t: string, max = 50) => {
  const one = t.replace(/\s+/g, ' ').trim();
  return `"${one.length > max ? `${one.slice(0, max - 1)}…` : one}"`;
};
const show = (v: unknown) =>
  v === undefined || v === '' ? 'none' : JSON.stringify(v);
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Each Piece's children, to read a box by its words. */
export type ChildMap = ReadonlyMap<string, readonly SketchPiece[]>;

export const childMap = (pieces: readonly SketchPiece[]): ChildMap => {
  const out = new Map<string, SketchPiece[]>();
  for (const p of pieces)
    if (p.parentId) out.set(p.parentId, [...(out.get(p.parentId) ?? []), p]);
  return out;
};

/** The first words inside a box, so a chip or card reads as what it says. */
const firstWords = (kids: ChildMap, id: string): string | null => {
  const queue = [id];
  for (let i = 0; i < queue.length && i < 200; i++) {
    for (const c of kids.get(queue[i]) ?? []) {
      if (c.kind === 'text' && c.text.trim()) return c.text;
      queue.push(c.id);
    }
  }
  return null;
};

/** A short name for a Piece: its own name, or its kind and what it shows. */
export function describePiece(p: SketchPiece, kids?: ChildMap): string {
  if (kids && p.kind === 'box' && !p.picture && !p.name) {
    const words = firstWords(kids, p.id);
    if (words) return `Box with ${quote(words)}`;
  }
  const body =
    p.kind === 'text'
      ? `Text ${quote(p.text)}`
      : p.kind === 'icon'
        ? `Icon ${p.icon}`
        : p.kind === 'component'
          ? `${p.component}${typeof p.props.label === 'string' ? ` ${quote(p.props.label)}` : ''}`
          : p.kind === 'shape'
            ? `${p.shape} shape`
            : p.kind === 'box'
              ? p.picture
                ? 'Picture'
                : 'Box'
              : p.kind === 'line'
                ? 'Line'
                : 'Divider';
  return p.name ? `${body} named ${quote(p.name, 40)}` : body;
}

/** Left and top border widths a parent's children sit inside. */
const edge = (cls: string | undefined): { left: number; top: number } => {
  if (!cls) return { left: 0, top: 0 };
  let left = 0;
  let top = 0;
  let widthOnly = true;
  for (const c of cls.split(' ')) {
    const m = c.match(/^border(?:-([xytrbl]))?(?:-(\d+)|-\[([\d.]+)px\])?$/);
    if (!m) continue;
    widthOnly = false;
    const w = m[2] ? Number(m[2]) : m[3] ? Number(m[3]) : 1;
    if (!m[1] || m[1] === 'x' || m[1] === 'l') left = w;
    if (!m[1] || m[1] === 'y' || m[1] === 't') top = w;
  }
  return widthOnly ? { left: 1, top: 1 } : { left, top };
};

/** Each Piece's rect in its Frame's pixels, following its parents. */
export function frameRects(
  pieces: readonly SketchPiece[]
): Map<string, ChangeRect> {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const out = new Map<string, ChangeRect>();
  const at = (p: SketchPiece, depth: number): ChangeRect => {
    const known = out.get(p.id);
    if (known) return known;
    const parent = p.parentId ? byId.get(p.parentId) : undefined;
    let r: ChangeRect = { x: p.x, y: p.y, w: p.w, h: p.h };
    if (parent && depth < 64) {
      const o = at(parent, depth + 1);
      const b = edge(parent.style?.border);
      r = { ...r, x: o.x + b.left + p.x, y: o.y + b.top + p.y };
    }
    r = { x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) };
    out.set(p.id, r);
    return r;
  };
  for (const p of pieces) at(p, 0);
  return out;
}

/** Pieces whose order among siblings changed: those outside the longest run that kept its order. */
const reordered = (
  base: readonly SketchPiece[],
  pieces: readonly SketchPiece[],
  stays: (id: string) => boolean
): Map<string, string> => {
  const groups = (list: readonly SketchPiece[]) => {
    const g = new Map<string, SketchPiece[]>();
    for (const p of list) {
      if (!stays(p.id)) continue;
      const key = p.parentId ?? '';
      g.set(key, [...(g.get(key) ?? []), p]);
    }
    for (const l of g.values()) l.sort((a, b) => a.order - b.order);
    return g;
  };
  const was = groups(base);
  const out = new Map<string, string>();
  for (const [key, now] of groups(pieces)) {
    const oldRank = new Map((was.get(key) ?? []).map((p, i) => [p.id, i]));
    const seq = now.map((p) => oldRank.get(p.id) ?? -1);
    // Longest increasing run of old ranks, read in the new order.
    const len = seq.map(() => 1);
    const prev = seq.map(() => -1);
    for (let i = 0; i < seq.length; i++)
      for (let j = 0; j < i; j++)
        if (seq[j] < seq[i] && len[j] + 1 > len[i]) {
          len[i] = len[j] + 1;
          prev[i] = j;
        }
    let end = len.indexOf(Math.max(0, ...len));
    const kept = new Set<number>();
    while (end >= 0) {
      kept.add(end);
      end = prev[end];
    }
    now.forEach((p, i) => {
      if (!kept.has(i))
        out.set(p.id, i > seq[i] ? 'brought forward' : 'sent backward');
    });
  }
  return out;
};

const moveWords = (dx: number, dy: number): string =>
  [
    dx ? `${round(Math.abs(dx))} ${dx > 0 ? 'right' : 'left'}` : '',
    dy ? `${round(Math.abs(dy))} ${dy > 0 ? 'down' : 'up'}` : '',
  ]
    .filter(Boolean)
    .join(', ');

const pieceDetails = (
  was: SketchPiece,
  now: SketchPiece,
  wasAt: ChangeRect,
  nowAt: ChangeRect,
  base: ReadonlyMap<string, SketchPiece>,
  current: ReadonlyMap<string, SketchPiece>
): string[] => {
  const d: string[] = [];
  if (was.kind !== now.kind)
    d.push(`replaced ${describePiece(was)} with ${describePiece(now)}`);
  else {
    if (was.kind === 'text' && now.kind === 'text') {
      if (was.text !== now.text)
        d.push(`text ${quote(was.text, 80)} → ${quote(now.text, 80)}`);
      else if (!same(was.runs, now.runs)) d.push('text styling changed');
    }
    if (was.kind === 'icon' && now.kind === 'icon' && was.icon !== now.icon)
      d.push(`icon ${was.icon} → ${now.icon}`);
    if (was.kind === 'component' && now.kind === 'component') {
      if (was.component !== now.component)
        d.push(`component ${was.component} → ${now.component}`);
      for (const k of new Set([
        ...Object.keys(was.props),
        ...Object.keys(now.props),
      ]))
        if (!same(was.props[k], now.props[k]))
          d.push(`${k} ${show(was.props[k])} → ${show(now.props[k])}`);
    }
    if (was.kind === 'shape' && now.kind === 'shape') {
      if (was.shape !== now.shape) d.push(`shape ${was.shape} → ${now.shape}`);
      if ((was.direction ?? 'right') !== (now.direction ?? 'right'))
        d.push(
          `direction ${was.direction ?? 'right'} → ${now.direction ?? 'right'}`
        );
      if ((was.thickness ?? 2) !== (now.thickness ?? 2))
        d.push(`thickness ${was.thickness ?? 2} → ${now.thickness ?? 2}`);
    }
  }
  if ((was.name ?? '') !== (now.name ?? ''))
    d.push(`name ${show(was.name)} → ${show(now.name)}`);
  const ws = was.style ?? {};
  const ns = now.style ?? {};
  for (const k of Object.keys(STYLE_LABELS) as (keyof PieceStyle)[])
    if ((ws[k] ?? '') !== (ns[k] ?? ''))
      d.push(`${STYLE_LABELS[k]} ${orNone(ws[k])} → ${orNone(ns[k])}`);
  if (was.parentId !== now.parentId) {
    const into = now.parentId ? current.get(now.parentId) : undefined;
    const from = was.parentId ? base.get(was.parentId) : undefined;
    d.push(
      `moved ${from ? `out of ${describePiece(from)} [${from.id}]` : 'from the Frame'} into ${into ? `${describePiece(into)} [${into.id}]` : 'the Frame itself'}`
    );
  }
  if (wasAt.x !== nowAt.x || wasAt.y !== nowAt.y) {
    // A Piece carried along by its moved parent wasn't moved itself.
    const own =
      was.parentId !== now.parentId || was.x !== now.x || was.y !== now.y;
    if (own)
      d.push(
        `moved ${moveWords(nowAt.x - wasAt.x, nowAt.y - wasAt.y)}: x ${wasAt.x} → ${nowAt.x}, y ${wasAt.y} → ${nowAt.y}`
      );
  }
  if (was.w !== now.w || was.h !== now.h)
    d.push(
      `size ${round(was.w)}×${round(was.h)} → ${round(now.w)}×${round(now.h)}`
    );
  if (!same(was.layout, now.layout))
    d.push(
      `layout ${was.layout ? `${was.layout.direction} ${was.layout.gap}` : 'none'} → ${now.layout ? `${now.layout.direction} ${now.layout.gap}` : 'none'}`
    );
  if (!same(was.pins, now.pins)) d.push('pinned edges changed');
  if (!same(was.link, now.link))
    d.push(
      now.link
        ? `now opens Frame ${now.link.frameId} as ${now.link.open}`
        : 'link removed'
    );
  return d;
};

/** Every Piece added, removed or changed since Unpack, top to bottom on the Frame. */
export function pieceChanges(
  base: readonly SketchPiece[],
  pieces: readonly SketchPiece[]
): PieceChange[] {
  const was = new Map(base.map((p) => [p.id, p]));
  const now = new Map(pieces.map((p) => [p.id, p]));
  const wasAt = frameRects(base);
  const nowAt = frameRects(pieces);
  // Only Pieces that stayed in the same parent can change order there.
  const stays = (id: string) =>
    was.has(id) &&
    now.has(id) &&
    was.get(id)?.parentId === now.get(id)?.parentId;
  const moved = reordered(base, pieces, stays);
  const wasKids = childMap(base);
  const nowKids = childMap(pieces);
  const out: PieceChange[] = [];
  const fileOf = (p: SketchPiece) =>
    p.origin?.file ? { file: p.origin.file } : {};
  for (const p of pieces) {
    const old = was.get(p.id);
    const at = nowAt.get(p.id) ?? { x: p.x, y: p.y, w: p.w, h: p.h };
    if (!old) {
      // Only the top Piece of an added group is listed.
      if (p.parentId && now.has(p.parentId) && !was.has(p.parentId)) continue;
      out.push({
        type: 'added',
        id: p.id,
        what: describePiece(p, nowKids),
        ...fileOf(p),
        at,
        details: [],
      });
      continue;
    }
    const details = pieceDetails(old, p, wasAt.get(p.id) ?? at, at, was, now);
    const layer = moved.get(p.id);
    if (layer) details.push(layer);
    if (details.length)
      out.push({
        type: 'changed',
        id: p.id,
        what: describePiece(old, wasKids),
        ...fileOf(old),
        at,
        details,
      });
  }
  for (const p of base) {
    if (now.has(p.id)) continue;
    // Only the top Piece of a removed group is listed.
    if (p.parentId && was.has(p.parentId) && !now.has(p.parentId)) continue;
    out.push({
      type: 'removed',
      id: p.id,
      what: describePiece(p, wasKids),
      ...fileOf(p),
      at: wasAt.get(p.id) ?? { x: p.x, y: p.y, w: p.w, h: p.h },
      details: [],
    });
  }
  return out.sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
}

const rectWords = (r: ChangeRect) => `x ${r.x}, y ${r.y}, ${r.w}×${r.h}`;

/** One change as a line for Claude. */
export function changeLine(c: PieceChange, n: number): string {
  const from = c.file ? ` from ${c.file}` : '';
  if (c.type === 'added')
    return `${n}. Added ${c.what} [${c.id}] at ${rectWords(c.at)}`;
  if (c.type === 'removed')
    return `${n}. Removed ${c.what} [${c.id}]${from}. It was at ${rectWords(c.at)}`;
  return `${n}. Changed ${c.what} [${c.id}]${from}, now at ${rectWords(c.at)}:\n${c.details.map((d) => `   - ${d}`).join('\n')}`;
}

/** What is known about a Frame's changes: a list, none, or no baseline to compare with. */
export type FrameChangeState =
  | { kind: 'none' }
  | { kind: 'unknown' }
  | { kind: 'changes'; changes: PieceChange[] };

/** Changes from the live widget on an unpacked widget Frame; null for any other Frame. */
export function frameChangeState(
  sketch: Pick<Sketch, 'pieces'>,
  frame: SketchFrame
): FrameChangeState | null {
  if (frame.content.kind !== 'widget' || !frame.content.unpack) return null;
  const { unpack } = frame.content;
  const pieces = sketch.pieces.filter((p) => p.frameId === frame.id);
  if (!unpack.base)
    return piecesFingerprint(pieces) === unpack.fingerprint
      ? { kind: 'none' }
      : { kind: 'unknown' };
  const changes = pieceChanges(unpack.base, pieces);
  return changes.length ? { kind: 'changes', changes } : { kind: 'none' };
}

/** A Frame's changes as text for Claude, or null when it isn't an unpacked widget. */
export function frameChangesText(
  sketch: Pick<Sketch, 'pieces'>,
  frame: SketchFrame,
  only?: ReadonlySet<string>
): string | null {
  const state = frameChangeState(sketch, frame);
  if (!state || frame.content.kind !== 'widget') return null;
  const head = `Frame "${frame.name}" [${frame.id}] is the ${frame.content.widgetType} widget${frame.content.view ? ` (${frame.content.view} view)` : ''} taken apart into Pieces.`;
  if (state.kind === 'none')
    return `${head} Nothing was changed from the live widget.`;
  if (state.kind === 'unknown')
    return `${head} It was changed, but the original Pieces weren't kept. Compare its Pieces with the live widget.`;
  const listed = only
    ? state.changes.filter((c) => only.has(c.id))
    : state.changes;
  if (!listed.length)
    return `${head} Nothing in this part was changed from the live widget.`;
  const shown = listed.slice(0, MAX_LISTED_CHANGES);
  const more = listed.length - shown.length;
  return [
    `${head} ${listed.length} ${listed.length === 1 ? 'change' : 'changes'} from the live widget. Positions are in the Frame's pixels from its top-left corner. Piece ids are in brackets.`,
    ...shown.map((c, i) => changeLine(c, i + 1)),
    ...(more > 0
      ? [`${more} more changes are not listed. Read the Frame with get_sketch.`]
      : []),
  ].join('\n');
}
