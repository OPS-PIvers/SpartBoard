// Mirror of types/sketch.ts and utils/sketch.ts parseSketch for the connector; tests/sketchMirror.test.ts keeps them in step.
import { capBases } from './sketchChanges.gen';
import { randomUUID } from 'node:crypto';

/** Firestore collection holding every Sketch, admin-only. */
export const SKETCHES_COLLECTION = 'playground_sketches';

export const SKETCH_SCHEMA_VERSION = 1;

export type SketchStatus = 'open' | 'built';

/** D14: the empty structure a blank Frame starts from. */
export type ShellKind =
  'blank' | 'standard' | 'library' | 'assignment' | 'fill';

export type AssignmentView = 'monitor' | 'live' | 'results' | 'grader';

/** Widget grader fixture names (components/dev/widgetGrader/fixtures/types.ts). */
export type SketchFixture = 'empty' | 'typical' | 'stress';

/** What a Frame holds: a blank Shell, a working widget (D24) or an Unpacked copy (D28). */
export type FrameContent =
  | {
      kind: 'shell';
      shell: ShellKind;
      assignmentView?: AssignmentView;
      /** Packed: the Frame's Pieces run as a live preview and their links open other Frames. */
      packed?: boolean;
    }
  | {
      kind: 'widget';
      widgetType: string;
      fixture: SketchFixture;
      /** The widget window's own size, which the Frame's page size can't always give back. */
      windowW?: number;
      windowH?: number;
      /** Set while the widget's Pieces are out on the Frame in its place. */
      unpack?: WidgetUnpack;
      /** A view of the widget on sample data, such as its monitor or results; absent is the widget itself. */
      view?: string;
      /** The widget shows selected, with its floating toolbars. */
      toolbar?: boolean;
      /** Page points clicked in order once the widget loads, to reach a view a button opens. */
      clicks?: { x: number; y: number }[];
      /** Preview or feature switches set for this Frame only, by feature id; absent ones keep their default. */
      flags?: Record<string, boolean>;
    }
  | { kind: 'unpacked'; widgetType: string; fixture: SketchFixture };

/** S3: open shows editable Pieces; locked keeps edited Pieces as one picture. `fingerprint` is the Pieces as Unpack left them. */
export interface WidgetUnpack {
  state: 'open' | 'locked';
  fingerprint: string;
  /** The Pieces as Unpack left them, without pictures, to list what was changed from the live widget. */
  base?: SketchPiece[];
}

export interface SketchSize {
  w: number;
  h: number;
}

export interface SketchFrame {
  id: string;
  name: string;
  /** Canvas position and size in canvas pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  content: FrameContent;
  /** D15: real window chrome around the Frame. */
  showChrome: boolean;
  /** D15: the widget's settings drawer beside the Frame. */
  showSettings: boolean;
  /** D13: every size this Frame was designed at, newest last. */
  sizesDesignedAt: SketchSize[];
  /** A `bg-*` token: the Frame's surface, or the working widget's window colour. */
  fill?: string;
}

/** D19: every style value is real Tailwind classes (space-separated where one isn't enough), never a raw colour or pixel value. */
export interface PieceStyle {
  bg?: string;
  textColor?: string;
  border?: string;
  radius?: string;
  shadow?: string;
  padding?: string;
  font?: string;
  textSize?: string;
  weight?: string;
  align?: string;
  /** `uppercase`, `lowercase`, `capitalize` or `normal-case`. */
  case?: string;
  /** A `tracking-*` class. */
  tracking?: string;
  /** A `leading-*` class. */
  leading?: string;
  /** `overflow-hidden`, `overflow-clip` or `overflow-auto`. */
  overflow?: string;
  /** `truncate`, `whitespace-nowrap`, `line-clamp-N`, `break-words` or `break-all`. */
  wrap?: string;
  /** `line-through`, `underline` or `italic`. */
  decoration?: string;
  /** An `opacity-*` class. */
  opacity?: string;
  /** Outline width, colour and offset, e.g. a selected card's ring drawn outside its edge. */
  outline?: string;
  /** An icon's fill colour, e.g. a solid play triangle. */
  fill?: string;
  /** An icon's line width, e.g. `stroke-[2.5px]`. */
  stroke?: string;
  /** A blur of whatever sits behind the box, e.g. `backdrop-blur-[4px]`. */
  backdrop?: string;
  /** A turned, scaled or slanted part, e.g. `rotate-[45deg] scale-[0.5_0.5]`. */
  turn?: string;
}

