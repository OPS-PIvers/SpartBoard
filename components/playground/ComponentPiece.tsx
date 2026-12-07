// A Sketch's component Piece drawn as the real shared component, and its props inspector (UI_PLAYGROUND.md D17).

import React, { useId } from 'react';
import { icons } from 'lucide-react';
import {
  LUCIDE_ICON_NAMES,
  lucideIconByName,
  moveRadioFocus,
} from './pieceHelpers';
import { pieceZoom } from '@/utils/pieceStyle';
import { Button, type ButtonVariant } from '@/components/common/Button';
import {
  IconButton,
  type IconButtonVariant,
} from '@/components/common/IconButton';
import { Toggle } from '@/components/common/Toggle';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Card } from '@/components/common/Card';
import { SearchField } from '@/components/common/SearchField';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ModalHeader } from '@/components/common/ModalHeader';
import { AnswerDistributionBars } from '@/components/common/AnswerDistributionBars';
import { StepSlider } from '@/components/common/StepSlider';
import { FontSelect } from '@/components/common/FontSelect';
import { FullscreenToggleButton } from '@/components/common/FullscreenToggleButton';
import { MathText } from '@/components/common/MathText';
import { GoogleDriveIcon } from '@/components/common/GoogleDriveIcon';
import { Spinner } from '@/components/common/Spinner';
import { Checkbox } from '@/components/common/Checkbox';
import {
  OverflowMenuPanel,
  type OverflowMenuPanelRow,
} from '@/components/common/OverflowMenu';
import { tourAttr } from '@/config/tourAnchors';
import {
  BUTTON_VARIANTS,
  ICON_BUTTON_VARIANTS,
  PIECE_MANIFEST,
  isPieceName,
  pieceHugs,
  type PieceName,
  type PiecePropSpec,
  type PiecePropValue,
} from '@/config/pieceManifest';
import type {
  ComponentPiece as ComponentPieceData,
  PieceStyle,
} from '@/types/sketch';
import { recolorProps } from './recolor';

type Props = Readonly<Record<string, PiecePropValue>>;
type SetProp = (name: string, value: PiecePropValue) => void;

const str = (v: PiecePropValue | undefined, fallback = ''): string =>
  typeof v === 'string' ? v : fallback;
const bool = (v: PiecePropValue | undefined): boolean => v === true;
const lines = (v: PiecePropValue | undefined): string[] =>
  str(v)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
const oneOf = <T extends string>(
  v: PiecePropValue | undefined,
  options: readonly T[],
  fallback: T
): T => options.find((o) => o === v) ?? fallback;

const LucideByName: React.FC<{ name: unknown; className?: string }> = ({
  name,
  className = 'w-4 h-4',
}) => {
  const icon = lucideIconByName(name);
  return icon
    ? React.createElement(icon, { className, 'aria-hidden': true })
    : null;
};

const iconNode = (name: PiecePropValue | undefined) =>
  lucideIconByName(name) ? <LucideByName name={name} /> : undefined;

const BUTTON_VARIANT_OPTIONS: readonly ButtonVariant[] = BUTTON_VARIANTS;
const ICON_BUTTON_VARIANT_OPTIONS: readonly IconButtonVariant[] =
  ICON_BUTTON_VARIANTS;

// "Paris: 14 *" is a row of 14 marked correct.
const parseBarRows = (v: PiecePropValue | undefined) =>
  lines(v).map((line, i) => {
    const correct = line.endsWith('*');
    const body = correct ? line.slice(0, -1).trim() : line;
    const at = body.lastIndexOf(':');
    const label = at === -1 ? body : body.slice(0, at).trim();
    const count = at === -1 ? 0 : Number(body.slice(at + 1)) || 0;
    return { key: `${i}`, label, count, isCorrect: correct };
  });

// "Pencil: Edit >" is a row with an icon and a side menu; " *" checks it and " !" makes it red.
const parseMenuRows = (v: PiecePropValue | undefined): OverflowMenuPanelRow[] =>
  lines(v).map((line) => {
    let label = line;
    const row: OverflowMenuPanelRow = { label };
    for (;;) {
      const mark = /\s([*!>])$/.exec(label);
      if (!mark) break;
      if (mark[1] === '*') row.checked = true;
      else if (mark[1] === '!') row.destructive = true;
      else row.hasSub = true;
      label = label.slice(0, mark.index).trimEnd();
    }
    const at = label.indexOf(':');
    const icon = at > 0 ? lucideIconByName(label.slice(0, at).trim()) : null;
    if (icon) {
      row.icon = icon;
      label = label.slice(at + 1).trim();
    }
    return { ...row, label };
  });

const noop = (): void => undefined;

