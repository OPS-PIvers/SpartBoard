// Pure edits on a Sketch (UI_PLAYGROUND.md PR 1); every canvas action goes through these so undo is a snapshot swap.
import type {
  PieceKind,
  PieceLink,
  PieceLinkOpen,
  PiecePins,
  PieceStyle,
  ShapeDirection,
  ShapeKind,
  ShellKind,
  Sketch,
  SketchFrame,
  SketchPoint,
  SketchInstruction,
  SketchPiece,
  SketchPointer,
  AssignmentView,
  FrameContent,
  SketchFixture,
  WidgetUnpack,
} from '@/types/sketch';
import type { WidgetType } from '@/types';
import { childPieces, MAX_NOTE_POINTERS, newSketchId } from '@/utils/sketch';
import { arrowBounds } from './calloutGeometry';
import {
  frameRects,
  piecesFingerprint,
  unpackBase,
} from '@/utils/sketchChanges';
import {
  LARGE_SIZE,
  MAXIMIZED_SIZE,
  getWidgetMinSize,
} from '@/config/widgetEnvelopes';
import { LIBRARY_WIDGET_SIZE, WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  PIECE_MANIFEST,
  isPieceName,
  type PiecePropSpec,
  type PieceName,
  type PiecePropValue,
} from '@/config/pieceManifest';
import {
  workingWidgetFrameSize,
  workingWidgetLayout,
} from './workingWidget/frameParams';
import { DRAWER_DEFAULT_WIDTH } from '@/components/settings/drawerConstants';
import { GAP_PX } from '@/config/playgroundTokens';
import { frameSpot, type FrameArea } from './framePlacement';

export { piecesFingerprint };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** D13 presets for a Shell Frame. */
export const SHELL_DEFAULT_SIZE: Record<ShellKind, { w: number; h: number }> = {
  blank: { w: 400, h: 300 },
  standard: { w: 400, h: 300 },
  library: { w: LIBRARY_WIDGET_SIZE.w, h: LIBRARY_WIDGET_SIZE.h },
  assignment: { w: LIBRARY_WIDGET_SIZE.w, h: LIBRARY_WIDGET_SIZE.h },
  fill: { w: 600, h: 400 },
};

export const SHELL_SMALL_SIZE: Record<ShellKind, { w: number; h: number }> = {
  blank: { w: 150, h: 100 },
  standard: { w: 150, h: 100 },
  library: { w: 600, h: 400 },
  assignment: { w: 600, h: 400 },
  fill: { w: 150, h: 100 },
};

export type SizePreset = 'default' | 'small' | 'large' | 'projector';

export const presetSize = (
  shell: ShellKind,
  preset: SizePreset
): { w: number; h: number } => {
  switch (preset) {
    case 'small':
      return SHELL_SMALL_SIZE[shell];
    case 'large':
      return { w: LARGE_SIZE.w, h: LARGE_SIZE.h };
    case 'projector':
      return { w: MAXIMIZED_SIZE.w, h: MAXIMIZED_SIZE.h };
    default:
      return SHELL_DEFAULT_SIZE[shell];
  }
};

export const frameShell = (f: SketchFrame): ShellKind =>
  f.content.kind === 'shell' ? f.content.shell : 'standard';

const MIN_FRAME = 80;
const MIN_PIECE = 4;
const round = (n: number) => Math.round(n);

const replaceFrame = (
  s: Sketch,
  id: string,
  fn: (f: SketchFrame) => SketchFrame
): Sketch => ({
  ...s,
  frames: s.frames.map((f) => (f.id === id ? fn(f) : f)),
});

/** Records a size designed at, once per distinct size. */
export const withDesignedSize = (f: SketchFrame): SketchFrame =>
  f.sizesDesignedAt.some((z) => z.w === f.w && z.h === f.h)
    ? f
    : { ...f, sizesDesignedAt: [...f.sizesDesignedAt, { w: f.w, h: f.h }] };

export function addFrame(
  s: Sketch,
  shell: ShellKind,
  assignmentView?: AssignmentView,
  area?: FrameArea | null
): { sketch: Sketch; frameId: string } {
  const size = SHELL_DEFAULT_SIZE[shell];
  const spot = frameSpot(s.frames, size, area);
  const id = newSketchId();
  const frame: SketchFrame = {
    id,
    name: `Frame ${s.frames.length + 1}`,
    x: spot.x,
    y: spot.y,
    w: size.w,
    h: size.h,
    content:
      shell === 'assignment'
        ? { kind: 'shell', shell, assignmentView: assignmentView ?? 'monitor' }
        : { kind: 'shell', shell },
    showChrome: shell !== 'blank',
    showSettings: false,
    sizesDesignedAt: [size],
  };
  return {
    sketch: {
      ...s,
      frames: [...s.frames, frame],
      chosenFrameId: s.chosenFrameId ?? id,
    },
    frameId: id,
  };
}

/** The widget window's size inside a working-widget Frame. */
export function widgetWindowSize(f: SketchFrame): { w: number; h: number } {
  if (
    f.content.kind === 'widget' &&
    f.content.windowW !== undefined &&
    f.content.windowH !== undefined
  )
    return { w: f.content.windowW, h: f.content.windowH };
  // Older Frames kept only the page size; work the window back out of it.
  const l = workingWidgetLayout({
    w: 0,
    h: 0,
    showChrome: f.showChrome,
    showSettings: false,
    showToolbar: f.content.kind === 'widget' && f.content.toolbar === true,
  });
  const old = oldChromePage(f) ? OLD_CHROME : { w: 0, h: 0 };
  const drawer = f.showSettings ? DRAWER_DEFAULT_WIDTH : 0;
  return {
    w: Math.max(80, f.w - l.pageW - old.w - drawer),
    h: Math.max(80, f.h - l.pageH - old.h),
  };
}

// Frames saved before the Frame became the window kept a dark page around it: 24px each side, 56px above, 24px below.
const OLD_CHROME = { x: 24, y: 56, w: 48, h: 80 };
const oldChromePage = (f: SketchFrame): boolean =>
  f.content.kind === 'widget' &&
  !f.content.unpack &&
  f.showChrome &&
  f.content.toolbar !== true;

/** A working widget's Frame sized to its page, so the Frame's edge is the window's edge. */
export function fitWidgetFrame(f: SketchFrame): SketchFrame {
  if (f.content.kind !== 'widget' || f.content.unpack) return f;
  const win = widgetWindowSize(f);
  const page = workingWidgetFrameSize({
    ...win,
    showChrome: f.showChrome,
    showSettings: f.showSettings,
    showToolbar: f.content.toolbar === true,
  });
  const sized = f.content.windowW === win.w && f.content.windowH === win.h;
  if (sized && f.w === page.w && f.h === page.h) return f;
  const drawer = f.showSettings ? DRAWER_DEFAULT_WIDTH : 0;
  // The window stays where it was on the canvas.
  const shift =
    oldChromePage(f) &&
    f.w === Math.max(page.w, win.w + OLD_CHROME.w + drawer) &&
    f.h === Math.max(page.h, win.h + OLD_CHROME.h);
  return {
    ...f,
    x: shift ? f.x + OLD_CHROME.x : f.x,
    y: shift ? f.y + OLD_CHROME.y : f.y,
    w: page.w,
    h: page.h,
    content: { ...f.content, windowW: win.w, windowH: win.h },
  };
}

/** Every working widget's Frame fitted to its window; the same Sketch when none changed. */
export function fitWidgetFrames(s: Sketch): Sketch {
  const frames = s.frames.map(fitWidgetFrame);
  return frames.every((f, i) => f === s.frames[i]) ? s : { ...s, frames };
}

/** The size a Frame's label and W/H fields show: a working widget's own window, else the Frame. */
export const frameShownSize = (f: SketchFrame): { w: number; h: number } =>
  f.content.kind === 'widget' && !f.content.unpack
    ? widgetWindowSize(f)
    : { w: f.w, h: f.h };

