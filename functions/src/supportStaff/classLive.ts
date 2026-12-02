// The live "teacher still teaches this Class and the student is still in it" check every support staff read and write runs before serving a grant.
import * as admin from '../firebaseAdmin';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from '../secrets';
import {
  cachedClassStudentIds,
  cachedTeacherClassIds,
  classChecker,
} from './classStillTaught';
import { HttpsError } from 'firebase-functions/v2/https';
import type { SupportStaffGrant } from './shared.gen';

export type ClassLive = (
  grant: Pick<
    SupportStaffGrant,
    'teacherUid' | 'rosterId' | 'classlinkClassId' | 'studentSourcedId'
  >
) => Promise<boolean>;

/** Callables that run the check list these secrets. */
export const CLASS_LIVE_SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
];

const creds = () => ({
  classlinkClientId: CLASSLINK_CLIENT_ID.value(),
  classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
  tenantUrl: CLASSLINK_TENANT_URL.value(),
});

const teacherClassIds = cachedTeacherClassIds(async (email) => {
  const { loadTeacherClassIds } = await import('../studentIdentity');
  return loadTeacherClassIds(email, creds());
});

const classStudentIds = cachedClassStudentIds(async (classId) => {
  const { loadClassStudentIds } = await import('../studentIdentity');
  return loadClassStudentIds(classId, creds());
});

/** Fails closed: a ClassLink outage hides the Class, or with `throwOnOutage` refuses the call as unavailable. One checker per request. */
export function classLive(
  db: admin.firestore.Firestore,
  { throwOnOutage = false }: { throwOnOutage?: boolean } = {}
): ClassLive {
  const check = classChecker(db, {
    teacherEmail: async (uid) =>
      (
        await admin
          .auth()
          .getUser(uid)
          .catch(() => null)
      )?.email ?? null,
    teacherClassIds,
    classStudentIds,
  });
  return async (grant) => {
    try {
      return await check(grant);
    } catch (err) {
      console.warn(
        '[supportStaff] class check failed:',
        err instanceof Error ? err.message : String(err)
      );
      if (throwOnOutage)
        throw new HttpsError('unavailable', 'Roster service unavailable.');
      return false;
    }
  };
}
