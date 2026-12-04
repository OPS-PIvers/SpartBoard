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
  /^bg-(cover|contain|auto|center|top|bottom|left|right|no-repeat|repeat.*|fixed|local|scroll|clip-.*|origin-.*|blend-.*|size-.*|position-.*)$/;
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
    .filter((c) => c && !c.includes(':') && !c.startsWith('lucide'));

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
  };
  for (const k of Object.keys(style) as (keyof PieceStyle)[]) {
    if (!style[k]) delete style[k];
  }
  return style;
}

const nearestTextSize = (px: number): string =>
  PX_TEXT_SIZES.reduce((best, cur) =>
    Math.abs(cur[0] - px) < Math.abs(best[0] - px) ? cur : best
  )[1];

const isTransparent = (color: string): boolean =>
  !color ||
  color === 'transparent' ||
  /,\s*0\)$/.test(color) ||
  /\/\s*0\)$/.test(color);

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

const lucideName = (el: Element): string | undefined => {
  const names = (el.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter((c) => c.startsWith('lucide-'))
    .map((c) => c.slice('lucide-'.length))
    .sort((a, b) => b.length - a.length);
  const kebab = names[0];
  if (!kebab) return undefined;
  return kebab
    .split('-')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join('');
};

const directText = (el: Element): Text[] =>
  Array.from(el.childNodes).filter(
    (n): n is Text => n.nodeType === 3 && (n.textContent ?? '').trim() !== ''
  );

const cleanText = (s: string): string => s.replace(/\s+/g, ' ').trim();

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Draft =
  | {
      kind: 'box' | 'divider';
      name?: string;
      rect: Rect;
      style: PieceStyle;
      layout?: PieceLayout;
      children: Draft[];
      visual: boolean;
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

  const textStyle = (el: Element, cs: CSSStyleDeclaration): PieceStyle => {
    const s = styleFromClasses(classTokens(el));
    const own: PieceStyle = {
      textColor: s.textColor,
      textSize: s.textSize ?? nearestTextSize(parseFloat(cs.fontSize) || 16),
      weight: s.weight ?? WEIGHT_NAMES[cs.fontWeight],
      font: s.font,
      align: s.align,
      case: s.case,
      tracking: s.tracking,
      leading: s.leading,
    };
    for (const k of Object.keys(own) as (keyof PieceStyle)[]) {
      if (!own[k]) delete own[k];
    }
    return own;
  };

  const walk = (el: Element, isRoot: boolean): Draft[] => {
    if (budget <= 0 || SKIP_TAGS.has(el.tagName.toUpperCase())) return [];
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
    const empty = r.width === 0 || r.height === 0;
    const kids = (): Draft[] =>
      Array.from(el.children).flatMap((c) => walk(c, false));
    if (empty && !isRoot) return kids();

    const marker = isRoot ? null : readPieceMarker(el);
    if (marker) {
      budget--;
      const props = { ...marker.props };
      const label = cleanText(el.textContent ?? '');
      if (marker.textProp && props[marker.textProp] === undefined && label) {
        props[marker.textProp] = label;
      }
      const svg = el.querySelector('svg[class*="lucide-"]');
      const icon = svg ? lucideName(svg) : undefined;
      if (props.icon === undefined && icon) props.icon = icon;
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

    const tag = el.tagName.toUpperCase();
    if (tag === 'SVG') {
      budget--;
      const icon = lucideName(el);
      const s = styleFromClasses(classTokens(el));
      return icon
        ? [
            {
              kind: 'icon',
              rect,
              icon,
              style: s.textColor ? { textColor: s.textColor } : {},
              children: [],
            },
          ]
        : [
            {
              kind: 'box',
              name: 'Drawing',
              rect,
              style: s,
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
          style: styleFromClasses(classTokens(el)),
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
          style: styleFromClasses(classTokens(el)),
          children: [],
          visual: true,
        },
      ];
    }

    const texts = directText(el);
    const hasElementKids = Array.from(el.children).some(
      (c) => !SKIP_TAGS.has(c.tagName.toUpperCase())
    );
    const style = styleFromClasses(classTokens(el));
    const visual = isRoot || hasVisualBox(el, cs);

    if (texts.length && !hasElementKids) {
      const text = cleanText(el.textContent ?? '');
      budget--;
      const ts = textStyle(el, cs);
      const boxLook: PieceStyle = {
        bg: style.bg,
        border: style.border,
        radius: style.radius,
        shadow: style.shadow,
        padding: style.padding,
      };
      return [
        {
          kind: 'text',
          rect,
          text,
          style: { ...boxLook, ...ts },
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
          rect: {
            left: tr.left,
            top: tr.top,
            width: tr.width,
            height: tr.height,
          },
          text,
          style: textStyle(el, cs),
          children: [],
        });
      } else if (node.nodeType === 1) {
        children.push(...walk(node as Element, false));
      }
    }
    if (!visual && children.length <= 1) {
      budget++;
      return children;
    }
    if (!visual && !children.length) return [];
    return [
      {
        kind: 'box',
        rect,
        style,
        layout: layoutFor(el, cs),
        children,
        visual,
      },
    ];
  };

  const drafts = walk(root, true);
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
      w: Math.round(draft.rect.width / scale),
      h: Math.round(draft.rect.height / scale),
    };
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
          origin: origin(options.sourceFile),
        });
        return;
      case 'icon':
        out.push({
          ...base,
          kind: 'icon',
          icon: draft.icon,
          ...withStyle(draft.style),
          origin: origin(options.sourceFile),
        });
        return;
      case 'divider':
        out.push({
          ...base,
          kind: 'divider',
          ...withStyle(draft.style),
          origin: origin(options.sourceFile),
        });
        return;
      case 'box':
        out.push({
          ...base,
          kind: 'box',
          ...withStyle(draft.style),
          ...(draft.layout ? { layout: draft.layout } : {}),
          ...(draft.name ? { name: draft.name } : {}),
          origin: origin(options.sourceFile),
        });
        draft.children.forEach((c, i) => emit(c, { id, rect: draft.rect }, i));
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
