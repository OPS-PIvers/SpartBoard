export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CenterHit =
  'self' | 'covered' | 'clipped' | 'scrolled' | 'offscreen';

export interface ControlInfo {
  path: string;
  label: string;
  box: Box;
  visibleBox: Box | null;
  nonScrollBox: Box | null;
  clippedByNonScroller: boolean;
  hiddenInScroller: boolean;
  centerHit: CenterHit;
  coveredBy: string | null;
  srOnly: boolean;
  transparent: boolean;
  nested: boolean;
}

export interface BackgroundLayer {
  color: string;
  image: string | null;
}

export interface TextInfo {
  path: string;
  text: string;
  box: Box;
  fontPx: number;
  fontWeight: number;
  nonScrollBox: Box | null;
  clippedByNonScroller: boolean;
  hiddenInScroller: boolean;
  truncated: boolean;
  overflowsOwnBox: boolean;
  color: string;
  layers: BackgroundLayer[];
}

export interface MediaInfo {
  path: string;
  box: Box;
  nonScrollBox: Box | null;
  clippedByNonScroller: boolean;
  clippedFraction: number;
}

export interface ScrollerInfo {
  path: string;
  box: Box;
  scrollHeight: number;
  clientHeight: number;
  scrollWidth: number;
  clientWidth: number;
  nested: boolean;
}

export interface StripInfo {
  side: string;
  samples: number;
  covered: number;
}

export interface FaceSnapshot {
  card: Box;
  viewport: { w: number; h: number };
  controls: ControlInfo[];
  texts: TextInfo[];
  media: MediaInfo[];
  scrollers: ScrollerInfo[];
  contentBox: Box | null;
  drag: { samples: number; draggable: number };
  strips: StripInfo[];
  toolbar: Box | null;
  faceText: string;
}

export interface CollectOptions {
  widgetId: string;
  dragBlockingSelector: string;
  interactiveSelector: string;
  controlSelector: string;
  gridCols: number;
  gridRows: number;
  maxHitTests: number;
}
