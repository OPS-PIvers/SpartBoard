// Playground Sketch wire shape (docs/plans/UI_PLAYGROUND.md, ADR 0019); mirrored in functions/src/mcp/sketchTypes.ts.

import type { WidgetType } from '../types';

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
      widgetType: WidgetType;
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
      clicks?: SketchPoint[];
      /** Preview or feature switches set for this Frame only, by feature id; absent ones keep their default. */
      flags?: Record<string, boolean>;
    }
  | { kind: 'unpacked'; widgetType: WidgetType; fixture: SketchFixture };

/** S3: open shows editable Pieces; locked keeps edited Pieces as one picture. `fingerprint` is the Pieces as Unpack left them. */
export interface WidgetUnpack {
  state: 'open' | 'locked';
  fingerprint: string;
  /** The Pieces as Unpack left them, without pictures, to list what was changed from the live widget. */
  base?: SketchPiece[];
}

export interface SketchPoint {
  x: number;
  y: number;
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
  widgetType: WidgetType;
  /** Repo-relative file the markup came from, when known. */
  file?: string;
  /** Where the widget page drew this clickable part, so a Packed test can click the live widget there. */
  at?: SketchPoint;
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
