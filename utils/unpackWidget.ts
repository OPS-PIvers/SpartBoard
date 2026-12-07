// Playground Unpack (plan D28): turns a working widget's DOM into flat, editable Sketch Pieces.

import type { WidgetType } from '@/types';
import type {
  PieceCopy,
  PieceLayout,
  PieceOrigin,
  PieceStyle,
  SketchPiece,
  TextRun,
} from '@/types/sketch';
import { newSketchId } from '@/utils/sketch';
import { isClickable } from '@/utils/clickable';
import { readPieceMarker } from '@/utils/pieceMarker';
import { MAX_PICTURE, drawingUrl } from '@/utils/unpackPicture';
import {
  BOX_KEYS,
  ICON_KEYS,
  TEXT_KEYS,
  createStyleProbe,
  measureStyle,
  type MeasuredKey,
} from '@/utils/unpackMeasure';

export interface UnpackOptions {
  /** Matches on-screen text to its app string (utils/copyIndex). */
  matchCopy?: (text: string) => PieceCopy;
  /** The widget's own module, recorded on every Piece that isn't a shared component. */
  sourceFile?: string;
  /** Design pixels per CSS pixel inside the widget page; 1 when the widget is unscaled. */
  scale?: number;
  /** Stops a runaway widget from flooding the Sketch. */
  maxPieces?: number;
  newId?: () => string;
  /** Whether a component takes an `icon` prop; the first icon inside fills it. */
  hasIconProp?: (component: string) => boolean;
  /** Set to true when the Piece limit cut the widget short. */
  stats?: { truncated: boolean };
  /** Picks the lucide-react export that exists when an icon carries several names. */
  iconExists?: (name: string) => boolean;
  /** False keeps the widget's classes as read, without checking them against what it shows. */
  measure?: boolean;
  /** False places every Piece where it sits, so each one moves freely; rows and columns aren't kept. */
  flows?: boolean;
  /** 'parts' takes shared components apart too, as a named box of measured Pieces, so they keep the widget's look. */
  components?: 'pieces' | 'parts';
  /** Images and canvases already copied as data URLs (utils/unpackPicture). */
  pictures?: ReadonlyMap<Element, string>;
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'NOSCRIPT',
  'LINK',
  'META',
  'BR',
]);
// The widget window's resize corners and grab strips: hit areas, not part of the widget.
const WINDOW_HIT_AREAS = '.resize-handle, [data-inner-edge-strip]';

const MEDIA_TAGS: Record<string, string> = {
  IMG: 'Picture',
  PICTURE: 'Picture',
  CANVAS: 'Canvas',
  VIDEO: 'Video',
  IFRAME: 'Embedded page',
  INPUT: 'Field',
  TEXTAREA: 'Text box',
  SELECT: 'List',
};

const NON_COLOR_BG =
  /^bg-(cover|contain|auto|center|top|bottom|left|right|no-repeat|repeat.*|fixed|local|scroll|clip-.*|origin-.*|blend-.*|size-.*|position-.*|gradient-.*|linear-.*|radial-.*|conic-.*|none)$/;