/** D24: a Frame holding a working widget on the Typical fixture. */
export function addWidgetFrame(
  s: Sketch,
  widgetType: WidgetType,
  area?: FrameArea | null
): { sketch: Sketch; frameId: string } {
  const r = addFrame(s, 'standard');
  const win = {
    w: WIDGET_DEFAULTS[widgetType]?.w ?? 400,
    h: WIDGET_DEFAULTS[widgetType]?.h ?? 400,
  };
  const page = workingWidgetFrameSize({
    ...win,
    showChrome: true,
    showSettings: false,
  });
  const spot = frameSpot(s.frames, page, area);
  const sketch = replaceFrame(r.sketch, r.frameId, (f) => ({
    ...f,
    ...spot,
    w: page.w,
    h: page.h,
    content: {
      kind: 'widget',
      widgetType,
      fixture: 'typical',
      windowW: win.w,
      windowH: win.h,
    },
    sizesDesignedAt: [win],
  }));
  return { sketch, frameId: r.frameId };
}

/** Changes a working widget's fixture, window or settings drawer, keeping the widget's own size. */
export function setWidgetOptions(
  s: Sketch,
  frameId: string,
  patch: {
    fixture?: SketchFixture;
    showChrome?: boolean;
    showSettings?: boolean;
    showToolbar?: boolean;
    /** Null goes back to the widget itself. */
    view?: string | null;
    /** The Frame's own preview and feature switches; empty clears them. */
    flags?: Record<string, boolean>;
  }
): Sketch {
  const before = s.frames.find((f) => f.id === frameId);
  const next = replaceFrame(s, frameId, (f) => {
    if (f.content.kind !== 'widget' || f.content.unpack) return f;
    const win = widgetWindowSize(f);
    const showChrome = patch.showChrome ?? f.showChrome;
    const showSettings = patch.showSettings ?? f.showSettings;
    const showToolbar = patch.showToolbar ?? f.content.toolbar === true;
    const page = workingWidgetFrameSize({
      ...win,
      showChrome,
      showSettings,
      showToolbar,
    });
    const {
      view: oldView,
      toolbar: _toolbar,
      flags: oldFlags,
      ...content
    } = f.content;
    const view = patch.view === undefined ? oldView : patch.view;
    const flags = patch.flags ?? oldFlags;
    return {
      ...f,
      showChrome,
      showSettings,
      w: page.w,
      h: page.h,
      content: {
        ...content,
        fixture: patch.fixture ?? f.content.fixture,
        windowW: win.w,
        windowH: win.h,
        ...(view ? { view } : {}),
        ...(showToolbar ? { toolbar: true } : {}),
        ...(flags && Object.keys(flags).length ? { flags } : {}),
      },
    };
  });
  const after = next.frames.find((f) => f.id === frameId);
  if (!before || !after || after.w === before.w) return next;
  // Frames to the right move with the Frame's edge, so the drawer never covers them.
  const edge = before.x + before.w;
  const dx = after.w - before.w;
  return {
    ...next,
    frames: next.frames.map((f) =>
      f.id !== frameId && f.x >= edge ? { ...f, x: f.x + dx } : f
    ),
  };
}

/** Resizes a working widget's window; the Frame grows or shrinks around it. */
export function setWidgetWindow(
  s: Sketch,
  frameId: string,
  win: { w: number; h: number }
): Sketch {
  return replaceFrame(s, frameId, (f) => {
    if (f.content.kind !== 'widget' || f.content.unpack) return f;
    const size = {
      w: Math.max(80, round(win.w)),
      h: Math.max(80, round(win.h)),
    };
    const page = workingWidgetFrameSize({
      ...size,
      showChrome: f.showChrome,
      showSettings: f.showSettings,
      showToolbar: f.content.toolbar === true,
    });
    const designed = f.sizesDesignedAt.some(
      (z) => z.w === size.w && z.h === size.h
    );
    return {
      ...f,
      w: page.w,
      h: page.h,
      content: { ...f.content, windowW: size.w, windowH: size.h },
      sizesDesignedAt: designed
        ? f.sizesDesignedAt
        : [...f.sizesDesignedAt, size],
    };
  });
}

/** D24: a working widget's window size for a preset. */
export function widgetPresetSize(
  type: WidgetType,
  preset: SizePreset
): { w: number; h: number } {
  if (preset === 'small') return getWidgetMinSize(type);
  if (preset === 'large') return LARGE_SIZE;
  if (preset === 'projector') return MAXIMIZED_SIZE;
  return {
    w: WIDGET_DEFAULTS[type]?.w ?? 400,
    h: WIDGET_DEFAULTS[type]?.h ?? 400,
  };
}

/** A duplicate's Unpack record: the fingerprint and baseline follow the new Piece ids. */
const copyUnpack = (
  unpack: WidgetUnpack,
  pieces: readonly SketchPiece[],
  copies: readonly SketchPiece[],
  idMap: ReadonlyMap<string, string>,
  frameId: string
): WidgetUnpack => {
  const fingerprint =
    piecesFingerprint(pieces) === unpack.fingerprint
      ? piecesFingerprint(copies)
      : unpack.fingerprint;
  if (!unpack.base) return { ...unpack, fingerprint };
  // A removed Piece's id has no copy, so it gets a fresh one that matches nothing.
  const fresh = new Map<string, string>();
  const idOf = (old: string): string => {
    const known = idMap.get(old) ?? fresh.get(old);
    if (known) return known;
    const id = newSketchId();
    fresh.set(old, id);
    return id;
  };
  return {
    ...unpack,
    fingerprint,
    base: unpack.base.map((p) => ({
      ...p,
      id: idOf(p.id),
      frameId,
      parentId: p.parentId ? idOf(p.parentId) : null,
    })),
  };
};

/** D12: a copy of a Frame and its Pieces beside it, to try a variant. */
export function duplicateFrame(
  s: Sketch,
  frameId: string
): { sketch: Sketch; frameId: string } {
  const src = s.frames.find((f) => f.id === frameId);
  if (!src) return { sketch: s, frameId };
  const id = newSketchId();
  const idMap = new Map<string, string>();
  const pieces = s.pieces.filter((p) => p.frameId === frameId);
  for (const p of pieces) idMap.set(p.id, newSketchId());
  const copies = pieces.map((p) => ({
    ...p,
    id: idMap.get(p.id) ?? newSketchId(),
    frameId: id,
    parentId: p.parentId ? (idMap.get(p.parentId) ?? null) : null,
  }));
  const content: FrameContent =
    src.content.kind === 'widget' && src.content.unpack
      ? {
          ...src.content,
          unpack: copyUnpack(src.content.unpack, pieces, copies, idMap, id),
        }
      : src.content;
  const frame: SketchFrame = {
    ...src,
    id,
    name: `${src.name} copy`,
    x: src.x + src.w + 80,
    content,
  };
  // Shift Frames to the right of the source so the copy never overlaps one.
  const shifted = s.frames.map((f) =>
    f.x > src.x && f.id !== src.id ? { ...f, x: f.x + src.w + 80 } : f
  );
  return {
    sketch: {
      ...s,
      frames: [...shifted, frame],
      pieces: [...s.pieces, ...copies],
    },
    frameId: id,
  };
}

const framePieces = (s: Sketch, frameId: string) =>
  s.pieces.filter((p) => p.frameId === frameId);

/** S3: true while a working widget's Pieces stand in for it on its Frame. */
export const isUnpackedWidget = (f: SketchFrame): boolean =>
  f.content.kind === 'widget' && f.content.unpack !== undefined;

/** A fresh Unpack record, keeping the Pieces as they came out when they fit. */
const unpackRecord = (own: readonly SketchPiece[]): WidgetUnpack => {
  const base = unpackBase(own);
  return {
    state: 'open',
    fingerprint: piecesFingerprint(own),
    ...(base ? { base } : {}),
  };
};

