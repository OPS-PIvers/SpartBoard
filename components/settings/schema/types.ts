import type { ReactNode } from 'react';
import type { GlobalFeature, WidgetData, WidgetType } from '@/types';
import type { AppearanceKey } from '@/utils/widgetConfigPersistence';

export type { AppearanceKey } from '@/utils/widgetConfigPersistence';

export type TranslateFn = (
  key: string,
  options?: Record<string, unknown>
) => string;

export type FieldCtx = {
  config: Record<string, unknown>;
  widget: WidgetData;
  isAdmin: boolean;
  profileLoaded?: boolean;
  canAccessFeature: (featureId: GlobalFeature) => boolean;
  selectedBuildings?: readonly string[];
  adminConfig?: Record<string, unknown>;
  canAccessWidget?: (type: WidgetType) => boolean;
  toolLabel?: (type: WidgetType) => string;
  followLeader?: WidgetData | null;
  t: TranslateFn;
  surface?: 'drawer';
};

export type UpdateConfig = (patch: Record<string, unknown>) => void;

export type NoDots<K extends string> = K extends `${string}.${string}`
  ? never
  : K;

export type FieldBase<K extends string> = {
  key: NoDots<K>;
  label: string;
  help?: string;
  searchTerms?: ReadonlyArray<string>;
  section?: string;
  visibleWhen?: (ctx: FieldCtx) => boolean;
  disabledWhen?: (ctx: FieldCtx) => boolean;
  savesDefault?: (ctx: FieldCtx) => boolean;
  readValue?: (ctx: FieldCtx) => unknown;
  toPatch?: (value: unknown, ctx: FieldCtx) => Record<string, unknown>;
};

export type FieldOption = {
  value: string | number;
  label: string;
  icon?: ReactNode;
};

export type ToggleField<K extends string> = FieldBase<K> & { type: 'toggle' };

export type TextField<K extends string> = FieldBase<K> & {
  type: 'text';
  placeholder?: string;
  maxLength?: number;
  normalizeOnBlur?: (value: string) => string;
};

export type TextareaPaste = {
  pasted: string;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  ctx: FieldCtx;
};

export type TextareaField<K extends string> = FieldBase<K> & {
  type: 'textarea';
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  monospace?: boolean;
  pasteToPatch?: (paste: TextareaPaste) => Record<string, unknown> | null;
};

export type NumberField<K extends string> = FieldBase<K> & {
  type: 'number';
  min?: number;
  max?: number;
  step?: number;
};

export type SelectField<K extends string> = FieldBase<K> & {
  type: 'select';
  options: ReadonlyArray<FieldOption>;
};

export type SegmentedField<K extends string> = FieldBase<K> & {
  type: 'segmented';
  options: ReadonlyArray<FieldOption>;
};

export type SliderField<K extends string> = FieldBase<K> & {
  type: 'slider';
  min: number;
  max: number;
  step?: number;
};

export type ColorField<K extends string> = FieldBase<K> & {
  type: 'color';
  presets?: ReadonlyArray<string | { name: string; hex: string }>;
  allowTransparent?: boolean;
};

export type FontFamilyField<K extends string> = FieldBase<K> & {
  type: 'fontFamily';
};

export type TextSizePresetField<K extends string> = FieldBase<K> & {
  type: 'textSizePreset';
};

export type AccentColorField<K extends string> = FieldBase<K> & {
  type: 'accentColor';
  fallback?: (ctx: FieldCtx) => string;
  fallbackLabel?: string;
};

export type SurfaceColorField<K extends string> = FieldBase<K> & {
  type: 'surfaceColor';
  opacityKey?: string;
};

export type IconPickerField<K extends string> = FieldBase<K> & {
  type: 'iconPicker';
  icons?: ReadonlyArray<string>;
};

export type EmojiPickerField<K extends string> = FieldBase<K> & {
  type: 'emojiPicker';
  emoji?: ReadonlyArray<string>;
};

export type ImageUploadField<K extends string> = FieldBase<K> & {
  type: 'imageUpload';
  accept?: string;
};

export type SoundOption = { value: string; label: string };

export type SoundPickerField<K extends string> = FieldBase<K> & {
  type: 'soundPicker';
  options: ReadonlyArray<SoundOption>;
  preview?: (value: string) => void;
};

export type RosterPickerField<K extends string> = FieldBase<K> & {
  type: 'rosterPicker';
  classOnlyWhen?: (ctx: FieldCtx) => boolean;
};

export type RowField<K extends string = string> =
  | ToggleField<K>
  | TextField<K>
  | TextareaField<K>
  | NumberField<K>
  | SelectField<K>
  | SegmentedField<K>
  | SliderField<K>
  | ColorField<K>
  | FontFamilyField<K>
  | TextSizePresetField<K>
  | AccentColorField<K>
  | SurfaceColorField<K>
  | IconPickerField<K>
  | EmojiPickerField<K>
  | ImageUploadField<K>
  | SoundPickerField<K>
  | RosterPickerField<K>;

export type RowSchema<Row> = {
  fields: ReadonlyArray<RowField<Extract<keyof Row, string>>>;
  createRow?: (index: number) => Row;
};

export type ListField<
  K extends string,
  Row = Record<string, unknown>,
> = FieldBase<K> & {
  type: 'list';
  row: RowSchema<Row>;
  addLabel?: string;
  maxRows?: number;
  sortable?: boolean;
  cleanupImageKey?: Extract<keyof Row, string>;
};

export type CustomRenderCtx = FieldCtx & {
  updateConfig: UpdateConfig;
  id: string;
  labelId: string;
  describedBy?: string;
};

export type CustomField<K extends string> = FieldBase<K> & {
  type: 'custom';
  render: (ctx: CustomRenderCtx) => ReactNode;
};

export type PartnerWidgetField<K extends string> = FieldBase<K> & {
  type: 'partnerWidget';
  partner: WidgetType;
  control: RowField<K> | CustomField<K>;
};

export type Field<K extends string = string, Row = Record<string, unknown>> =
  RowField<K> | ListField<K, Row> | CustomField<K> | PartnerWidgetField<K>;

export function isFieldVisible(field: Field, ctx: FieldCtx): boolean {
  if (field.visibleWhen && !field.visibleWhen(ctx)) return false;
  if (field.type === 'partnerWidget' && ctx.canAccessWidget) {
    return ctx.canAccessWidget(field.partner);
  }
  return true;
}

export type GroupId = 'content' | 'behavior' | 'display';

export const GROUP_ORDER: ReadonlyArray<GroupId> = [
  'content',
  'behavior',
  'display',
];

export type SettingsTab = 'settings' | 'style';

export const TAB_GROUPS: Record<SettingsTab, ReadonlyArray<GroupId>> = {
  settings: ['content', 'behavior'],
  style: ['display'],
};

export type Group<K extends string = string, Row = Record<string, unknown>> = {
  id: GroupId;
  title?: string;
  fields: ReadonlyArray<Field<K, Row>>;
};

export type WidgetSettingsSchema<C = Record<string, unknown>> = {
  groups: ReadonlyArray<Group<Extract<keyof C, string>>>;
  styleKeys?: ReadonlyArray<AppearanceKey>;
  configVersion?: number;
};
