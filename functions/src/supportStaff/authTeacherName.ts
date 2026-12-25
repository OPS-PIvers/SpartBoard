import { staffNameForUid } from '../staffName';
import * as admin from '../firebaseAdmin';

export async function authTeacherName(uid: string): Promise<string> {
  return staffNameForUid(admin.firestore(), admin.auth(), uid);
}