/** S3: puts a widget's Pieces on its own Frame, in the widget's place, ready to edit. */
export function unpackInPlace(
  s: Sketch,
  frameId: string,
  pieces: SketchPiece[],
  /** The live widget of an edited Frame was unpacked: its Pieces replace the edited ones. */
  replaceEdited = false
): Sketch {
  const frame = s.frames.find((f) => f.id === frameId);
  if (frame?.content.kind !== 'widget') return s;
  if (frame.content.unpack && !replaceEdited) return s;
  const own = pieces.map((p) => ({ ...p, frameId }));
  const gone = new Set(framePieces(s, frameId).map((p) => p.id));
  // Keep the window size, so packing brings the widget back at the same size after a resize.
  const win = widgetWindowSize(frame);
  return {
    ...replaceFrame(s, frameId, (f) =>
      f.content.kind === 'widget'
        ? {
            ...f,
            content: {
              ...f.content,
              windowW: win.w,
              windowH: win.h,
              unpack: unpackRecord(own),
            },
          }
        : f
    ),
    pieces: [...s.pieces.filter((p) => p.frameId !== frameId), ...own],
    instructions: s.instructions.map((i) => unlinkInstruction(i, gone)),
  };
}

/** S3: the working widget again, its Pieces gone and the Frame back at the widget's page size. */
export function restoreLiveWidget(s: Sketch, frameId: string): Sketch {
  const frame = s.frames.find((f) => f.id === frameId);
  if (frame?.content.kind !== 'widget') return s;
  const gone = new Set(framePieces(s, frameId).map((p) => p.id));
  const { unpack: _unpack, ...content } = frame.content;
  const page = workingWidgetFrameSize({
    ...widgetWindowSize(frame),
    showChrome: frame.showChrome,
    showSettings: frame.showSettings,
    showToolbar: frame.content.toolbar === true,
  });
  return {
    ...replaceFrame(s, frameId, (f) => ({
      ...f,
      w: page.w,
      h: page.h,
      content,
    })),
    pieces: s.pieces.filter((p) => !gone.has(p.id)),
    instructions: s.instructions.map((i) => unlinkInstruction(i, gone)),
  };
}

/** S3: Packed again. Untouched Pieces give the working widget back; edited ones lock into one picture. */
export function packFrame(
  s: Sketch,
  frameId: string
): { sketch: Sketch; edited: boolean } {
  const frame = s.frames.find((f) => f.id === frameId);
  if (frame?.content.kind !== 'widget' || !frame.content.unpack) {
    return { sketch: s, edited: false };
  }
  const { unpack } = frame.content;
  const edited =
    piecesFingerprint(framePieces(s, frameId)) !== unpack.fingerprint;
  if (!edited) return { sketch: restoreLiveWidget(s, frameId), edited };
  return {
    sketch: replaceFrame(s, frameId, (f) =>
      f.content.kind === 'widget' && f.content.unpack
        ? {
            ...f,
            content: { ...f.content, unpack: { ...unpack, state: 'locked' } },
          }
        : f
    ),
    edited,
  };
}

/** S3: unlocks an edited widget's Pieces again. */
export const reopenUnpacked = (s: Sketch, frameId: string): Sketch =>
  replaceFrame(s, frameId, (f) =>
    f.content.kind === 'widget' && f.content.unpack
      ? {
          ...f,
          content: {
            ...f.content,
            unpack: { ...f.content.unpack, state: 'open' },
          },
        }
      : f
  );

export function removeFrame(s: Sketch, frameId: string): Sketch {
  const frames = s.frames.filter((f) => f.id !== frameId);
  return {
    ...s,
    frames,
    pieces: s.pieces
      .filter((p) => p.frameId !== frameId)
      .map((p) => (p.link?.frameId === frameId ? withLink(p, undefined) : p)),
    instructions: s.instructions.map((i) =>
      unlinkInstruction(i, new Set(), frameId)
    ),
    chosenFrameId:
      s.chosenFrameId === frameId ? frames[0]?.id : s.chosenFrameId,
  };
}

type Links = { frameId?: string; pieceId?: string };

/** The links that survive a gone Frame or gone Pieces. */
function keptLinks(
  x: Links,
  gonePieces: ReadonlySet<string>,
  goneFrame?: string
): Links {
  if (goneFrame !== undefined && x.frameId === goneFrame) return {};
  return {
    ...(x.frameId ? { frameId: x.frameId } : {}),
    ...(x.pieceId && !gonePieces.has(x.pieceId) ? { pieceId: x.pieceId } : {}),
  };
}

/** Drops links to gone Pieces (and to a gone Frame) from an Instruction and its callout arrows. */
function unlinkInstruction(
  i: SketchInstruction,
  gonePieces: ReadonlySet<string>,
  goneFrame?: string
): SketchInstruction {
  const links = keptLinks(i, gonePieces, goneFrame);
  if (i.kind === 'arrow') {
    const { frameId: _f, pieceId: _p, ...rest } = i;
    return { ...rest, ...links };
  }
  const { frameId: _f, pieceId: _p, pointers, ...rest } = i;
  return {
    ...rest,
    ...links,
    ...(pointers
      ? {
          pointers: pointers.map((p) => ({
            x: p.x,
            y: p.y,
            ...keptLinks(p, gonePieces, goneFrame),
          })),
        }
      : {}),
  };
}

export const moveFrame = (s: Sketch, frameId: string, x: number, y: number) =>
  replaceFrame(s, frameId, (f) => ({ ...f, x: round(x), y: round(y) }));

/** Moves several Frames by the same amount from where they started. */
export function moveFrames(
  s: Sketch,
  from: readonly { id: string; x: number; y: number }[],
  dx: number,
  dy: number
): Sketch {
  return from.reduce((acc, f) => moveFrame(acc, f.id, f.x + dx, f.y + dy), s);
}

export const removeFrames = (s: Sketch, ids: readonly string[]) =>
  ids.reduce(removeFrame, s);

export const updateFrame = (
  s: Sketch,
  frameId: string,
  patch: Partial<Pick<SketchFrame, 'name' | 'content' | 'showChrome'>>
) => replaceFrame(s, frameId, (f) => ({ ...f, ...patch }));

/** Sets or clears a Frame's colour (a `bg-*` token). */
export const setFrameFill = (
  s: Sketch,
  frameId: string,
  fill: string | undefined
) =>
  replaceFrame(s, frameId, (f) => {
    const next = { ...f, fill };
    if (!fill) delete next.fill;
    return next;
  });

/** New rect for a Piece when its parent box goes from `from` to `to` (D21): pinned edges hold, unpinned scale. */
export function refitRect(
  r: Rect,
  pins: PiecePins | undefined,
  from: { w: number; h: number },
  to: { w: number; h: number }
): Rect {
  const axis = (
    pos: number,
    len: number,
    a: boolean,
    b: boolean,
    oldSize: number,
    newSize: number
  ): [number, number] => {
    const d = newSize - oldSize;
    if (a && b) return [pos, Math.max(MIN_PIECE, len + d)];
    if (b) return [pos + d, len];
    if (a) return [pos, len];
    const k = oldSize > 0 ? newSize / oldSize : 1;
    return [pos * k, Math.max(MIN_PIECE, len * k)];
  };
  const [x, w] = axis(r.x, r.w, !!pins?.left, !!pins?.right, from.w, to.w);
  const [y, h] = axis(r.y, r.h, !!pins?.top, !!pins?.bottom, from.h, to.h);
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}

