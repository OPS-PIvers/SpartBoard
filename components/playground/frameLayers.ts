// Keeps an unpacked widget Frame to the layers a person can see: no see-through wrappers, and the window is the Frame.
import type { Sketch, SketchFrame, SketchPiece } from '@/types/sketch';

// A wrapper this close to its parent's box adds nothing; borders inset children by a pixel or two.
const SAME = 3;
// Style a see-through wrapper may carry without painting anything.
const PLAIN_KEYS = new Set(['padding', 'radius', 'overflow']);

const near = (a: number, b: number, d = SAME) => Math.abs(a - b) <= d;

const isPlainWrapper = (p: SketchPiece, fill = false): boolean =>
  p.kind === 'box' &&
  !!p.origin &&
  !p.picture &&
  !p.link &&
  !p.layout &&
  !p.pins &&
  Object.keys(p.style ?? {}).every(
    (k) => PLAIN_KEYS.has(k) || (fill && (k === 'bg' || k === 'textColor'))
  );

const RADIUS_PX: Record<string, number> = {
  'rounded-none': 0,
  'rounded-sm': 2,
  rounded: 4,
  'rounded-md': 6,
  'rounded-lg': 8,
  'rounded-xl': 12,
  'rounded-2xl': 16,
  'rounded-3xl': 24,
};

/** A radius class as pixels, so a measured rounded-[16px] matches rounded-2xl. */
const radiusPx = (r?: string): number | undefined => {
  if (!r) return 0;
  const m = /^rounded-\[(\d+(?:\.\d+)?)px\]$/.exec(r);
  return m ? Number(m[1]) : RADIUS_PX[r];
};
const sameRadius = (own?: string, parent?: string): boolean => {
  if (!own) return true;
  const a = radiusPx(own);
  const b = radiusPx(parent);
  return a !== undefined && b !== undefined && near(a, b, 1);
};

const clips = (p: SketchPiece) => !!p.style?.overflow;

const sameBox = (p: SketchPiece, box: { w: number; h: number }) =>
  near(p.x, 0) && near(p.y, 0) && near(p.w, box.w) && near(p.h, box.h);

/** A child's page path once the wrapper it was read inside is gone. */
const joinPath = (wrapper?: string, own?: string): string | undefined => {
  if (own === undefined || wrapper === undefined || own.startsWith('/'))
    return own;
  return own.startsWith('#') || own === '~'
    ? `${wrapper}${own}`
    : `${wrapper}/${own}`;
};

/** Ids of the see-through wrappers that can go, in one Frame's Pieces. */
function foldableIds(
  pieces: readonly SketchPiece[],
  frame: { w: number; h: number },
  keep: ReadonlySet<string>
): Set<string> {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const kids = new Map<string | null, SketchPiece[]>();
  for (const p of pieces) {
    const list = kids.get(p.parentId) ?? [];
    list.push(p);
    kids.set(p.parentId, list);
  }
  const out = new Set<string>();
  for (const p of pieces) {
    if (keep.has(p.id) || !isPlainWrapper(p, true)) continue;
    const parent = p.parentId ? byId.get(p.parentId) : undefined;
    if (parent?.layout) continue;
    const box = parent ?? frame;
    const fills =
      near(p.x, 0) &&
      near(p.y, 0) &&
      near(p.w, box.w - p.x) &&
      near(p.h, box.h - p.y);
    // A page that covers its parent box is that box's fill, when nothing sits under it.
    if (
      (p.style?.bg || p.style?.textColor) &&
      !(
        parent?.kind === 'box' &&
        !parent.picture &&
        fills &&
        sameRadius(p.style.radius, parent.style?.radius) &&
        (kids.get(parent.id) ?? []).every((c) => c.order >= p.order)
      )
    )
      continue;
    const own = kids.get(p.id) ?? [];
    // A clip that cuts nothing does nothing.
    const cuts =
      clips(p) &&
      own.some(
        (c) =>
          c.x < -1 || c.y < -1 || c.x + c.w > p.w + 1 || c.y + c.h > p.h + 1
      );
    // A clip that matches its parent moves onto the parent; a clip at the Frame's edge is the Frame's own.
    if (cuts && !fills) continue;
    // Pins hold to the wrapper's edges, so they would move with it gone.
    if (!fills && own.some((c) => c.pins)) continue;
    out.add(p.id);
  }
  return out;
}

