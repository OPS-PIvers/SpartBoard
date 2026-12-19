import { capBases } from './sketchChanges.gen';
import { randomUUID } from 'node:crypto';

export const SKETCHES_COLLECTION = 'playground_sketches';

export const SKETCH_SCHEMA_VERSION = 1;

export type SketchStatus = 'open' | 'built';

export type ShellKind =
  'blank' | 'standard' | 'library' | 'assignment' | 'fill';

export type AssignmentView = 'monitor' | 'live' | 'results' | 'grader';

export type SketchFixture = 'empty' | 'typical' | 'stress';

export type FrameContent =
  | {
      kind: 'shell';
      shell: ShellKind;
      assignmentView?: AssignmentView;
      packed?: boolean;
    }
  | {
      kind: 'widget';
      widgetType: string;
      fixture: SketchFixture;
      windowW?: number;
      windowH?: number;
      unpack?: WidgetUnpack;
      view?: string;
      toolbar?: boolean;
      clicks?: { x: number; y: number }[];
      flags?: Record<string, boolean>;
    }
  | { kind: 'unpacked'; widgetType: string; fixture: SketchFixture };

export interface WidgetUnpack {
  state: 'open' | 'locked';
  fingerprint: string;
  base?: SketchPiece[];
}

export interface SketchSize {
  w: number;
  h: number;
}

export interface SketchFrame {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  content: FrameContent;
  showChrome: boolean;
  showSettings: boolean;
  sizesDesignedAt: SketchSize[];
  fill?: string;
}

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
  case?: string;
  tracking?: string;
  leading?: string;
  overflow?: string;
  wrap?: string;
  decoration?: string;
  opacity?: string;
  outline?: string;
  fill?: string;
  stroke?: string;
  backdrop?: string;
  turn?: string;
}

export interface PieceLayout {
  direction: 'row' | 'column';
  gap: string;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'between';
}

export interface PiecePins {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

export type PieceCopy =
  | { source: 'locale'; key: string }
  | { source: 'say-list'; key: string }
  | { source: 'new' };

export type PieceLinkOpen = 'view' | 'menu' | 'dialog';
export const PIECE_LINK_OPENS: readonly PieceLinkOpen[] = [
  'view',
  'menu',
  'dialog',
];

export interface PieceLink {
  frameId: string;
  open: PieceLinkOpen;
}

export interface PieceOrigin {
  widgetType: string;
  file?: string;
  at?: { x: number; y: number };
  path?: string;
}

interface PieceBase {
  id: string;
  frameId: string;
  parentId: string | null;
  order: number;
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

export interface BoxPiece extends PieceBase {
  kind: 'box';
  picture?: string;
}
export interface LinePiece extends PieceBase {
  kind: 'line';
}
export interface DividerPiece extends PieceBase {
  kind: 'divider';
}
export interface TextRun {
  text: string;
  style?: PieceStyle;
}
export interface TextPiece extends PieceBase {
  kind: 'text';
  text: string;
  copy: PieceCopy;
  runs?: TextRun[];
}
export interface IconPiece extends PieceBase {
  kind: 'icon';
  icon: string;
}
export type ShapeKind = 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow';
export const SHAPE_KINDS: readonly ShapeKind[] = [
  'ellipse',
  'triangle',
  'diamond',
  'line',
  'arrow',
];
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
export interface ShapePiece extends PieceBase {
  kind: 'shape';
  shape: ShapeKind;
  direction?: ShapeDirection;
  thickness?: number;
}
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
      pointers?: SketchPointer[];
      color?: string;
    }
  | {
      id: string;
      kind: 'arrow';
      x: number;
      y: number;
      toX: number;
      toY: number;
      text?: string;
      frameId?: string;
      pieceId?: string;
      thickness?: number;
      shaft?: number;
      head?: number;
      color?: string;
    };

export interface SketchPointer {
  x: number;
  y: number;
  frameId?: string;
  pieceId?: string;
}

export const COMPONENTS_COLLECTION = 'playground_components';

export const COMPONENT_FRAME_ID = 'component';

export const MAX_COMPONENT_PIECES = 400;

export interface SavedComponent {
  id: string;
  name: string;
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

export interface Sketch {
  id: string;
  schemaVersion: number;
  title: string;
  status: SketchStatus;
  builtPrUrl?: string;
  createdBy: SketchPerson;
  updatedBy: SketchPerson;
  createdAt: number;
  updatedAt: number;
  frames: SketchFrame[];
  pieces: SketchPiece[];
  instructions: SketchInstruction[];
  chosenFrameId?: string;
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

export const newSketchId = (): string => randomUUID();

const windowSide = (n: unknown): boolean =>
  typeof n === 'number' && Number.isFinite(n) && n >= 80 && n <= 4000;

const VIEW_ID = /^[a-z0-9-]{1,40}$/;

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

export const MAX_PICTURE = 40000;

export const SKETCH_PICTURE_BUDGET = 600_000;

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
const parsePicture = (v: unknown): { picture?: string } =>
  typeof v === 'string' &&
  /^data:image\/(svg\+xml|png|jpeg|webp)[;,]/.test(v) &&
  v.length <= MAX_PICTURE
    ? { picture: v }
    : {};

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

export function parseSketch(id: string, data: unknown): Sketch {
  const d = isObj(data) ? data : {};
  const frames = capBases(arr(d.frames).map(parseFrame).filter(isPresent));
  const frameIds = new Set(frames.map((f) => f.id));
  const pieces = arr(d.pieces)
    .map(parsePiece)
    .filter(isPresent)
    .filter((p) => frameIds.has(p.frameId));
  const pieceIds = new Map(pieces.map((p) => [p.id, p.frameId]));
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

export function childPieces(
  pieces: readonly SketchPiece[],
  frameId: string,
  parentId: string | null
): SketchPiece[] {
  return pieces
    .filter((p) => p.frameId === frameId && p.parentId === parentId)
    .sort((a, b) => a.order - b.order);
}