/** Resizes a Frame and refits its Pieces, nested boxes included. */
export function resizeFrame(
  s: Sketch,
  frameId: string,
  next: Rect,
  record = false
): Sketch {
  const frame = s.frames.find((f) => f.id === frameId);
  if (!frame) return s;
  if (frame.content.kind === 'widget' && !frame.content.unpack) {
    // Dragging a working widget's Frame resizes its window by the same amount.
    const win = widgetWindowSize(frame);
    const sized = setWidgetWindow(s, frameId, {
      w: win.w + next.w - frame.w,
      h: win.h + next.h - frame.h,
    });
    const after = sized.frames.find((f) => f.id === frameId) ?? frame;
    const x = next.x === frame.x ? frame.x : frame.x + frame.w - after.w;
    const y = next.y === frame.y ? frame.y : frame.y + frame.h - after.h;
    const moved = replaceFrame(sized, frameId, (f) => ({ ...f, x, y }));
    return record
      ? moved
      : replaceFrame(moved, frameId, () => ({
          ...after,
          x,
          y,
          sizesDesignedAt: frame.sizesDesignedAt,
        }));
  }
  const w = Math.max(MIN_FRAME, round(next.w));
  const h = Math.max(MIN_FRAME, round(next.h));
  const updates = new Map<string, SketchPiece>();
  const refit = (
    parentId: string | null,
    from: { w: number; h: number },
    to: { w: number; h: number }
  ) => {
    for (const p of childPieces(s.pieces, frameId, parentId)) {
      const r = refitRect(p, p.pins, from, to);
      updates.set(p.id, { ...p, ...r });
      refit(p.id, { w: p.w, h: p.h }, { w: r.w, h: r.h });
    }
  };
  refit(null, { w: frame.w, h: frame.h }, { w, h });
  const resized = { ...frame, x: round(next.x), y: round(next.y), w, h };
  return {
    ...replaceFrame(s, frameId, () =>
      record && !isUnpackedWidget(resized) ? withDesignedSize(resized) : resized
    ),
    pieces: s.pieces.map((p) => updates.get(p.id) ?? p),
  };
}

export const recordFrameSize = (s: Sketch, frameId: string) =>
  replaceFrame(s, frameId, (f) => {
    if (f.content.kind !== 'widget') return withDesignedSize(f);
    // Widget Frames list window sizes, which an unpacked Frame's page size isn't.
    if (f.content.unpack) return f;
    const win = widgetWindowSize(f);
    return f.sizesDesignedAt.some((z) => z.w === win.w && z.h === win.h)
      ? f
      : { ...f, sizesDesignedAt: [...f.sizesDesignedAt, win] };
  });

export const DEFAULT_PIECE_SIZE: Record<
  Exclude<PieceKind, 'component'>,
  { w: number; h: number }
> = {
  box: { w: 160, h: 96 },
  line: { w: 120, h: 2 },
  divider: { w: 200, h: 1 },
  text: { w: 140, h: 24 },
  icon: { w: 24, h: 24 },
  shape: { w: 120, h: 80 },
};

/** Optional look and size a gallery tile adds on top of a Piece's defaults. */
interface NewPieceExtras {
  style?: PieceStyle;
  size?: { w: number; h: number };
  name?: string;
}

export type NewPiece = NewPieceExtras &
  (
    | { kind: 'box' | 'line' | 'divider' }
    | { kind: 'text'; text: string }
    | { kind: 'icon'; icon: string }
    | { kind: 'shape'; shape: ShapeKind; direction?: ShapeDirection }
    | {
        kind: 'component';
        component: PieceName;
        props?: Record<string, PiecePropValue>;
      }
  );

const nextOrder = (s: Sketch, frameId: string, parentId: string | null) =>
  childPieces(s.pieces, frameId, parentId).reduce(
    (m, p) => Math.max(m, p.order + 1),
    0
  );

/** A new Piece from a spec, before it is placed in a Sketch. */
export function buildPiece(
  spec: NewPiece,
  base: Pick<SketchPiece, 'id' | 'frameId' | 'parentId' | 'order' | 'x' | 'y'>
): SketchPiece {
  const size =
    spec.size ??
    (spec.kind === 'component'
      ? PIECE_MANIFEST[spec.component].size
      : DEFAULT_PIECE_SIZE[spec.kind]);
  const at = { ...base, w: size.w, h: size.h };
  const look = (fallback: PieceStyle): PieceStyle | undefined => {
    const style = { ...fallback, ...spec.style };
    return Object.keys(style).length ? style : undefined;
  };
  let piece: SketchPiece;
  switch (spec.kind) {
    case 'box':
      piece = {
        ...at,
        kind: 'box',
        style: look({
          bg: 'bg-white',
          border: 'border-slate-200',
          radius: 'rounded-lg',
        }),
      };
      break;
    case 'line':
      piece = { ...at, kind: 'line', style: look({ bg: 'bg-slate-400' }) };
      break;
    case 'divider':
      piece = { ...at, kind: 'divider', style: look({ bg: 'bg-slate-200' }) };
      break;
    case 'text':
      piece = {
        ...at,
        w: spec.size?.w ?? Math.max(24, spec.text.length * 8 + 8),
        kind: 'text',
        text: spec.text,
        copy: { source: 'new' },
        style: look({ textSize: 'text-sm', textColor: 'text-slate-900' }),
      };
      break;
    case 'icon':
      piece = {
        ...at,
        kind: 'icon',
        icon: spec.icon,
        style: look({ textColor: 'text-slate-700' }),
      };
      break;
    case 'shape': {
      const stroke = spec.shape === 'line' || spec.shape === 'arrow';
      piece = {
        ...at,
        kind: 'shape',
        shape: spec.shape,
        ...(spec.direction ? { direction: spec.direction } : {}),
        style: look(
          stroke
            ? { border: 'border-slate-700' }
            : { bg: 'bg-white', border: 'border-slate-400' }
        ),
      };
      break;
    }
    case 'component':
      piece = {
        ...at,
        kind: 'component',
        component: spec.component,
        props: { ...PIECE_MANIFEST[spec.component].defaults, ...spec.props },
        ...(spec.style ? { style: spec.style } : {}),
      };
      break;
  }
  return spec.name ? { ...piece, name: spec.name } : piece;
}

export function addPiece(
  s: Sketch,
  frameId: string,
  parentId: string | null,
  spec: NewPiece,
  at: { x: number; y: number }
): { sketch: Sketch; pieceId: string } {
  const id = newSketchId();
  const piece = buildPiece(spec, {
    id,
    frameId,
    parentId,
    order: nextOrder(s, frameId, parentId),
    x: round(at.x),
    y: round(at.y),
  });
  return {
    sketch: growToFit({ ...s, pieces: [...s.pieces, piece] }, parentId),
    pieceId: id,
  };
}

export const updatePiece = (
  s: Sketch,
  id: string,
  fn: (p: SketchPiece) => SketchPiece
): Sketch => ({ ...s, pieces: s.pieces.map((p) => (p.id === id ? fn(p) : p)) });

/** A Piece and every Piece nested in it. */
export function subtreeIds(s: Sketch, id: string): Set<string> {
  return subtreeIn(s.pieces, id);
}

/** A layer and everything inside it, now or as Unpack left it, with its top-left in the Frame. */
export function pieceAndBase(
  s: Sketch,
  id: string
): {
  ids: Set<string>;
  origin: { x: number; y: number };
  baseOrigin: { x: number; y: number };
} {
  const ids = subtreeIn(s.pieces, id);
  const piece = s.pieces.find((p) => p.id === id);
  const frame = s.frames.find((f) => f.id === piece?.frameId);
  const base =
    frame?.content.kind === 'widget' ? frame.content.unpack?.base : undefined;
  const now = new Set(s.pieces.map((p) => p.id));
  // Removed layers that sat inside this one; a child moved elsewhere is not part of it.
  if (base) for (const b of subtreeIn(base, id)) if (!now.has(b)) ids.add(b);
  const at = frameRects(
    s.pieces.filter((p) => p.frameId === piece?.frameId)
  ).get(id);
  const was = base ? frameRects(base).get(id) : undefined;
  const origin = { x: at?.x ?? 0, y: at?.y ?? 0 };
  return { ids, origin, baseOrigin: was ? { x: was.x, y: was.y } : origin };
}

