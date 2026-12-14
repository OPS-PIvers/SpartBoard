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
import {
  NumberField,
  TextAreaField,
  TextField,
} from '@/components/common/TextField';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ModalHeader } from '@/components/common/ModalHeader';
import { AnswerDistributionBars } from '@/components/common/AnswerDistributionBars';
import { StudentNameList } from '@/components/common/StudentNameList';
import { StepSlider } from '@/components/common/StepSlider';
import { FontSelect } from '@/components/common/FontSelect';
import { FullscreenToggleButton } from '@/components/common/FullscreenToggleButton';
import { MathText } from '@/components/common/MathText';
import { GoogleDriveIcon } from '@/components/common/GoogleDriveIcon';
import { Spinner } from '@/components/common/Spinner';
import { Tooltip } from '@/components/common/Tooltip';
import { Select } from '@/components/common/Select';
import { Popover } from '@/components/common/Popover';
import { SettingsRow } from '@/components/common/SettingsRow';
import { Checkbox } from '@/components/common/Checkbox';
import {
  OverflowMenuPanel,
  type OverflowMenuPanelRow,
} from '@/components/common/OverflowMenu';
import { tourAttr } from '@/config/tourAnchors';
import { EditableHeaderTitle } from '@/components/common/EditableHeaderTitle';
import { EditorTabs } from '@/components/common/EditorTabs';
import { SegmentedTabs } from '@/components/common/sessionViews/SegmentedTabs';
import { AiActionButton } from '@/components/common/AiActionButton';
import {
  SplitButton,
  type SplitButtonItem,
} from '@/components/common/SplitButton';
import { AddLink } from '@/components/common/AddLink';
import { ToolToggleLink } from '@/components/common/ToolToggleLink';
import {
  TextLinkButton,
  type TextLinkSize,
  type TextLinkTone,
} from '@/components/common/TextLinkButton';
import { MetaItem, MetaSelect } from '@/components/common/MetaField';
import { FolderSelectField } from '@/components/common/library/FolderSelectField';
import { ToggleRow } from '@/components/common/ToggleRow';
import { CollapsibleSection } from '@/components/common/library/CollapsibleSection';
import { StatTile } from '@/components/common/sessionViews/StatTile';
import { ScorePill } from '@/components/common/sessionViews/ScorePill';
import { SessionBadge } from '@/components/common/sessionViews/SessionBadge';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ViewCountBadge } from '@/components/common/library/ViewCountBadge';
import { ActionButton } from '@/components/common/sessionViews/ActionButton';
import {
  StepNumberField,
  StepSubRows,
  StepToggleRow,
} from '@/components/common/library/assignStepper/QuizStepRows';
import {
  BUTTON_VARIANTS,
  ICON_BUTTON_VARIANTS,
  PIECE_MANIFEST,
  SECTION_LABEL_SIZES,
  SECTION_LABEL_TONES,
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
const num = (v: PiecePropValue | undefined, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
// A Piece's live controls carry no tour anchor; the real screens do.
const NO_ANCHOR = {};

// "Heading: Section" is a row with an icon; " !" disables it.
const parseSplitRows = (v: PiecePropValue | undefined): SplitButtonItem[] =>
  lines(v).map((line, i) => {
    const disabled = line.endsWith(' !');
    let label = disabled ? line.slice(0, -2).trimEnd() : line;
    const at = label.indexOf(':');
    const icon = at > 0 ? lucideIconByName(label.slice(0, at).trim()) : null;
    if (icon) label = label.slice(at + 1).trim();
    return {
      key: `${i}`,
      label,
      icon: icon ?? icons.Plus,
      onClick: noop,
      anchor: NO_ANCHOR,
      disabled,
    };
  });

// Repeated labels keep the first, so every tab has its own key.
const tabList = (v: PiecePropValue | undefined) =>
  [...new Set(lines(v))].map((label) => ({ key: label, label }));

const MetaSelectPiece: React.FC<{ p: Props; set: SetProp }> = ({ p, set }) => {
  const id = useId();
  const options = lines(p.options).map((label) => ({
    value: label === 'None' ? '' : label,
    label,
  }));
  return (
    <MetaItem label={str(p.label)} htmlFor={id} inline={bool(p.inline)}>
      <MetaSelect
        id={id}
        value={str(p.value)}
        options={options}
        onChange={(v) => set('value', v)}
      />
    </MetaItem>
  );
};

/** One renderer per manifest entry; the type keeps the two in step. */
const RENDERERS: Record<
  PieceName,
  (props: Props, set: SetProp) => React.ReactNode
> = {
  Button: (p) => (
    <Button
      variant={oneOf(p.variant, BUTTON_VARIANT_OPTIONS, 'primary')}
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg', 'icon'] as const, 'md')}
      shape={oneOf(
        p.shape,
        ['default', 'pill', 'square', 'xl'] as const,
        'default'
      )}
      textCase={oneOf(p.textCase, ['caps', 'sentence'] as const, 'caps')}
      fullWidth={bool(p.fullWidth)}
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
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg', 'xl'] as const, 'md')}
      shape={oneOf(
        p.shape,
        ['circle', 'square', 'rounded', 'tight'] as const,
        'circle'
      )}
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
        size={oneOf(p.size, ['default', 'xxs', 'touch'] as const, 'default')}
        tone={oneOf(p.tone, ['light', 'onDark', 'dark'] as const, 'light')}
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
  TextField: (p, set) => (
    <TextField
      label={str(p.label) || undefined}
      aria-label={str(p.label) ? undefined : 'Text field'}
      placeholder={str(p.placeholder)}
      value={str(p.value)}
      onChange={(v) => set('value', v)}
      hint={str(p.hint) || undefined}
      error={str(p.error) || undefined}
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg'] as const, 'md')}
      variant={oneOf(p.variant, ['boxed', 'inline', 'mono'] as const, 'boxed')}
      disabled={bool(p.disabled)}
    />
  ),
  TextAreaField: (p, set) => (
    <TextAreaField
      label={str(p.label) || undefined}
      aria-label={str(p.label) ? undefined : 'Text area'}
      placeholder={str(p.placeholder)}
      value={str(p.value)}
      onChange={(v) => set('value', v)}
      hint={str(p.hint) || undefined}
      error={str(p.error) || undefined}
      rows={num(p.rows, 3)}
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg'] as const, 'md')}
      variant={oneOf(p.variant, ['boxed', 'inline', 'mono'] as const, 'boxed')}
      disabled={bool(p.disabled)}
    />
  ),
  NumberField: (p, set) => (
    <NumberField
      label={str(p.label) || undefined}
      aria-label={str(p.label) ? undefined : 'Number field'}
      value={num(p.value, 0)}
      onChange={(v) => set('value', v)}
      min={num(p.min, 0)}
      max={num(p.max, 100)}
      size={oneOf(p.size, ['xs', 'sm', 'md', 'lg'] as const, 'md')}
      disabled={bool(p.disabled)}
    />
  ),
  SettingsLabel: (p) => (
    <SettingsLabel icon={lucideIconByName(p.icon) ?? undefined} as="span">
      {str(p.children)}
    </SettingsLabel>
  ),
  SectionLabel: (p) => (
    <SectionLabel
      as="span"
      icon={lucideIconByName(p.icon) ?? undefined}
      size={oneOf(p.size, SECTION_LABEL_SIZES, 'xxs')}
      weight={oneOf(p.weight, ['semibold', 'bold', 'black'] as const, 'bold')}
      tracking={oneOf(
        p.tracking,
        ['wide', 'wider', 'widest'] as const,
        'widest'
      )}
      tone={oneOf(p.tone, SECTION_LABEL_TONES, 'muted')}
      space="none"
    >
      {str(p.children)}
    </SectionLabel>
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
  StudentNameList: (p) => (
    <StudentNameList names={lines(p.names)} className="w-full text-sm" />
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
  Tooltip: (p) => (
    <div className="flex h-full w-full items-center justify-center">
      <Tooltip
        text={str(p.text)}
        side={oneOf(p.side, ['top', 'bottom'] as const, 'top')}
        width={oneOf(p.width, ['auto', 'wide'] as const, 'auto')}
        look={oneOf(p.look, ['plain', 'caps'] as const, 'plain')}
      >
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-600">
          ?
        </span>
      </Tooltip>
    </div>
  ),
  Spinner: (p) => (
    <Spinner
      size={oneOf(
        p.size,
        ['xxs', 'xs', 'sm', 'md', 'ml', 'lg', 'xl'] as const,
        'md'
      )}
      tone={oneOf(
        p.tone,
        ['muted', 'brand', 'onDark', 'current'] as const,
        'muted'
      )}
      layout={oneOf(p.layout, ['inline', 'block'] as const, 'inline')}
      text={str(p.text) || undefined}
    />
  ),
  Select: (p, set) => {
    const options = lines(p.options).map((label) => ({ value: label, label }));
    return (
      <Select
        label={str(p.label) || undefined}
        aria-label={str(p.label) ? undefined : 'Dropdown'}
        value={str(p.value, options[0]?.value ?? '')}
        onChange={(v) => set('value', v)}
        options={options}
        hint={str(p.hint) || undefined}
        error={str(p.error) || undefined}
        size={oneOf(p.size, ['xs', 'sm', 'md', 'lg'] as const, 'md')}
        look={oneOf(
          p.look,
          ['boxed', 'quiet', 'dark', 'glass'] as const,
          'boxed'
        )}
        disabled={bool(p.disabled)}
      />
    );
  },
  Popover: (p) => (
    <Popover
      label={str(p.trigger, 'Details')}
      trigger={str(p.trigger, 'Details')}
      align={oneOf(p.align, ['start', 'end'] as const, 'start')}
      width={260}
      triggerClassName="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
    >
      <p className="text-sm text-slate-700">{str(p.text)}</p>
    </Popover>
  ),
  SettingsRow: (p, set) => {
    const control = oneOf(
      p.control,
      ['toggle', 'choice', 'select'] as const,
      'toggle'
    );
    const options = lines(p.options).map((label) => ({ value: label, label }));
    const value = str(p.value, options[0]?.value ?? '');
    const common = {
      label: str(p.label),
      hint: str(p.hint) || undefined,
      divided: bool(p.divided),
      disabled: bool(p.disabled),
      className: 'w-full',
    };
    if (control === 'choice')
      return (
        <SettingsRow
          {...common}
          choice={{ value, onChange: (v) => set('value', v), options }}
        />
      );
    if (control === 'select')
      return (
        <SettingsRow {...common}>
          {(id) => (
            <Select
              id={id}
              size="sm"
              className="w-40"
              value={value}
              onChange={(v) => set('value', v)}
              options={options}
              disabled={bool(p.disabled)}
            />
          )}
        </SettingsRow>
      );
    return (
      <SettingsRow
        {...common}
        toggle={{
          checked: bool(p.checked),
          onChange: (v) => set('checked', v),
        }}
      />
    );
  },
  Checkbox: (p, set) => (
    <Checkbox
      checked={bool(p.checked)}
      onChange={(v) => set('checked', v)}
      label={str(p.label) || undefined}
      description={str(p.description) || undefined}
      indeterminate={bool(p.indeterminate)}
      size={oneOf(p.size, ['sm', 'md'] as const, 'md')}
      align={str(p.description) ? 'start' : 'center'}
      ariaLabel={str(p.label) || 'Checkbox'}
      disabled={bool(p.disabled)}
    />
  ),
  OverflowMenuPanel: (p) => (
    <div className="w-full self-start">
      <OverflowMenuPanel
        rows={parseMenuRows(p.rows)}
        look={oneOf(p.look, ['default', 'help'] as const, 'default')}
      />
    </div>
  ),
  EditableHeaderTitle: (p, set) => (
    <EditableHeaderTitle
      value={str(p.value)}
      onChange={(v) => set('value', v)}
      placeholder={str(p.placeholder, 'Title')}
      ariaLabel="Title"
      onAccent={bool(p.onAccent)}
      readOnly={bool(p.readOnly)}
    />
  ),
  EditorTabs: (p, set) => {
    const tabs = tabList(p.tabs).map((t) => ({ ...t, anchor: NO_ANCHOR }));
    const variant = oneOf(
      p.variant,
      ['filled', 'underline', 'side'] as const,
      'filled'
    );
    const tone = oneOf(p.tone, ['light', 'onDark'] as const, 'light');
    return (
      <div
        className={`w-full ${variant === 'side' ? 'rounded-xl p-2' : 'self-end'} ${
          tone === 'onDark' ? 'bg-brand-blue-dark' : ''
        }`}
      >
        <EditorTabs
          ariaLabel="Tabs"
          tabs={tabs}
          value={str(p.value, tabs[0]?.key ?? '')}
          onChange={(v) => set('value', v)}
          variant={variant}
          tone={tone}
        />
      </div>
    );
  },
  SegmentedTabs: (p, set) => {
    const tabs = tabList(p.tabs);
    return (
      <SegmentedTabs
        ariaLabel="Tabs"
        tabs={tabs}
        value={str(p.value, tabs[0]?.key ?? '')}
        onChange={(v) => set('value', v)}
        onDark={bool(p.onDark)}
      />
    );
  },
  AiActionButton: (p) => (
    <AiActionButton
      onClick={noop}
      anchor={NO_ANCHOR}
      size={oneOf(p.size, ['xs', 'sm', 'md'] as const, 'xs')}
      variant={oneOf(p.variant, ['outline', 'solid'] as const, 'outline')}
      busy={bool(p.busy)}
      disabled={bool(p.disabled)}
    >
      {str(p.children, 'Draft with AI')}
    </AiActionButton>
  ),
  SplitButton: (p) => (
    <SplitButton
      // Remounts when Menu open changes, so the canvas shows the picked state.
      key={bool(p.open) ? 'open' : 'closed'}
      label={str(p.label)}
      icon={lucideIconByName(p.icon) ?? icons.Plus}
      onClick={noop}
      anchor={NO_ANCHOR}
      items={parseSplitRows(p.items)}
      defaultOpen={bool(p.open)}
    />
  ),
  AddLink: (p) => (
    <AddLink onClick={noop} anchor={NO_ANCHOR} disabled={bool(p.disabled)}>
      {str(p.children)}
    </AddLink>
  ),
  TextLinkButton: (p) => (
    <TextLinkButton
      onClick={noop}
      anchor={NO_ANCHOR}
      tone={str(p.tone) as TextLinkTone}
      size={str(p.size) as TextLinkSize}
      icon={lucideIconByName(p.icon) ?? undefined}
      underline={bool(p.underline)}
      disabled={bool(p.disabled)}
    >
      {str(p.children)}
    </TextLinkButton>
  ),
  ToolToggleLink: (p, set) => (
    <ToolToggleLink
      on={bool(p.on)}
      onClick={() => set('on', !bool(p.on))}
      anchor={NO_ANCHOR}
    >
      <LucideByName name={p.icon} className="h-3.5 w-3.5" />
      {str(p.children)}
    </ToolToggleLink>
  ),
  MetaSelect: (p, set) => <MetaSelectPiece p={p} set={set} />,
  FolderSelectField: (p) => (
    <div className="w-full">
      <FolderSelectField
        folders={[
          {
            id: 'folder',
            name: str(p.value, 'Folder'),
            parentId: null,
            order: 0,
            createdAt: 0,
          },
        ]}
        value={str(p.value) ? 'folder' : null}
        onChange={noop}
        label={str(p.label, 'Folder')}
        variant={oneOf(p.variant, ['header', 'field'] as const, 'header')}
        disabled={bool(p.disabled)}
      />
    </div>
  ),
  ToggleRow: (p, set) => (
    <div className="w-full">
      <ToggleRow
        label={str(p.label)}
        hint={str(p.hint) || undefined}
        checked={bool(p.checked)}
        onChange={(v) => set('checked', v)}
        compact={bool(p.compact)}
        layout={oneOf(p.layout, ['row', 'inline'] as const, 'row')}
        disabled={bool(p.disabled)}
      />
    </div>
  ),
  CollapsibleSection: (p) => (
    <div className="w-full self-start">
      <CollapsibleSection
        // Remounts when Open changes, since the section keeps its own state.
        key={bool(p.defaultOpen) ? 'open' : 'closed'}
        label={str(p.label)}
        icon={lucideIconByName(p.icon) ?? undefined}
        summary={str(p.summary) || undefined}
        defaultOpen={bool(p.defaultOpen)}
      >
        <p className="text-sm text-slate-600">{str(p.children)}</p>
      </CollapsibleSection>
    </div>
  ),
  StatTile: (p) => (
    <div className="w-full h-full" style={{ containerType: 'size' }}>
      <StatTile
        icon={<LucideByName name={p.icon} className="h-5 w-5" />}
        value={str(p.value)}
        label={str(p.label)}
        tone={oneOf(
          p.tone,
          ['blue', 'amber', 'green', 'violet'] as const,
          'blue'
        )}
        interactive={bool(p.selected)}
        selected={bool(p.selected)}
      />
    </div>
  ),
  ScorePill: (p) => (
    <ScorePill
      score={num(p.score, 0)}
      display={oneOf(
        p.display,
        ['percent', 'count', 'points'] as const,
        'percent'
      )}
      count={num(p.count, 0)}
      total={num(p.total, 1)}
      points={num(p.count, 0)}
    />
  ),
  SessionBadge: (p) => (
    <SessionBadge
      label={str(p.label)}
      tone={oneOf(
        p.tone,
        ['success', 'warn', 'info', 'neutral', 'danger'] as const,
        'neutral'
      )}
      icon={lucideIconByName(p.icon) ?? undefined}
      dot={bool(p.dot)}
    />
  ),
  StatusBadge: (p) => (
    <StatusBadge
      tone={oneOf(
        p.tone,
        ['success', 'warn', 'info', 'neutral', 'danger'] as const,
        'neutral'
      )}
      shape={oneOf(p.shape, ['pill', 'tag'] as const, 'pill')}
      size={oneOf(p.size, ['xxs', 'xs'] as const, 'xxs')}
      uppercase={bool(p.uppercase)}
      icon={lucideIconByName(p.icon) ?? undefined}
      dot={bool(p.dot)}
      solid={bool(p.solid)}
      count={bool(p.count)}
    >
      {str(p.children)}
    </StatusBadge>
  ),
  ViewCountBadge: (p) => <ViewCountBadge count={num(p.count, 0)} />,
  ActionButton: (p, set) => (
    <ActionButton
      label={str(p.label)}
      icon={lucideIconByName(p.icon) ?? undefined}
      variant={oneOf(
        p.variant,
        ['primary', 'secondary', 'danger'] as const,
        'primary'
      )}
      active={bool(p.active) || undefined}
      loading={bool(p.loading)}
      disabled={bool(p.disabled)}
      onClick={() => set('active', !bool(p.active))}
    />
  ),
  StepToggleRow: (p, set) => {
    const row = (
      <StepToggleRow
        label={str(p.label)}
        hint={str(p.hint) || undefined}
        checked={bool(p.checked)}
        onChange={(v) => set('checked', v)}
        disabled={bool(p.disabled)}
      />
    );
    return (
      <div className="w-full">
        {bool(p.sub) ? <StepSubRows>{row}</StepSubRows> : row}
      </div>
    );
  },
  StepNumberField: (p, set) => (
    <StepNumberField
      value={num(p.value, 0)}
      min={0}
      max={999}
      unit={str(p.unit) || undefined}
      ariaLabel="Number"
      onCommit={(v) => set('value', v)}
    />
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
