// A district's own widget and feature off lists; functions/src/districtSettings.ts mirrors the rules for them.
import type { GlobalFeature } from '@/types';
import { FEATURE_PACKAGES, WIDGET_PACKAGES } from './districtPackages';

export const DISTRICT_SETTINGS_COLLECTION = 'district_settings';
export const DISTRICT_SETTINGS_DOC = 'access';

/** The flag that opens the District page; a district can never turn it off. */
export const DISTRICT_SETTINGS_FEATURE: GlobalFeature = 'district-admins';

/** Safeguards and the district's own admin tools, which a district can never switch off. */
export const LOCKED_FEATURES: readonly string[] = [
  DISTRICT_SETTINGS_FEATURE,
  'share-content-safeguards',
  'org-admin-writes',
];

export interface DistrictOffLists {
  widgetsOff: ReadonlySet<string>;
  featuresOff: ReadonlySet<string>;
}

export const NO_DISTRICT_OFF_LISTS: DistrictOffLists = {
  widgetsOff: new Set(),
  featuresOff: new Set(),
};

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** The off lists from a stored doc; anything unreadable turns nothing off. */
export function offListsFromDoc(data: unknown): DistrictOffLists {
  const d = (data ?? {}) as { widgetsOff?: unknown; featuresOff?: unknown };
  return {
    widgetsOff: new Set(strings(d.widgetsOff)),
    featuresOff: new Set(
      strings(d.featuresOff).filter((id) => !LOCKED_FEATURES.includes(id))
    ),
  };
}

/** Whether a district may switch this widget or feature off: known and not Orono-only. */
export function isDistrictSwitchable(
  kind: 'widget' | 'feature',
  id: string
): boolean {
  if (kind === 'feature' && LOCKED_FEATURES.includes(id)) return false;
  const table: Record<string, string> =
    kind === 'widget' ? WIDGET_PACKAGES : FEATURE_PACKAGES;
  const slot = Object.prototype.hasOwnProperty.call(table, id)
    ? table[id]
    : undefined;
  return slot !== undefined && slot !== 'operator';
}

/** False only when the district switched this widget off; null (no district) or undefined (loading) never limit. */
export const districtAllowsWidget = (
  lists: DistrictOffLists | null | undefined,
  type: string
): boolean => !lists?.widgetsOff.has(type);

export const districtAllowsFeature = (
  lists: DistrictOffLists | null | undefined,
  id: string
): boolean => LOCKED_FEATURES.includes(id) || !lists?.featuresOff.has(id);
