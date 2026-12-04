// Right panel: settings for the selected Frame, Pieces or Instruction (D13, D14, D19 to D22).
import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowUp,
  CopyPlus,
  RotateCcw,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import {
  tourAttr,
  tourFieldAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { FONTS } from '@/config/fonts';
import {
  ALIGN_TOKENS,
  BG_TOKENS,
  BORDER_TOKENS,
  GAP_TOKENS,
  PADDING_TOKENS,
  RADIUS_TOKENS,
  SHADOW_TOKENS,
  TEXT_COLOR_TOKENS,
  TEXT_SIZE_TOKENS,
  WEIGHT_TOKENS,
  tokenColor,
  type TokenOption,
} from '@/config/playgroundTokens';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type {
  AssignmentView,
  PieceLayout,
  PieceLinkOpen,
  PiecePins,
  PieceStyle,
  ShapeDirection,
  ShapeKind,
  ShapePiece,
  ShellKind,
  Sketch,
  SketchFrame,
  SketchPiece,
} from '@/types/sketch';
import type { Selection } from './PlaygroundEditor';
import {
  duplicateFrame,
  growToFit,
  frameShell,
  presetSize,
  reorderPiece,
  resizeFrame,
  updateFrame,
  updateInstruction,
  updatePiece,
  type AlignEdge,
  type Rect,
  type SizePreset,
  piecesFingerprint,
  restoreLiveWidget,
  setFrameFill,
  setWidgetOptions,
  setWidgetWindow,
  widgetPresetSize,
  widgetWindowSize,
} from './sketchOps';
import { ASSIGNMENT_VIEW_LABELS, SHELL_LABELS } from './shells';
import { ComponentPieceInspector } from './ComponentPiece';
import { recolorFields } from './recolor';
import { DEFAULT_CALLOUT_COLOR } from './calloutGeometry';
import { moveRadioFocus } from './pieceHelpers';
import { CopyPicker } from './CopyPicker';
import { CopyImageButton } from './CopyImageButton';
import { FramePackToggle } from './FramePackToggle';
import { addLinkedFrame, setPieceLink } from './sketchOps';
import { TOOLS } from '@/config/tools';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { WidgetType } from '@/types';
import type { SketchFixture } from '@/types/sketch';
import { IconSearch } from './IconSearch';
import {
  WIDGET_VIEW_DEFAULT,
  widgetViewsFor,
} from './workingWidget/widgetViews';
import { pieceLabel, SHAPE_LABEL } from './pieceStyle';
import { DEFAULT_SHAPE_THICKNESS, isStrokeShape } from './shapeGeometry';
import { SHAPE_DIRECTIONS, SHAPE_KINDS } from '@/types/sketch';

interface Props {
  sketch: Sketch;
  selection: Selection;
  selRects: Map<string, Rect>;
  focusTextSignal: number;
  commit: (fn: (s: Sketch) => Sketch) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onSelect: (s: Selection) => void;
  onAlign: (edge: AlignEdge) => void;
  onDistribute: (axis: 'x' | 'y') => void;
}

const fieldClass =
  'w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:bg-slate-50 disabled:text-slate-400';
const labelClass = 'text-xs font-semibold text-slate-600';
const iconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 aria-pressed:bg-brand-blue-primary aria-pressed:text-white';
const textBtn =
  'inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="border-b border-slate-200 px-3 py-3">
    <h3 className="mb-2 text-xs font-bold text-slate-500">{title}</h3>
    <div className="flex flex-col gap-2">{children}</div>
  </section>
);

/** A number that applies on Enter or blur. */
const NumberField: React.FC<{
  label: string;
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
  min?: number;
  anchor: ReturnType<typeof tourFieldAttr>;
}> = ({ label, value, onCommit, disabled, min, anchor }) => (
  <label className="flex min-w-0 items-center gap-1.5">
    <span className={`${labelClass} w-4`}>{label}</span>
    <input
      {...anchor}
      key={value}
      type="number"
      defaultValue={Math.round(value)}
      min={min}
      disabled={disabled}
      onBlur={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n) && n !== Math.round(value))
          onCommit(min !== undefined ? Math.max(min, n) : n);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={`${fieldClass} tabular-nums`}
    />
  </label>
);

