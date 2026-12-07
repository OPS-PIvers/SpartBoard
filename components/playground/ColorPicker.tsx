// Colour swatches for the Playground: a full grid, and a compact picker of a few presets that opens the full palette.
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pipette, Plus, type LucideIcon } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { tokenColor, type TokenOption } from '@/config/playgroundTokens';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Z_INDEX } from '@/config/zIndex';
import { moveRadioFocus } from './pieceHelpers';

const labelClass = 'text-xs font-semibold text-slate-600';

// Neutrals, then brand and paired accents, then None and the last accents.
const SWATCH_ORDER = [
  'white',
  'slate-50',
  'slate-100',
  'slate-200',
  'slate-300',
  'slate-400',
  'slate-500',
  'slate-600',
  'slate-700',
  'slate-800',
  'slate-900',
  'brand-blue-lighter',
  'brand-blue-light',
  'brand-blue-primary',
  'brand-blue-dark',
  'brand-red',
  'emerald-100',
  'emerald-600',
  'amber-100',
  'amber-500',
  'red-100',
  'red-600',
  'pink-600',
  'teal-600',
  'orange-600',
];
const swatchRank = (cls: string) =>
  SWATCH_ORDER.indexOf(cls.replace(/^(bg|text|border)-/, ''));

/** A grid of colour swatches, with one that clears the colour. */
export const SwatchGrid: React.FC<{
  label: string;
  options: readonly TokenOption[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  anchor: TourAnchorAttrs;
}> = ({ label, options, value, onChange, anchor }) => {
  const current = options.find((o) => o.value === value);
  // A colour that isn't a token (from Unpack) shows as its own selected swatch.
  const custom = value && !current ? tokenColor(value) : undefined;
  const swatch =
    'relative h-5 w-5 rounded-md border border-slate-300 outline-offset-1 aria-checked:outline-2 aria-checked:outline-brand-blue-primary';
  const noneSwatch = (
    // no-tour-anchor: one swatch per color; the swatch group carries the anchor
    <button
      type="button"
      role="radio"
      aria-checked={!value}
      tabIndex={!value || (!current && !custom) ? 0 : -1}
      aria-label="None"
      title="None"
      onClick={() => onChange(undefined)}
      className={`${swatch} overflow-hidden bg-white`}
    >
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 h-px w-[140%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-red-500"
      />
    </button>
  );
  const ordered = [...options].sort(
    (a, b) => swatchRank(a.value) - swatchRank(b.value)
  );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className={labelClass}>{label}</span>
        <span className="truncate text-xs text-slate-500">
          {current?.label ?? value ?? 'None'}
        </span>
      </div>
      <div
        {...anchor}
        role="radiogroup"
        aria-label={label}
        onKeyDown={moveRadioFocus}
        className="grid grid-cols-11 gap-1"
      >
        {ordered.map((o, i) => (
          <React.Fragment key={o.value}>
            {i === SWATCH_ORDER.length - 3 && (
              <>
                {noneSwatch}
                {custom && (
                  // no-tour-anchor: one swatch per color; the swatch group carries the anchor
                  <button
                    type="button"
                    role="radio"
                    aria-checked
                    tabIndex={0}
                    aria-label="Custom"
                    title={value}
                    className={swatch}
                    style={{ backgroundColor: custom }}
                  />
                )}
              </>
            )}
            {/* no-tour-anchor: one swatch per color; the swatch group carries the anchor */}
            <button
              type="button"
              role="radio"
              aria-checked={o.value === value}
              tabIndex={o.value === value ? 0 : -1}
              aria-label={o.label}
              title={o.label}
              onClick={() => onChange(o.value)}
              className={swatch}
              style={{ backgroundColor: o.hex }}
            />
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

// The first presets a compact picker shows, before the full palette.
const PRESETS = [
  'white',
  'slate-100',
  'slate-800',
  'brand-blue-lighter',
  'brand-blue-primary',
];

const HEX = /^#[0-9a-f]{6}$/i;

/** The prefix of a colour class, e.g. `bg-` for `bg-slate-100`. */
const prefixOf = (options: readonly TokenOption[]) =>
  /^(bg|text|border)-/.exec(options[0]?.value ?? '')?.[0] ?? 'bg-';

/** A colour as a hex the native colour input takes. */
const toHex = (css: string | undefined): string => {
  if (!css) return '#ffffff';
  if (HEX.test(css)) return css.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(css);
  return short
    ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase()
    : '#ffffff';
};

interface EyeDropperResult {
  sRGBHex: string;
}
type EyeDropperCtor = new () => { open: () => Promise<EyeDropperResult> };
const eyeDropper = (): EyeDropperCtor | undefined =>
  (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

/** A few preset swatches beside a button that opens every colour, a full colour picker and an eyedropper. */
export const ColorPicker: React.FC<{
  label: string;
  options: readonly TokenOption[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  anchor: TourAnchorAttrs;
  /** Hides the label, for a toolbar. */
  bare?: boolean;
  /** One icon button with a colour bar under it that opens every colour, for a crowded toolbar. */
  icon?: LucideIcon;
}> = ({ label, options, value, onChange, anchor, bare = false, icon }) => {
  const [open, setOpen] = useState<DOMRect | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useClickOutside(panelRef, () => setOpen(null), [btnRef]);
  const prefix = prefixOf(options);
  const current = options.find((o) => o.value === value);
  const currentCss = tokenColor(value);
  const presets = PRESETS.flatMap((name) => {
    const o = options.find((t) => t.value === `${prefix}${name}`);
    return o ? [o] : [];
  });
  // The colour in use always shows, in place of the last preset.
  const shown =
    value && !presets.some((o) => o.value === value)
      ? [
          ...presets.slice(0, -1),
          current ?? { value, label: 'Custom', hex: currentCss ?? '#ffffff' },
        ]
      : presets;
  const swatch =
    'relative h-6 w-6 shrink-0 rounded-md border border-slate-300 outline-offset-1 aria-checked:outline-2 aria-checked:outline-brand-blue-primary';
  const setHex = (hex: string) => {
    if (HEX.test(hex)) onChange(`${prefix}[${hex.toLowerCase()}]`);
  };
  const Dropper = eyeDropper();
  const pickFromScreen = async () => {
    if (!Dropper) return;
    try {
      const r = await new Dropper().open();
      setHex(r.sRGBHex);
    } catch {
      // Escape closes the eyedropper without a colour.
    }
  };

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setOpen((o) => (o ? null : rect));
  };
  const Icon = icon;

  return (
    <div
      className={
        bare || Icon ? 'flex items-center gap-1.5' : 'flex flex-col gap-1.5'
      }
    >
      {Icon && (
        <button
          {...anchor}
          ref={btnRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={!!open}
          aria-label={label}
          title={label}
          onClick={toggle}
          className="relative touch-target-expand inline-flex h-8 w-8 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md text-slate-700 hover:bg-slate-100 aria-expanded:bg-slate-100"
        >
          <Icon className="h-4 w-4" aria-hidden />
          <span
            aria-hidden
            className="h-1 w-5 rounded-xs border border-slate-300"
            style={{ backgroundColor: currentCss ?? 'transparent' }}
          />
        </button>
      )}
      {!bare && !Icon && (
        <div className="flex items-baseline justify-between gap-2">
          <span className={labelClass}>{label}</span>
          <span className="truncate text-xs text-slate-500">
            {current?.label ?? (value ? currentCss : 'None')}
          </span>
        </div>
      )}
      {!Icon && (
        <div
          {...anchor}
          role="radiogroup"
          aria-label={label}
          onKeyDown={moveRadioFocus}
          className="flex items-center gap-1"
        >
          {shown.map((o) => (
            // no-tour-anchor: one swatch per color; the swatch group carries the anchor
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={o.value === value}
              tabIndex={
                o.value === value || (!value && o === shown[0]) ? 0 : -1
              }
              aria-label={o.label}
              title={o.label}
              onClick={() => onChange(o.value)}
              className={swatch}
              style={{ backgroundColor: tokenColor(o.value) ?? o.hex }}
            />
          ))}
          {/* no-tour-anchor: opens the full palette beside the swatch group, which carries the anchor */}
          <button
            ref={btnRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={!!open}
            aria-label="More colors"
            title="More colors"
            onClick={toggle}
            className={`${swatch} inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 aria-expanded:bg-slate-100`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}
      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={label}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(null);
                btnRef.current?.focus();
              }
            }}
            className="fixed w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
            style={{
              zIndex: Z_INDEX.dropdown + 2000,
              top: Math.min(open.bottom + 6, window.innerHeight - 260),
              left: Math.max(
                8,
                Math.min(open.left - 120, window.innerWidth - 296)
              ),
            }}
          >
            <SwatchGrid
              label={label}
              options={options}
              value={value}
              onChange={onChange}
              anchor={{}}
            />
            <div className="mt-3 flex items-center gap-2 border-t border-slate-200 pt-3">
              <label className="flex flex-1 items-center gap-2 text-xs font-semibold text-slate-600">
                {/* no-tour-anchor: inside the full palette, which the swatch group opens */}
                <input
                  type="color"
                  value={toHex(currentCss)}
                  onChange={(e) => setHex(e.target.value)}
                  className="h-7 w-10 cursor-pointer rounded-md border border-slate-300 bg-white p-0.5"
                />
                Custom color
              </label>
              {Dropper && (
                // no-tour-anchor: inside the full palette, which the swatch group opens
                <button
                  type="button"
                  onClick={() => void pickFromScreen()}
                  aria-label="Pick a color from the screen"
                  title="Pick a color from the screen"
                  className="relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-100"
                >
                  <Pipette className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
