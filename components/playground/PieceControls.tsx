// Format row controls for the selected Pieces or Instruction (D13, D14, D19 to D22).
import React, { useState } from 'react';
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
  Baseline,
  CopyPlus,
  PaintBucket,
  Settings2,
  SquareDashed,
  Trash2,
  type LucideIcon,
  Ungroup,
} from 'lucide-react';
import {
  tourAttr,
  tourFieldAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { FormatPopover, formatButtonClass } from './FormatPopover';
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
  type TokenOption,
} from '@/config/playgroundTokens';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type {
  PieceLayout,
  PieceLinkOpen,
  PiecePins,
  PieceStyle,
  ShapeDirection,
  ShapeKind,
  ShapePiece,
  Sketch,
  SketchPiece,
} from '@/types/sketch';
import type { Selection } from './PlaygroundEditor';
import {
  growToFit,
  reorderPiece,
  updateInstruction,
  updatePiece,
  type AlignEdge,
  addLinkedFrame,
  pieceAndBase,
  setPieceLink,
} from './sketchOps';
import { ComponentPieceInspector } from './ComponentPiece';
import { recolorFields } from './recolor';
import { DEFAULT_CALLOUT_COLOR } from './calloutGeometry';
import { CopyPicker } from './CopyPicker';
import { ColorPicker } from './ColorPicker';
import { CopyImageMenu } from './CopyImageMenu';
import {
  SaveComponentButton,
  type SaveComponentResult,
} from './SaveComponentButton';
import { IconSearch } from './IconSearch';
import { pieceLabel, SHAPE_LABEL } from './pieceStyle';
import { DEFAULT_SHAPE_THICKNESS, isStrokeShape } from './shapeGeometry';
import { SHAPE_DIRECTIONS, SHAPE_KINDS } from '@/types/sketch';

