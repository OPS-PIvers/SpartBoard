// Takes a deleted class out of its Course, so its students' Class page copy and an emptied Course's family page go too.
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { dropDeletedRoster } from './saveCourse';
import { safeErr } from '../safeLog';

export const courseRosterDeleted = onDocumentDeleted(
  { document: 'users/{uid}/rosters/{rosterId}', maxInstances: 10, retry: true },
  async (event) => {
    const { uid, rosterId } = event.params;
    // A gone account has no district; any other lookup error throws so the retry still removes the copies.
    let orgId: unknown;
    try {
      orgId = (await admin.auth().getUser(uid)).customClaims?.orgId;
    } catch (err) {
      if ((err as { code?: string }).code !== 'auth/user-not-found') {
        console.error(
          '[courseRosterDeleted] user lookup failed:',
          safeErr(err)
        );
        throw err;
      }
    }
    await dropDeletedRoster(
      admin.firestore(),
      uid,
      rosterId,
      Date.now(),
      typeof orgId === 'string' ? orgId : ''
    );
  }
);
