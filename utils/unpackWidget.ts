// Playground Unpack (plan D28): turns a working widget's DOM into flat, editable Sketch Pieces.

import type { WidgetType } from '@/types';
import type {
  PieceCopy,
  PieceLayout,
  PieceOrigin,
  PieceStyle,
  SketchPiece,
} from '@/types/sketch';
import { newSketchId } from '@/utils/sketch';
import { readPieceMarker } from '@/utils/pieceMarker';
import {
  BOX_KEYS,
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

const nearestTextSize = (px: number): string =>
  PX_TEXT_SIZES.reduce((best, cur) =>
    Math.abs(cur[0] - px) < Math.abs(best[0] - px) ? cur : best
  )[1];

const isTransparent = (color: string): boolean =>
  !color ||
  color === 'transparent' ||
  /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(color) ||
  /\/\s*0(\.0+)?%?\)$/.test(color);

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
  classTokens(el).some((t) => /^(bg-|border|shadow)/.test(t));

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
    }
  | { kind: 'text'; rect: Rect; style: PieceStyle; text: string; children: [] }
  | { kind: 'icon'; rect: Rect; style: PieceStyle; icon: string; children: [] }
  | {
      kind: 'component';
      rect: Rect;
      component: string;
      props: Record<string, string | number | boolean | null>;
      children: [];
    };