/** The Pieces with the named wrappers taken out and their children lifted in their place. */
function foldPieces(
  pieces: readonly SketchPiece[],
  ids: ReadonlySet<string>
): SketchPiece[] {
  if (!ids.size) return [...pieces];
  let list = pieces.map((p) => ({ ...p }));
  // Innermost first, so a chain of wrappers lifts one step at a time.
  const depth = (p: SketchPiece): number => {
    let d = 0;
    for (
      let up = p.parentId;
      up;
      up = list.find((x) => x.id === up)?.parentId ?? null
    )
      d++;
    return d;
  };
  const order = list
    .filter((p) => ids.has(p.id))
    .sort((a, b) => depth(b) - depth(a));
  for (const w of order) {
    const wrapper = list.find((p) => p.id === w.id);
    if (!wrapper) continue;
    const parent = wrapper.parentId
      ? list.find((p) => p.id === wrapper.parentId)
      : undefined;
    if (parent && (wrapper.style?.bg || wrapper.style?.textColor))
      parent.style = {
        ...parent.style,
        ...(wrapper.style.bg ? { bg: wrapper.style.bg } : {}),
        ...(wrapper.style.textColor
          ? { textColor: wrapper.style.textColor }
          : {}),
      };
    if (parent && clips(wrapper) && sameBox(wrapper, parent)) {
      parent.style = {
        ...parent.style,
        overflow: parent.style?.overflow ?? wrapper.style?.overflow,
        ...(parent.style?.radius || !wrapper.style?.radius
          ? {}
          : { radius: wrapper.style.radius }),
      };
    }
    const lifted = list
      .filter((p) => p.parentId === wrapper.id)
      .sort((a, b) => a.order - b.order)
      .map((c) => {
        const path = joinPath(wrapper.origin?.path, c.origin?.path);
        return {
          ...c,
          parentId: wrapper.parentId,
          x: Math.round((c.x + wrapper.x) * 100) / 100,
          y: Math.round((c.y + wrapper.y) * 100) / 100,
          ...(c.origin && path !== c.origin.path
            ? { origin: { ...c.origin, path } }
            : {}),
        };
      });
    const siblings = list
      .filter(
        (p) => p.parentId === wrapper.parentId && p.frameId === wrapper.frameId
      )
      .sort((a, b) => a.order - b.order);
    const at = siblings.findIndex((p) => p.id === wrapper.id);
    const next = [
      ...siblings.slice(0, at),
      ...lifted,
      ...siblings.slice(at + 1),
    ];
    const orderOf = new Map(next.map((p, i) => [p.id, i]));
    const liftedById = new Map(lifted.map((c) => [c.id, c]));
    list = list
      .filter((p) => p.id !== wrapper.id)
      .map((p) => {
        const moved = liftedById.get(p.id) ?? p;
        const o = orderOf.get(p.id);
        return o === undefined || o === moved.order
          ? moved
          : { ...moved, order: o };
      });
  }
  return list;
}

/** A freshly unpacked Frame's Pieces without the see-through wrappers the widget's markup needed. */
export function foldWrappers(
  pieces: readonly SketchPiece[],
  frame: { w: number; h: number }
): SketchPiece[] {
  return foldPieces(pieces, foldableIds(pieces, frame, new Set()));
}

/** The widget window on an unpacked Frame: the box at the bottom that fills it, which the Frame stands for. */
export function frameWindowPiece(
  frame: SketchFrame,
  pieces: readonly SketchPiece[]
): SketchPiece | undefined {
  if (frame.content.kind !== 'widget' || !frame.content.unpack) return;
  let best: SketchPiece | undefined;
  for (const p of pieces) {
    if (p.frameId !== frame.id || p.parentId !== null) continue;
    if (!best || p.order < best.order) best = p;
  }
  return best &&
    best.kind === 'box' &&
    best.origin &&
    near(best.x, 0) &&
    near(best.y, 0) &&
    near(best.x + best.w, frame.w) &&
    near(best.y + best.h, frame.h)
    ? best
    : undefined;
}