interface Props {
  sketch: Sketch;
  selection: Selection;
  focusTextSignal: number;
  commit: (fn: (s: Sketch) => Sketch) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  /** Keeps the selected layers in My components under this name. */
  onSaveComponent: (name: string) => Promise<SaveComponentResult>;
  /** Swaps a component Piece for the Pieces it draws, so each one can be edited. */
  onEditPieces: (id: string) => void;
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
  <section>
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

const TEXT_INLINE = new Set<keyof PieceStyle>([
  'font',
  'textSize',
  'weight',
  'align',
]);

const COLOR_ICON: Record<string, LucideIcon> = {
  bg: PaintBucket,
  textColor: Baseline,
  border: SquareDashed,
};

const rowSelect =
  'h-8 shrink-0 [field-sizing:content] max-w-40 rounded-md border border-slate-300 bg-white pl-2 pr-7 text-sm text-slate-900 hover:border-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';
const rowNumber =
  'h-8 w-16 shrink-0 rounded-md border border-slate-300 bg-white px-2 text-sm tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';
const smallLabel = 'shrink-0 text-xs font-semibold text-slate-500';

const Divider = () => (
  <span className="h-6 w-px shrink-0 bg-slate-200" aria-hidden />
);

/** A style choice in the row with no label: when unset it shows its own name. */
const RowTokenSelect: React.FC<{
  label: string;
  field: keyof PieceStyle;
  options: readonly TokenOption[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}> = ({ label, field, options, value, onChange }) => (
  <select
    {...tourFieldAttr('playground.style', 'playground', field)}
    aria-label={label}
    title={label}
    value={value ?? ''}
    onChange={(e) => onChange(e.target.value || undefined)}
    className={rowSelect}
  >
    <option value="">{label}</option>
    {value && !options.some((o) => o.value === value) && (
      <option value={value}>{value}</option>
    )}
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

/** A number in the row that applies on Enter or blur. */
const RowNumber: React.FC<{
  label: string;
  value: number;
  onCommit: (n: number) => void;
  anchor: ReturnType<typeof tourFieldAttr>;
}> = ({ label, value, onCommit, anchor }) => (
  <label className="flex shrink-0 items-center gap-1">
    <span className={smallLabel}>{label}</span>
    <input
      {...anchor}
      key={value}
      type="number"
      min={1}
      defaultValue={Math.round(value)}
      onBlur={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n) && n !== Math.round(value))
          onCommit(Math.max(1, n));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={rowNumber}
    />
  </label>
);

const AlignMenu: React.FC<{ onAlign: (e: AlignEdge) => void }> = ({
  onAlign,
}) => (
  <OverflowMenu
    ariaLabel="Align"
    triggerAnchor={tourAttr('playground.align-menu')}
    triggerTitle="Align"
    triggerIcon={AlignStartVertical}
    triggerClassName={formatButtonClass}
    items={ALIGN_BUTTONS.map((b) => ({
      id: b.edge,
      label: b.label,
      icon: b.icon,
      onClick: () => onAlign(b.edge),
    }))}
  />
);

const PieceRow: React.FC<{
  sketch: Sketch;
  piece: SketchPiece;
  props: Props;
}> = ({ sketch, piece, props }) => {
  const { commit, onDelete, onDuplicate, onAlign, focusTextSignal } = props;
  const [iconOpen, setIconOpen] = useState(false);
  const parent = piece.parentId
    ? sketch.pieces.find((p) => p.id === piece.parentId)
    : undefined;
  const inFlow = !!parent?.layout;
  const frame = sketch.frames.find((f) => f.id === piece.frameId);
  const part = pieceAndBase(sketch, piece.id);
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
  const fields = styleFieldsFor(piece);
  const colors = fields.filter((f) => COLOR_FIELDS.has(f));
  const inline = fields.filter((f) => TEXT_INLINE.has(f));
  const more = fields.filter(
    (f) => !COLOR_FIELDS.has(f) && !TEXT_INLINE.has(f)
  );
  const inShell =
    sketch.frames.find((f) => f.id === piece.frameId)?.content.kind === 'shell';

  return (
    <>
      <span className="max-w-40 shrink-0 truncate text-sm font-bold text-slate-900">
        {piece.name ?? pieceLabel(piece)}
      </span>
      <FormatPopover
        label="Settings"
        anchor={tourAttr('playground.piece-settings')}
        icon={Settings2}
        width={320}
        openSignal={piece.kind === 'text' ? focusTextSignal : 0}
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Layer name</span>
            <input
              {...tourAttr('playground.piece-name')}
              placeholder={pieceLabel(piece)}
              key={piece.name ?? ''}
              defaultValue={piece.name ?? ''}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name !== (piece.name ?? ''))
                  set((p) => ({ ...p, name: name || undefined }));
              }}
              className={fieldClass}
            />
          </label>
          {piece.kind === 'text' && (
            <>
              <textarea
                {...tourAttr('playground.piece-text')}
                aria-label="Text"
                autoFocus={focusTextSignal > 0}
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
            </>
          )}
          {piece.kind === 'shape' && <ShapeFields piece={piece} set={set} />}
          {piece.kind === 'icon' && (
            <>
              <button
                {...tourAttr('playground.piece-icon')}
                type="button"
                aria-expanded={iconOpen}
                onClick={() => setIconOpen((v) => !v)}
                className={`${textBtn} self-start`}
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
          {piece.kind === 'component' && (
            <ComponentPieceInspector
              piece={piece}
              onChange={(next) =>
                set((p) => (p.kind === 'component' ? { ...p, props: next } : p))
              }
            />
          )}
        </div>
      </FormatPopover>
      {piece.kind === 'component' && (
        <button
          {...tourAttr('playground.piece-edit-pieces')}
          type="button"
          onClick={() => props.onEditPieces(piece.id)}
          className={formatButtonClass}
        >
          <Ungroup className="h-4 w-4" aria-hidden />
          Edit pieces
        </button>
      )}
      {(colors.length > 0 || inline.length > 0 || more.length > 0) && (
        <Divider />
      )}
      {colors.map((field) => (
        <ColorPicker
          key={field}
          icon={
            piece.kind === 'shape' && isStrokeShape(piece.shape)
              ? Baseline
              : COLOR_ICON[field]
          }
          label={styleLabelFor(piece, field)}
          options={STYLE_META[field].options}
          value={piece.style?.[field]}
          onChange={(v) => setStyle(field, v)}
          anchor={tourFieldAttr('playground.style', 'playground', field)}
        />
      ))}
      {inline.map((field) => (
        <RowTokenSelect
          key={field}
          label={STYLE_META[field].label}
          field={field}
          options={STYLE_META[field].options}
          value={piece.style?.[field]}
          onChange={(v) => setStyle(field, v)}
        />
      ))}
      {more.length > 0 && (
        <FormatPopover
          label="Style"
          anchor={tourAttr('playground.piece-style')}
          width={280}
        >
          <div className="flex flex-col gap-2">
            {more.map((field) => (
              <TokenSelect
                key={field}
                label={STYLE_META[field].label}
                field={field}
                options={STYLE_META[field].options}
                value={piece.style?.[field]}
                onChange={(v) => setStyle(field, v)}
              />
            ))}
          </div>
        </FormatPopover>
      )}
      {piece.kind === 'box' && (
        <FormatPopover
          label="Layout"
          anchor={tourAttr('playground.piece-layout-menu')}
          width={300}
        >
          <LayoutFields piece={piece} setLayout={setLayout} />
        </FormatPopover>
      )}
      {inShell && (
        <FormatPopover
          label="Link"
          anchor={tourAttr('playground.piece-link-menu')}
          width={300}
        >
          <LinkFields sketch={sketch} piece={piece} commit={commit} />
        </FormatPopover>
      )}
      <Divider />
      <RowNumber
        label="W"
        value={piece.w}
        anchor={tourFieldAttr('playground.piece-rect', 'playground', 'w')}
        onCommit={(w) => set((p) => ({ ...p, w }))}
      />
      <RowNumber
        label="H"
        value={piece.h}
        anchor={tourFieldAttr('playground.piece-rect', 'playground', 'h')}
        onCommit={(h) => set((p) => ({ ...p, h }))}
      />
      {!inFlow && (
        <FormatPopover
          label="Position"
          anchor={tourAttr('playground.piece-position')}
          width={240}
        >
          <PositionFields piece={piece} set={set} />
        </FormatPopover>
      )}
      <Divider />
      {!inFlow && <AlignMenu onAlign={onAlign} />}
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
      <Divider />
      <SaveComponentButton
        defaultName={piece.name ?? pieceLabel(piece)}
        onSave={props.onSaveComponent}
      />
      <button
        {...tourAttr('playground.piece-duplicate')}
        type="button"
        className={iconBtn}
        aria-label="Duplicate"
        title="Duplicate"
        onClick={onDuplicate}
      >
        <CopyPlus className="h-4 w-4" aria-hidden />
      </button>
      <CopyImageMenu
        sketch={sketch}
        frame={frame}
        part={part}
        anchor={tourAttr('playground.piece-copy-image')}
        className={iconBtn}
        getElement={() =>
          document.querySelector<HTMLElement>(
            `[data-frame-body] [data-piece-id="${CSS.escape(piece.id)}"]`
          )
        }
      />
      <button
        {...tourAttr('playground.piece-delete')}
        type="button"
        className={`${iconBtn} text-red-700 hover:bg-red-50`}
        aria-label="Delete"
        title="Delete"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </>
  );
};

const PositionFields: React.FC<{
  piece: SketchPiece;
  set: (fn: (p: SketchPiece) => SketchPiece) => void;
}> = ({ piece, set }) => (
  <div className="flex flex-col gap-3">
    <div className="grid grid-cols-2 gap-2">
      <NumberField
        label="X"
        value={piece.x}
        anchor={tourFieldAttr('playground.piece-rect', 'playground', 'x')}
        onCommit={(x) => set((p) => ({ ...p, x }))}
      />
      <NumberField
        label="Y"
        value={piece.y}
        anchor={tourFieldAttr('playground.piece-rect', 'playground', 'y')}
        onCommit={(y) => set((p) => ({ ...p, y }))}
      />
    </div>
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
  </div>
);

const LayoutFields: React.FC<{
  piece: SketchPiece;
  setLayout: (layout: PieceLayout | undefined) => void;
}> = ({ piece, setLayout }) => (
  <div className="flex flex-col gap-2">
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
  </div>
);

/** What the format row shows for selected layers or a note: every setting the right panel used to hold. */
export const PieceFormatControls: React.FC<Props> = (props) => {
  const { sketch, selection, commit, onDelete, onAlign, onDistribute } = props;
  if (!selection || selection.kind === 'frame') return null;
  const deleteBtn = (anchor: TourAnchorAttrs) => (
    <button
      {...anchor}
      type="button"
      className={`${iconBtn} text-red-700 hover:bg-red-50`}
      aria-label="Delete"
      title="Delete"
      onClick={onDelete}
    >
      <Trash2 className="h-4 w-4" aria-hidden />
    </button>
  );
  if (selection.kind === 'frames')
    return (
      <>
        <span className="shrink-0 text-sm font-bold text-slate-900">
          {`${selection.ids.length} frames`}
        </span>
        <Divider />
        {deleteBtn(tourAttr('playground.frames-delete'))}
      </>
    );
  if (selection.kind === 'instruction') {
    const ins = sketch.instructions.find((i) => i.id === selection.id);
    if (!ins) return null;
    return (
      <>
        <span className="shrink-0 text-sm font-bold text-slate-900">
          {ins.kind === 'note' ? 'Note for Claude' : 'Arrow for Claude'}
        </span>
        <Divider />
        <ColorPicker
          bare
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
        <Divider />
        {deleteBtn(tourAttr('playground.instruction-delete'))}
      </>
    );
  }
  if (selection.ids.length === 1) {
    const piece = sketch.pieces.find((p) => p.id === selection.ids[0]);
    return piece ? (
      <PieceRow key={piece.id} sketch={sketch} piece={piece} props={props} />
    ) : null;
  }
  return (
    <>
      <span className="shrink-0 text-sm font-bold text-slate-900">
        {`${selection.ids.length} layers`}
      </span>
      <Divider />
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
      <Divider />
      <SaveComponentButton
        defaultName="Component"
        onSave={props.onSaveComponent}
      />
      {deleteBtn(tourAttr('playground.piece-delete'))}
    </>
  );
};
