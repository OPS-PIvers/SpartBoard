import * as admin from './firebaseAdmin';
import { isDistrictStaffEmail } from './districtStaff';
import { staffNameForUid } from './staffName';

export interface StaffIdentity {
  staffEmail: string;
  staffName: () => Promise<string>;
}

const DISTRICT_EMAIL = /^[^@]+@orono\.k12\.mn\.us$/;

export function districtStaffEmailFromToken(
  token: Record<string, unknown> | null | undefined
): string | null {
  if (!token) return null;
  const email =
    typeof token.email === 'string' ? token.email.toLowerCase() : '';
  if (
    token.email_verified !== true ||
    token.studentRole === true ||
    token.pinLogin === true ||
    !DISTRICT_EMAIL.test(email)
  ) {
    return null;
  }
  return email;
}

function tokenUid(token: Record<string, unknown>): string {
  if (typeof token.uid === 'string') return token.uid;
  return typeof token.sub === 'string' ? token.sub : '';
}

export async function verifiedStaffIdentity(
  db: admin.firestore.Firestore,
  token: Record<string, unknown> | null | undefined,
  auth: Pick<admin.auth.Auth, 'getUser'> = admin.auth()
): Promise<StaffIdentity | null> {
  const staffEmail = districtStaffEmailFromToken(token);
  if (!token || !staffEmail) return null;
  if (!(await isDistrictStaffEmail(db, staffEmail))) return null;
  const uid = tokenUid(token);
  return {
    staffEmail,
    staffName: async () =>
      (uid ? await staffNameForUid(db, auth, uid) : '') ||
      staffEmail.split('@')[0],
  };
}