/** One renderer per manifest entry; the type keeps the two in step. */
const RENDERERS: Record<
  PieceName,
  (props: Props, set: SetProp) => React.ReactNode
> = {
  Button: (p) => (
    <Button
      variant={oneOf(p.variant, BUTTON_VARIANT_OPTIONS, 'primary')}
      size={oneOf(p.size, ['sm', 'md', 'lg', 'icon'] as const, 'md')}
      shape={oneOf(p.shape, ['default', 'pill', 'square'] as const, 'default')}
      icon={iconNode(p.icon)}
      isLoading={bool(p.isLoading)}
      disabled={bool(p.disabled)}
    >
      {str(p.children)}
    </Button>
  ),
  IconButton: (p, set) => (
    <IconButton
      icon={iconNode(p.icon) ?? iconNode('Square')}
      label={str(p.label, 'Button')}
      variant={oneOf(p.variant, ICON_BUTTON_VARIANT_OPTIONS, 'ghost')}
      size={oneOf(p.size, ['sm', 'md', 'lg', 'xl'] as const, 'md')}
      shape={oneOf(p.shape, ['circle', 'square'] as const, 'circle')}
      active={bool(p.active)}
      disabled={bool(p.disabled)}
      onClick={() => set('active', !bool(p.active))}
    />
  ),
  Toggle: (p, set) => (
    <Toggle
      checked={bool(p.checked)}
      onChange={(v) => set('checked', v)}
      label={str(p.label)}
      size={oneOf(p.size, ['xs', 'sm', 'md'] as const, 'md')}
      variant={oneOf(
        p.variant,
        ['standard', 'transparent'] as const,
        'standard'
      )}
      showLabels={p.showLabels !== false}
      disabled={bool(p.disabled)}
    />
  ),
  SegmentedControl: (p, set) => {
    const options = lines(p.options).map((label) => ({ value: label, label }));
    return (
      <SegmentedControl
        value={str(p.value, options[0]?.value ?? '')}
        onChange={(v) => set('value', v)}
        options={options}
        fullWidth={bool(p.fullWidth)}
      />
    );
  },
  Card: (p) => (
    <Card
      className="w-full h-full"
      padding={oneOf(p.padding, ['none', 'sm', 'md', 'lg'] as const, 'md')}
      rounded={oneOf(
        p.rounded,
        ['none', 'md', 'lg', 'xl', '2xl', '3xl'] as const,
        '2xl'
      )}
      shadow={oneOf(
        p.shadow,
        ['none', 'sm', 'md', 'lg', 'xl', '2xl'] as const,
        'sm'
      )}
    >
      {str(p.children)}
    </Card>
  ),
  SearchField: (p, set) => (
    <SearchField
      value={str(p.value)}
      onChange={(v) => set('value', v)}
      placeholder={str(p.placeholder, 'Search')}
      size={oneOf(p.size, ['sm', 'md', 'scaled'] as const, 'md')}
      disabled={bool(p.disabled)}
      className="w-full"
    />
  ),
  SettingsLabel: (p) => (
    <SettingsLabel icon={lucideIconByName(p.icon) ?? undefined} as="span">
      {str(p.children)}
    </SettingsLabel>
  ),
  ScaledEmptyState: (p) => (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <ScaledEmptyState
        icon={lucideIconByName(p.icon) ?? icons.Inbox}
        title={str(p.title)}
        subtitle={str(p.subtitle) || undefined}
      />
    </div>
  ),
  ModalHeader: (p) => (
    <div className="w-full">
      <ModalHeader
        title={str(p.title)}
        eyebrow={str(p.eyebrow) || undefined}
        subtitle={str(p.subtitle) || undefined}
        accent={str(p.accent) || undefined}
        onClose={noop}
      />
    </div>
  ),
  AnswerDistributionBars: (p) => {
    const rows = parseBarRows(p.rows);
    return (
      <div className="w-full h-full" style={{ containerType: 'size' }}>
        <AnswerDistributionBars
          rows={rows}
          total={Math.max(
            1,
            rows.reduce((sum, r) => sum + r.count, 0)
          )}
          showCorrect={bool(p.showCorrect)}
          correctLabel="Correct"
        />
      </div>
    );
  },
  StepSlider: (p, set) => {
    const steps = lines(p.steps).map((label) => ({ value: label, label }));
    return (
      <StepSlider
        steps={steps.length > 0 ? steps : [{ value: '', label: '' }]}
        value={str(p.value)}
        onChange={(v) => set('value', v)}
        disabled={bool(p.disabled)}
      />
    );
  },
  FontSelect: (p, set) => (
    <FontSelect
      value={str(p.value)}
      onChange={(id) => set('value', id)}
      disabled={bool(p.disabled)}
    />
  ),
  FullscreenToggleButton: (p, set) => (
    <FullscreenToggleButton
      fullscreen={bool(p.fullscreen)}
      onToggle={() => set('fullscreen', !bool(p.fullscreen))}
      onAccent={bool(p.onAccent)}
    />
  ),
  MathText: (p) => <MathText text={str(p.text)} format={bool(p.format)} />,
  GoogleDriveIcon: () => <GoogleDriveIcon className="h-6 w-6" />,
  Spinner: (p) => (
    <Spinner
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg'] as const, 'md')}
      className="text-slate-400"
    />
  ),
  Checkbox: (p, set) => (
    <Checkbox
      checked={bool(p.checked)}
      onChange={(v) => set('checked', v)}
      label={str(p.label) || undefined}
      disabled={bool(p.disabled)}
    />
  ),
  OverflowMenuPanel: (p) => (
    <div className="w-full self-start">
      <OverflowMenuPanel rows={parseMenuRows(p.rows)} />
    </div>
  ),
};

