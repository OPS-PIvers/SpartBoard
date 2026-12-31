import type * as admin from './firebaseAdmin';
import { OPERATOR_ORG_ID } from './shared/organization';
import {
  FEATURE_PACKAGES,
  WIDGET_PACKAGES,
  type PackageSlot,
} from './shared/districtPackages';
import {
  LOOKUP_FAILED,
  resolveCallerOrgId,
  type DistrictCaller,
} from './districtScope';
import { stringsIn } from './utils/guards';

type Firestore = admin.firestore.Firestore;

export const DISTRICT_SETTINGS_COLLECTION = 'district_settings';
export const DISTRICT_SETTINGS_DOC = 'access';

export const DISTRICT_SETTINGS_FEATURE = 'district-admins';

export interface DistrictOffLists {
  widgetsOff: ReadonlySet<string>;
  featuresOff: ReadonlySet<string>;
}

const NONE: DistrictOffLists = {
  widgetsOff: new Set(),
  featuresOff: new Set(),
};

export function offListsFromDoc(data: unknown): DistrictOffLists {
  const d = (data ?? {}) as { widgetsOff?: unknown; featuresOff?: unknown };
  return {
    widgetsOff: new Set(stringsIn(d.widgetsOff)),
    featuresOff: new Set(
      stringsIn(d.featuresOff).filter((id) => !LOCKED_FEATURES.includes(id))
    ),
  };
}

export const LOCKED_FEATURES: readonly string[] = [
  DISTRICT_SETTINGS_FEATURE,
  'share-content-safeguards',
  'org-admin-writes',
];

export function isDistrictSwitchable(
  kind: 'widget' | 'feature',
  id: string
): boolean {
  if (kind === 'feature' && LOCKED_FEATURES.includes(id)) return false;
  const table: Readonly<Record<string, PackageSlot>> =
    kind === 'widget' ? WIDGET_PACKAGES : FEATURE_PACKAGES;
  const slot = Object.prototype.hasOwnProperty.call(table, id)
    ? table[id]
    : undefined;
  return slot !== undefined && slot !== 'operator';
}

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

export function clearDistrictSettingsCache(): void {
  cache.clear();
}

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
  if (snap === null) return NONE;
  const lists = snap.exists ? offListsFromDoc(snap.data()) : NONE;
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(orgId, { lists, at: now });
  return lists;
}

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