function subtreeIn(pieces: readonly SketchPiece[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of pieces) {
      if (p.parentId && out.has(p.parentId) && !out.has(p.id)) {
        out.add(p.id);
        grew = true;
      }
    }
  }
  return out;
}

export function removePieces(s: Sketch, ids: readonly string[]): Sketch {
  const gone = new Set<string>();
  for (const id of ids) for (const x of subtreeIds(s, id)) gone.add(x);
  return {
    ...s,
    pieces: s.pieces.filter((p) => !gone.has(p.id)),
    instructions: s.instructions.map((i) => unlinkInstruction(i, gone)),
  };
}

/** The selected ids whose ancestors are not also selected, so a subtree moves or copies once. */
export function topmostIds(s: Sketch, ids: readonly string[]): string[] {
  const set = new Set(ids);
  const parentOf = new Map(s.pieces.map((p) => [p.id, p.parentId]));
  return ids.filter((id) => {
    if (!parentOf.has(id)) return false;
    const seen = new Set<string>();
    for (
      let at = parentOf.get(id);
      at && !seen.has(at);
      at = parentOf.get(at)
    ) {
      if (set.has(at)) return false;
      seen.add(at);
    }
    return true;
  });
}

export function duplicatePieces(
  s: Sketch,
  ids: readonly string[]
): { sketch: Sketch; ids: string[] } {
  const roots = topmostIds(s, ids);
  const idMap = new Map<string, string>();
  const copies: SketchPiece[] = [];
  const newRoots: string[] = [];
  for (const rootId of roots) {
    const tree = subtreeIds(s, rootId);
    for (const id of tree) if (!idMap.has(id)) idMap.set(id, newSketchId());
    for (const p of s.pieces) {
      if (!tree.has(p.id)) continue;
      const isRoot = p.id === rootId;
      copies.push({
        ...p,
        id: idMap.get(p.id) as string,
        parentId: isRoot ? p.parentId : (idMap.get(p.parentId ?? '') ?? null),
        x: isRoot ? p.x + 16 : p.x,
        y: isRoot ? p.y + 16 : p.y,
        order: isRoot
          ? nextOrder(s, p.frameId, p.parentId) + newRoots.length
          : p.order,
      });
    }
    newRoots.push(idMap.get(rootId) as string);
  }
  return { sketch: { ...s, pieces: [...s.pieces, ...copies] }, ids: newRoots };
}

/** Layers held by Ctrl+C: the topmost picks and everything inside them, kept even if the originals are deleted. */
export interface PieceClipboard {
  roots: string[];
  pieces: SketchPiece[];
}

export function copyPieces(s: Sketch, ids: readonly string[]): PieceClipboard {
  const roots = topmostIds(s, ids);
  const keep = new Set<string>();
  for (const r of roots) for (const id of subtreeIds(s, r)) keep.add(id);
  return { roots, pieces: s.pieces.filter((p) => keep.has(p.id)) };
}

/** Ctrl+V: new copies of the clipboard layers, moved down and right by `shift`, in their old parent when it still exists. */
export function pastePieces(
  s: Sketch,
  clip: PieceClipboard,
  shift: number,
  /** From the right-click menu: paste at this spot in this Frame. */
  into?: { frameId: string; at: { x: number; y: number } }
): { sketch: Sketch; frameId: string | null; ids: string[] } {
  if (into && s.frames.some((f) => f.id === into.frameId)) {
    const roots = clip.pieces.filter((p) => clip.roots.includes(p.id));
    const minX = Math.min(...roots.map((p) => p.x));
    const minY = Math.min(...roots.map((p) => p.y));
    const placed: PieceClipboard = {
      roots: clip.roots,
      pieces: clip.pieces.map((p) =>
        clip.roots.includes(p.id)
          ? {
              ...p,
              frameId: into.frameId,
              parentId: null,
              x: round(into.at.x + p.x - minX),
              y: round(into.at.y + p.y - minY),
            }
          : p
      ),
    };
    return pastePieces(s, placed, 0);
  }
  const fallbackFrame = s.chosenFrameId ?? s.frames[0]?.id ?? null;
  const idMap = new Map<string, string>();
  for (const p of clip.pieces) idMap.set(p.id, newSketchId());
  const copies: SketchPiece[] = [];
  const newRoots: string[] = [];
  let pastedFrame: string | null = null;
  for (const rootId of clip.roots) {
    const root = clip.pieces.find((p) => p.id === rootId);
    if (!root) continue;
    const frameId = s.frames.some((f) => f.id === root.frameId)
      ? root.frameId
      : fallbackFrame;
    if (!frameId) continue;
    pastedFrame ??= frameId;
    const parentId =
      root.parentId &&
      s.pieces.some((p) => p.id === root.parentId && p.frameId === frameId)
        ? root.parentId
        : null;
    const tree = subtreeIn(clip.pieces, rootId);
    for (const p of clip.pieces) {
      if (!tree.has(p.id)) continue;
      const isRoot = p.id === rootId;
      copies.push({
        ...p,
        id: idMap.get(p.id) as string,
        frameId,
        parentId: isRoot ? parentId : (idMap.get(p.parentId ?? '') ?? null),
        x: isRoot ? p.x + shift : p.x,
        y: isRoot ? p.y + shift : p.y,
        order: isRoot
          ? nextOrder(s, frameId, parentId) + newRoots.length
          : p.order,
      });
    }
    newRoots.push(idMap.get(rootId) as string);
  }
  return {
    sketch: { ...s, pieces: [...s.pieces, ...copies] },
    frameId: pastedFrame,
    ids: newRoots,
  };
}

/** Layers dropped over another Frame move into it, top level, where they were let go. */
export function movePiecesToFrame(
  s: Sketch,
  rootIds: readonly string[],
  toFrameId: string,
  absAt: ReadonlyMap<string, { x: number; y: number }>
): Sketch {
  const to = s.frames.find((f) => f.id === toFrameId);
  if (!to) return s;
  const moved = new Set<string>();
  const place = new Map<string, { x: number; y: number; order: number }>();
  let order = nextOrder(s, toFrameId, null);
  for (const id of rootIds) {
    const p = s.pieces.find((x) => x.id === id);
    const from = s.frames.find((f) => f.id === p?.frameId);
    const at = absAt.get(id);
    if (!p || !from || !at || from.id === toFrameId) continue;
    for (const sub of subtreeIds(s, id)) moved.add(sub);
    place.set(id, {
      x: round(at.x + from.x - to.x),
      y: round(at.y + from.y - to.y),
      order: order++,
    });
  }
  if (!moved.size) return s;
  return {
    ...s,
    pieces: s.pieces.map((p) => {
      if (!moved.has(p.id)) return p;
      const root = place.get(p.id);
      return root
        ? { ...p, frameId: toFrameId, parentId: null, ...root }
        : { ...p, frameId: toFrameId };
    }),
  };
}

/** Ctrl+V into a selected Frame the layers didn't come from: their old spot there, kept inside it. */
export function keyboardPasteInto(
  s: Sketch,
  clip: PieceClipboard,
  frameId: string | null,
  shift: number
): { frameId: string; at: { x: number; y: number } } | undefined {
  const frame = frameId ? s.frames.find((f) => f.id === frameId) : undefined;
  const roots = clip.pieces.filter((p) => clip.roots.includes(p.id));
  if (!frame || !roots.length) return undefined;
  if (roots.every((p) => p.frameId === frame.id)) return undefined;
  const minX = Math.min(...roots.map((p) => p.x));
  const minY = Math.min(...roots.map((p) => p.y));
  const w = Math.max(...roots.map((p) => p.x + p.w)) - minX;
  const h = Math.max(...roots.map((p) => p.y + p.h)) - minY;
  return {
    frameId: frame.id,
    at: {
      x: Math.max(0, Math.min(minX + shift, frame.w - w)),
      y: Math.max(0, Math.min(minY + shift, frame.h - h)),
    },
  };
}