/** Walks a working widget's DOM and returns flat Pieces for one Frame, root first. */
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

  const k = visualScale / scale;
  const probe =
    options.measure === false ? null : createStyleProbe(root.ownerDocument);
  const measure = (
    candidate: PieceStyle,
    cs: CSSStyleDeclaration,
    keys: readonly MeasuredKey[]
  ): PieceStyle =>
    probe ? measureStyle(candidate, cs, keys, probe, k) : candidate;

  // A text run's box is its glyphs; a drawn block adds the line's leading, so grow the box to match.
  const lineBoxes = (
    r: Rect,
    firstLine: number | undefined,
    cs: CSSStyleDeclaration
  ): Rect => {
    const lh = parseFloat(cs.lineHeight) * visualScale;
    if (!probe || !firstLine || !Number.isFinite(lh)) return r;
    const extra = lh - firstLine;
    return { ...r, top: r.top - extra / 2, height: r.height + extra };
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
        nearestTextSize(
          ((parseFloat(cs.fontSize) || 16) * visualScale) / scale
        ),
      weight: own.weight ?? WEIGHT_NAMES[cs.fontWeight],
      font: own.font,
      align: own.align,
      case: own.case,
      tracking: own.tracking,
      leading: own.leading,
      wrap:
        own.wrap ??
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
              style: measure(
                s.textColor ? { textColor: s.textColor } : {},
                cs,
                ['textColor', 'opacity']
              ),
              children: [],
            },
          ]
        : [
            {
              kind: 'box',
              name: 'Drawing',
              rect,
              style: measure(s, cs, BOX_KEYS),
              children: [],
              visual: true,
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
        },
      ];
    }
    if (MEDIA_TAGS[tag]) {
      budget--;
      const placeholder = el.getAttribute('placeholder');
      const field = MEDIA_TAGS[tag];
      return [
        {
          kind: 'box',
          name: placeholder ? `${field}: ${placeholder}` : field,
          rect,
          style: measure(styleFromClasses(classTokens(el)), cs, BOX_KEYS),
          children: [],
          visual: true,
        },
      ];
    }

    const texts = directText(el);
    const hasElementKids = Array.from(el.children).some(
      (c) => !SKIP_TAGS.has(c.tagName.toUpperCase())
    );
    const style = ownStyle(el, cs);
    const visual = isRoot || force || hasVisualBox(el, cs);

    // A text-only element with its own background or border becomes a box holding a text run.
    if (texts.length && !hasElementKids && !hasVisualBox(el, cs)) {
      const text = visibleText(el, view);
      budget--;
      let textRect = rect;
      if (probe) {
        // Text wider than its element still shows; keep all of it.
        const range = root.ownerDocument.createRange();
        range.selectNodeContents(el);
        const tr = range.getBoundingClientRect();
        if (tr.width > rect.width) {
          const left = Math.min(rect.left, tr.left);
          const right = Math.max(rect.left + rect.width, tr.left + tr.width);
          textRect = { ...rect, left, width: right - left };
        }
        if (cs.display === 'inline')
          textRect = lineBoxes(textRect, firstRect(el), cs);
      }
      return [
        {
          kind: 'text',
          rect: textRect,
          text,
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
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        const text = cleanText(node.textContent ?? '');
        if (!text || budget <= 0) continue;
        const range = root.ownerDocument.createRange();
        range.selectNodeContents(node);
        const tr = range.getBoundingClientRect();
        if (tr.width === 0 || tr.height === 0) continue;
        budget--;
        children.push({
          kind: 'text',
          rect: lineBoxes(
            {
              left: tr.left,
              top: tr.top,
              width: tr.width,
              height: tr.height,
            },
            firstRect(range),
            cs
          ),
          text,
          style: textStyle(el, cs, node),
          children: [],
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
    const borderLeft = (parseFloat(cs.borderLeftWidth) || 0) * visualScale;
    const borderTop = (parseFloat(cs.borderTopWidth) || 0) * visualScale;
    return [
      {
        kind: 'box',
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
    const r = el.getBoundingClientRect();
    const rect: Rect = {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    };
    // Scrolled out of view, or clipped down to a 1px visually-hidden box.
    if (!isRoot && clip && !intersects(rect, clip)) return [];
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
    if (marker && options.components === 'parts') {
      const parts = walkElement(el, cs, rect, isRoot, childClip, true);
      const file = `components/common/${marker.component}.tsx`;
      return parts.map((d) => ({
        ...fromFile(d, file),
        name: marker.component,
      }));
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
      return [
        {
          kind: 'component',
          rect,
          component: marker.component,
          props,
          children: [],
        },
      ];
    }

    return walkElement(el, cs, rect, isRoot, childClip, false);
  };

  let drafts: Draft[];
  try {
    drafts = walk(root, true, null);
  } finally {
    probe?.dispose();
  }
  const origin = (file?: string): PieceOrigin =>
    file ? { widgetType, file } : { widgetType };
  const out: SketchPiece[] = [];

  const emit = (
    draft: Draft,
    parent: { id: string | null; rect: Rect },
    order: number
  ) => {
    const id = newId();
    const base = {
      id,
      frameId,
      parentId: parent.id,
      order,
      x: Math.round((draft.rect.left - parent.rect.left) / scale),
      y: Math.round((draft.rect.top - parent.rect.top) / scale),
      // Text rounds up so the canvas never wraps a line the widget kept on one.
      w: (draft.kind === 'text' ? Math.ceil : Math.round)(
        draft.rect.width / scale
      ),
      h: (draft.kind === 'text' ? Math.ceil : Math.round)(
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
          origin: origin(`components/common/${draft.component}.tsx`),
        });
        return;
      case 'text':
        out.push({
          ...base,
          kind: 'text',
          text: draft.text,
          copy: matchCopy(draft.text),
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile),
          ...named,
        });
        return;
      case 'icon':
        out.push({
          ...base,
          kind: 'icon',
          icon: draft.icon,
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile),
          ...named,
        });
        return;
      case 'divider':
        out.push({
          ...base,
          kind: 'divider',
          ...withStyle(draft.style),
          origin: origin(draft.file ?? options.sourceFile),
          ...named,
        });
        return;
      case 'box':
        out.push({
          ...base,
          kind: 'box',
          ...withStyle(draft.style),
          ...(draft.layout ? { layout: draft.layout } : {}),
          origin: origin(draft.file ?? options.sourceFile),
          ...named,
        });
        draft.children.forEach((c, i) =>
          emit(
            c,
            {
              id,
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