export interface ComponentPieceProps {
  piece: Pick<ComponentPieceData, 'component' | 'props'> & {
    style?: PieceStyle;
  };
  /** Interacting with a live control (a Toggle, a segment) writes its new props here. */
  onPropsChange?: (props: Record<string, PiecePropValue>) => void;
}

/** Draws a component Piece as the real component, filling the box the canvas gives it. */
export const ComponentPiece: React.FC<ComponentPieceProps> = ({
  piece,
  onPropsChange,
}) => {
  if (!isPieceName(piece.component)) {
    return (
      <div
        className="w-full h-full flex items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-500"
        data-component-piece={piece.component}
      >
        {`${piece.component} is no longer available.`}
      </div>
    );
  }
  const props: Props = {
    ...PIECE_MANIFEST[piece.component].defaults,
    ...piece.props,
  };
  const set: SetProp = (name, value) =>
    onPropsChange?.({ ...piece.props, [name]: value });
  const hug = pieceHugs(piece.component);
  const recolor = recolorProps(piece.component, piece.style);
  // A zoomed component draws smaller or bigger; one that fills its box still fills it.
  const zoom = pieceZoom(piece.style);
  const zoomStyle: React.CSSProperties =
    zoom === 1
      ? {}
      : hug
        ? { zoom }
        : { zoom, width: `${100 / zoom}%`, height: `${100 / zoom}%` };
  return (
    <div
      className={`${
        hug ? 'inline-flex w-max h-max' : 'w-full h-full flex items-center'
      } ${recolor.className}`}
      style={{ ...recolor.style, ...zoomStyle }}
      data-component-piece={piece.component}
      data-hug={hug ? '' : undefined}
    >
      {RENDERERS[piece.component](props, set)}
    </div>
  );
};

const SIZE_WORDS: Record<string, string> = {
  xs: 'Extra small',
  sm: 'Small',
  md: 'Medium',
  lg: 'Large',
  xl: 'Extra large',
  '2xl': '2X large',
  '3xl': '3X large',
};