/** D20: how a parent lays out its children. Absent means children sit where they were placed. */
export interface PieceLayout {
  direction: 'row' | 'column';
  /** A Tailwind gap class, e.g. `gap-2`. */
  gap: string;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'between';
}

/** D21: edges a Piece is pinned to; pinning both opposite edges stretches it. */
export interface PiecePins {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

/** D23: where a run of text came from, so the builder reuses the exact string. */
export type PieceCopy =
  | { source: 'locale'; key: string }
  | { source: 'say-list'; key: string }
  | { source: 'new' };

/** How a linked Frame opens: in place of the current view, as a menu under the Piece, or as a centred dialog. */
export type PieceLinkOpen = 'view' | 'menu' | 'dialog';
export const PIECE_LINK_OPENS: readonly PieceLinkOpen[] = [
  'view',
  'menu',
  'dialog',
];

/** Clicking the Piece in a Packed Frame opens another Frame. */
export interface PieceLink {
  frameId: string;
  open: PieceLinkOpen;
}

/** D28: where an Unpacked Piece came from. */
export interface PieceOrigin {
  widgetType: string;
  /** Repo-relative file the markup came from, when known. */
  file?: string;
  /** Where the widget page drew this clickable part. */
  at?: { x: number; y: number };
  /** Where Unpack read it on the widget page, so Preview can find it on the live widget. */
  path?: string;
}

interface PieceBase {
  id: string;
  frameId: string;
  /** Null for a Piece sitting directly in its Frame. Stored flat to stay clear of Firestore's nesting limit. */
  parentId: string | null;
  /** Order among siblings, lowest first. */
  order: number;
  /** Position and size in the Frame's design pixels, relative to the parent. */
  x: number;
  y: number;
  w: number;
  h: number;
  pins?: PiecePins;
  style?: PieceStyle;
  layout?: PieceLayout;
  name?: string;
  origin?: PieceOrigin;
  link?: PieceLink;
}

/** D18: a section or container. */
export interface BoxPiece extends PieceBase {
  kind: 'box';
  /** A picture or drawing Unpack copied from the widget (a QR code, a timer ring), as an image data URL. */
  picture?: string;
}
export interface LinePiece extends PieceBase {
  kind: 'line';
}
export interface DividerPiece extends PieceBase {
  kind: 'divider';
}
/** One stretch of a text Piece with its own look, such as a bold phrase inside a sentence. */
export interface TextRun {
  text: string;
  /** Only what differs from the Piece's own style. */
  style?: PieceStyle;
}
export interface TextPiece extends PieceBase {
  kind: 'text';
  text: string;
  copy: PieceCopy;
  /** Mixed looks inside the text; used only while the runs still spell `text`. */
  runs?: TextRun[];
}
export interface IconPiece extends PieceBase {
  kind: 'icon';
  /** lucide-react export name, e.g. `Trash2`. */
  icon: string;
}
/** A wireframe shape drawn to fill its box; rectangles are boxes. */
export type ShapeKind = 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow';
export const SHAPE_KINDS: readonly ShapeKind[] = [
  'ellipse',
  'triangle',
  'diamond',
  'line',
  'arrow',
];
/** Which way a line or arrow runs across its box. */
export type ShapeDirection =
  | 'right'
  | 'left'
  | 'down'
  | 'up'
  | 'down-right'
  | 'up-right'
  | 'down-left'
  | 'up-left';
export const SHAPE_DIRECTIONS: readonly ShapeDirection[] = [
  'right',
  'left',
  'down',
  'up',
  'down-right',
  'up-right',
  'down-left',
  'up-left',
];
/** Fill is style.bg and outline is style.border; thickness is the outline in pixels. */
export interface ShapePiece extends PieceBase {
  kind: 'shape';
  shape: ShapeKind;
  /** Lines and arrows only; absent is right. */
  direction?: ShapeDirection;
  thickness?: number;
}
/** D17: a real shared component with its props, named in the Piece manifest. */
export interface ComponentPiece extends PieceBase {
  kind: 'component';
  component: string;
  props: Record<string, string | number | boolean | null>;
}

export type SketchPiece =
  | BoxPiece
  | LinePiece
  | DividerPiece
  | TextPiece
  | IconPiece
  | ShapePiece
  | ComponentPiece;

export type PieceKind = SketchPiece['kind'];

/** D16: a sticky note or an arrow for the agent; never part of the layout. Canvas coordinates. */
export type SketchInstruction =
  | {
      id: string;
      kind: 'note';
      x: number;
      y: number;
      w: number;
      h: number;
      text: string;
      frameId?: string;
      pieceId?: string;
      /** Callout arrows from the note's edge to what it points at. */
      pointers?: SketchPointer[];
      /** A `bg-*` colour token; amber when unset. */
      color?: string;
    }
  | {
      id: string;
      kind: 'arrow';
      /** Tail centre. */
      x: number;
      y: number;
      /** Tip; the tail-to-tip angle is the arrow's rotation. */
      toX: number;
      toY: number;
      text?: string;
      frameId?: string;
      pieceId?: string;
      /** Head width across the arrow, canvas px. */
      thickness?: number;
      /** Shaft width as a share of thickness, 0.1 to 0.95. */
      shaft?: number;
      /** Head length, canvas px. */
      head?: number;
      /** A `bg-*` colour token; amber when unset. */
      color?: string;
    };

/** One callout arrow on a note: its tip and what the tip lands on. */
export interface SketchPointer {
  x: number;
  y: number;
  frameId?: string;
  pieceId?: string;
}

/** Firestore collection of saved components, admin-only. */
export const COMPONENTS_COLLECTION = 'playground_components';

/** The Frame id every saved component's Pieces carry; placing one gives them a real Frame. */
export const COMPONENT_FRAME_ID = 'component';

export const MAX_COMPONENT_PIECES = 400;

/** `playground_components/{id}`: Pieces an admin saved to reuse, top-level ones placed relative to the group's corner. */
export interface SavedComponent {
  id: string;
  name: string;
  /** The group's size in design pixels. */
  w: number;
  h: number;
  pieces: SketchPiece[];
  createdBy: SketchPerson;
  createdAt: number;
  updatedAt: number;
}

export interface SketchPerson {
  uid: string;
  email: string;
  name: string;
}

/** `playground_sketches/{id}`. Timestamps are epoch ms. */
export interface Sketch {
  id: string;
  schemaVersion: number;
  title: string;
  status: SketchStatus;
  /** D7: set with status 'built'. */
  builtPrUrl?: string;
  createdBy: SketchPerson;
  updatedBy: SketchPerson;
  createdAt: number;
  updatedAt: number;
  frames: SketchFrame[];
  pieces: SketchPiece[];
  instructions: SketchInstruction[];
  /** D12: the Frame marked as the chosen one. */
  chosenFrameId?: string;
  /** D10: Storage path of the latest picture. */
  picturePath?: string;
  pictureUpdatedAt?: number;
}

const SHELLS: readonly ShellKind[] = [
  'blank',
  'standard',
  'library',
  'assignment',
  'fill',
];
const FIXTURES: readonly SketchFixture[] = ['empty', 'typical', 'stress'];
const VIEWS = ['monitor', 'live', 'results', 'grader'] as const;
const STYLE_KEYS: readonly (keyof PieceStyle)[] = [
  'bg',
  'textColor',
  'border',
  'radius',
  'shadow',
  'padding',
  'font',
  'textSize',
  'weight',
  'align',
  'case',
  'tracking',
  'leading',
  'overflow',
  'wrap',
  'decoration',
  'opacity',
  'outline',
  'fill',
  'stroke',
  'backdrop',
  'turn',
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string =>
  typeof v === 'string' ? v : fallback;
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const optStr = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;

/** A fresh id for a Frame, Piece or Instruction. */
export const newSketchId = (): string => randomUUID();

const windowSide = (n: unknown): boolean =>
  typeof n === 'number' && Number.isFinite(n) && n >= 80 && n <= 4000;

const VIEW_ID = /^[a-z0-9-]{1,40}$/;

// A widget page point, kept inside the largest page a Frame can hold.
const parsePoint = (v: unknown): { x: number; y: number } | undefined =>
  isObj(v) &&
  typeof v.x === 'number' &&
  typeof v.y === 'number' &&
  Number.isFinite(v.x) &&
  Number.isFinite(v.y) &&
  v.x >= 0 &&
  v.y >= 0 &&
  v.x <= 8000 &&
  v.y <= 8000
    ? { x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100 }
    : undefined;

const MAX_CLICKS = 20;
const parseClicks = (v: unknown): { clicks?: { x: number; y: number }[] } => {
  const clicks = arr(v)
    .slice(0, MAX_CLICKS)
    .map(parsePoint)
    .filter((p): p is { x: number; y: number } => !!p);
  return clicks.length ? { clicks } : {};
};

const FLAG_ID = /^[a-z0-9-]{1,64}$/;
const MAX_FLAGS = 60;
const parseFlags = (v: unknown): { flags?: Record<string, boolean> } => {
  if (!isObj(v)) return {};
  const flags = Object.fromEntries(
    Object.entries(v)
      .filter(([id, on]) => FLAG_ID.test(id) && typeof on === 'boolean')
      .slice(0, MAX_FLAGS)
  ) as Record<string, boolean>;
  return Object.keys(flags).length ? { flags } : {};
};

const parseContent = (v: unknown): FrameContent => {
  if (!isObj(v)) return { kind: 'shell', shell: 'standard' };
  const fixture = FIXTURES.find((f) => f === v.fixture) ?? 'typical';
  if (v.kind === 'widget' && isStr(v.widgetType)) {
    const win = windowSide(v.windowW) && windowSide(v.windowH);
    return {
      kind: 'widget',
      widgetType: v.widgetType,
      fixture,
      ...(win
        ? { windowW: v.windowW as number, windowH: v.windowH as number }
        : {}),
      ...(typeof v.view === 'string' && VIEW_ID.test(v.view)
        ? { view: v.view }
        : {}),
      ...(v.toolbar === true ? { toolbar: true } : {}),
      ...parseClicks(v.clicks),
      ...parseFlags(v.flags),
      ...(isObj(v.unpack) &&
      (v.unpack.state === 'open' || v.unpack.state === 'locked')
        ? {
            unpack: {
              state: v.unpack.state,
              fingerprint: str(v.unpack.fingerprint),
              ...(Array.isArray(v.unpack.base)
                ? { base: parseBase(v.unpack.base) }
                : {}),
            },
          }
        : {}),
    };
  }
  if (v.kind === 'unpacked' && isStr(v.widgetType)) {
    return {
      kind: 'unpacked',
      widgetType: v.widgetType,
      fixture,
    };
  }
  const shell = SHELLS.find((s) => s === v.shell) ?? 'standard';
  const view = VIEWS.find((x) => x === v.assignmentView);
  return {
    kind: 'shell',
    shell,
    ...(view ? { assignmentView: view } : {}),
    ...(v.packed === true ? { packed: true } : {}),
  };
};

function isStr(v: unknown): v is string {
  return typeof v === 'string' && v !== '';
}

const parseFrame = (v: unknown): SketchFrame | null => {
  if (!isObj(v) || !isStr(v.id)) return null;
  return {
    id: v.id,
    name: str(v.name, 'Frame'),
    x: num(v.x),
    y: num(v.y),
    w: Math.max(1, num(v.w, 400)),
    h: Math.max(1, num(v.h, 300)),
    content: parseContent(v.content),
    showChrome: v.showChrome !== false,
    showSettings: v.showSettings === true,
    sizesDesignedAt: arr(v.sizesDesignedAt)
      .filter(isObj)
      .map((s) => ({ w: num(s.w), h: num(s.h) }))
      .filter((s) => s.w > 0 && s.h > 0),
    ...(fillClass(v.fill) ? { fill: v.fill as string } : {}),
  };
};

/** One `bg-*` class or a `bg-[#rrggbb]` custom colour, nothing else. */
function fillClass(v: unknown): boolean {
  return (
    typeof v === 'string' && /^bg-(?:[a-z0-9-]+|\[#[0-9a-f]{6}\])$/.test(v)
  );
}

const parseStyle = (v: unknown): PieceStyle | undefined => {
  if (!isObj(v)) return undefined;
  const out: PieceStyle = {};
  for (const k of STYLE_KEYS) {
    const val = optStr(v[k]);
    if (val) out[k] = val;
  }
  return Object.keys(out).length ? out : undefined;
};

/** Longest picture a box keeps, so a Sketch stays well under the document limit. */
export const MAX_PICTURE = 40000;

/** All the pictures one Sketch keeps, so its document stays well under Firestore's 1 MiB limit. */
export const SKETCH_PICTURE_BUDGET = 600_000;

/** Pieces with pictures past the Sketch's budget dropped, in order; they stay plain boxes. */
export const capPictures = <T extends { kind: string; picture?: string }>(
  pieces: readonly T[]
): T[] => {
  let left = SKETCH_PICTURE_BUDGET;
  return pieces.map((p) => {
    if (p.kind !== 'box' || !p.picture) return p;
    if (p.picture.length <= left) {
      left -= p.picture.length;
      return p;
    }
    const { picture: _picture, ...rest } = p;
    void _picture;
    return rest as T;
  });
};
/** A picture is only ever an image data URL, which an <img> shows without running or loading anything. */
const parsePicture = (v: unknown): { picture?: string } =>
  typeof v === 'string' &&
  /^data:image\/(svg\+xml|png|jpeg|webp)[;,]/.test(v) &&
  v.length <= MAX_PICTURE
    ? { picture: v }
    : {};

/** Text runs are kept only when they still spell the Piece's text. */
const parseRuns = (v: unknown, text: string): { runs?: TextRun[] } => {
  if (!Array.isArray(v) || v.length === 0 || v.length > 200) return {};
  const runs: TextRun[] = [];
  for (const r of v) {
    if (!isObj(r) || !isStr(r.text)) return {};
    const style = parseStyle(r.style);
    runs.push(style ? { text: r.text, style } : { text: r.text });
  }
  return runs.map((r) => r.text).join('') === text ? { runs } : {};
};

const parseCopy = (v: unknown): PieceCopy => {
  if (
    isObj(v) &&
    (v.source === 'locale' || v.source === 'say-list') &&
    isStr(v.key)
  ) {
    return { source: v.source, key: v.key };
  }
  return { source: 'new' };
};

const parseLink = (v: unknown): { link?: PieceLink } => {
  if (!isObj(v) || !isStr(v.frameId)) return {};
  const open = PIECE_LINK_OPENS.find((o) => o === v.open) ?? 'view';
  return { link: { frameId: v.frameId, open } };
};

const parsePiece = (v: unknown): SketchPiece | null => {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.frameId)) return null;
  const base: PieceBase = {
    id: v.id,
    frameId: v.frameId,
    parentId: isStr(v.parentId) ? v.parentId : null,
    order: num(v.order),
    x: num(v.x),
    y: num(v.y),
    w: Math.max(0, num(v.w, 40)),
    h: Math.max(0, num(v.h, 20)),
    ...(isObj(v.pins)
      ? {
          pins: {
            left: v.pins.left === true,
            right: v.pins.right === true,
            top: v.pins.top === true,
            bottom: v.pins.bottom === true,
          },
        }
      : {}),
    ...(parseStyle(v.style) ? { style: parseStyle(v.style) } : {}),
    ...(isObj(v.layout) &&
    (v.layout.direction === 'row' || v.layout.direction === 'column')
      ? {
          layout: {
            direction: v.layout.direction,
            gap: str(v.layout.gap, 'gap-2'),
            ...(['start', 'center', 'end', 'stretch'].includes(
              str(v.layout.align)
            )
              ? {
                  align: v.layout.align as
                    'start' | 'center' | 'end' | 'stretch',
                }
              : {}),
            ...(['start', 'center', 'end', 'between'].includes(
              str(v.layout.justify)
            )
              ? {
                  justify: v.layout.justify as
                    'start' | 'center' | 'end' | 'between',
                }
              : {}),
          },
        }
      : {}),
    ...(optStr(v.name) ? { name: optStr(v.name) } : {}),
    ...(isObj(v.origin) && isStr(v.origin.widgetType)
      ? {
          origin: {
            widgetType: v.origin.widgetType,
            ...(optStr(v.origin.file) ? { file: optStr(v.origin.file) } : {}),
            ...(parsePoint(v.origin.at) ? { at: parsePoint(v.origin.at) } : {}),
            ...(optStr(v.origin.path) ? { path: optStr(v.origin.path) } : {}),
          },
        }
      : {}),
    ...parseLink(v.link),
  };
  switch (v.kind) {
    case 'box':
      return { ...base, kind: 'box', ...parsePicture(v.picture) };
    case 'line':
    case 'divider':
      return { ...base, kind: v.kind };
    case 'text':
      return {
        ...base,
        kind: 'text',
        text: str(v.text),
        copy: parseCopy(v.copy),
        ...parseRuns(v.runs, str(v.text)),
      };
    case 'icon':
      return isStr(v.icon) ? { ...base, kind: 'icon', icon: v.icon } : null;
    case 'shape': {
      const shape = SHAPE_KINDS.find((k) => k === v.shape);
      if (!shape) return null;
      const direction = SHAPE_DIRECTIONS.find((d) => d === v.direction);
      const thickness =
        typeof v.thickness === 'number' && Number.isFinite(v.thickness)
          ? Math.min(24, Math.max(1, Math.round(v.thickness)))
          : undefined;
      return {
        ...base,
        kind: 'shape',
        shape,
        ...(direction ? { direction } : {}),
        ...(thickness !== undefined ? { thickness } : {}),
      };
    }
    case 'component': {
      if (!isStr(v.component)) return null;
      const props: Record<string, string | number | boolean | null> = {};
      if (isObj(v.props)) {
        for (const [k, p] of Object.entries(v.props)) {
          if (
            p === null ||
            typeof p === 'string' ||
            typeof p === 'boolean' ||
            (typeof p === 'number' && Number.isFinite(p))
          ) {
            props[k] = p;
          }
        }
      }
      return { ...base, kind: 'component', component: v.component, props };
    }
    default:
      return null;
  }
};

/** Most callout arrows one note keeps. */
export const MAX_NOTE_POINTERS = 20;

const parseLinks = (v: Obj) => ({
  ...(optStr(v.frameId) ? { frameId: optStr(v.frameId) } : {}),
  ...(optStr(v.pieceId) ? { pieceId: optStr(v.pieceId) } : {}),
});

const parseColor = (v: Obj) =>
  optStr(v.color)?.startsWith('bg-') ? { color: optStr(v.color) } : {};

const parsePointer = (v: unknown): SketchPointer | null =>
  isObj(v) ? { x: num(v.x), y: num(v.y), ...parseLinks(v) } : null;

const optNum = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : undefined;

const parseInstruction = (v: unknown): SketchInstruction | null => {
  if (!isObj(v) || !isStr(v.id)) return null;
  const links = parseLinks(v);
  if (v.kind === 'arrow') {
    const thickness = optNum(v.thickness, 8, 2000);
    const shaft = optNum(v.shaft, 0.1, 0.95);
    const head = optNum(v.head, 4, 4000);
    return {
      id: v.id,
      kind: 'arrow',
      x: num(v.x),
      y: num(v.y),
      toX: num(v.toX),
      toY: num(v.toY),
      ...(optStr(v.text) ? { text: optStr(v.text) } : {}),
      ...links,
      ...(thickness !== undefined ? { thickness } : {}),
      ...(shaft !== undefined ? { shaft } : {}),
      ...(head !== undefined ? { head } : {}),
      ...parseColor(v),
    };
  }
  if (v.kind !== 'note') return null;
  return {
    id: v.id,
    kind: 'note',
    x: num(v.x),
    y: num(v.y),
    w: Math.max(1, num(v.w, 200)),
    h: Math.max(1, num(v.h, 120)),
    text: str(v.text),
    ...links,
    ...parseColor(v),
    ...(Array.isArray(v.pointers)
      ? {
          pointers: v.pointers
            .slice(0, MAX_NOTE_POINTERS)
            .map(parsePointer)
            .filter((p): p is SketchPointer => p !== null),
        }
      : {}),
  };
};

const parsePerson = (v: unknown): SketchPerson =>
  isObj(v)
    ? { uid: str(v.uid), email: str(v.email), name: str(v.name) }
    : { uid: '', email: '', name: '' };

const isPresent = <T>(v: T | null): v is T => v !== null;

const MAX_BASE_PIECES = 800;

/** An Unpack baseline: plain Pieces with no pictures, capped like a Sketch's own list. */
function parseBase(v: unknown[]): SketchPiece[] {
  return v
    .slice(0, MAX_BASE_PIECES)
    .map(parsePiece)
    .filter(isPresent)
    .map((p) => {
      if (p.kind !== 'box' || !p.picture) return p;
      const { picture: _picture, ...rest } = p;
      void _picture;
      return rest;
    });
}

const dropBadLink =
  (frameIds: ReadonlySet<string>) =>
  (p: SketchPiece): SketchPiece => {
    if (!p.link) return p;
    if (frameIds.has(p.link.frameId) && p.link.frameId !== p.frameId) return p;
    const rest = { ...p };
    delete rest.link;
    return rest;
  };

/** Reads a stored or connector-supplied Sketch, dropping anything malformed. */
export function parseSketch(id: string, data: unknown): Sketch {
  const d = isObj(data) ? data : {};
  const frames = capBases(arr(d.frames).map(parseFrame).filter(isPresent));
  const frameIds = new Set(frames.map((f) => f.id));
  const pieces = arr(d.pieces)
    .map(parsePiece)
    .filter(isPresent)
    .filter((p) => frameIds.has(p.frameId));
  const pieceIds = new Map(pieces.map((p) => [p.id, p.frameId]));
  // A link opens another Frame, so one to a gone Frame or its own Frame is dropped.
  const linked = pieces
    .map(dropBadLink(frameIds))
    .map((p) =>
      p.parentId !== null && pieceIds.get(p.parentId) !== p.frameId
        ? { ...p, parentId: null }
        : p
    );
  const parentOf = new Map(linked.map((p) => [p.id, p.parentId]));
  const inCycle = (id: string) => {
    const seen = new Set<string>();
    for (let at = parentOf.get(id); at; at = parentOf.get(at)) {
      if (at === id) return true;
      if (seen.has(at)) return false;
      seen.add(at);
    }
    return false;
  };
  // A parent loop would hide its pieces, so each piece on a loop moves to the top level.
  const fixedPieces = capPictures(
    linked.map((p) =>
      p.parentId !== null && inCycle(p.id) ? { ...p, parentId: null } : p
    )
  );
  const status: SketchStatus = d.status === 'built' ? 'built' : 'open';
  const chosen = optStr(d.chosenFrameId);
  return {
    id,
    schemaVersion: num(d.schemaVersion, SKETCH_SCHEMA_VERSION),
    title: str(d.title, 'Untitled sketch'),
    status,
    ...(optStr(d.builtPrUrl) ? { builtPrUrl: optStr(d.builtPrUrl) } : {}),
    createdBy: parsePerson(d.createdBy),
    updatedBy: parsePerson(d.updatedBy),
    createdAt: num(d.createdAt),
    updatedAt: num(d.updatedAt),
    frames,
    pieces: fixedPieces,
    instructions: arr(d.instructions).map(parseInstruction).filter(isPresent),
    ...(chosen && frameIds.has(chosen) ? { chosenFrameId: chosen } : {}),
    ...(optStr(d.picturePath) ? { picturePath: optStr(d.picturePath) } : {}),
    ...(typeof d.pictureUpdatedAt === 'number'
      ? { pictureUpdatedAt: d.pictureUpdatedAt }
      : {}),
  };
}

/** Reads a stored or connector-supplied saved component; links are dropped, since a component has no other Frames. */
export function parseSavedComponent(id: string, data: unknown): SavedComponent {
  const d = isObj(data) ? data : {};
  const pieces = parseSketch(id, {
    frames: [
      { id: COMPONENT_FRAME_ID, content: { kind: 'shell', shell: 'blank' } },
    ],
    pieces: arr(d.pieces)
      .slice(0, MAX_COMPONENT_PIECES)
      .map((p) => (isObj(p) ? { ...p, frameId: COMPONENT_FRAME_ID } : p)),
  }).pieces;
  return {
    id,
    name: str(d.name).trim().slice(0, 80) || 'Component',
    w: Math.max(1, num(d.w, 1)),
    h: Math.max(1, num(d.h, 1)),
    pieces,
    createdBy: parsePerson(d.createdBy),
    createdAt: num(d.createdAt),
    updatedAt: num(d.updatedAt),
  };
}

/** A new, empty Sketch with one Standard Frame. */
export function createEmptySketch(
  id: string,
  person: SketchPerson,
  now: number,
  title = 'Untitled sketch'
): Sketch {
  const frameId = newSketchId();
  return {
    id,
    schemaVersion: SKETCH_SCHEMA_VERSION,
    title,
    status: 'open',
    createdBy: person,
    updatedBy: person,
    createdAt: now,
    updatedAt: now,
    frames: [
      {
        id: frameId,
        name: 'Frame 1',
        x: 0,
        y: 0,
        w: 400,
        h: 300,
        content: { kind: 'shell', shell: 'standard' },
        showChrome: true,
        showSettings: false,
        sizesDesignedAt: [{ w: 400, h: 300 }],
      },
    ],
    pieces: [],
    instructions: [],
    chosenFrameId: frameId,
  };
}

/** Children of a parent (or a Frame's top level when parentId is null), in order. */
export function childPieces(
  pieces: readonly SketchPiece[],
  frameId: string,
  parentId: string | null
): SketchPiece[] {
  return pieces
    .filter((p) => p.frameId === frameId && p.parentId === parentId)
    .sort((a, b) => a.order - b.order);
}
