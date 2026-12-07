import type * as admin from './firebaseAdmin';
import {
  canonicalBuildingIdServer,
  canonicalizeBuildingIdsServer,
} from './buildingIds';
import { loadTeacherBuildings } from './featureGrant';

/** Server twin of `canShowJoinCode`'s building rule: each class's own building decides, and a class with none uses the teacher's buildings. Admins included. */
export function joinCodesAllowedForClassBuildings(
  permissionBuildings: unknown,
  classBuildings: readonly (string | null)[],
  teacherBuildings: readonly string[]
): boolean {
  if (!Array.isArray(permissionBuildings) || permissionBuildings.length === 0)
    return true;
  const allowed = new Set(canonicalizeBuildingIdsServer(permissionBuildings));
  const teacherAllowed = teacherBuildings.some((b) => allowed.has(b));
  if (classBuildings.length === 0) return teacherAllowed;
  return classBuildings.some((b) =>
    b ? allowed.has(canonicalBuildingIdServer(b)) : teacherAllowed
  );
}

/** Each roster's bell-period building from the host's roster docs; a missing one counts as none. */
export async function loadClassBuildingsServer(
  db: admin.firestore.Firestore,
  hostUid: string,
  rosterIds: readonly string[]
): Promise<(string | null)[]> {
  const snaps = await Promise.all(
    [...new Set(rosterIds)].map((id) =>
      db.doc(`users/${hostUid}/rosters/${id}`).get()
    )
  );
  return snaps.map((snap) => {
    const bell: unknown = snap.data()?.bellPeriod;
    const id =
      bell && typeof bell === 'object'
        ? (bell as { buildingId?: unknown }).buildingId
        : undefined;
    return typeof id === 'string' && id ? id : null;
  });
}

/** The building half of the anonymous-join rule for a session aimed at these rosters. */
export async function classBuildingsAllowJoinCodes(
  db: admin.firestore.Firestore,
  hostUid: string,
  rosterIds: readonly string[],
  permissionBuildings: unknown
): Promise<boolean> {
  if (!Array.isArray(permissionBuildings) || permissionBuildings.length === 0)
    return true;
  const [classBuildings, teacherBuildings] = await Promise.all([
    loadClassBuildingsServer(db, hostUid, rosterIds),
    loadTeacherBuildings(db, hostUid),
  ]);
  return joinCodesAllowedForClassBuildings(
    permissionBuildings,
    classBuildings,
    teacherBuildings
  );
}
