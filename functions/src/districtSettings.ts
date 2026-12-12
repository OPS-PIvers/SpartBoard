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
      strings(d.featuresOff).filter((id) => id !== DISTRICT_SETTINGS_FEATURE)
    ),
  };
}

/** Whether an id is one a district may switch off: known, and not operator-only. */
export function isDistrictSwitchable(
  kind: 'widget' | 'feature',
  id: string
): boolean {
  if (kind === 'feature' && id === DISTRICT_SETTINGS_FEATURE) return false;
  const table = kind === 'widget' ? WIDGET_PACKAGES : FEATURE_PACKAGES;
  const slot = Object.prototype.hasOwnProperty.call(table, id)
    ? table[id]
    : undefined;
  return slot !== undefined && slot !== 'operator';
}

const MAX_IDS = 400;

/** Checks and normalizes a save; throws on an unknown or operator-only id. */
export function normalizeOffList(
  kind: 'widget' | 'feature',
  raw: unknown
): string[] {
  if (!Array.isArray(raw) || raw.length > MAX_IDS) throw new Error('invalid');
  const ids = raw.map((v) => {
    if (typeof v !== 'string' || !isDistrictSwitchable(kind, v))
      throw new Error('invalid');
    return v;
  });
  return [...new Set(ids)].sort();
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
  if (kind === 'feature' && id === DISTRICT_SETTINGS_FEATURE) return true;
  const orgId = await resolveCallerOrgId(db, caller);
  if (!orgId || orgId === OPERATOR_ORG_ID || orgId === LOOKUP_FAILED)
    return true;
  const lists = await loadDistrictOffLists(db, orgId);
  return !(kind === 'widget' ? lists.widgetsOff : lists.featuresOff).has(id);
}
