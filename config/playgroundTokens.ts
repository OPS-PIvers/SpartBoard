// Playground style tokens (UI_PLAYGROUND.md D19): every choice is one real Tailwind class, written out so Tailwind generates it.

export interface TokenOption {
  value: string;
  label: string;
  /** Swatch colour for colour tokens. */
  hex?: string;
}

const COLOR_NAMES = [
  ['white', 'White', '#ffffff'],
  ['slate-50', 'Slate 50', '#f8fafc'],
  ['slate-100', 'Slate 100', '#f1f5f9'],
  ['slate-200', 'Slate 200', '#e2e8f0'],
  ['slate-300', 'Slate 300', '#cbd5e1'],
  ['slate-400', 'Slate 400', '#94a3b8'],
  ['slate-500', 'Slate 500', '#64748b'],
  ['slate-600', 'Slate 600', '#475569'],
  ['slate-700', 'Slate 700', '#334155'],
  ['slate-800', 'Slate 800', '#1e293b'],
  ['slate-900', 'Slate 900', '#0f172a'],
  ['brand-blue-primary', 'Brand blue', '#2d3f89'],
  ['brand-blue-dark', 'Brand blue dark', '#1d2a5d'],
  ['brand-blue-light', 'Brand blue light', '#4356a0'],
  ['brand-blue-lighter', 'Brand blue lighter', '#eaecf5'],
  ['brand-red', 'Brand red', '#ad2122'],
  ['emerald-600', 'Emerald 600', '#059669'],
  ['emerald-100', 'Emerald 100', '#d1fae5'],
  ['amber-500', 'Amber 500', '#f59e0b'],
  ['amber-100', 'Amber 100', '#fef3c7'],
  ['red-600', 'Red 600', '#dc2626'],
  ['red-100', 'Red 100', '#fee2e2'],
  ['pink-600', 'Pink 600', '#db2777'],
  ['teal-600', 'Teal 600', '#0d9488'],
  ['orange-600', 'Orange 600', '#ea580c'],
] as const;

// Literal class lists so Tailwind's scanner sees every class.
const BG = [
  'bg-white',
  'bg-slate-50',
  'bg-slate-100',
  'bg-slate-200',
  'bg-slate-300',
  'bg-slate-400',
  'bg-slate-500',
  'bg-slate-600',
  'bg-slate-700',
  'bg-slate-800',
  'bg-slate-900',
  'bg-brand-blue-primary',
  'bg-brand-blue-dark',
  'bg-brand-blue-light',
  'bg-brand-blue-lighter',
  'bg-brand-red',
  'bg-emerald-600',
  'bg-emerald-100',
  'bg-amber-500',
  'bg-amber-100',
  'bg-red-600',
  'bg-red-100',
  'bg-pink-600',
  'bg-teal-600',
  'bg-orange-600',
] as const;
const TEXT = [
  'text-white',
  'text-slate-50',
  'text-slate-100',
  'text-slate-200',
  'text-slate-300',
  'text-slate-400',
  'text-slate-500',
  'text-slate-600',
  'text-slate-700',
  'text-slate-800',
  'text-slate-900',
  'text-brand-blue-primary',
  'text-brand-blue-dark',
  'text-brand-blue-light',
  'text-brand-blue-lighter',
  'text-brand-red',
  'text-emerald-600',
  'text-emerald-100',
  'text-amber-500',
  'text-amber-100',
  'text-red-600',
  'text-red-100',
  'text-pink-600',
  'text-teal-600',
  'text-orange-600',
] as const;
const BORDER = [
  'border-white',
  'border-slate-50',
  'border-slate-100',
  'border-slate-200',
  'border-slate-300',
  'border-slate-400',
  'border-slate-500',
  'border-slate-600',
  'border-slate-700',
  'border-slate-800',
  'border-slate-900',
  'border-brand-blue-primary',
  'border-brand-blue-dark',
  'border-brand-blue-light',
  'border-brand-blue-lighter',
  'border-brand-red',
  'border-emerald-600',
  'border-emerald-100',
  'border-amber-500',
  'border-amber-100',
  'border-red-600',
  'border-red-100',
  'border-pink-600',
  'border-teal-600',
  'border-orange-600',
] as const;

