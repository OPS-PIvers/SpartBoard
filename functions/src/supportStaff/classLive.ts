// The live "teacher still teaches this Class" check every support staff read and write runs before serving a grant.
import * as admin from '../firebaseAdmin';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from '../secrets';
import { cachedTeacherClassIds, classStillTaught } from './classStillTaught';
import type { SupportStaffGrant } from './shared.gen';

export type ClassLive = (
  grant: Pick<SupportStaffGrant, 'teacherUid' | 'rosterId' | 'classlinkClassId'>
) => Promise<boolean>;

/** Callables that run the check list these secrets. */
export const CLASS_LIVE_SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
];

const teacherClassIds = cachedTeacherClassIds(async (email) => {
  const { loadTeacherClassIds } = await import('../studentIdentity');
  return loadTeacherClassIds(email, {
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  });
});

/** Fails closed: a ClassLink outage hides the Class rather than serving a stale grant. */
export function classLive(db: admin.firestore.Firestore): ClassLive {
  return async (group) => {
    try {
      return await classStillTaught(db, group, {
        teacherEmail: async (uid) =>
          (
            await admin
              .auth()
              .getUser(uid)
              .catch(() => null)
          )?.email ?? null,
        teacherClassIds,
      });
    } catch (err) {
      console.warn(
        '[supportStaff] class check failed:',
        (err as Error).message
      );
      return false;
    }
  };
}