// Frames saved before the Frame became the window kept a page around it: 24px each side, 56px above, 24px below.
const OLD_PAGE = { x: 24, y: 56, w: 48, h: 80 };

const shiftRoots = (
  list: readonly SketchPiece[],
  dx: number,
  dy: number
): SketchPiece[] =>
  list.map((p) =>
    p.parentId === null ? { ...p, x: p.x + dx, y: p.y + dy } : p
  );

/** One unpacked Frame tidied: fitted to its window when an old page surrounds it, and its see-through wrappers folded. */
function tidyFrame(
  frame: SketchFrame,
  own: readonly SketchPiece[],
  fingerprint: (p: readonly SketchPiece[]) => string,
  keep: ReadonlySet<string>
): { frame: SketchFrame; pieces: SketchPiece[] } | null {
  if (frame.content.kind !== 'widget' || !frame.content.unpack) return null;
  const content = frame.content;
  const unpack = frame.content.unpack;
  let f = frame;
  let pieces = [...own];
  let base = unpack.base ? [...unpack.base] : undefined;
  const winW = content.windowW;
  const winH = content.windowH;
  const roots = pieces.filter((p) => p.parentId === null);
  const win = roots.reduce<SketchPiece | undefined>(
    (b, p) => (!b || p.order < b.order ? p : b),
    undefined
  );
  if (
    winW &&
    winH &&
    win?.origin &&
    near(win.x, OLD_PAGE.x, 1) &&
    near(win.y, OLD_PAGE.y, 1) &&
    near(win.w, winW, 2) &&
    near(win.h, winH, 2) &&
    frame.w === winW + OLD_PAGE.w &&
    frame.h === winH + OLD_PAGE.h &&
    roots.every((p) => p.x >= OLD_PAGE.x - 1 && p.y >= OLD_PAGE.y - 1)
  ) {
    pieces = shiftRoots(pieces, -OLD_PAGE.x, -OLD_PAGE.y);
    base = base && shiftRoots(base, -OLD_PAGE.x, -OLD_PAGE.y);
    f = {
      ...frame,
      x: frame.x + OLD_PAGE.x,
      y: frame.y + OLD_PAGE.y,
      w: winW,
      h: winH,
    };
  }
  // A wrapper goes only where it is still the same wrapper in what Unpack read, so Preview's edits keep their meaning.
  let ids = foldableIds(pieces, f, keep);
  if (base) {
    const inBase = foldableIds(base, f, keep);
    ids = new Set([...ids].filter((id) => inBase.has(id)));
  }
  if (f === frame && !ids.size) return null;
  const untouched = fingerprint(own) === unpack.fingerprint;
  pieces = foldPieces(pieces, ids);
  base = base && foldPieces(base, ids);
  return {
    frame: {
      ...f,
      content: {
        ...content,
        unpack: {
          ...unpack,
          fingerprint: untouched ? fingerprint(pieces) : unpack.fingerprint,
          ...(base ? { base } : {}),
        },
      },
    },
    pieces,
  };
}

/** Unpacked Frames saved before the tidy-up, brought to it; the same Sketch when none changed. */
export function tidyUnpackedFrames(
  s: Sketch,
  fingerprint: (p: readonly SketchPiece[]) => string
): Sketch {
  // Notes for Claude may point at a wrapper; those wrappers stay.
  const keep = new Set<string>();
  for (const i of s.instructions) {
    if (i.pieceId) keep.add(i.pieceId);
    if (i.kind === 'note')
      for (const ptr of i.pointers ?? [])
        if (ptr.pieceId) keep.add(ptr.pieceId);
  }
  let changed = false;
  const replaced = new Map<string, SketchPiece[]>();
  const frames = s.frames.map((f) => {
    if (f.content.kind !== 'widget' || !f.content.unpack) return f;
    const own = s.pieces.filter((p) => p.frameId === f.id);
    const next = tidyFrame(f, own, fingerprint, keep);
    if (!next) return f;
    changed = true;
    replaced.set(f.id, next.pieces);
    return next.frame;
  });
  if (!changed) return s;
  return {
    ...s,
    frames,
    pieces: [
      ...s.pieces.filter((p) => !replaced.has(p.frameId)),
      ...[...replaced.values()].flat(),
    ],
  };
}
