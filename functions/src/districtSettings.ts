// A district's own on/off lists for widgets and features, set by its district admins inside its package.
import type * as admin from './firebaseAdmin';
import {
  FEATURE_PACKAGES,
  OPERATOR_ORG_ID,
  WIDGET_PACKAGES,
} from './districtPackages';
import {
  LOOKUP_FAILED,
  resolveCallerOrgId,
  type DistrictCaller,
} from './districtScope';

type Firestore = admin.firestore.Firestore;

/** organizations/{orgId}/district_settings/{DISTRICT_SETTINGS_DOC}; mirrored in config/districtSettings.ts. */
export const DISTRICT_SETTINGS_COLLECTION = 'district_settings';
export const DISTRICT_SETTINGS_DOC = 'access';

/** The flag that opens the district page; it can never turn itself off. */
export const DISTRICT_SETTINGS_FEATURE = 'district-admins';

export interface DistrictOffLists {
  widgetsOff: ReadonlySet<string>;
  featuresOff: ReadonlySet<string>;
}

const NONE: DistrictOffLists = {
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

/** Safeguards and the district's own admin tools, which a district can never switch off. */
export const LOCKED_FEATURES: readonly string[] = [
  DISTRICT_SETTINGS_FEATURE,
  'share-content-safeguards',
  'org-admin-writes',
];

/** Whether an id is one a district may switch off: known, not operator-only and not locked. */
export function isDistrictSwitchable(
  kind: 'widget' | 'feature',
  id: string
): boolean {
  if (kind === 'feature' && LOCKED_FEATURES.includes(id)) return false;
  const table = kind === 'widget' ? WIDGET_PACKAGES : FEATURE_PACKAGES;
  const slot = Object.prototype.hasOwnProperty.call(table, id)
    ? table[id]
    : undefined;
  return slot !== undefined && slot !== 'operator';
}

/** The stored doc after one switch changes; refuses an id a district can't switch. */
export function applyDistrictSwitch(
  existing: unknown,
  kind: 'widget' | 'feature',
  id: string,
  on: boolean
): { widgetsOff: string[]; featuresOff: string[] } {
  if (!isDistrictSwitchable(kind, id)) throw new Error('invalid');
  const lists = offListsFromDoc(existing);
  const widgetsOff = new Set(lists.widgetsOff);
  const featuresOff = new Set(lists.featuresOff);
  const target = kind === 'widget' ? widgetsOff : featuresOff;
  if (on) target.delete(id);
  else target.add(id);
  return {
    widgetsOff: [...widgetsOff].sort(),
    featuresOff: [...featuresOff].sort(),
  };
}

const CACHE_MS = 60_000;
const CACHE_MAX = 500;
const cache = new Map<string, { lists: DistrictOffLists; at: number }>();

/** Test hook: forget cached lists. */
export function clearDistrictSettingsCache(): void {
  cache.clear();
}

/** A district's off lists; a read error turns nothing off, since the package stays the hard limit. */
export async function loadDistrictOffLists(
  db: Firestore,
  orgId: string
): Promise<DistrictOffLists> {
  const now = Date.now();
  const hit = cache.get(orgId);
  if (hit && now - hit.at < CACHE_MS) return hit.lists;
  const snap = await db
    .doc(
      `organizations/${orgId}/${DISTRICT_SETTINGS_COLLECTION}/${DISTRICT_SETTINGS_DOC}`
    )
    .get()
    .catch(() => null);
  // Not cached on error: the next call tries again.
  if (snap === null) return NONE;
  const lists = snap.exists ? offListsFromDoc(snap.data()) : NONE;
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(orgId, { lists, at: now });
  return lists;
}

/** False only when the caller's own district switched this widget or feature off; Orono never reads. */
export async function districtSettingAllows(
  db: Firestore,
  caller: DistrictCaller,
  kind: 'widget' | 'feature',
  id: string
): Promise<boolean> {
  if (kind === 'feature' && LOCKED_FEATURES.includes(id)) return true;
  const orgId = await resolveCallerOrgId(db, caller);
  if (!orgId || orgId === OPERATOR_ORG_ID || orgId === LOOKUP_FAILED)
    return true;
  const lists = await loadDistrictOffLists(db, orgId);
  return !(kind === 'widget' ? lists.widgetsOff : lists.featuresOff).has(id);
}