/** Rect of a Piece in its Frame's coordinates, following parents (flow children use laid-out positions). */
export function absoluteRect(s: Sketch, id: string): Rect | null {
  const p = s.pieces.find((x) => x.id === id);
  if (!p) return null;
  const local = layoutRect(s, p);
  if (!p.parentId) return local;
  const parent = absoluteRect(s, p.parentId);
  if (!parent) return local;
  const owner = s.pieces.find((x) => x.id === p.parentId);
  const b = borderPx(owner?.style?.border);
  return {
    ...local,
    x: parent.x + b.left + local.x,
    y: parent.y + b.top + local.y,
  };
}

/** Left and top border widths of a Piece's border classes; children sit inside them. */
export function borderPx(cls: string | undefined): {
  left: number;
  top: number;
} {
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
  // A colour alone turns on a 1px border all round.
  return widthOnly ? { left: 1, top: 1 } : { left, top };
}

/** Where a Piece sits inside its parent: its own x/y, or its slot in a row or column. */
export function layoutRect(s: Sketch, p: SketchPiece): Rect {
  const parent = p.parentId
    ? s.pieces.find((x) => x.id === p.parentId)
    : undefined;
  if (!parent?.layout) return { x: p.x, y: p.y, w: p.w, h: p.h };
  const pad = paddingPx(parent.style?.padding);
  const gap = GAP_PX[parent.layout.gap] ?? 8;
  const siblings = childPieces(s.pieces, p.frameId, parent.id);
  const row = parent.layout.direction === 'row';
  let offset = pad;
  for (const c of siblings) {
    if (c.id === p.id) break;
    offset += (row ? c.w : c.h) + gap;
  }
  const crossSpace = (row ? parent.h : parent.w) - pad * 2;
  const crossLen = row ? p.h : p.w;
  const align = parent.layout.align ?? 'start';
  const cross =
    align === 'stretch'
      ? pad
      : align === 'center'
        ? pad + (crossSpace - crossLen) / 2
        : align === 'end'
          ? pad + crossSpace - crossLen
          : pad;
  const stretchLen = align === 'stretch' ? crossSpace : crossLen;
  return row
    ? { x: offset, y: cross, w: p.w, h: stretchLen }
    : { x: cross, y: offset, w: stretchLen, h: p.h };
}

export const paddingPx = (cls: string | undefined): number => {
  const m = cls?.match(/^p-(\d+)$/);
  if (m) return Number(m[1]) * 4;
  // A measured padding can name each side; the smallest keeps layout from overlapping.
  const measured = cls?.match(/^p-\[([\d.px_]+)\]$/);
  if (!measured) return 0;
  const sides = measured[1].split('_').map((v) => Number.parseFloat(v));
  return sides.every(Number.isFinite) ? Math.min(...sides) : 0;
};

/** Grows a row or column box (never shrinks it) so its children fit, then its own layout parent. */
export function growToFit(s: Sketch, boxId: string | null): Sketch {
  if (!boxId) return s;
  const box = s.pieces.find((p) => p.id === boxId);
  if (!box?.layout) return s;
  const kids = childPieces(s.pieces, box.frameId, box.id);
  const pad = paddingPx(box.style?.padding) * 2;
  const gap = (GAP_PX[box.layout.gap] ?? 8) * Math.max(0, kids.length - 1);
  const row = box.layout.direction === 'row';
  const along = kids.reduce((m, c) => m + (row ? c.w : c.h), 0) + gap + pad;
  const across = kids.reduce((m, c) => Math.max(m, row ? c.h : c.w), 0) + pad;
  const w = Math.max(box.w, round(row ? along : across));
  const h = Math.max(box.h, round(row ? across : along));
  if (w === box.w && h === box.h) return s;
  return growToFit(
    updatePiece(s, box.id, (b) => ({ ...b, w, h })),
    box.parentId
  );
}

/** Moves Pieces into a new parent (or the Frame top level), keeping where they sit on screen. */
export function reparentPiece(
  s: Sketch,
  id: string,
  parentId: string | null,
  absAt: { x: number; y: number },
  index?: number
): Sketch {
  const p = s.pieces.find((x) => x.id === id);
  if (!p) return s;
  if (parentId && subtreeIds(s, id).has(parentId)) return s;
  const parentAbs = parentId ? absoluteRect(s, parentId) : null;
  const x = round(absAt.x - (parentAbs?.x ?? 0));
  const y = round(absAt.y - (parentAbs?.y ?? 0));
  const siblings = childPieces(s.pieces, p.frameId, parentId).filter(
    (c) => c.id !== id
  );
  const slot =
    index === undefined
      ? siblings.length
      : Math.max(0, Math.min(index, siblings.length));
  const ordered = [
    ...siblings.slice(0, slot),
    { ...p, parentId, x, y },
    ...siblings.slice(slot),
  ];
  const orderOf = new Map(ordered.map((c, i) => [c.id, i]));
  return growToFit(
    {
      ...s,
      pieces: s.pieces.map((c) => {
        if (c.id === id)
          return { ...c, parentId, x, y, order: orderOf.get(c.id) ?? 0 };
        return orderOf.has(c.id)
          ? { ...c, order: orderOf.get(c.id) ?? c.order }
          : c;
      }),
    },
    parentId
  );
}

