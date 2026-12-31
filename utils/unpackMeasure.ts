import type { PieceStyle } from '@/functions/src/shared/sketch/types';

type Key = keyof PieceStyle;

const PROPS = {
  bg: ['background-color', 'background-image'],
  textColor: ['color'],
  border: ['top', 'right', 'bottom', 'left'].flatMap((s) => [
    `border-${s}-width`,
    `border-${s}-style`,
    `border-${s}-color`,
  ]),
  radius: [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
  ],
  shadow: ['box-shadow'],
  outline: [
    'outline-style',
    'outline-width',
    'outline-color',
    'outline-offset',
  ],
  fill: ['fill'],
  stroke: ['stroke-width'],
  backdrop: ['backdrop-filter'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  textSize: ['font-size'],
  weight: ['font-weight'],
  font: ['font-family'],
  tracking: ['letter-spacing'],
  leading: ['line-height'],
  case: ['text-transform'],
  align: ['text-align'],
  opacity: ['opacity'],
  overflow: ['overflow-x', 'overflow-y'],
} satisfies Partial<Record<Key, string[]>>;

export type MeasuredKey = keyof typeof PROPS;

export const BOX_KEYS: readonly MeasuredKey[] = [
  'bg',
  'border',
  'radius',
  'shadow',
  'outline',
  'backdrop',
  'opacity',
  'overflow',
];
export const ICON_KEYS: readonly MeasuredKey[] = [
  'textColor',
  'opacity',
  'fill',
  'stroke',
];
export const TEXT_KEYS: readonly MeasuredKey[] = [
  'textColor',
  'textSize',
  'weight',
  'font',
  'tracking',
  'leading',
  'case',
  'align',
];

const EM_KEYS = new Set<MeasuredKey>(['tracking', 'leading', 'padding']);

const TEXT_PX: Record<number, string> = {
  8: 'text-xxxs',
  10: 'text-xxs',
  12: 'text-xs',
  14: 'text-sm',
  16: 'text-base',
  18: 'text-lg',
  20: 'text-xl',
  24: 'text-2xl',
  30: 'text-3xl',
  36: 'text-4xl',
  48: 'text-5xl',
  60: 'text-6xl',
  72: 'text-7xl',
  96: 'text-8xl',
  128: 'text-9xl',
};
export const WEIGHTS: Record<string, string> = {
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
const CASES: Record<string, string> = {
  uppercase: 'uppercase',
  lowercase: 'lowercase',
  capitalize: 'capitalize',
};
const ALIGNS: Record<string, string> = {
  center: 'text-center',
  right: 'text-right',
  end: 'text-right',
  justify: 'text-justify',
};

const arb = (v: string): string =>
  v
    .trim()
    .replace(/\s*,\s*/g, ',')
    .replace(/\s+/g, '_');

const isClear = (c: string): boolean =>
  !c ||
  c === 'transparent' ||
  /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(c) ||
  /\/\s*0(\.0+)?%?\)$/.test(c);

const build = (
  key: MeasuredKey,
  v: string[],
  k: number
): string | undefined => {
  const px = (raw: string): string => {
    const first = raw.trim().split(/\s+/)[0] ?? '';
    if (first.endsWith('%')) return first;
    const n = parseFloat(first);
    return `${Math.round((Number.isFinite(n) ? n : 0) * k * 100) / 100}px`;
  };
  const zero = (raw: string) => !raw || parseFloat(raw) === 0;
  switch (key) {
    case 'bg': {
      const parts: string[] = [];
      if (!isClear(v[0])) parts.push(`bg-[${arb(v[0])}]`);
      if (/^(repeating-)?(linear|radial|conic)-gradient\(/.test(v[1] ?? ''))
        parts.push(`bg-[${arb(v[1])}]`);
      return parts.join(' ') || undefined;
    }
    case 'textColor':
      return v[0] ? `text-[${arb(v[0])}]` : undefined;
    case 'border': {
      const sides = ['t', 'r', 'b', 'l'].map((s, i) => ({
        s,
        w: v[i * 3],
        style: v[i * 3 + 1],
        color: v[i * 3 + 2],
      }));
      const shown = sides.filter(
        (x) => !zero(x.w) && x.style !== 'none' && x.style !== 'hidden'
      );
      if (!shown.length) return undefined;
      const odd = shown.find((x) => x.style !== 'solid')?.style;
      const styleClass =
        odd && ['dashed', 'dotted', 'double'].includes(odd)
          ? [`border-${odd}`]
          : [];
      const same =
        shown.length === 4 &&
        shown.every((x) => x.w === shown[0].w && x.color === shown[0].color);
      if (same) {
        return [
          `border-[${px(shown[0].w)}]`,
          `border-[${arb(shown[0].color)}]`,
          ...styleClass,
        ].join(' ');
      }
      return [
        ...shown.flatMap((x) => [
          `border-${x.s}-[${px(x.w)}]`,
          `border-${x.s}-[${arb(x.color)}]`,
        ]),
        ...styleClass,
      ].join(' ');
    }
    case 'radius': {
      if (v.every(zero)) return undefined;
      const r = v.map(px);
      if (r.every((x) => x === r[0])) return `rounded-[${r[0]}]`;
      return ['tl', 'tr', 'br', 'bl']
        .map((c, i) => (zero(v[i]) ? '' : `rounded-${c}-[${r[i]}]`))
        .filter(Boolean)
        .join(' ');
    }
    case 'shadow':
      return !v[0] || v[0] === 'none' ? undefined : `shadow-[${arb(v[0])}]`;
    case 'outline': {
      const [style, width, color, offset] = v;
      if (!style || style === 'none' || style === 'auto' || zero(width))
        return undefined;
      return [
        `outline-[${px(width)}]`,
        ...(['dashed', 'dotted', 'double'].includes(style)
          ? [`outline-${style}`]
          : []),
        `outline-[${arb(color)}]`,
        ...(zero(offset) ? [] : [`outline-offset-[${px(offset)}]`]),
      ].join(' ');
    }
    case 'fill':
      return !v[0] || v[0] === 'none' ? undefined : `fill-[${arb(v[0])}]`;
    case 'stroke': {
      const n = parseFloat(v[0]);
      return Number.isFinite(n) && n !== 2 ? `stroke-[${n}px]` : undefined;
    }
    case 'backdrop': {
      const blur = /blur\(([\d.]+)px\)/.exec(v[0] ?? '');
      return blur && parseFloat(blur[1]) > 0
        ? `backdrop-blur-[${Math.round(parseFloat(blur[1]) * k * 100) / 100}px]`
        : undefined;
    }
    case 'padding':
      return v.every(zero) ? undefined : `p-[${v.map(px).join('_')}]`;
    case 'textSize': {
      if (!v[0]) return undefined;
      const n = parseFloat(v[0]);
      return (k === 1 && TEXT_PX[n]) || `text-[${px(v[0])}]`;
    }
    case 'weight':
      return v[0] ? (WEIGHTS[v[0]] ?? `font-[${v[0]}]`) : undefined;
    case 'font':
      return v[0] ? `font-[${arb(v[0])}]` : undefined;
    case 'tracking':
      return !v[0] || v[0] === 'normal' || zero(v[0])
        ? undefined
        : `tracking-[${px(v[0])}]`;
    case 'leading':
      if (v[0] === 'normal') return 'leading-[normal]';
      return !v[0] ? undefined : `leading-[${px(v[0])}]`;
    case 'case':
      return CASES[v[0]];
    case 'align':
      return ALIGNS[v[0]];
    case 'opacity':
      return !v[0] || parseFloat(v[0]) >= 1 ? undefined : `opacity-[${v[0]}]`;
    case 'overflow':
      return v.some((x) => ['hidden', 'clip', 'auto', 'scroll'].includes(x))
        ? 'overflow-hidden'
        : undefined;
  }
};

export interface StyleProbe {
  read: (
    classes: string,
    props: readonly string[],
    fontSize?: string
  ) => string[];
  dispose: () => void;
}

export function createStyleProbe(doc: Document): StyleProbe {
  const view = doc.defaultView;
  let host: HTMLElement | null = null;
  let el: HTMLElement | null = null;
  const cache = new Map<string, string[]>();
  return {
    read(classes, props, fontSize = '') {
      const key = `${classes}|${fontSize}|${props.join(',')}`;
      const hit = cache.get(key);
      if (hit) return hit;
      if (!view || !doc.body) return props.map(() => '');
      if (!host || !el) {
        host = doc.createElement('div');
        host.setAttribute('aria-hidden', 'true');
        host.style.cssText =
          'position:fixed;left:-10000px;top:0;width:200px;height:200px;visibility:hidden;pointer-events:none';
        el = doc.createElement('div');
        host.appendChild(el);
        doc.body.appendChild(host);
      }
      el.className = classes;
      el.style.fontSize = fontSize;
      const cs = view.getComputedStyle(el);
      const out = props.map((p) => cs.getPropertyValue(p));
      cache.set(key, out);
      return out;
    },
    dispose() {
      host?.remove();
      host = null;
      el = null;
    },
  };
}

export function measureStyle(
  candidate: PieceStyle,
  cs: CSSStyleDeclaration,
  keys: readonly MeasuredKey[],
  probe: StyleProbe,
  k: number
): PieceStyle {
  const out: PieceStyle = { ...candidate };
  for (const key of keys) {
    const props = PROPS[key];
    const actual = props.map((p) => cs.getPropertyValue(p));
    if (actual.every((v) => v === '')) continue;
    const own = candidate[key];
    const font = EM_KEYS.has(key) ? cs.getPropertyValue('font-size') : '';
    if (own && k === 1) {
      const probed = probe.read(own, props, font);
      if (probed.every((v, i) => v === actual[i])) continue;
    }
    if (!own && (key === 'font' || key === 'tracking' || key === 'case')) {
      const base = probe.read('', props, font);
      if (base.every((v, i) => v === actual[i])) {
        delete out[key];
        continue;
      }
    }
    const built = build(key, actual, k);
    if (built) out[key] = built;
    else delete out[key];
  }
  return out;
}
