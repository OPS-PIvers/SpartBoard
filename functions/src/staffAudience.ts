import type * as admin from './firebaseAdmin';
import { isDistrictStaffEmail } from './districtStaff';

export interface StaffIdentity {
  staffEmail: string;
  staffName: string;
}

const DISTRICT_EMAIL = /^[^@]+@orono\.k12\.mn\.us$/;

export function staffIdentityFromToken(
  token: Record<string, unknown> | null | undefined
): StaffIdentity | null {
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
  return {
    staffEmail: email,
    staffName: typeof token.name === 'string' ? token.name : '',
  };
}

export async function verifiedStaffIdentity(
  db: admin.firestore.Firestore,
  token: Record<string, unknown> | null | undefined
): Promise<StaffIdentity | null> {
  const identity = staffIdentityFromToken(token);
  if (!identity) return null;
  return (await isDistrictStaffEmail(db, identity.staffEmail))
    ? identity
    : null;
}