const TokenSelect: React.FC<{
  label: string;
  field: keyof PieceStyle;
  options: readonly TokenOption[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}> = ({ label, field, options, value, onChange }) => (
  <label className="grid grid-cols-[88px_1fr] items-center gap-2">
    <span className={labelClass}>{label}</span>
    <select
      {...tourFieldAttr('playground.style', 'playground', field)}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
      className={fieldClass}
    >
      <option value="">None</option>
      {value && !options.some((o) => o.value === value) && (
        <option value={value}>{value}</option>
      )}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </label>
);

const COLOR_FIELDS = new Set<keyof PieceStyle>(['bg', 'textColor', 'border']);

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
const SwatchGrid: React.FC<{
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

const FONT_TOKENS: TokenOption[] = FONTS.filter((f) => f.className).map(
  (f) => ({
    value: f.className,
    label: f.label,
  })
);

const STYLE_FIELDS: Record<SketchPiece['kind'], (keyof PieceStyle)[]> = {
  box: ['bg', 'border', 'radius', 'shadow', 'padding'],
  line: ['bg'],
  divider: ['bg'],
  text: [
    'textColor',
    'textSize',
    'weight',
    'font',
    'align',
    'bg',
    'border',
    'radius',
    'padding',
  ],
  icon: ['textColor', 'bg', 'radius', 'padding'],
  shape: ['bg', 'border'],
  component: [],
};

const styleFieldsFor = (piece: SketchPiece): (keyof PieceStyle)[] =>
  piece.kind === 'component'
    ? [...recolorFields(piece.component)]
    : piece.kind === 'shape' && isStrokeShape(piece.shape)
      ? ['border']
      : STYLE_FIELDS[piece.kind];

/** A line or arrow's only colour is its stroke, so it reads as its colour. */
const styleLabelFor = (piece: SketchPiece, field: keyof PieceStyle) =>
  piece.kind === 'shape' && isStrokeShape(piece.shape) && field === 'border'
    ? 'Color'
    : STYLE_META[field].label;

const SHAPE_CHOICES = {
  closed: ['ellipse', 'triangle', 'diamond'],
  stroke: ['line', 'arrow'],
} as const satisfies Record<string, readonly ShapeKind[]>;

const DIRECTION_LABEL: Record<ShapeDirection, string> = {
  right: 'Right',
  left: 'Left',
  down: 'Down',
  up: 'Up',
  'down-right': 'Down right',
  'up-right': 'Up right',
  'down-left': 'Down left',
  'up-left': 'Up left',
};

const ShapeFields: React.FC<{
  piece: ShapePiece;
  set: (fn: (p: SketchPiece) => SketchPiece) => void;
}> = ({ piece, set }) => {
  const stroke = isStrokeShape(piece.shape);
  const setShape = (fn: (p: ShapePiece) => ShapePiece) =>
    set((p) => (p.kind === 'shape' ? fn(p) : p));
  const thickness = piece.thickness ?? DEFAULT_SHAPE_THICKNESS;
  return (
    <>
      <label className="grid grid-cols-[88px_1fr] items-center gap-2">
        <span className={labelClass}>Shape</span>
        <select
          {...tourAttr('playground.piece-shape')}
          value={piece.shape}
          onChange={(e) => {
            const shape = SHAPE_KINDS.find((k) => k === e.target.value);
            if (shape) setShape((p) => ({ ...p, shape }));
          }}
          className={fieldClass}
        >
          {SHAPE_CHOICES[stroke ? 'stroke' : 'closed'].map((k) => (
            <option key={k} value={k}>
              {SHAPE_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {stroke && (
        <label className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className={labelClass}>Direction</span>
          <select
            {...tourAttr('playground.piece-direction')}
            value={piece.direction ?? 'right'}
            onChange={(e) => {
              const direction = SHAPE_DIRECTIONS.find(
                (d) => d === e.target.value
              );
              if (direction) setShape((p) => ({ ...p, direction }));
            }}
            className={fieldClass}
          >
            {SHAPE_DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {DIRECTION_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="grid grid-cols-[88px_1fr] items-center gap-2">
        <span className={labelClass}>Thickness</span>
        <input
          {...tourAttr('playground.piece-thickness')}
          key={`${piece.id}-${thickness}`}
          type="number"
          min={1}
          max={24}
          defaultValue={thickness}
          onBlur={(e) => {
            const raw = e.target.value.trim();
            const n = Math.round(Number(raw));
            const next =
              raw === '' || !Number.isFinite(n)
                ? thickness
                : Math.min(24, Math.max(1, n));
            e.target.value = String(next);
            if (next !== thickness)
              setShape((p) => ({ ...p, thickness: next }));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className={`${fieldClass} tabular-nums`}
        />
      </label>
    </>
  );
};

const STYLE_META: Record<
  string,
  { label: string; options: readonly TokenOption[] }
> = {
  bg: { label: 'Fill', options: BG_TOKENS },
  textColor: { label: 'Color', options: TEXT_COLOR_TOKENS },
  border: { label: 'Border', options: BORDER_TOKENS },
  radius: { label: 'Corners', options: RADIUS_TOKENS },
  shadow: { label: 'Shadow', options: SHADOW_TOKENS },
  padding: { label: 'Padding', options: PADDING_TOKENS },
  font: { label: 'Font', options: FONT_TOKENS },
  textSize: { label: 'Size', options: TEXT_SIZE_TOKENS },
  weight: { label: 'Weight', options: WEIGHT_TOKENS },
  align: { label: 'Align', options: ALIGN_TOKENS },
};

const PIN_SIDES: { side: keyof PiecePins; label: string }[] = [
  { side: 'left', label: 'Left' },
  { side: 'right', label: 'Right' },
  { side: 'top', label: 'Top' },
  { side: 'bottom', label: 'Bottom' },
];

const ALIGN_BUTTONS: { edge: AlignEdge; label: string; icon: LucideIcon }[] = [
  { edge: 'left', label: 'Align left', icon: AlignStartVertical },
  { edge: 'hcenter', label: 'Align centers', icon: AlignCenterVertical },
  { edge: 'right', label: 'Align right', icon: AlignEndVertical },
  { edge: 'top', label: 'Align top', icon: AlignStartHorizontal },
  { edge: 'vcenter', label: 'Align middles', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
];

const AlignRow: React.FC<{ onAlign: (e: AlignEdge) => void }> = ({
  onAlign,
}) => (
  <div className="flex flex-wrap gap-0.5">
    {ALIGN_BUTTONS.map((b) => (
      <button
        {...tourFieldAttr('playground.align', 'playground', b.edge)}
        key={b.edge}
        type="button"
        className={iconBtn}
        aria-label={b.label}
        title={b.label}
        onClick={() => onAlign(b.edge)}
      >
        <b.icon className="h-4 w-4" aria-hidden />
      </button>
    ))}
  </div>
);

const WIDGET_OPTIONS = [...TOOLS]
  .filter((t) => t.type in WIDGET_DEFAULTS)
  .sort((a, b) => a.label.localeCompare(b.label));

const FIXTURE_LABELS: Record<SketchFixture, string> = {
  empty: 'Empty',
  typical: 'Typical',
  stress: 'Stress',
};

const WidgetOptions: React.FC<{
  frame: SketchFrame;
  widget: {
    widgetType: WidgetType;
    fixture: SketchFixture;
    view?: string;
    toolbar?: boolean;
  };
  commit: Props['commit'];
}> = ({ frame, widget, commit }) => {
  const views = widgetViewsFor(widget.widgetType);
  return (
    <>
      <label className="grid grid-cols-[88px_1fr] items-center gap-2">
        <span className={labelClass}>Widget</span>
        <select
          {...tourAttr('playground.frame-widget')}
          value={widget.widgetType}
          onChange={(e) =>
            commit((s) =>
              updateFrame(s, frame.id, {
                // A new widget keeps the window and Toolbar but starts on its own face.
                content: {
                  kind: 'widget',
                  widgetType: e.target.value as WidgetType,
                  fixture: widget.fixture,
                  windowW: widgetWindowSize(frame).w,
                  windowH: widgetWindowSize(frame).h,
                  ...(widget.toolbar ? { toolbar: true } : {}),
                },
              })
            )
          }
          className={fieldClass}
        >
          {WIDGET_OPTIONS.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid grid-cols-[88px_1fr] items-center gap-2">
        <span className={labelClass}>Data</span>
        <select
          {...tourAttr('playground.frame-fixture')}
          value={widget.fixture}
          onChange={(e) =>
            commit((s) =>
              setWidgetOptions(s, frame.id, {
                fixture: e.target.value as SketchFixture,
              })
            )
          }
          className={fieldClass}
        >
          {(Object.keys(FIXTURE_LABELS) as SketchFixture[]).map((k) => (
            <option key={k} value={k}>
              {FIXTURE_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      {views.length > 0 && (
        <label className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className={labelClass}>View</span>
          <select
            {...tourAttr('playground.frame-widget-view')}
            value={widget.view ?? WIDGET_VIEW_DEFAULT}
            onChange={(e) =>
              commit((s) =>
                setWidgetOptions(s, frame.id, {
                  view:
                    e.target.value === WIDGET_VIEW_DEFAULT
                      ? null
                      : e.target.value,
                })
              )
            }
            className={fieldClass}
          >
            <option value={WIDGET_VIEW_DEFAULT}>Widget</option>
            {views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid grid-cols-3 gap-2">
        <button
          {...tourAttr('playground.frame-window')}
          type="button"
          aria-pressed={frame.showChrome}
          onClick={() =>
            commit((s) =>
              setWidgetOptions(s, frame.id, { showChrome: !frame.showChrome })
            )
          }
          className={`${textBtn} justify-center aria-pressed:border-brand-blue-primary aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary`}
        >
          Window
        </button>
        <button
          {...tourAttr('playground.frame-settings')}
          type="button"
          aria-pressed={frame.showSettings}
          onClick={() =>
            commit((s) =>
              setWidgetOptions(s, frame.id, {
                showSettings: !frame.showSettings,
              })
            )
          }
          className={`${textBtn} justify-center aria-pressed:border-brand-blue-primary aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary`}
        >
          Settings
        </button>
        <button
          {...tourAttr('playground.frame-toolbar')}
          type="button"
          aria-pressed={widget.toolbar === true}
          onClick={() =>
            commit((s) =>
              setWidgetOptions(s, frame.id, {
                showToolbar: widget.toolbar !== true,
              })
            )
          }
          className={`${textBtn} justify-center aria-pressed:border-brand-blue-primary aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary`}
        >
          Toolbar
        </button>
      </div>
    </>
  );
};

/** S3: Packed/Unpacked, plus a way back to the working widget once its Pieces are edited. */
const PackOptions: React.FC<{
  sketch: Sketch;
  frame: SketchFrame;
  commit: Props['commit'];
}> = ({ sketch, frame, commit }) => {
  const unpack = frame.content.kind === 'widget' ? frame.content.unpack : null;
  const edited =
    !!unpack &&
    (unpack.state === 'locked' ||
      piecesFingerprint(sketch.pieces.filter((p) => p.frameId === frame.id)) !==
        unpack.fingerprint);
  return (
    <>
      <FramePackToggle frame={frame} commit={commit} />
      {unpack?.state === 'locked' && (
        <p className="text-xs text-slate-700">
          Your edits are kept as a picture.
        </p>
      )}
      {edited && (
        <button
          {...tourAttr('playground.frame-reset')}
          type="button"
          title="Your edits will be removed."
          onClick={() => commit((s) => restoreLiveWidget(s, frame.id))}
          className={`${textBtn} justify-center`}
        >
          <RotateCcw className="h-4 w-4" aria-hidden />
          Reset to live widget
        </button>
      )}
    </>
  );
};

const FrameInspector: React.FC<{
  sketch: Sketch;
  frame: SketchFrame;
  props: Props;
}> = ({ sketch, frame, props }) => {
  const { commit, onDelete, onSelect } = props;
  const shell = frameShell(frame);
  const view =
    frame.content.kind === 'shell' ? frame.content.assignmentView : undefined;
  const chosen = sketch.chosenFrameId === frame.id;
  const packedFlag: { packed?: true } =
    frame.content.kind === 'shell' && frame.content.packed
      ? { packed: true }
      : {};
  const isWidget = frame.content.kind === 'widget';
  // Unpacked, the Frame sizes like a drawn one and its Pieces refit.
  const widget =
    frame.content.kind === 'widget' && !frame.content.unpack
      ? frame.content
      : null;
  const win = widget ? widgetWindowSize(frame) : { w: frame.w, h: frame.h };
  const resize = (w: number, h: number) =>
    commit((s) =>
      widget ? setWidgetWindow(s, frame.id, { w, h }) : resize0(s, w, h)
    );
  const resize0 = (s: Sketch, w: number, h: number) =>
    resizeFrame(s, frame.id, { x: frame.x, y: frame.y, w, h }, true);
  return (
    <>
      <Section title="Frame">
        <input
          {...tourAttr('playground.frame-name')}
          aria-label="Frame name"
          key={frame.name}
          defaultValue={frame.name}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== frame.name)
              commit((s) => updateFrame(s, frame.id, { name }));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className={fieldClass}
        />
        {isWidget ? (
          <>
            {widget && (
              <WidgetOptions frame={frame} widget={widget} commit={commit} />
            )}
            <PackOptions sketch={sketch} frame={frame} commit={commit} />
          </>
        ) : (
          <>
            {frame.content.kind === 'shell' && (
              <FramePackToggle frame={frame} commit={commit} />
            )}
            <label className="grid grid-cols-[88px_1fr] items-center gap-2">
              <span className={labelClass}>Shell</span>
              <select
                {...tourAttr('playground.frame-shell')}
                value={shell}
                disabled={frame.content.kind !== 'shell'}
                onChange={(e) => {
                  const next = e.target.value as ShellKind;
                  commit((s) =>
                    updateFrame(s, frame.id, {
                      content:
                        next === 'assignment'
                          ? {
                              kind: 'shell',
                              shell: next,
                              assignmentView: view ?? 'monitor',
                              ...packedFlag,
                            }
                          : { kind: 'shell', shell: next, ...packedFlag },
                    })
                  );
                }}
                className={fieldClass}
              >
                {(Object.keys(SHELL_LABELS) as ShellKind[]).map((k) => (
                  <option key={k} value={k}>
                    {SHELL_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {shell === 'assignment' && (
          <label className="grid grid-cols-[88px_1fr] items-center gap-2">
            <span className={labelClass}>View</span>
            <select
              {...tourAttr('playground.frame-view')}
              value={view ?? 'monitor'}
              onChange={(e) =>
                commit((s) =>
                  updateFrame(s, frame.id, {
                    content: {
                      kind: 'shell',
                      shell: 'assignment',
                      assignmentView: e.target.value as AssignmentView,
                      ...packedFlag,
                    },
                  })
                )
              }
              className={fieldClass}
            >
              {(Object.keys(ASSIGNMENT_VIEW_LABELS) as AssignmentView[]).map(
                (k) => (
                  <option key={k} value={k}>
                    {ASSIGNMENT_VIEW_LABELS[k]}
                  </option>
                )
              )}
            </select>
          </label>
        )}
        <button
          {...tourAttr('playground.frame-chosen')}
          type="button"
          aria-pressed={chosen}
          disabled={chosen}
          onClick={() => commit((s) => ({ ...s, chosenFrameId: frame.id }))}
          className={`${textBtn} justify-center disabled:cursor-default aria-pressed:border-amber-300 aria-pressed:bg-amber-50 aria-pressed:text-amber-900`}
        >
          <Star
            className={`h-4 w-4 ${chosen ? 'fill-amber-400 text-amber-500' : ''}`}
            aria-hidden
          />
          {chosen ? 'Chosen frame' : 'Mark as chosen'}
        </button>
        <SwatchGrid
          label={widget ? 'Window color' : 'Fill'}
          options={BG_TOKENS}
          value={frame.fill}
          onChange={(v) => commit((s) => setFrameFill(s, frame.id, v))}
          anchor={tourAttr('playground.frame-color')}
        />
      </Section>
      <Section title="Size">
        <label className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className={labelClass}>Preset</span>
          <select
            {...tourAttr('playground.frame-preset')}
            value=""
            onChange={(e) => {
              const preset = e.target.value as SizePreset;
              const size = widget
                ? widgetPresetSize(widget.widgetType, preset)
                : presetSize(shell, preset);
              resize(size.w, size.h);
            }}
            className={fieldClass}
          >
            <option value="" disabled>
              Select a size
            </option>
            <option value="default">Default</option>
            <option value="small">Small</option>
            <option value="large">Large</option>
            <option value="projector">Projector</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="W"
            value={win.w}
            min={80}
            anchor={tourFieldAttr('playground.frame-size', 'playground', 'w')}
            onCommit={(w) => resize(w, win.h)}
          />
          <NumberField
            label="H"
            value={win.h}
            min={80}
            anchor={tourFieldAttr('playground.frame-size', 'playground', 'h')}
            onCommit={(h) => resize(win.w, h)}
          />
        </div>
        <p className="text-xs text-slate-500">
          Designed at{' '}
          {frame.sizesDesignedAt.map((z) => `${z.w} × ${z.h}`).join(', ')}
        </p>
      </Section>
      <Section title="Frame actions">
        <div className="flex flex-wrap gap-2">
          <button
            {...tourAttr('playground.frame-duplicate')}
            type="button"
            className={textBtn}
            onClick={() => {
              let id = '';
              commit((s) => {
                const r = duplicateFrame(s, frame.id);
                id = r.frameId;
                return r.sketch;
              });
              if (id) onSelect({ kind: 'frame', id });
            }}
          >
            <CopyPlus className="h-4 w-4" aria-hidden />
            Duplicate
          </button>
          <CopyImageButton
            anchor={tourAttr('playground.frame-copy-image')}
            options={{ dropShadow: true }}
            getElement={() =>
              document.querySelector<HTMLElement>(
                `[data-frame-body="${CSS.escape(frame.id)}"]`
              )
            }
          />
          <button
            {...tourAttr('playground.frame-delete')}
            type="button"
            className={`${textBtn} border-red-200 text-red-700 hover:bg-red-50`}
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            Delete
          </button>
        </div>
      </Section>
    </>
  );
};

const NEW_FRAME = '__new';
const LINK_OPEN_OPTIONS: { value: PieceLinkOpen; label: string }[] = [
  { value: 'view', label: 'View' },
  { value: 'menu', label: 'Menu' },
  { value: 'dialog', label: 'Dialog' },
];

/** Prototype link: clicking the Piece in a Packed Frame opens another Frame. */
const LinkFields: React.FC<{
  sketch: Sketch;
  piece: SketchPiece;
  commit: Props['commit'];
}> = ({ sketch, piece, commit }) => {
  const others = sketch.frames.filter((f) => f.id !== piece.frameId);
  const link = piece.link;
  const open = link?.open ?? 'view';
  return (
    <Section title="Link">
      <label className="grid grid-cols-[88px_1fr] items-center gap-2">
        <span className={labelClass}>On click</span>
        <select
          {...tourAttr('playground.piece-link')}
          value={link?.frameId ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            commit((s) =>
              v === NEW_FRAME
                ? addLinkedFrame(s, piece.id, open).sketch
                : setPieceLink(
                    s,
                    piece.id,
                    v ? { frameId: v, open } : undefined
                  )
            );
          }}
          className={fieldClass}
        >
          <option value="">Nothing</option>
          {others.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
          <option value={NEW_FRAME}>New frame</option>
        </select>
      </label>
      {link && (
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className={labelClass}>Opens as</span>
          <SegmentedControl
            value={open}
            onChange={(next) =>
              commit((s) =>
                setPieceLink(s, piece.id, { frameId: link.frameId, open: next })
              )
            }
            options={LINK_OPEN_OPTIONS}
            role="radiogroup"
            ariaLabel="Opens as"
            fullWidth
            anchor={tourAttr('playground.piece-link-open')}
          />
        </div>
      )}
    </Section>
  );
};

const PieceInspector: React.FC<{
  sketch: Sketch;
  piece: SketchPiece;
  props: Props;
}> = ({ sketch, piece, props }) => {
  const { commit, onDelete, onDuplicate, onAlign, focusTextSignal } = props;
  const [iconOpen, setIconOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const parent = piece.parentId
    ? sketch.pieces.find((p) => p.id === piece.parentId)
    : undefined;
  const inFlow = !!parent?.layout;
  const set = (fn: (p: SketchPiece) => SketchPiece) =>
    commit((s) => updatePiece(s, piece.id, fn));
  const setStyle = (field: keyof PieceStyle, v: string | undefined) =>
    set((p) => {
      const style = { ...p.style, [field]: v };
      if (!v) delete style[field];
      return { ...p, style: Object.keys(style).length ? style : undefined };
    });
  const setLayout = (layout: PieceLayout | undefined) =>
    commit((s) =>
      growToFit(
        updatePiece(s, piece.id, (p) => ({ ...p, layout })),
        piece.id
      )
    );

  useEffect(() => {
    if (focusTextSignal) textRef.current?.focus();
  }, [focusTextSignal]);

  return (
    <>
      <Section title={pieceLabel(piece)}>
        <input
          {...tourAttr('playground.piece-name')}
          aria-label="Layer name"
          placeholder="Layer name"
          key={piece.name ?? ''}
          defaultValue={piece.name ?? ''}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name !== (piece.name ?? ''))
              set((p) => ({ ...p, name: name || undefined }));
          }}
          className={fieldClass}
        />
        {piece.kind === 'text' && (
          <textarea
            {...tourAttr('playground.piece-text')}
            ref={textRef}
            aria-label="Text"
            key={piece.text}
            defaultValue={piece.text}
            rows={3}
            onBlur={(e) => {
              if (e.target.value !== piece.text)
                set((p) => {
                  if (p.kind !== 'text') return p;
                  // Edited words drop the copied runs.
                  const { runs: _runs, ...rest } = p;
                  return {
                    ...rest,
                    text: e.target.value,
                    copy: { source: 'new' },
                  };
                });
            }}
            className={`${fieldClass} resize-y`}
          />
        )}
        {piece.kind === 'text' && (
          <CopyPicker
            text={piece.text}
            copy={piece.copy}
            onChange={({ text, copy }) =>
              set((p) => {
                if (p.kind !== 'text') return p;
                const { runs: _runs, ...rest } = p;
                return { ...rest, text, copy };
              })
            }
          />
        )}
        {piece.kind === 'shape' && <ShapeFields piece={piece} set={set} />}
        {piece.kind === 'icon' && (
          <>
            <button
              {...tourAttr('playground.piece-icon')}
              type="button"
              aria-expanded={iconOpen}
              onClick={() => setIconOpen((v) => !v)}
              className={textBtn}
            >
              Change icon
            </button>
            {iconOpen && (
              <IconSearch
                autoFocus
                onPick={(icon) => {
                  set((p) => (p.kind === 'icon' ? { ...p, icon } : p));
                  setIconOpen(false);
                }}
              />
            )}
          </>
        )}
      </Section>
      {sketch.frames.find((f) => f.id === piece.frameId)?.content.kind ===
        'shell' && <LinkFields sketch={sketch} piece={piece} commit={commit} />}
      {piece.kind === 'component' && (
        <Section title="Settings">
          <ComponentPieceInspector
            piece={piece}
            onChange={(next) =>
              set((p) => (p.kind === 'component' ? { ...p, props: next } : p))
            }
          />
        </Section>
      )}
      <Section title="Position">
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="X"
            value={piece.x}
            disabled={inFlow}
            anchor={tourFieldAttr('playground.piece-rect', 'playground', 'x')}
            onCommit={(x) => set((p) => ({ ...p, x }))}
          />
          <NumberField
            label="Y"
            value={piece.y}
            disabled={inFlow}
            anchor={tourFieldAttr('playground.piece-rect', 'playground', 'y')}
            onCommit={(y) => set((p) => ({ ...p, y }))}
          />
          <NumberField
            label="W"
            value={piece.w}
            min={1}
            anchor={tourFieldAttr('playground.piece-rect', 'playground', 'w')}
            onCommit={(w) => set((p) => ({ ...p, w }))}
          />
          <NumberField
            label="H"
            value={piece.h}
            min={1}
            anchor={tourFieldAttr('playground.piece-rect', 'playground', 'h')}
            onCommit={(h) => set((p) => ({ ...p, h }))}
          />
        </div>
        {!inFlow && (
          <div className="flex flex-col gap-1.5">
            <span className={labelClass}>Pin to</span>
            <div className="grid grid-cols-4 gap-1">
              {PIN_SIDES.map(({ side, label }) => (
                <button
                  {...tourFieldAttr('playground.piece-pin', 'playground', side)}
                  key={side}
                  type="button"
                  aria-pressed={!!piece.pins?.[side]}
                  onClick={() =>
                    set((p) => {
                      const pins = { ...p.pins, [side]: !p.pins?.[side] };
                      const any = Object.values(pins).some(Boolean);
                      return { ...p, pins: any ? pins : undefined };
                    })
                  }
                  className="rounded-md border border-slate-300 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 aria-pressed:border-brand-blue-primary aria-pressed:bg-brand-blue-primary aria-pressed:text-white"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </Section>
      {styleFieldsFor(piece).length > 0 && (
        <Section title="Style">
          {styleFieldsFor(piece).map((field) =>
            COLOR_FIELDS.has(field) ? (
              <SwatchGrid
                key={field}
                label={styleLabelFor(piece, field)}
                options={STYLE_META[field].options}
                value={piece.style?.[field]}
                onChange={(v) => setStyle(field, v)}
                anchor={tourFieldAttr('playground.style', 'playground', field)}
              />
            ) : (
              <TokenSelect
                key={field}
                label={STYLE_META[field].label}
                field={field}
                options={STYLE_META[field].options}
                value={piece.style?.[field]}
                onChange={(v) => setStyle(field, v)}
              />
            )
          )}
        </Section>
      )}
      {piece.kind === 'box' && (
        <Section title="Layout">
          <SegmentedControl<'none' | 'row' | 'column'>
            anchor={tourAttr('playground.piece-layout')}
            ariaLabel="Layout"
            role="radiogroup"
            fullWidth
            value={piece.layout?.direction ?? 'none'}
            onChange={(v) =>
              setLayout(
                v === 'none'
                  ? undefined
                  : { gap: 'gap-2', ...piece.layout, direction: v }
              )
            }
            options={[
              { value: 'none', label: 'Free' },
              { value: 'row', label: 'Row' },
              { value: 'column', label: 'Column' },
            ]}
          />
          {piece.layout && (
            <>
              <label className="grid grid-cols-[88px_1fr] items-center gap-2">
                <span className={labelClass}>Gap</span>
                <select
                  {...tourAttr('playground.piece-gap')}
                  value={piece.layout.gap}
                  onChange={(e) =>
                    piece.layout &&
                    setLayout({ ...piece.layout, gap: e.target.value })
                  }
                  className={fieldClass}
                >
                  {GAP_TOKENS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid grid-cols-[88px_1fr] items-center gap-2">
                <span className={labelClass}>Align</span>
                <select
                  {...tourAttr('playground.piece-align-items')}
                  value={piece.layout.align ?? 'start'}
                  onChange={(e) =>
                    piece.layout &&
                    setLayout({
                      ...piece.layout,
                      align: e.target.value as PieceLayout['align'],
                    })
                  }
                  className={fieldClass}
                >
                  <option value="start">Start</option>
                  <option value="center">Center</option>
                  <option value="end">End</option>
                  <option value="stretch">Stretch</option>
                </select>
              </label>
              <label className="grid grid-cols-[88px_1fr] items-center gap-2">
                <span className={labelClass}>Spread</span>
                <select
                  {...tourAttr('playground.piece-justify')}
                  value={piece.layout.justify ?? 'start'}
                  onChange={(e) =>
                    piece.layout &&
                    setLayout({
                      ...piece.layout,
                      justify: e.target.value as PieceLayout['justify'],
                    })
                  }
                  className={fieldClass}
                >
                  <option value="start">Start</option>
                  <option value="center">Center</option>
                  <option value="end">End</option>
                  <option value="between">Space between</option>
                </select>
              </label>
            </>
          )}
        </Section>
      )}
      <Section title="Arrange">
        {!inFlow && <AlignRow onAlign={onAlign} />}
        <div className="flex flex-wrap gap-2">
          <button
            {...tourAttr('playground.piece-forward')}
            type="button"
            className={iconBtn}
            aria-label="Bring forward"
            title="Bring forward"
            onClick={() => commit((s) => reorderPiece(s, piece.id, 1))}
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
          </button>
          <button
            {...tourAttr('playground.piece-backward')}
            type="button"
            className={iconBtn}
            aria-label="Send backward"
            title="Send backward"
            onClick={() => commit((s) => reorderPiece(s, piece.id, -1))}
          >
            <ArrowDown className="h-4 w-4" aria-hidden />
          </button>
          <button
            {...tourAttr('playground.piece-duplicate')}
            type="button"
            className={textBtn}
            onClick={onDuplicate}
          >
            <CopyPlus className="h-4 w-4" aria-hidden />
            Duplicate
          </button>
          <CopyImageButton
            anchor={tourAttr('playground.piece-copy-image')}
            getElement={() =>
              document.querySelector<HTMLElement>(
                `[data-frame-body] [data-piece-id="${CSS.escape(piece.id)}"]`
              )
            }
          />
          <button
            {...tourAttr('playground.piece-delete')}
            type="button"
            className={`${textBtn} border-red-200 text-red-700 hover:bg-red-50`}
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            Delete
          </button>
        </div>
      </Section>
    </>
  );
};

export const PlaygroundInspector: React.FC<Props> = (props) => {
  const { sketch, selection, commit, onDelete, onAlign, onDistribute } = props;
  let body: React.ReactNode;
  if (!selection) {
    body = (
      <p className="px-3 py-4 text-sm text-slate-500">
        Select a frame or a layer.
      </p>
    );
  } else if (selection.kind === 'frame') {
    const frame = sketch.frames.find((f) => f.id === selection.id);
    body = frame ? (
      <FrameInspector
        key={frame.id}
        sketch={sketch}
        frame={frame}
        props={props}
      />
    ) : null;
  } else if (selection.kind === 'instruction') {
    const ins = sketch.instructions.find((i) => i.id === selection.id);
    body = ins ? (
      <Section
        title={ins.kind === 'note' ? 'Note for Claude' : 'Arrow for Claude'}
      >
        <SwatchGrid
          label="Color"
          options={BG_TOKENS}
          value={ins.color ?? DEFAULT_CALLOUT_COLOR}
          onChange={(v) =>
            commit((s) =>
              updateInstruction(s, ins.id, (i) => {
                const { color: _c, ...rest } = i;
                return v && v !== DEFAULT_CALLOUT_COLOR
                  ? { ...rest, color: v }
                  : rest;
              })
            )
          }
          anchor={tourAttr('playground.instruction-color')}
        />
        <button
          {...tourAttr('playground.instruction-delete')}
          type="button"
          className={`${textBtn} self-start border-red-200 text-red-700 hover:bg-red-50`}
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
          Delete
        </button>
      </Section>
    ) : null;
  } else if (selection.ids.length === 1) {
    const piece = sketch.pieces.find((p) => p.id === selection.ids[0]);
    body = piece ? (
      <PieceInspector
        key={piece.id}
        sketch={sketch}
        piece={piece}
        props={props}
      />
    ) : null;
  } else {
    body = (
      <Section title={`${selection.ids.length} layers`}>
        <AlignRow onAlign={onAlign} />
        <div className="flex flex-wrap gap-0.5">
          <button
            {...tourFieldAttr('playground.distribute', 'playground', 'x')}
            type="button"
            className={iconBtn}
            aria-label="Space evenly across"
            title="Space evenly across"
            disabled={selection.ids.length < 3}
            onClick={() => onDistribute('x')}
          >
            <AlignHorizontalSpaceAround className="h-4 w-4" aria-hidden />
          </button>
          <button
            {...tourFieldAttr('playground.distribute', 'playground', 'y')}
            type="button"
            className={iconBtn}
            aria-label="Space evenly down"
            title="Space evenly down"
            disabled={selection.ids.length < 3}
            onClick={() => onDistribute('y')}
          >
            <AlignVerticalSpaceAround className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <button
          {...tourAttr('playground.piece-delete')}
          type="button"
          className={`${textBtn} self-start border-red-200 text-red-700 hover:bg-red-50`}
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
          Delete
        </button>
      </Section>
    );
  }
  return (
    <aside
      className="w-72 shrink-0 overflow-y-auto border-l border-slate-200 bg-white pb-6"
      data-testid="playground-inspector"
    >
      {body}
    </aside>
  );
};
