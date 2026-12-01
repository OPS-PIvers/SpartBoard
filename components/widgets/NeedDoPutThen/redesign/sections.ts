import type {
  NeedDoPutThenConfig,
  NeedDoPutThenSectionId,
  NeedDoPutThenSectionStyle,
} from '@/types';

export const SECTION_ORDER: readonly NeedDoPutThenSectionId[] = [
  'need',
  'do',
  'put',
  'then',
];

export const DEFAULT_VISIBLE_SECTIONS: readonly NeedDoPutThenSectionId[] = [
  'need',
  'do',
];

export const DEFAULT_SECTION_TITLES: Record<NeedDoPutThenSectionId, string> = {
  need: 'Need',
  do: 'Do',
  put: 'Put',
  then: 'Next',
};

export const MAX_TITLE_LENGTH = 40;

// Muted accents for column titles only; body text uses the widget text color.
export const SECTION_ACCENTS: Record<NeedDoPutThenSectionId, string> = {
  need: '#047857',
  do: '#1d4ed8',
  put: '#b45309',
  then: '#6d28d9',
};

const isSectionId = (v: unknown): v is NeedDoPutThenSectionId =>
  typeof v === 'string' && (SECTION_ORDER as readonly string[]).includes(v);

/** Visible columns in display order, deduped; unset keeps all four, as the old widget showed them. */
export const resolveVisibleSections = (
  config: Pick<NeedDoPutThenConfig, 'visibleSections'>
): NeedDoPutThenSectionId[] => {
  const raw = Array.isArray(config.visibleSections)
    ? config.visibleSections.filter(isSectionId)
    : [...SECTION_ORDER];
  return SECTION_ORDER.filter((id) => raw.includes(id));
};

export interface ResolvedSectionStyle {
  title: string;
  /** The saved title as typed, which may be empty mid-edit. */
  rawTitle?: string;
  showTitle: boolean;
  /** Custom color, or undefined to use the widget text color. */
  color?: string;
  accent: string;
}

export const resolveSectionStyle = (
  config: Pick<NeedDoPutThenConfig, 'sections'>,
  id: NeedDoPutThenSectionId
): ResolvedSectionStyle => {
  const s: NeedDoPutThenSectionStyle = config.sections?.[id] ?? {};
  const rawTitle = typeof s.title === 'string' ? s.title : undefined;
  const title = rawTitle?.trim() ? rawTitle : DEFAULT_SECTION_TITLES[id];
  const color = s.color === '' ? undefined : s.color;
  return {
    title,
    rawTitle,
    showTitle: s.showTitle !== false,
    color,
    accent: color ?? SECTION_ACCENTS[id],
  };
};