/** Bring forward (+1) or send back (-1) among siblings. */
export function reorderPiece(s: Sketch, id: string, dir: 1 | -1): Sketch {
  const p = s.pieces.find((x) => x.id === id);
  if (!p) return s;
  const sib = childPieces(s.pieces, p.frameId, p.parentId);
  const i = sib.findIndex((c) => c.id === id);
  const j = i + dir;
  if (j < 0 || j >= sib.length) return s;
  const swapped = [...sib];
  [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
  const orderOf = new Map(swapped.map((c, k) => [c.id, k]));
  return {
    ...s,
    pieces: s.pieces.map((c) =>
      orderOf.has(c.id) ? { ...c, order: orderOf.get(c.id) ?? c.order } : c
    ),
  };
}

export type AlignEdge =
  'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

/** Frame-space rects for Pieces, with the offset from each one's own x/y. */
const framePlaced = (s: Sketch, pieces: SketchPiece[]) =>
  pieces.map((p) => {
    const r = absoluteRect(s, p.id) ?? { x: p.x, y: p.y, w: p.w, h: p.h };
    return { p, r, ox: r.x - p.x, oy: r.y - p.y };
  });

function alignAcross(
  s: Sketch,
  pieces: SketchPiece[],
  edge: AlignEdge
): Sketch {
  const placed = framePlaced(s, pieces);
  const x = Math.min(...placed.map((a) => a.r.x));
  const y = Math.min(...placed.map((a) => a.r.y));
  const w = Math.max(...placed.map((a) => a.r.x + a.r.w)) - x;
  const h = Math.max(...placed.map((a) => a.r.y + a.r.h)) - y;
  let next = s;
  for (const { p, r, ox, oy } of placed) {
    const pos = { x: r.x, y: r.y };
    if (edge === 'left') pos.x = x;
    if (edge === 'right') pos.x = x + w - r.w;
    if (edge === 'hcenter') pos.x = x + (w - r.w) / 2;
    if (edge === 'top') pos.y = y;
    if (edge === 'bottom') pos.y = y + h - r.h;
    if (edge === 'vcenter') pos.y = y + (h - r.h) / 2;
    next = updatePiece(next, p.id, (q) => ({
      ...q,
      x: round(pos.x - ox),
      y: round(pos.y - oy),
    }));
  }
  return next;
}

/** D22 align: several Pieces to their joint bounds, or one Piece to its parent. */
export function alignPieces(
  s: Sketch,
  ids: readonly string[],
  edge: AlignEdge
): Sketch {
  const pieces = topmostIds(s, ids)
    .map((id) => s.pieces.find((p) => p.id === id))
    .filter((p): p is SketchPiece => !!p);
  if (pieces.length === 0) return s;
  if (pieces.length > 1) return alignAcross(s, pieces, edge);
  const only = pieces[0];
  const parent = only.parentId
    ? s.pieces.find((x) => x.id === only.parentId)
    : null;
  const frame = s.frames.find((f) => f.id === only.frameId);
  const bounds: Rect = parent
    ? { x: 0, y: 0, w: parent.w, h: parent.h }
    : { x: 0, y: 0, w: frame?.w ?? 0, h: frame?.h ?? 0 };
  let next = s;
  for (const p of pieces) {
    const pos = { x: p.x, y: p.y };
    if (edge === 'left') pos.x = bounds.x;
    if (edge === 'right') pos.x = bounds.x + bounds.w - p.w;
    if (edge === 'hcenter') pos.x = bounds.x + (bounds.w - p.w) / 2;
    if (edge === 'top') pos.y = bounds.y;
    if (edge === 'bottom') pos.y = bounds.y + bounds.h - p.h;
    if (edge === 'vcenter') pos.y = bounds.y + (bounds.h - p.h) / 2;
    next = updatePiece(next, p.id, (q) => ({
      ...q,
      x: round(pos.x),
      y: round(pos.y),
    }));
  }
  return next;
}

/** D22 distribute: equal gaps between three or more Pieces along an axis. */
export function distributePieces(
  s: Sketch,
  ids: readonly string[],
  axis: 'x' | 'y'
): Sketch {
  const pieces = topmostIds(s, ids)
    .map((id) => s.pieces.find((p) => p.id === id))
    .filter((p): p is SketchPiece => !!p);
  if (pieces.length < 3) return s;
  const placed = framePlaced(s, pieces).sort((a, b) =>
    axis === 'x' ? a.r.x - b.r.x : a.r.y - b.r.y
  );
  const len = (r: Rect) => (axis === 'x' ? r.w : r.h);
  const pos = (r: Rect) => (axis === 'x' ? r.x : r.y);
  const first = pos(placed[0].r);
  const last = placed[placed.length - 1].r;
  const span = pos(last) + len(last) - first;
  const total = placed.reduce((m, a) => m + len(a.r), 0);
  const gap = (span - total) / (placed.length - 1);
  let at = first;
  let next = s;
  for (const { p, r, ox, oy } of placed) {
    const v = at;
    next = updatePiece(next, p.id, (q) =>
      axis === 'x' ? { ...q, x: round(v - ox) } : { ...q, y: round(v - oy) }
    );
    at += len(r) + gap;
  }
  return next;
}

export const nudgePieces = (
  s: Sketch,
  ids: readonly string[],
  dx: number,
  dy: number
): Sketch => {
  const set = new Set(topmostIds(s, ids));
  return {
    ...s,
    pieces: s.pieces.map((p) =>
      set.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p
    ),
  };
};

export function addInstruction(
  s: Sketch,
  kind: 'note' | 'arrow',
  at: { x: number; y: number },
  link: { frameId?: string; pieceId?: string },
  target?: { x: number; y: number }
): { sketch: Sketch; id: string } {
  const id = newSketchId();
  const x = round(at.x);
  const y = round(at.y);
  const ins: SketchInstruction =
    kind === 'note'
      ? {
          id,
          kind: 'note',
          x,
          y,
          w: 260,
          h: 110,
          text: '',
          ...link,
          pointers: [
            target
              ? { x: round(target.x), y: round(target.y), ...link }
              : { x: x - 60, y: y + 200 },
          ],
        }
      : {
          id,
          kind: 'arrow',
          x,
          y,
          toX: round(target?.x ?? x + 280),
          toY: round(target?.y ?? y),
          ...link,
        };
  return { sketch: { ...s, instructions: [...s.instructions, ins] }, id };
}

const mapNote = (
  s: Sketch,
  id: string,
  fn: (pointers: SketchPointer[]) => SketchPointer[]
): Sketch =>
  updateInstruction(s, id, (i) =>
    i.kind === 'note' ? { ...i, pointers: fn(i.pointers ?? []) } : i
  );

/** Adds a callout arrow to a note; returns its index. */
export function addPointer(
  s: Sketch,
  id: string,
  tip: { x: number; y: number }
): { sketch: Sketch; index: number } {
  const note = s.instructions.find((i) => i.id === id);
  const index = note?.kind === 'note' ? (note.pointers?.length ?? 0) : -1;
  if (index < 0 || index >= MAX_NOTE_POINTERS) return { sketch: s, index: -1 };
  return {
    sketch: mapNote(s, id, (ps) => [
      ...ps,
      { x: round(tip.x), y: round(tip.y) },
    ]),
    index,
  };
}

/** Moves a callout arrow's tip and sets what it lands on. */
export const setPointer = (
  s: Sketch,
  id: string,
  index: number,
  p: SketchPointer
): Sketch =>
  mapNote(s, id, (ps) =>
    ps.map((q, n) => (n === index ? { ...p, x: round(p.x), y: round(p.y) } : q))
  );

export const removePointer = (s: Sketch, id: string, index: number): Sketch =>
  mapNote(s, id, (ps) => ps.filter((_, n) => n !== index));

export const updateInstruction = (
  s: Sketch,
  id: string,
  fn: (i: SketchInstruction) => SketchInstruction
): Sketch => ({
  ...s,
  instructions: s.instructions.map((i) => (i.id === id ? fn(i) : i)),
});

export const removeInstruction = (s: Sketch, id: string): Sketch => ({
  ...s,
  instructions: s.instructions.filter((i) => i.id !== id),
});

/** Canvas bounds of everything on the Sketch, for Fit. */
export function sketchBounds(s: Sketch): Rect | null {
  const rects: Rect[] = [
    ...s.frames.map((f) => ({ x: f.x, y: f.y - 28, w: f.w, h: f.h + 28 })),
    ...s.instructions.flatMap((i) =>
      i.kind === 'note'
        ? [
            { x: i.x, y: i.y, w: i.w, h: i.h },
            ...(i.pointers ?? []).map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })),
          ]
        : [arrowBounds(i)]
    ),
  ];
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

/** A Shell Frame whose Pieces run as a live preview. */
export const isPackedShell = (f: SketchFrame | undefined): boolean =>
  f?.content.kind === 'shell' && f.content.packed === true;

/** Packs or unpacks a Shell Frame; working widgets use packFrame. */
export const setShellPacked = (
  s: Sketch,
  frameId: string,
  packed: boolean
): Sketch =>
  replaceFrame(s, frameId, (f) => {
    if (f.content.kind !== 'shell') return f;
    const { packed: _packed, ...content } = f.content;
    return { ...f, content: packed ? { ...content, packed: true } : content };
  });

const withLink = (p: SketchPiece, link: PieceLink | undefined): SketchPiece => {
  const { link: _link, ...rest } = p;
  return link ? { ...rest, link } : rest;
};

/** Links a Piece to another Frame, or clears its link. */
export const setPieceLink = (
  s: Sketch,
  pieceId: string,
  link: PieceLink | undefined
): Sketch => {
  const piece = s.pieces.find((p) => p.id === pieceId);
  if (!piece) return s;
  const ok =
    !link ||
    (link.frameId !== piece.frameId &&
      s.frames.some((f) => f.id === link.frameId));
  return ok ? updatePiece(s, pieceId, (p) => withLink(p, link)) : s;
};

/** A new linked Frame's size: a whole view matches the Frame it opens from. */
export function linkedFrameSize(
  from: SketchFrame,
  open: PieceLinkOpen
): { w: number; h: number } {
  if (open === 'menu') return { w: 200, h: 180 };
  if (open === 'dialog')
    return { w: Math.min(360, from.w), h: Math.min(240, from.h) };
  return { w: from.w, h: from.h };
}

