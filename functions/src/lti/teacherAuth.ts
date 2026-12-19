import * as admin from '../firebaseAdmin';
import { isDistrictStaffToken } from '../districtStaff';

const DISTRICT_EMAIL = /^[^@]+@orono\.k12\.mn\.us$/i;

export async function isDistrictTeacher(token: {
  email?: string;
  email_verified?: boolean;
  studentRole?: unknown;
  pinLogin?: unknown;
}): Promise<boolean> {
  return (
    typeof token.email === 'string' &&
    DISTRICT_EMAIL.test(token.email) &&
    (await isDistrictStaffToken(admin.firestore(), token))
  );
}