const withLabels = (classes: readonly string[]): TokenOption[] =>
  classes.map((value, i) => ({
    value,
    label: COLOR_NAMES[i][1],
    hex: COLOR_NAMES[i][2],
  }));

export const BG_TOKENS = withLabels(BG);
export const TEXT_COLOR_TOKENS = withLabels(TEXT);
export const BORDER_TOKENS = withLabels(BORDER);

const HEX_BY_NAME = new Map<string, string>(
  COLOR_NAMES.map(([name, , hex]) => [name, hex])
);
const ARBITRARY = /^\[(.+)\]$/;

/** The colour a `bg-`, `text-` or `border-` colour class paints, as CSS; undefined when it isn't one. */
export function tokenColor(cls: string | undefined): string | undefined {
  const value = cls
    ?.split(/\s+/)
    .map((c) => /^(?:bg|text|border)-(.+)$/.exec(c)?.[1])
    .find((rest) => rest && (HEX_BY_NAME.has(rest) || ARBITRARY.test(rest)));
  if (!value) return undefined;
  const arbitrary = ARBITRARY.exec(value);
  return arbitrary ? arbitrary[1].replace(/_/g, ' ') : HEX_BY_NAME.get(value);
}

/** The hex a `bg-` token paints, for surfaces that only take a hex (a widget window). */
export function tokenHex(cls: string | undefined): string | undefined {
  const color = tokenColor(cls);
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined;
}

export const RADIUS_TOKENS: TokenOption[] = [
  { value: 'rounded-none', label: 'None' },
  { value: 'rounded-sm', label: 'Small' },
  { value: 'rounded-md', label: 'Medium' },
  { value: 'rounded-lg', label: 'Large' },
  { value: 'rounded-xl', label: 'Extra large' },
  { value: 'rounded-2xl', label: '2XL' },
  { value: 'rounded-full', label: 'Full' },
];

export const SHADOW_TOKENS: TokenOption[] = [
  { value: 'shadow-sm', label: 'Small' },
  { value: 'shadow-md', label: 'Medium' },
  { value: 'shadow-lg', label: 'Large' },
  { value: 'shadow-xl', label: 'Extra large' },
];

export const PADDING_TOKENS: TokenOption[] = [
  { value: 'p-0', label: '0' },
  { value: 'p-1', label: '4' },
  { value: 'p-2', label: '8' },
  { value: 'p-3', label: '12' },
  { value: 'p-4', label: '16' },
  { value: 'p-6', label: '24' },
  { value: 'p-8', label: '32' },
];

export const GAP_TOKENS: TokenOption[] = [
  { value: 'gap-0', label: '0' },
  { value: 'gap-1', label: '4' },
  { value: 'gap-2', label: '8' },
  { value: 'gap-3', label: '12' },
  { value: 'gap-4', label: '16' },
  { value: 'gap-6', label: '24' },
  { value: 'gap-8', label: '32' },
];

/** Gap class to pixels, for laying out children on the canvas. */
export const GAP_PX: Record<string, number> = {
  'gap-0': 0,
  'gap-1': 4,
  'gap-2': 8,
  'gap-3': 12,
  'gap-4': 16,
  'gap-6': 24,
  'gap-8': 32,
};

export const TEXT_SIZE_TOKENS: TokenOption[] = [
  { value: 'text-xs', label: 'XS' },
  { value: 'text-sm', label: 'S' },
  { value: 'text-base', label: 'M' },
  { value: 'text-lg', label: 'L' },
  { value: 'text-xl', label: 'XL' },
  { value: 'text-2xl', label: '2XL' },
  { value: 'text-3xl', label: '3XL' },
  { value: 'text-4xl', label: '4XL' },
];

export const WEIGHT_TOKENS: TokenOption[] = [
  { value: 'font-normal', label: 'Regular' },
  { value: 'font-medium', label: 'Medium' },
  { value: 'font-semibold', label: 'Semibold' },
  { value: 'font-bold', label: 'Bold' },
];

export const ALIGN_TOKENS: TokenOption[] = [
  { value: 'text-left', label: 'Left' },
  { value: 'text-center', label: 'Center' },
  { value: 'text-right', label: 'Right' },
];