/** Adds a Blank Frame for a Piece to open, at a canvas point or to the right of every Frame, and links the Piece to it. */
export function addLinkedFrame(
  s: Sketch,
  pieceId: string,
  open: PieceLinkOpen,
  at?: { x: number; y: number }
): { sketch: Sketch; frameId: string | null } {
  const piece = s.pieces.find((p) => p.id === pieceId);
  const from = piece && s.frames.find((f) => f.id === piece.frameId);
  if (!piece || !from) return { sketch: s, frameId: null };
  const size = linkedFrameSize(from, open);
  const right = s.frames.reduce((m, f) => Math.max(m, f.x + f.w), -80);
  const id = newSketchId();
  const frame: SketchFrame = {
    id,
    name: `Frame ${s.frames.length + 1}`,
    x: round(at ? at.x : right + 80),
    y: round(at ? at.y : from.y),
    w: size.w,
    h: size.h,
    content: { kind: 'shell', shell: 'blank' },
    showChrome: false,
    showSettings: false,
    sizesDesignedAt: [size],
    ...(from.fill ? { fill: from.fill } : {}),
  };
  const next = { ...s, frames: [...s.frames, frame] };
  return {
    sketch: setPieceLink(next, pieceId, { frameId: id, open }),
    frameId: id,
  };
}

/** A Piece other Pieces can be dropped into: a box or a Card. */
export const holdsPieces = (p: SketchPiece): boolean =>
  p.kind === 'box' || (p.kind === 'component' && p.component === 'Card');

/** A component's first plain text prop, such as a button's label. */
const textProp = (component: string): PiecePropSpec | undefined =>
  isPieceName(component)
    ? (PIECE_MANIFEST[component].props as readonly PiecePropSpec[]).find(
        (x) => x.kind === 'text'
      )
    : undefined;

/** The words a Piece shows: a text's text or a component's first text prop. */
function pieceWords(p: SketchPiece): string | null {
  if (p.kind === 'text') return p.text;
  if (p.kind !== 'component') return null;
  const spec = textProp(p.component);
  const v = spec ? p.props[spec.name] : undefined;
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Swaps a Piece for a gallery tile in place: same id, spot, size, name, link and children; the tile's look and kind. */
export function replacePiece(s: Sketch, id: string, spec: NewPiece): Sketch {
  const old = s.pieces.find((p) => p.id === id);
  if (!old) return s;
  const built = buildPiece(spec, {
    id,
    frameId: old.frameId,
    parentId: old.parentId,
    order: old.order,
    x: old.x,
    y: old.y,
  });
  let next: SketchPiece = { ...built, w: old.w, h: old.h };
  const words = pieceWords(old);
  if (next.kind === 'text' && words !== null)
    next = {
      ...next,
      text: words,
      copy: old.kind === 'text' ? old.copy : { source: 'new' },
      ...(old.kind === 'text' && old.runs ? { runs: old.runs } : {}),
    };
  if (next.kind === 'component' && words !== null) {
    const prop = textProp(next.component);
    if (prop) next = { ...next, props: { ...next.props, [prop.name]: words } };
  }
  if (old.name) next.name = old.name;
  if (old.link) next.link = old.link;
  if (old.pins) next.pins = old.pins;
  const keepsKids = holdsPieces(next);
  if (keepsKids && old.layout) next.layout = old.layout;
  const kids = keepsKids ? [] : childPieces(s.pieces, old.frameId, id);
  if (!kids.length)
    return { ...s, pieces: s.pieces.map((p) => (p.id === id ? next : p)) };
  // Children of a box that became a leaf move up to its parent, where they were on screen, in the box's stacking slot.
  const grand = old.parentId
    ? s.pieces.find((p) => p.id === old.parentId)
    : undefined;
  const origin = grand ? absoluteRect(s, grand.id) : null;
  const border = borderPx(grand?.style?.border);
  const moved = new Map<string, { x: number; y: number }>();
  for (const k of kids) {
    const r = absoluteRect(s, k.id) ?? { x: k.x, y: k.y };
    moved.set(k.id, {
      x: round(r.x - (origin ? origin.x + border.left : 0)),
      y: round(r.y - (origin ? origin.y + border.top : 0)),
    });
  }
  const slots = childPieces(s.pieces, old.frameId, old.parentId).flatMap((c) =>
    c.id === id ? [c.id, ...kids.map((k) => k.id)] : [c.id]
  );
  const orderOf = new Map(slots.map((sid, i) => [sid, i]));
  return {
    ...s,
    pieces: s.pieces.map((p) => {
      if (p.id === id) return { ...next, order: orderOf.get(id) ?? next.order };
      const at = moved.get(p.id);
      const order = orderOf.get(p.id);
      if (at)
        return { ...p, parentId: old.parentId, ...at, order: order ?? p.order };
      return order === undefined || order === p.order ? p : { ...p, order };
    }),
  };
}

export type LayerMove = 'front' | 'forward' | 'backward' | 'back';

/** Bring to front, forward, backward or to back among siblings, for every selected Piece at once. */
export function layerPieces(
  s: Sketch,
  ids: readonly string[],
  move: LayerMove
): Sketch {
  const picked = new Set(topmostIds(s, ids));
  const groups = new Map<
    string,
    { frameId: string; parentId: string | null }
  >();
  for (const p of s.pieces)
    if (picked.has(p.id))
      groups.set(`${p.frameId}\u0000${p.parentId ?? ''}`, {
        frameId: p.frameId,
        parentId: p.parentId,
      });
  const orderOf = new Map<string, number>();
  for (const { frameId, parentId } of groups.values()) {
    let sib = [...childPieces(s.pieces, frameId, parentId)];
    if (move === 'front' || move === 'back') {
      const mine = sib.filter((c) => picked.has(c.id));
      const rest = sib.filter((c) => !picked.has(c.id));
      sib = move === 'front' ? [...rest, ...mine] : [...mine, ...rest];
    } else if (move === 'forward') {
      for (let i = sib.length - 2; i >= 0; i--)
        if (picked.has(sib[i].id) && !picked.has(sib[i + 1].id))
          [sib[i], sib[i + 1]] = [sib[i + 1], sib[i]];
    } else {
      for (let i = 1; i < sib.length; i++)
        if (picked.has(sib[i].id) && !picked.has(sib[i - 1].id))
          [sib[i], sib[i - 1]] = [sib[i - 1], sib[i]];
    }
    sib.forEach((c, k) => orderOf.set(c.id, k));
  }
  let changed = false;
  const pieces = s.pieces.map((p) => {
    const o = orderOf.get(p.id);
    if (o === undefined || o === p.order) return p;
    changed = true;
    return { ...p, order: o };
  });
  return changed ? { ...s, pieces } : s;
}

/** A new live widget Frame beside this one, showing the view a click at `at` opens. */
export function openConnectedView(
  s: Sketch,
  frameId: string,
  at: SketchPoint,
  name: string
): { sketch: Sketch; frameId: string } {
  const src = s.frames.find((f) => f.id === frameId);
  if (src?.content.kind !== 'widget') return { sketch: s, frameId };
  const id = newSketchId();
  const { unpack: _unpack, ...content } = src.content;
  const page = workingWidgetFrameSize({
    ...widgetWindowSize(src),
    showChrome: src.showChrome,
    showSettings: src.showSettings,
    showToolbar: content.toolbar === true,
  });
  const point = { x: Math.round(at.x), y: Math.round(at.y) };
  const frame: SketchFrame = {
    ...src,
    id,
    name,
    x: src.x + src.w + 80,
    w: page.w,
    h: page.h,
    content: { ...content, clicks: [...(content.clicks ?? []), point] },
  };
  // Shift Frames to the right of the source so the new one never overlaps one.
  const shifted = s.frames.map((f) =>
    f.x > src.x && f.id !== src.id ? { ...f, x: f.x + page.w + 80 } : f
  );
  return { sketch: { ...s, frames: [...shifted, frame] }, frameId: id };
}