const TEXT_SIZE =
  /^text-(xxxs|xxs|xs|sm|base|lg|xl|\dxl|\[(length:|calc|clamp|min\(|max\(|var\(--text|\d).*\])$/;
const TEXT_ALIGN = /^text-(left|center|right|justify|start|end)$/;
const TEXT_NOT_COLOR = /^text-(ellipsis|clip|wrap|nowrap|balance|pretty)$/;
const WEIGHT =
  /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/;
const CASE = /^(uppercase|lowercase|capitalize|normal-case)$/;

const PX_TEXT_SIZES: [number, string][] = [
  [8, 'text-xxxs'],
  [10, 'text-xxs'],
  [12, 'text-xs'],
  [14, 'text-sm'],
  [16, 'text-base'],
  [18, 'text-lg'],
  [20, 'text-xl'],
  [24, 'text-2xl'],
  [30, 'text-3xl'],
  [36, 'text-4xl'],
  [48, 'text-5xl'],
  [60, 'text-6xl'],
  [72, 'text-7xl'],
  [96, 'text-8xl'],
  [128, 'text-9xl'],
];
const WEIGHT_NAMES: Record<string, string> = {
  '100': 'font-thin',
  '200': 'font-extralight',
  '300': 'font-light',
  '400': 'font-normal',
  '500': 'font-medium',
  '600': 'font-semibold',
  '700': 'font-bold',
  '800': 'font-extrabold',
  '900': 'font-black',
};

const classTokens = (el: Element): string[] =>
  (el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter(
      (c) =>
        c &&
        !c.replace(/\[[^\]]*\]/g, '').includes(':') &&
        !c.startsWith('lucide')
    );

const joinMatches = (tokens: string[], re: RegExp): string | undefined => {
  const hit = tokens.filter((t) => re.test(t));
  return hit.length ? hit.join(' ') : undefined;
};
const lastMatch = (tokens: string[], re: RegExp): string | undefined =>
  tokens.filter((t) => re.test(t)).pop();

/** Buckets an element's own Tailwind classes into the Sketch's style keys. */
export function styleFromClasses(tokens: string[]): PieceStyle {
  const style: PieceStyle = {
    bg: tokens.filter((t) => /^bg-/.test(t) && !NON_COLOR_BG.test(t)).pop(),
    border: joinMatches(tokens, /^border(-(?!collapse|separate|spacing).*)?$/),
    radius: joinMatches(tokens, /^rounded/),
    shadow: joinMatches(tokens, /^shadow/),
    padding: joinMatches(tokens, /^p[xytrblse]?-/),
    textSize: lastMatch(tokens, TEXT_SIZE),
    align: lastMatch(tokens, TEXT_ALIGN),
    textColor: tokens
      .filter(
        (t) =>
          /^text-/.test(t) &&
          !TEXT_SIZE.test(t) &&
          !TEXT_ALIGN.test(t) &&
          !TEXT_NOT_COLOR.test(t)
      )
      .pop(),
    weight: lastMatch(tokens, WEIGHT),
    font: tokens.filter((t) => /^font-/.test(t) && !WEIGHT.test(t)).pop(),
    case: lastMatch(tokens, CASE),
    tracking: lastMatch(tokens, /^tracking-/),
    leading: lastMatch(tokens, /^leading-/),
    wrap: lastMatch(
      tokens,
      /^(truncate|whitespace-(nowrap|pre|pre-line|pre-wrap)|line-clamp-\d+|break-(words|all))$/
    ),
    decoration: joinMatches(tokens, /^(line-through|underline|italic)$/),
    overflow: joinMatches(
      tokens,
      /^overflow(-[xy])?-(hidden|clip|auto|scroll)$/
    ),
  };
  for (const k of Object.keys(style) as (keyof PieceStyle)[]) {
    if (!style[k]) delete style[k];
  }
  return style;
}

/** A computed colour as a Tailwind arbitrary-value class body, e.g. `[rgb(1,2,3)]`. */
const arbitrary = (value: string): string =>
  `[${value.replace(/\s*,\s*/g, ',').replace(/\s+/g, '_')}]`;

/** An element's classes, plus colours its inline style sets (widget accents), as arbitrary-value classes. */
const ownStyle = (el: Element, cs: CSSStyleDeclaration): PieceStyle => {
  const style = styleFromClasses(classTokens(el));
  const inline = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
  if (
    !style.bg &&
    inline?.backgroundColor &&
    !isTransparent(cs.backgroundColor)
  ) {
    style.bg = `bg-${arbitrary(cs.backgroundColor)}`;
  }
  if (!style.textColor && inline?.color) {
    style.textColor = `text-${arbitrary(cs.color)}`;
  }
  if (!inline) return style;
  // Widgets set these inline too; record the matching Tailwind class.
  const clamp = parseInt(inline.getPropertyValue('-webkit-line-clamp'), 10);
  if (!style.wrap && clamp > 0) style.wrap = `line-clamp-${clamp}`;
  else if (!style.wrap && inline.whiteSpace === 'nowrap') {
    style.wrap = 'whitespace-nowrap';
  }
  if (
    !style.decoration &&
    /line-through|underline/.test(inline.textDecoration)
  ) {
    style.decoration = inline.textDecoration.includes('line-through')
      ? 'line-through'
      : 'underline';
  }
  if (
    !style.overflow &&
    ['hidden', 'clip', 'auto', 'scroll'].includes(inline.overflow)
  ) {
    style.overflow = `overflow-${inline.overflow}`;
  }
  return style;
};

const hundredths = (v: number): number => Math.round(v * 100) / 100;
const hundredthsUp = (v: number): number => Math.ceil(v * 100 - 1e-6) / 100;

const nearestTextSize = (px: number): string =>
  PX_TEXT_SIZES.reduce((best, cur) =>
    Math.abs(cur[0] - px) < Math.abs(best[0] - px) ? cur : best
  )[1];

const isTransparent = (color: string): boolean =>
  !color ||
  color === 'transparent' ||
  /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(color) ||
  /\/\s*0(\.0+)?%?\)$/.test(color);

/** The class that cuts text short the way the widget does: an ellipsis or a line clamp. */
const cutShort = (cs: CSSStyleDeclaration): string | undefined => {
  const clips = ['hidden', 'clip'].includes(cs.overflowX);
  if (cs.textOverflow === 'ellipsis' && clips && cs.whiteSpace === 'nowrap')
    return 'truncate';
  const clamp = parseInt(cs.getPropertyValue('-webkit-line-clamp'), 10);
  return clamp > 0 ? `line-clamp-${clamp}` : undefined;
};

const hasOutline = (cs: CSSStyleDeclaration): boolean =>
  !!cs.outlineStyle &&
  cs.outlineStyle !== 'none' &&
  cs.outlineStyle !== 'auto' &&
  parseFloat(cs.outlineWidth) > 0;

const hasVisualBox = (el: Element, cs: CSSStyleDeclaration): boolean =>
  !isTransparent(cs.backgroundColor) ||
  (cs.backgroundImage !== '' && cs.backgroundImage !== 'none') ||
  ['Top', 'Right', 'Bottom', 'Left'].some(
    (side) =>
      parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) >
        0 &&
      cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none'
  ) ||
  (cs.boxShadow !== '' && !/\bnone\b/.test(cs.boxShadow)) ||
  hasOutline(cs) ||
  classTokens(el).some((t) => /^(bg-|border|shadow)/.test(t));

/** A drawing (a QR code, a timer ring) as a standalone SVG, when it fits a Piece's picture. */
const drawingOf = (
  el: Element,
  cs: CSSStyleDeclaration
): { picture?: string } => {
  const url = drawingUrl(el, cs);
  return url && url.length <= MAX_PICTURE ? { picture: url } : {};
};

// Boxes whose children flow as lines of text; a flex or grid box makes each child its own item.
const FLOW_BOX =
  /^(block|inline-block|list-item|flow-root|table-cell|table-caption)$/;

const ALIGN: Record<string, PieceLayout['align']> = {
  center: 'center',
  'flex-end': 'end',
  end: 'end',
  stretch: 'stretch',
  normal: 'stretch',
  'flex-start': 'start',
  start: 'start',
};
const JUSTIFY: Record<string, PieceLayout['justify']> = {
  center: 'center',
  'flex-end': 'end',
  end: 'end',
  'space-between': 'between',
  between: 'between',
  'flex-start': 'start',
  start: 'start',
};

const layoutFor = (
  el: Element,
  cs: CSSStyleDeclaration
): PieceLayout | undefined => {
  const tokens = classTokens(el);
  const flexClass = tokens.some((t) => t === 'flex' || t === 'inline-flex');
  if (!flexClass && cs.display !== 'flex' && cs.display !== 'inline-flex') {
    return undefined;
  }
  const colClass = tokens.some(
    (t) => t === 'flex-col' || t === 'flex-col-reverse'
  );
  const direction =
    colClass || cs.flexDirection.startsWith('column') ? 'column' : 'row';
  const gapClass = lastMatch(tokens, /^gap-(?![xy]-)/);
  const gapPx = parseFloat(direction === 'row' ? cs.columnGap : cs.rowGap);
  const gap =
    gapClass ??
    (Number.isFinite(gapPx) && gapPx > 0
      ? `gap-${Math.round(gapPx / 4)}`
      : 'gap-0');
  const itemsClass = lastMatch(tokens, /^items-/)?.slice('items-'.length);
  const justifyClass = lastMatch(tokens, /^justify-/)?.slice('justify-'.length);
  return {
    direction,
    gap,
    align: ALIGN[itemsClass ?? cs.alignItems] ?? 'stretch',
    justify: JUSTIFY[justifyClass ?? cs.justifyContent] ?? 'start',
  };
};

/** True when a flex box redraws the children where they are now: in order, from the padding edge, one gap apart. */
const flowsInPlace = (
  children: readonly { rect: Rect }[],
  layout: PieceLayout,
  box: Rect,
  cs: CSSStyleDeclaration
): boolean => {
  const px = (v: string) => parseFloat(v) || 0;
  const row = layout.direction === 'row';
  const mainStart = row
    ? box.left + px(cs.borderLeftWidth) + px(cs.paddingLeft)
    : box.top + px(cs.borderTopWidth) + px(cs.paddingTop);
  const crossStart = row
    ? box.top + px(cs.borderTopWidth) + px(cs.paddingTop)
    : box.left + px(cs.borderLeftWidth) + px(cs.paddingLeft);
  const gapCss = parseFloat(row ? cs.columnGap : cs.rowGap);
  const gapClass = /^gap-(\d+(?:\.\d+)?)$/.exec(layout.gap);
  const gap = Number.isFinite(gapCss)
    ? gapCss
    : gapClass
      ? Number(gapClass[1]) * 4
      : 0;
  const checkMain = layout.justify === 'start' || layout.justify === undefined;
  const checkCross = layout.align === 'start' || layout.align === 'stretch';
  let at = mainStart;
  return children.every((c, i) => {
    const main = row ? c.rect.left : c.rect.top;
    const cross = row ? c.rect.top : c.rect.left;
    const size = row ? c.rect.width : c.rect.height;
    if (i > 0) {
      const prev = children[i - 1].rect;
      const prevEnd = row ? prev.left + prev.width : prev.top + prev.height;
      if (main < prevEnd - 1) return false;
    }
    if (checkMain && Math.abs(main - at) > 2) return false;
    if (checkCross && Math.abs(cross - crossStart) > 2) return false;
    at = main + size + gap;
    return true;
  });
};

/** The lucide-react export an icon came from; its classes list the name and older aliases. */
const lucideName = (
  el: Element,
  iconExists?: (name: string) => boolean
): string | undefined => {
  const names = (el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter((c) => c.startsWith('lucide-'))
    .map((c) =>
      c
        .slice('lucide-'.length)
        .split('-')
        .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
        .join('')
    )
    .sort((a, b) => b.length - a.length);
  return (iconExists ? names.find(iconExists) : undefined) ?? names[0];
};

const directText = (el: Element): Text[] =>
  Array.from(el.childNodes).filter(
    (n): n is Text => n.nodeType === 3 && (n.textContent ?? '').trim() !== ''
  );

const cleanText = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Screen-reader-only text never shows, so it never becomes a Piece or a label. */
const isScreenReaderOnly = (el: Element): boolean =>
  classTokens(el).includes('sr-only');

/** The text a person sees inside an element, skipping hidden and screen-reader-only parts. */
const visibleText = (el: Element, view: Window): string => {
  const parts: string[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    if (isScreenReaderOnly(child) || SKIP_TAGS.has(child.tagName.toUpperCase()))
      return;
    const cs = view.getComputedStyle(child);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    child.childNodes.forEach(visit);
  };
  el.childNodes.forEach(visit);
  return cleanText(parts.join(''));
};

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const intersects = (a: Rect, b: Rect): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

const inside = (a: Rect, b: Rect): boolean =>
  a.left >= b.left - 0.5 &&
  a.top >= b.top - 0.5 &&
  a.left + a.width <= b.left + b.width + 0.5 &&
  a.top + a.height <= b.top + b.height + 0.5;

const intersection = (a: Rect, b: Rect): Rect => {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
    height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
  };
};

/** Pointer-events none set on the element itself, not inherited from a container. */
const ownPointerEventsNone = (el: Element): boolean =>
  classTokens(el).includes('pointer-events-none') ||
  (el as HTMLElement).style?.pointerEvents === 'none';

/** True when an element fills its parent, inside or over a thin border. */
const coversParent = (el: Element, rect: Rect): boolean => {
  const up = el.parentElement?.getBoundingClientRect();
  const near = (a: number, b: number) => Math.abs(a - b) <= 4;
  return (
    !!up &&
    near(up.left, rect.left) &&
    near(up.top, rect.top) &&
    near(up.width, rect.width) &&
    near(up.height, rect.height)
  );
};

type Draft = DraftBody & {
  /** A shared component taken apart: its name and file. */
  name?: string;
  file?: string;
  /** The page point of the clickable element this part draws. */
  at?: { x: number; y: number };
  /** The element this part was read from, so Preview can find it again on the live widget. */
  el?: Element;
  /** Which of the element's child nodes held this text, or -1 for the text inside its painted box. */
  node?: number;
};
/** Credits a taken-apart component's inner Pieces to its file, unless a nested component already claimed them. */
const fromFile = (d: Draft, file: string): Draft => {
  if (d.file) return d;
  return d.kind === 'box' || d.kind === 'divider'
    ? { ...d, file, children: d.children.map((c) => fromFile(c, file)) }
    : { ...d, file };
};
type DraftBody =
  | {
      kind: 'box' | 'divider';
      rect: Rect;
      style: PieceStyle;
      layout?: PieceLayout;
      children: Draft[];
      visual: boolean;
      /** Border widths, which absolutely placed children sit inside. */
      inset?: { left: number; top: number };
      picture?: string;
    }
  | {
      kind: 'text';
      rect: Rect;
      style: PieceStyle;
      text: string;
      runs?: TextRun[];
      children: [];
    }
  | { kind: 'icon'; rect: Rect; style: PieceStyle; icon: string; children: [] }
  | {
      kind: 'component';
      rect: Rect;
      component: string;
      props: Record<string, string | number | boolean | null>;
      children: [];
    };

const DATE_FIELDS = ['date', 'time', 'datetime-local'];

/** A date or time field's value as the browser shows it in US English, such as 12/06/2026 or 05:32 PM. */
export const dateFieldText = (type: string, value: string): string => {
  const [, y, mo, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(value) ?? [];
  const [, h, mi] = /(?:^|T)(\d{2}):(\d{2})/.exec(value) ?? [];
  const date = y ? `${mo}/${d}/${y}` : '';
  const hour = Number(h);
  const time = h
    ? `${String(hour % 12 || 12).padStart(2, '0')}:${mi} ${hour < 12 ? 'AM' : 'PM'}`
    : '';
  if (type === 'date') return date;
  if (type === 'time') return time;
  return date && time ? `${date}, ${time}` : '';
};

/** Walks a working widget's DOM and returns flat Pieces for one Frame, root first. */
/** Steps from `from` (or the body, marked by a leading slash) down to `el`, as index plus tag per level; undefined when `el` is outside the body. */
export function elementPath(
  el: Element,
  from: Element | null,
  body: Element
): string | undefined {
  const steps: string[] = [];
  let at: Element | null = el;
  while (at && at !== from && at !== body) {
    const parent: Element | null = at.parentElement;
    if (!parent) return undefined;
    steps.push(
      `${Array.prototype.indexOf.call(parent.children, at)}${at.localName}`
    );
    at = parent;
  }
  if (!at) return undefined;
  const rel = steps.reverse().join('/');
  return at === body && from !== body ? `/${rel}` : rel;
}

export function unpackWidget(
  root: HTMLElement,
  frameId: string,
  widgetType: WidgetType,
  options: UnpackOptions = {}
): SketchPiece[] {
  const view = root.ownerDocument.defaultView;
  if (!view) return [];
  const scale = options.scale && options.scale > 0 ? options.scale : 1;
  const maxPieces = options.maxPieces ?? 800;
  const newId = options.newId ?? newSketchId;
  const matchCopy = options.matchCopy ?? (() => ({ source: 'new' }) as const);
  let budget = maxPieces;
  const rootBox = root.getBoundingClientRect();
  // A transform-scaled widget reports pre-transform font sizes; positions are already scaled.
  const visualScale =
    root.offsetWidth > 0 && rootBox.width > 0
      ? rootBox.width / root.offsetWidth
      : 1;

  // A part scaled inside the widget (a zoomed slide) reads its own scale; the rest use the widget's.
  const ownScale = new WeakMap<CSSStyleDeclaration, number>();
  // A turned or slanted part's linear transform, or null for none or a plain scale.
  const turnOf = (cs: CSSStyleDeclaration): DOMMatrix | null => {
    if (typeof DOMMatrix === 'undefined') return null;
    // CSS turns by rotate, then scale, then transform (Tailwind 4 sets the first two on their own).
    const deg = /^(-?[\d.]+)deg$/.exec(cs.rotate ?? '');
    const sc = (cs.scale ?? 'none').split(/\s+/).map(Number);
    const hasTransform = !!cs.transform && cs.transform !== 'none';
    if (!deg && !hasTransform) return null;
    let m = new DOMMatrix();
    if (deg) m = m.rotate(Number(deg[1]));
    if (sc.length && sc.every(Number.isFinite))
      m = m.scale(sc[0], sc[1] ?? sc[0]);
    if (hasTransform) m = m.multiply(new DOMMatrix(cs.transform));
    return m.is2D && (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6) ? m : null;
  };
  // A turned leaf keeps its own size and takes its turn as style, centred where it shows.
  const turned = (
    el: Element,
    cs: CSSStyleDeclaration,
    drafts: Draft[]
  ): Draft[] => {
    const m = turnOf(cs);
    const one = drafts[0];
    const ow = (el as HTMLElement).offsetWidth;
    const oh = (el as HTMLElement).offsetHeight;
    if (!m || drafts.length !== 1 || one.children.length || !ow || !oh)
      return drafts;
    if (one.kind !== 'box' && one.kind !== 'text') return drafts;
    // A copied picture already shows the turn.
    if (one.kind === 'box' && one.picture) return drafts;
    const sx = Math.hypot(m.a, m.b);
    if (!sx) return drafts;
    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    const sy = (m.a * m.d - m.b * m.c) / sx;
    const skew =
      (Math.atan((m.a * m.c + m.b * m.d) / (sx * sx)) * 180) / Math.PI;
    const n = (v: number) => Math.round(v * 1000) / 1000;
    const turn = [
      `rotate-[${n(angle)}deg]`,
      n(sx) !== 1 || n(sy) !== 1 ? `scale-[${n(sx)}_${n(sy)}]` : '',
      n(skew) ? `skew-x-[${n(skew)}deg]` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const r = el.getBoundingClientRect();
    // The part's own size, at the scale its parent is shown at.
    const p = el.parentElement;
    const k =
      p && p.offsetWidth > 0
        ? p.getBoundingClientRect().width / p.offsetWidth
        : vs(cs);
    const w = ow * k;
    const h = oh * k;
    return [
      {
        ...one,
        rect: {
          left: r.left + r.width / 2 - w / 2,
          top: r.top + r.height / 2 - h / 2,
          width: w,
          height: h,
        },
        style: { ...one.style, turn },
      },
    ];
  };
  const noteScale = (el: Element, cs: CSSStyleDeclaration, r: DOMRect) => {
    const w = (el as HTMLElement).offsetWidth;
    if (!w || w < 20 || !(r.width > 0) || turnOf(cs)) return;
    const s = r.width / w;
    if (Math.abs(s - visualScale) > 0.02) ownScale.set(cs, s);
  };
  const vs = (cs: CSSStyleDeclaration): number =>
    ownScale.get(cs) ?? visualScale;
  const probe =
    options.measure === false ? null : createStyleProbe(root.ownerDocument);
  const measure = (
    candidate: PieceStyle,
    cs: CSSStyleDeclaration,
    keys: readonly MeasuredKey[]
  ): PieceStyle =>
    probe
      ? measureStyle(candidate, cs, keys, probe, vs(cs) / scale)
      : candidate;

  // A text run's box is its glyphs; a drawn block adds the line's leading, so grow the box to match.
  const lineBoxes = (
    r: Rect,
    firstLine: number | undefined,
    cs: CSSStyleDeclaration
  ): Rect => {
    const lh = parseFloat(cs.lineHeight) * vs(cs);
    if (!probe || !firstLine || !Number.isFinite(lh)) return r;
    const extra = lh - firstLine;
    return { ...r, top: r.top - extra / 2, height: r.height + extra };
  };
  // The back of a flip card: its turns add up to showing its reverse side.
  const facesAway = (el: Element): boolean => {
    if (typeof DOMMatrix === 'undefined') return false;
    let m = new DOMMatrix();
    for (
      let up: Element | null = el;
      up && up !== root.parentElement;
      up = up.parentElement
    ) {
      const t = view.getComputedStyle(up).transform;
      if (t && t !== 'none') m = new DOMMatrix(t).multiply(m);
    }
    return m.m33 < 0;
  };
  // A button, or a table cell set to middle, centres its lines.
  const centresText = (el: Element, cs: CSSStyleDeclaration): boolean =>
    el.tagName.toUpperCase() === 'BUTTON' ||
    (cs.display === 'table-cell' && cs.verticalAlign === 'middle');
  // Lone text in a block box starts at the content edge (a button centres it); glyph boxes don't say where its lines start.
  const flowLines = (
    el: Element,
    cs: CSSStyleDeclaration,
    box: Rect,
    range: Range,
    glyphs: Rect
  ): Rect => {
    const lh = parseFloat(cs.lineHeight) * vs(cs);
    if (!probe || !FLOW_BOX.test(cs.display) || !Number.isFinite(lh))
      return lineBoxes(glyphs, firstRect(range), cs);
    const lines = new Set(
      Array.from(range.getClientRects())
        .filter((r) => r.width > 0)
        .map((r) => Math.round(r.top))
    ).size;
    const px = (v: string) => (parseFloat(v) || 0) * vs(cs);
    const top = box.top + px(cs.borderTopWidth) + px(cs.paddingTop);
    const inner =
      box.height -
      px(cs.borderTopWidth) -
      px(cs.paddingTop) -
      px(cs.paddingBottom) -
      px(cs.borderBottomWidth);
    const height = Math.max(1, lines) * lh;
    const centred = centresText(el, cs);
    return {
      ...glyphs,
      top: centred ? top + Math.max(0, (inner - height) / 2) : top,
      height,
    };
  };
  const firstRect = (target: Range | Element): number | undefined =>
    typeof target.getClientRects === 'function'
      ? Array.from(target.getClientRects()).find((x) => x.height > 0)?.height
      : undefined;

  const styleCache = new Map<Element, PieceStyle>();
  const cachedStyle = (el: Element): PieceStyle => {
    let hit = styleCache.get(el);
    if (!hit) {
      hit = ownStyle(el, view.getComputedStyle(el));
      styleCache.set(el, hit);
    }
    return hit;
  };
  const INHERITED: (keyof PieceStyle)[] = [
    'decoration',
    'textColor',
    'font',
    'align',
    'case',
    'tracking',
    'leading',
  ];

  // Text keeps the look it inherits from the widget page, since Pieces may not be nested the same way.
  const isOneLine = (node: Node): boolean => {
    const range = root.ownerDocument.createRange();
    range.selectNodeContents(node);
    if (typeof range.getClientRects !== 'function') return false;
    const tops = new Set(
      Array.from(range.getClientRects())
        .filter((r) => r.width > 0)
        .map((r) => Math.round(r.top))
    );
    return tops.size === 1;
  };

  const textStyle = (
    el: Element,
    cs: CSSStyleDeclaration,
    run: Node
  ): PieceStyle => {
    const own: PieceStyle = { ...cachedStyle(el) };
    for (
      let up = el.parentElement;
      up && up.tagName !== 'BODY';
      up = up.parentElement
    ) {
      const s = cachedStyle(up);
      for (const k of INHERITED) if (!own[k] && s[k]) own[k] = s[k];
    }
    const out: PieceStyle = {
      textColor: own.textColor,
      textSize:
        own.textSize ??
        nearestTextSize(((parseFloat(cs.fontSize) || 16) * vs(cs)) / scale),
      weight: own.weight ?? WEIGHT_NAMES[cs.fontWeight],
      font: own.font,
      align: own.align,
      case: own.case,
      tracking: own.tracking,
      leading: own.leading,
      wrap:
        own.wrap ??
        cutShort(cs) ??
        (cs.whiteSpace === 'nowrap' || isOneLine(run)
          ? 'whitespace-nowrap'
          : undefined),
      decoration: own.decoration,
    };
    for (const key of Object.keys(out) as (keyof PieceStyle)[]) {
      if (!out[key]) delete out[key];
    }
    const measured = measure(out, cs, TEXT_KEYS);
    // Measured text keeps its glyphs past a rounded box edge, as the widget does.
    if (
      probe &&
      !measured.overflow &&
      !/truncate|line-clamp/.test(out.wrap ?? '')
    )
      measured.overflow = 'overflow-visible';
    return measured;
  };

  // Wrapped text that mixes looks (a bold phrase in a sentence) stays one Piece, so it wraps as the widget does.
  const RUN_KEYS: readonly MeasuredKey[] = [
    'textColor',
    'textSize',
    'weight',
    'font',
    'tracking',
    'leading',
    'case',
  ];
  const inlineOnly = (el: Element, cs: CSSStyleDeclaration): boolean => {
    if (
      !FLOW_BOX.test(cs.display) ||
      classTokens(el).some((t) => /^(inline-)?(flex|grid)$/.test(t))
    )
      return false;
    // Mixed means text under two different elements, or a line break; one styled span alone stays its own Piece.
    let breaks = false;
    const holders = new Set<Element>();
    const ok = (node: Element): boolean => {
      if (directText(node).length) holders.add(node);
      return Array.from(node.children).every((c) => {
        const tag = c.tagName.toUpperCase();
        if (tag === 'BR') return (breaks = true);
        if (SKIP_TAGS.has(tag) || isScreenReaderOnly(c)) return true;
        const ccs = view.getComputedStyle(c);
        if (ccs.display === 'none' || ccs.visibility === 'hidden') return true;
        if (ccs.display !== 'inline' || tag === 'SVG' || MEDIA_TAGS[tag])
          return false;
        if (readPieceMarker(c)) return false;
        return ok(c);
      });
    };
    return (
      ok(el) && (holders.size > 1 || breaks) && visibleText(el, view) !== ''
    );
  };
  const runLook = (
    p: Element,
    el: Element,
    base: PieceStyle,
    cs: CSSStyleDeclaration
  ): PieceStyle | undefined => {
    if (p === el) return undefined;
    const pcs = view.getComputedStyle(p);
    // A run reads at its line's scale.
    const lineScale = ownScale.get(cs);
    if (lineScale) ownScale.set(pcs, lineScale);
    // Measured the same way as the line, so only real differences count.
    const candidate: PieceStyle = {};
    if (!probe) {
      const classes = styleFromClasses(classTokens(p));
      for (const key of RUN_KEYS)
        if (classes[key]) candidate[key] = classes[key];
    }
    const own = measure(candidate, pcs, RUN_KEYS);
    const out: PieceStyle = {};
    for (const key of RUN_KEYS) {
      if (own[key] !== base[key]) {
        const v = own[key];
        if (v) out[key] = v;
      }
    }
    const deco = new Set<string>();
    if (pcs.fontStyle === 'italic' && base.decoration !== 'italic')
      deco.add('italic');
    for (let up: Element | null = p; up && up !== el; up = up.parentElement) {
      const line = view.getComputedStyle(up).textDecorationLine;
      if (line.includes('underline')) deco.add('underline');
      if (line.includes('line-through')) deco.add('line-through');
    }
    if (deco.size) out.decoration = [...deco].join(' ');
    if (hasVisualBox(p, pcs)) {
      Object.assign(
        out,
        measure(styleFromClasses(classTokens(p)), pcs, [
          'bg',
          'border',
          'radius',
          'padding',
        ])
      );
    }
    return Object.keys(out).length ? out : undefined;
  };
  const textRuns = (
    el: Element,
    cs: CSSStyleDeclaration
  ): { text: string; runs: TextRun[] } => {
    const base = measure({}, cs, RUN_KEYS);
    const keepSpaces = /^(pre|pre-wrap|break-spaces)$/.test(cs.whiteSpace);
    const raw: { text: string; style?: PieceStyle }[] = [];
    const looks = new Map<Element, PieceStyle | undefined>();
    const lookOf = (p: Element) => {
      if (!looks.has(p)) looks.set(p, runLook(p, el, base, cs));
      return looks.get(p);
    };
    const visit = (node: Node) => {
      if (node.nodeType === 3) {
        const parent = node.parentElement ?? el;
        if (
          parent !== el &&
          view.getComputedStyle(parent).visibility === 'hidden'
        )
          return;
        raw.push({ text: node.textContent ?? '', style: lookOf(parent) });
        return;
      }
      if (node.nodeType !== 1) return;
      const c = node as Element;
      const tag = c.tagName.toUpperCase();
      if (tag === 'BR') {
        raw.push({ text: '\n', style: undefined });
        return;
      }
      if (SKIP_TAGS.has(tag) || isScreenReaderOnly(c)) return;
      if (view.getComputedStyle(c).display === 'none') return;
      c.childNodes.forEach(visit);
    };
    el.childNodes.forEach(visit);
    const runs: TextRun[] = [];
    let text = '';
    for (const r of raw) {
      let t =
        keepSpaces || r.text === '\n' ? r.text : r.text.replace(/\s+/g, ' ');
      if (!keepSpaces && (text === '' || /[ \n]$/.test(text)))
        t = t.replace(/^ /, '');
      if (!t) continue;
      text += t;
      const last = runs[runs.length - 1];
      if (last && JSON.stringify(last.style) === JSON.stringify(r.style))
        last.text += t;
      else runs.push(r.style ? { text: t, style: r.style } : { text: t });
    }
    if (!keepSpaces) {
      while (runs.length && / $/.test(runs[runs.length - 1].text)) {
        const last = runs[runs.length - 1];
        last.text = last.text.replace(/ +$/, '');
        if (!last.text) runs.pop();
      }
      text = runs.map((r) => r.text).join('');
    }
    // Past 200 runs the Sketch keeps plain text.
    return { text, runs: runs.length <= 200 ? runs : [] };
  };

  const contentBox = (cs: CSSStyleDeclaration, box: Rect): Rect => {
    const px = (v: string) => (parseFloat(v) || 0) * vs(cs);
    const left = px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const top = px(cs.borderTopWidth) + px(cs.paddingTop);
    return {
      left: box.left + left,
      top: box.top + top,
      width: Math.max(
        0,
        box.width - left - px(cs.paddingRight) - px(cs.borderRightWidth)
      ),
      height: Math.max(
        0,
        box.height - top - px(cs.paddingBottom) - px(cs.borderBottomWidth)
      ),
    };
  };

  // The words a field shows: its value, its chosen option, or its placeholder in the placeholder's colour.
  const fieldWords = (
    el: Element,
    cs: CSSStyleDeclaration,
    box: Rect
  ): Draft | null => {
    const tag = el.tagName.toUpperCase();
    const field = el as HTMLInputElement;
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (
      tag === 'INPUT' &&
      ![
        'text',
        'search',
        'email',
        'url',
        'tel',
        'number',
        'password',
        '',
        ...DATE_FIELDS,
      ].includes(type)
    )
      return null;
    if (!['SELECT', 'INPUT', 'TEXTAREA'].includes(tag)) return null;
    const value =
      tag === 'SELECT'
        ? ((el as HTMLSelectElement).selectedOptions?.[0]?.text ?? '')
        : DATE_FIELDS.includes(type)
          ? dateFieldText(type, field.value ?? '')
          : (field.value ?? '');
    const text = type === 'password' ? '•'.repeat(value.length) : value;
    const placeholder = !text ? (el.getAttribute('placeholder') ?? '') : '';
    const shown =
      tag === 'TEXTAREA' && text
        ? text.replace(/\s+$/, '')
        : cleanText(text || placeholder);
    if (!shown) return null;
    const style = textStyle(el, cs, el);
    if (placeholder) {
      const ph = view.getComputedStyle(el, '::placeholder');
      const color = measure({}, ph, ['textColor']).textColor;
      if (color) style.textColor = color;
    }
    const inner = contentBox(cs, box);
    const lh = parseFloat(cs.lineHeight) * vs(cs);
    const line = Number.isFinite(lh) ? lh : inner.height;
    const multi = tag === 'TEXTAREA';
    // A list shows a long choice cut short with an ellipsis.
    style.wrap = multi
      ? undefined
      : tag === 'SELECT'
        ? 'truncate'
        : 'whitespace-nowrap';
    style.overflow = 'overflow-hidden';
    if (!style.wrap) delete style.wrap;
    return {
      kind: 'text',
      // A one-line field centres its line; a text box starts at the top.
      rect: multi
        ? inner
        : {
            ...inner,
            top: inner.top + Math.max(0, (inner.height - line) / 2),
            height: Math.min(line, inner.height) || line,
          },
      text: shown,
      style,
      children: [],
    };
  };

  // A checkbox or radio: a styled one reads as its box; the browser's own is drawn the way the browser draws it.
  const choice = (
    el: HTMLInputElement,
    cs: CSSStyleDeclaration,
    rect: Rect,
    type: string
  ): Draft => {
    const name = `${type === 'radio' ? 'Radio' : 'Checkbox'}${el.checked ? ': checked' : ''}`;
    const own = measure(styleFromClasses(classTokens(el)), cs, BOX_KEYS);
    if (cs.appearance === 'none' || !probe)
      return {
        kind: 'box',
        name,
        rect,
        style: own,
        children: [],
        visual: true,
      };
    const accent =
      cs.accentColor && cs.accentColor !== 'auto'
        ? cs.accentColor
        : 'rgb(0,117,255)';
    const round = type === 'radio' ? 'rounded-[9999px]' : 'rounded-[2px]';
    const style: PieceStyle = el.checked
      ? {
          bg: `bg-${arbitrary(accent)}`,
          border: `border-[1px] border-${arbitrary(accent)}`,
          radius: round,
        }
      : {
          bg: 'bg-[rgb(255,255,255)]',
          border: 'border-[1px] border-[rgb(118,118,118)]',
          radius: round,
        };
    const mark: Draft[] = !el.checked
      ? []
      : type === 'radio'
        ? [
            {
              kind: 'box',
              rect: {
                left: rect.left + rect.width * 0.3,
                top: rect.top + rect.height * 0.3,
                width: rect.width * 0.4,
                height: rect.height * 0.4,
              },
              style: { bg: 'bg-[rgb(255,255,255)]', radius: round },
              children: [],
              visual: true,
            },
          ]
        : [
            {
              kind: 'icon',
              rect,
              icon: 'Check',
              style: {
                textColor: 'text-[rgb(255,255,255)]',
                stroke: 'stroke-[4px]',
              },
              children: [],
            },
          ];
    budget -= mark.length;
    return {
      kind: 'box',
      name,
      rect,
      style: { ...own, ...style },
      children: mark,
      visual: true,
      inset: { left: 1, top: 1 },
    };
  };

  // Icons draw with their stroke colour, which a stroke class can set apart from the text colour.
  const iconLook = (s: PieceStyle, cs: CSSStyleDeclaration): PieceStyle => {
    const out = measure(
      s.textColor ? { textColor: s.textColor } : {},
      cs,
      ICON_KEYS
    );
    if (probe && /^(rgb|oklch|oklab|hsl|lab|lch|color)\(/.test(cs.stroke)) {
      if (cs.stroke.replace(/\s/g, '') !== cs.color.replace(/\s/g, ''))
        out.textColor = `text-${arbitrary(cs.stroke)}`;
    }
    return out;
  };

  // Everything after the visibility and marker checks; `force` keeps a component as one box.
  const walkElement = (
    el: Element,
    cs: CSSStyleDeclaration,
    rect: Rect,
    isRoot: boolean,
    childClip: Rect | null,
    force: boolean
  ): Draft[] => {
    const tag = el.tagName.toUpperCase();
    if (tag === 'SVG') {
      budget--;
      const icon = lucideName(el, options.iconExists);
      const s = styleFromClasses(classTokens(el));
      return icon
        ? [
            {
              kind: 'icon',
              rect,
              icon,
              style: iconLook(s, cs),
              children: [],
              el,
            },
          ]
        : [
            {
              kind: 'box',
              name: 'Drawing',
              el,
              rect,
              style: measure(s, cs, BOX_KEYS),
              children: [],
              visual: true,
              ...(options.pictures?.has(el)
                ? { picture: options.pictures.get(el) }
                : probe
                  ? drawingOf(el, cs)
                  : {}),
            },
          ];
    }
    if (tag === 'HR') {
      budget--;
      return [
        {
          kind: 'divider',
          rect,
          style: measure(styleFromClasses(classTokens(el)), cs, BOX_KEYS),
          children: [],
          visual: true,
          el,
        },
      ];
    }
    if (MEDIA_TAGS[tag]) {
      budget--;
      const placeholder = el.getAttribute('placeholder');
      const field = MEDIA_TAGS[tag];
      const type = (el.getAttribute('type') ?? '').toLowerCase();
      if (tag === 'INPUT' && (type === 'checkbox' || type === 'radio'))
        return [{ ...choice(el as HTMLInputElement, cs, rect, type), el }];
      const words = probe && budget > 0 ? fieldWords(el, cs, rect) : null;
      if (words) budget--;
      return [
        {
          kind: 'box',
          name: placeholder ? `${field}: ${placeholder}` : field,
          el,
          rect,
          style: measure(styleFromClasses(classTokens(el)), cs, BOX_KEYS),
          children: words ? [words] : [],
          visual: true,
          // The words sit inside the field's border.
          ...(words
            ? {
                inset: {
                  left: (parseFloat(cs.borderLeftWidth) || 0) * vs(cs),
                  top: (parseFloat(cs.borderTopWidth) || 0) * vs(cs),
                },
              }
            : {}),
          ...(options.pictures?.has(el)
            ? { picture: options.pictures.get(el) }
            : {}),
        },
      ];
    }

    const texts = directText(el);
    const hasElementKids = Array.from(el.children).some(
      (c) => !SKIP_TAGS.has(c.tagName.toUpperCase())
    );
    const style = ownStyle(el, cs);
    // A faded wrapper (a disabled button) keeps its fade even when it paints nothing else.
    const visual =
      isRoot || force || hasVisualBox(el, cs) || parseFloat(cs.opacity) < 1;

    const rich =
      !isRoot && el.children.length > 0 && inlineOnly(el, cs)
        ? textRuns(el, cs)
        : null;
    // A text-only element with its own background or border becomes a box holding a text run.
    if (((texts.length && !hasElementKids) || rich) && !hasVisualBox(el, cs)) {
      const text = rich ? rich.text : visibleText(el, view);
      budget--;
      let textRect = rect;
      if (probe) {
        // Text wider than its element still shows; keep all of it.
        const range = root.ownerDocument.createRange();
        range.selectNodeContents(el);
        const tr = range.getBoundingClientRect();
        if (tr.width > rect.width && !cutShort(cs)) {
          const left = Math.min(rect.left, tr.left);
          const right = Math.max(rect.left + rect.width, tr.left + tr.width);
          textRect = { ...rect, left, width: right - left };
        }
        if (cs.display === 'inline')
          textRect = lineBoxes(textRect, firstRect(el), cs);
        else if (rich && centresText(el, cs))
          textRect = flowLines(el, cs, rect, range, textRect);
        else if (/flex|grid/.test(cs.display) && tr.height > 0) {
          // A flex or grid box places its lone text itself (centred, or at the end); keep that line where it shows.
          const lh = parseFloat(cs.lineHeight) * vs(cs);
          const lines = new Set(
            Array.from(range.getClientRects())
              .filter((r) => r.width > 0)
              .map((r) => Math.round(r.top))
          ).size;
          if (Number.isFinite(lh) && lines > 0) {
            const px = (v: string) => (parseFloat(v) || 0) * vs(cs);
            const above = px(cs.borderTopWidth) + px(cs.paddingTop);
            const below = px(cs.borderBottomWidth) + px(cs.paddingBottom);
            const top = tr.top + tr.height / 2 - (lines * lh) / 2;
            textRect = {
              ...textRect,
              top: top - above,
              height: lines * lh + above + below,
            };
          }
        }
        // One line of text hugs its words, not the full width of the row it sat in.
        const oneLine =
          typeof range.getClientRects === 'function' &&
          new Set(
            Array.from(range.getClientRects())
              .filter((r) => r.width > 0)
              .map((r) => Math.round(r.top))
          ).size === 1;
        if (oneLine && tr.width > 0 && tr.width < textRect.width) {
          const px = (v: string) => (parseFloat(v) || 0) * vs(cs);
          const left = Math.max(
            textRect.left,
            tr.left - px(cs.borderLeftWidth) - px(cs.paddingLeft)
          );
          const right = Math.min(
            textRect.left + textRect.width,
            tr.left + tr.width + px(cs.paddingRight) + px(cs.borderRightWidth)
          );
          if (right - left < textRect.width - 1)
            textRect = { ...textRect, left, width: right - left };
        }
      }
      return [
        {
          kind: 'text',
          el,
          rect: textRect,
          text,
          ...(rich && rich.runs.some((r) => r.style)
            ? { runs: rich.runs }
            : {}),
          style: measure(
            {
              ...(style.padding ? { padding: style.padding } : {}),
              ...textStyle(el, cs, el),
            },
            cs,
            [...BOX_KEYS, 'padding']
          ),
          children: [],
        },
      ];
    }

    budget--;
    const children: Draft[] = [];
    if (rich && budget > 0) {
      // Inside a painted box the text fills the content box, wrapping as it does there.
      budget--;
      const px = (v: string) => (parseFloat(v) || 0) * vs(cs);
      const left = px(cs.borderLeftWidth) + px(cs.paddingLeft);
      const top = px(cs.borderTopWidth) + px(cs.paddingTop);
      const right = px(cs.borderRightWidth) + px(cs.paddingRight);
      const bottom = px(cs.borderBottomWidth) + px(cs.paddingBottom);
      children.push({
        kind: 'text',
        rect: {
          left: rect.left + left,
          top: rect.top + top,
          width: Math.max(0, rect.width - left - right),
          height: Math.max(0, rect.height - top - bottom),
        },
        text: rich.text,
        ...(rich.runs.some((r) => r.style) ? { runs: rich.runs } : {}),
        style: textStyle(el, cs, el),
        children: [],
        el,
        node: -1,
      });
    }
    for (const [nodeIndex, node] of (rich
      ? []
      : Array.from(el.childNodes)
    ).entries()) {
      if (node.nodeType === 3) {
        const text = cleanText(node.textContent ?? '');
        if (!text || budget <= 0) continue;
        const range = root.ownerDocument.createRange();
        range.selectNodeContents(node);
        const tr = range.getBoundingClientRect();
        if (tr.width === 0 || tr.height === 0) continue;
        budget--;
        const glyphs = {
          left: tr.left,
          top: tr.top,
          width: tr.width,
          height: tr.height,
        };
        children.push({
          kind: 'text',
          rect: hasElementKids
            ? lineBoxes(glyphs, firstRect(range), cs)
            : flowLines(el, cs, rect, range, glyphs),
          text,
          style: textStyle(el, cs, node),
          children: [],
          el,
          node: nodeIndex,
        });
      } else if (node.nodeType === 1) {
        children.push(...walk(node as Element, false, childClip));
      }
    }
    // A clipping box with rounded corners, or one that cuts its children short, stays so the clip stays.
    const clipsKids =
      !!probe &&
      ['hidden', 'clip', 'auto', 'scroll'].some(
        (v) => cs.overflowX === v || cs.overflowY === v
      ) &&
      (parseFloat(cs.borderTopLeftRadius) > 0 ||
        children.some((c) => !inside(c.rect, rect)));
    if (!visual && !clipsKids && children.length <= 1) {
      budget++;
      return children;
    }
    const boxStyle = measure(style, cs, BOX_KEYS);
    // An empty layer that ignores the pointer, like a card's sheen, would only be an invisible box to click.
    if (
      !isRoot &&
      !force &&
      !children.length &&
      ownPointerEventsNone(el) &&
      ((!boxStyle.bg && !boxStyle.border && !boxStyle.shadow) ||
        (/gradient/.test(boxStyle.bg ?? '') &&
          !boxStyle.border &&
          !boxStyle.shadow &&
          coversParent(el, rect)))
    ) {
      budget++;
      return [];
    }
    const found = layoutFor(el, cs);
    const layout =
      options.flows !== false &&
      found &&
      flowsInPlace(children, found, rect, cs)
        ? found
        : undefined;
    const borderLeft = (parseFloat(cs.borderLeftWidth) || 0) * vs(cs);
    const borderTop = (parseFloat(cs.borderTopWidth) || 0) * vs(cs);
    return [
      {
        kind: 'box',
        el,
        rect,
        style: layout ? measure(style, cs, [...BOX_KEYS, 'padding']) : boxStyle,
        layout,
        children,
        visual,
        ...(!layout && (borderLeft || borderTop)
          ? { inset: { left: borderLeft, top: borderTop } }
          : {}),
      },
    ];
  };

  const walk = (el: Element, isRoot: boolean, clip: Rect | null): Draft[] => {
    if (SKIP_TAGS.has(el.tagName.toUpperCase())) return [];
    if (budget <= 0) {
      if (options.stats) options.stats.truncated = true;
      return [];
    }
    if (
      !isRoot &&
      (isScreenReaderOnly(el) ||
        classTokens(el).includes('katex-mathml') ||
        el.matches(WINDOW_HIT_AREAS))
    ) {
      return [];
    }
    const cs = view.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return [];
    if (!isRoot && parseFloat(cs.opacity) === 0) return [];
    if (cs.backfaceVisibility === 'hidden' && facesAway(el)) return [];
    const r = el.getBoundingClientRect();
    noteScale(el, cs, r);
    const rect: Rect = {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    };
    // Scrolled out of view, or clipped down to a 1px visually-hidden box.
    // A zero-size holder (display: contents) has no box of its own; its children are checked one by one.
    const holder = r.width === 0 && r.height === 0;
    if (!isRoot && !holder && clip && !intersects(rect, clip)) return [];
    if (!isRoot && r.width <= 1 && r.height <= 1 && cs.overflow !== 'visible') {
      return [];
    }
    const childClip =
      cs.overflow !== 'visible' ||
      cs.overflowX !== 'visible' ||
      cs.overflowY !== 'visible'
        ? clip
          ? intersection(rect, clip)
          : rect
        : clip;
    const empty = r.width === 0 || r.height === 0;
    const kids = (): Draft[] =>
      Array.from(el.children).flatMap((c) => walk(c, false, childClip));
    if (empty && !isRoot) return kids();

    const marker = isRoot ? null : readPieceMarker(el);
    // A clickable part keeps where it was drawn, so a Packed test can click the live widget there.
    const at =
      !isRoot && isClickable(el, cs, view)
        ? {
            x: hundredths(rect.left + rect.width / 2),
            y: hundredths(rect.top + rect.height / 2),
          }
        : null;
    // Every part inside takes the point too, so a part moved out on its own still clicks it.
    const withAt = (d: Draft, point: Draft['at']): Draft => {
      const own = d.at ?? point;
      return d.kind === 'box' || d.kind === 'divider'
        ? { ...d, at: own, children: d.children.map((c) => withAt(c, own)) }
        : { ...d, at: own };
    };
    const clickAt = (drafts: Draft[]): Draft[] =>
      at ? drafts.map((d) => withAt(d, at)) : drafts;
    if (marker && options.components === 'parts') {
      const parts = walkElement(el, cs, rect, isRoot, childClip, true);
      const file = `components/common/${marker.component}.tsx`;
      return clickAt(
        parts.map((d) => ({
          ...fromFile(d, file),
          name: marker.component,
        }))
      );
    }
    if (marker) {
      budget--;
      const props = { ...marker.props };
      const label = visibleText(el, view);
      // Empty text stays empty, so an icon-only Button doesn't pick up a default label.
      if (marker.textProp && props[marker.textProp] === undefined) {
        props[marker.textProp] = label;
      }
      const svg = el.querySelector('svg[class*="lucide-"]:not(.animate-spin)');
      const icon = svg ? lucideName(svg, options.iconExists) : undefined;
      if (
        props.icon === undefined &&
        icon &&
        (options.hasIconProp?.(marker.component) ?? true)
      ) {
        props.icon = icon;
      }
      return clickAt([
        {
          kind: 'component',
          rect,
          component: marker.component,
          props,
          children: [],
          el,
        },
      ]);
    }

    const drafts = walkElement(el, cs, rect, isRoot, childClip, false);
    return isRoot ? drafts : clickAt(turned(el, cs, drafts));
  };

  let drafts: Draft[];
  try {
    drafts = walk(root, true, null);
  } finally {
    probe?.dispose();
  }
  const body = root.ownerDocument.body;
  // Where the part's element sits, from its parent Piece's element (or the page body), for Preview.
  const pathOf = (draft: Draft, from: Element | null): string | undefined => {
    if (!draft.el) return undefined;
    const tail =
      draft.node === undefined ? '' : draft.node < 0 ? '~' : `#${draft.node}`;
    return `${elementPath(draft.el, from, body) ?? ''}${tail}` || undefined;
  };
  const origin = (
    file?: string,
    at?: Draft['at'],
    path?: string
  ): PieceOrigin => ({
    widgetType,
    ...(file ? { file } : {}),
    ...(at ? { at } : {}),
    ...(path ? { path } : {}),
  });
  const out: SketchPiece[] = [];

  const emit = (
    draft: Draft,
    parent: { id: string | null; rect: Rect; el: Element | null },
    order: number
  ) => {
    const id = newId();
    const path = pathOf(draft, parent.el);
    const base = {
      id,
      frameId,
      parentId: parent.id,
      order,
      // Fractions stay, so every Piece lands on the same subpixel the widget drew it on.
      x: hundredths((draft.rect.left - parent.rect.left) / scale),
      y: hundredths((draft.rect.top - parent.rect.top) / scale),
      // Text rounds up so the canvas never wraps a line the widget kept on one.
      w: (draft.kind === 'text' ? hundredthsUp : hundredths)(
        draft.rect.width / scale
      ),
      h: (draft.kind === 'text' ? hundredthsUp : hundredths)(
        draft.rect.height / scale
      ),
    };
    const named = draft.name ? { name: draft.name } : {};
    const withStyle = (s: PieceStyle) =>
      Object.keys(s).length ? { style: s } : {};
    switch (draft.kind) {
      case 'component':
        out.push({
          ...base,
          kind: 'component',
          component: draft.component,
          props: draft.props,
          name: draft.component,
          origin: origin(
            `components/common/${draft.component}.tsx`,
            draft.at,
            path
          ),
        });
        return;
      case 'text':
        out.push({
          ...base,
          kind: 'text',
          text: draft.text,
          ...(draft.runs ? { runs: draft.runs } : {}),
          copy: matchCopy(draft.text),
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile, draft.at, path),
          ...named,
        });
        return;
      case 'icon':
        out.push({
          ...base,
          kind: 'icon',
          icon: draft.icon,
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile, draft.at, path),
          ...named,
        });
        return;
      case 'divider':
        out.push({
          ...base,
          kind: 'divider',
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile, draft.at, path),
          ...named,
        });
        return;
      case 'box':
        out.push({
          ...base,
          kind: 'box',
          ...withStyle(draft.style),
          ...(draft.layout ? { layout: draft.layout } : {}),
          ...(draft.kind === 'box' && draft.picture
            ? { picture: draft.picture }
            : {}),
          origin: origin(draft.file ?? options.sourceFile, draft.at, path),
          ...named,
        });
        draft.children.forEach((c, i) =>
          emit(
            c,
            {
              id,
              el: path && draft.el ? draft.el : parent.el,
              rect: draft.inset
                ? {
                    ...draft.rect,
                    left: draft.rect.left + draft.inset.left,
                    top: draft.rect.top + draft.inset.top,
                  }
                : draft.rect,
            },
            i
          )
        );
        return;
    }
  };

  const rootRect = root.getBoundingClientRect();
  drafts.forEach((d, i) =>
    emit(
      d,
      {
        id: null,
        el: null,
        rect: {
          left: rootRect.left,
          top: rootRect.top,
          width: rootRect.width,
          height: rootRect.height,
        },
      },
      i
    )
  );
  return out;
}
