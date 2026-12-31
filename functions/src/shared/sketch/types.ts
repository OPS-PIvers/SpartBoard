import type { WidgetType } from '../widgetType';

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
      widgetType: WidgetType;
      fixture: SketchFixture;
      windowW?: number;
      windowH?: number;
      unpack?: WidgetUnpack;
      view?: string;
      toolbar?: boolean;
      clicks?: SketchPoint[];
      flags?: Record<string, boolean>;
    }
  | { kind: 'unpacked'; widgetType: WidgetType; fixture: SketchFixture };

export interface WidgetUnpack {
  state: 'open' | 'locked';
  fingerprint: string;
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
  widgetType: WidgetType;
  file?: string;
  at?: SketchPoint;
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