// "ghost-danger" reads "Ghost danger"; size codes read as words.
const choiceLabel = (opt: string): string => {
  if (opt === '') return 'Default';
  if (SIZE_WORDS[opt]) return SIZE_WORDS[opt];
  const words = opt.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const PropControl: React.FC<{
  spec: PiecePropSpec;
  value: PiecePropValue | undefined;
  onChange: (value: PiecePropValue) => void;
  id: string;
  iconListId: string;
}> = ({ spec, value, onChange, id, iconListId }) => {
  const field =
    'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary';
  switch (spec.kind) {
    case 'boolean':
      return (
        <Toggle
          id={id}
          size="sm"
          checked={value === true}
          onChange={onChange}
          label={spec.label}
          showLabels={false}
        />
      );
    case 'number':
      return (
        // no-tour-anchor: admin-only Playground inspector field, one per Piece prop
        <input
          id={id}
          type="number"
          className={field}
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 1}
          value={typeof value === 'number' ? value : ''}
          onChange={(e) =>
            onChange(e.target.value === '' ? null : Number(e.target.value))
          }
        />
      );
    case 'choice': {
      const labelFor = (opt: string, i: number) =>
        spec.optionLabels?.[i] ?? choiceLabel(opt);
      if (spec.options.length <= 3) {
        return (
          <SegmentedControl
            role="radiogroup"
            ariaLabel={spec.label}
            value={typeof value === 'string' ? value : ''}
            onChange={onChange}
            options={spec.options.map((opt, i) => ({
              value: opt,
              label: labelFor(opt, i),
            }))}
          />
        );
      }
      return (
        // no-tour-anchor: admin-only Playground inspector field, one per Piece prop
        <select
          id={id}
          className={field}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          {spec.options.map((opt, i) => (
            <option key={opt} value={opt}>
              {labelFor(opt, i)}
            </option>
          ))}
        </select>
      );
    }
    case 'list':
      return (
        // no-tour-anchor: admin-only Playground inspector field, one per Piece prop
        <textarea
          id={id}
          rows={3}
          className={`${field} resize-y`}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'icon': {
      return (
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600">
            <LucideByName name={value} />
          </span>
          <input // no-tour-anchor: admin-only Playground inspector field
            id={id}
            className={field}
            list={iconListId}
            value={typeof value === 'string' ? value : ''}
            placeholder="None"
            onChange={(e) =>
              onChange(e.target.value === '' ? null : e.target.value)
            }
          />
        </div>
      );
    }
    case 'text':
      return (
        // no-tour-anchor: admin-only Playground inspector field, one per Piece prop
        <input
          id={id}
          className={field}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
};

const GALLERY_COMPONENTS = new Set<PieceName>(['Button', 'IconButton']);

/** Each variant drawn as the real component, so the look is picked by sight. */
const VariantGallery: React.FC<{
  component: PieceName;
  spec: Extract<PiecePropSpec, { kind: 'choice' }>;
  values: Props;
  onChange: (value: PiecePropValue) => void;
  labelId: string;
}> = ({ component, spec, values, onChange, labelId }) => (
  <div
    {...tourAttr('playground.piece-variant')}
    role="radiogroup"
    aria-labelledby={labelId}
    onKeyDown={moveRadioFocus}
    className="grid grid-cols-2 gap-1.5"
  >
    {spec.options.map((opt, i) => {
      const selected = values[spec.name] === opt;
      const label = spec.optionLabels?.[i] ?? choiceLabel(opt);
      const pick = () => onChange(opt);
      return (
        // no-tour-anchor: one tile per variant; the gallery carries the anchor
        <div
          key={opt}
          role="radio"
          aria-checked={selected}
          aria-label={label}
          tabIndex={selected ? 0 : -1}
          onClick={pick}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              pick();
            }
          }}
          className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border px-1.5 pb-1 pt-2 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${
            selected
              ? 'border-brand-blue-primary bg-brand-blue-lighter/60 ring-1 ring-brand-blue-primary'
              : 'border-slate-200'
          }`}
        >
          <div
            inert
            aria-hidden
            className="pointer-events-none flex h-9 w-full items-center justify-center"
          >
            {RENDERERS[component](
              {
                ...values,
                [spec.name]: opt,
                isLoading: false,
                disabled: false,
              },
              noop
            )}
          </div>
          <span className="text-xs font-semibold text-slate-600">{label}</span>
        </div>
      );
    })}
  </div>
);

export interface ComponentPieceInspectorProps {
  piece: Pick<ComponentPieceData, 'component' | 'props'>;
  onChange: (props: Record<string, PiecePropValue>) => void;
}

/** Edits a component Piece's props from its manifest entry. */
export const ComponentPieceInspector: React.FC<
  ComponentPieceInspectorProps
> = ({ piece, onChange }) => {
  const uid = useId();
  if (!isPieceName(piece.component)) return null;
  const component = piece.component;
  const entry = PIECE_MANIFEST[component];
  const specs: readonly PiecePropSpec[] = entry.props;
  const values: Props = { ...entry.defaults, ...piece.props };
  const iconListId = `${uid}-icons`;
  return (
    <div
      className="flex flex-col divide-y divide-slate-100"
      data-piece-inspector={piece.component}
    >
      {specs.map((spec) => {
        const id = `${uid}-${spec.name}`;
        const onSpecChange = (v: PiecePropValue) =>
          onChange({ ...piece.props, [spec.name]: v });
        if (
          spec.kind === 'choice' &&
          spec.name === 'variant' &&
          GALLERY_COMPONENTS.has(component)
        )
          return (
            <div key={spec.name} className="flex flex-col gap-1.5 py-2.5">
              <span id={id} className="text-xs font-semibold text-slate-600">
                {spec.label}
              </span>
              <VariantGallery
                component={component}
                spec={spec}
                values={values}
                onChange={onSpecChange}
                labelId={id}
              />
            </div>
          );
        return (
          <div key={spec.name} className="flex flex-col gap-1.5 py-2.5">
            <label
              htmlFor={id}
              className="text-xs font-semibold text-slate-600"
            >
              {spec.label}
            </label>
            <PropControl
              spec={spec}
              id={id}
              iconListId={iconListId}
              value={values[spec.name]}
              onChange={(v) => onChange({ ...piece.props, [spec.name]: v })}
            />
          </div>
        );
      })}
      {specs.some((s) => s.kind === 'icon') && (
        <datalist id={iconListId}>
          {LUCIDE_ICON_NAMES.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}
    </div>
  );
};
