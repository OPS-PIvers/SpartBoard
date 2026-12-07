import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { GlobalFeaturePermission } from '@/types';
import { canShowJoinCode } from '@/utils/anonymousJoin';

interface JoinStampAuth {
  canAccessFeature?: (id: 'anonymous-join') => boolean;
  globalPermissions?: readonly GlobalFeaturePermission[];
  selectedBuildings?: readonly string[];
  profileLoaded?: boolean;
  globalPermissionsLoaded?: boolean;
}

const LOAD_WAIT_MS = 5000;

/** Each roster's bell-period building from the teacher's roster docs; an unreadable roster counts as none. */
export async function loadClassBuildings(
  uid: string,
  rosterIds: readonly string[]
): Promise<(string | null)[]> {
  return Promise.all(
    [...new Set(rosterIds)].map(async (id) => {
      let bell: unknown;
      try {
        const snap = await getDoc(doc(db, 'users', uid, 'rosters', id));
        bell = snap.data()?.bellPeriod;
      } catch {
        return null;
      }
      const buildingId =
        bell && typeof bell === 'object'
          ? (bell as { buildingId?: unknown }).buildingId
          : undefined;
      return typeof buildingId === 'string' && buildingId ? buildingId : null;
    })
  );
}

/** The `allowAnonymousJoin` stamp for a new session: the join-code rule, decided by each targeted class's building. */
export async function resolveAllowAnonymousJoin(
  readAuth: () => JoinStampAuth | null | undefined,
  uid: string,
  rosterIds: readonly string[]
): Promise<boolean> {
  const deadline = Date.now() + LOAD_WAIT_MS;
  while (Date.now() < deadline) {
    const a = readAuth();
    if (a?.profileLoaded !== false && a?.globalPermissionsLoaded !== false)
      break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const auth = readAuth() ?? undefined;
  const restricted = auth?.globalPermissions?.some(
    (p) => p.featureId === 'anonymous-join' && (p.buildings?.length ?? 0) > 0
  );
  // Only a building-limited permission needs the classes' buildings.
  const classBuildings = restricted
    ? await loadClassBuildings(uid, rosterIds)
    : [];
  return canShowJoinCode(auth, classBuildings);
}
