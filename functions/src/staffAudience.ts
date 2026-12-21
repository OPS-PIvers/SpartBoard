import type * as admin from './firebaseAdmin';
import { isDistrictStaffEmail } from './districtStaff';
import { boundedName, orgMemberName } from './staffName';

export interface StaffIdentity {
  staffEmail: string;
  staffName: string;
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

export async function verifiedStaffIdentity(
  db: admin.firestore.Firestore,
  token: Record<string, unknown> | null | undefined
): Promise<StaffIdentity | null> {
  const staffEmail = districtStaffEmailFromToken(token);
  if (!staffEmail || !(await isDistrictStaffEmail(db, staffEmail))) return null;
  const staffName =
    (await orgMemberName(db, staffEmail).catch(() => '')) ||
    boundedName(staffEmail.split('@')[0]);
  return { staffEmail, staffName };
}
