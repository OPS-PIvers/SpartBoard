import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { dropDeletedRoster } from './saveCourse';
import { safeErr } from '../safeLog';
import { failUnlessStale } from '../retryBudget';

async function teacherOrgId(uid: string): Promise<string> {
  try {
    const orgId: unknown = (await admin.auth().getUser(uid)).customClaims
      ?.orgId;
    return typeof orgId === 'string' ? orgId : '';
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/user-not-found') return '';
    const clean = safeErr(err);
    const code = (err as { code?: unknown }).code;
    const text =
      clean instanceof Error
        ? `${typeof code === 'string' ? code : clean.name} ${clean.message}`
        : String(clean);
    // eslint-disable-next-line preserve-caught-error -- the raw Auth error is left off so the runtime's log line stays clean
    throw new Error(`[courseRosterDeleted] user lookup failed: ${text}`);
  }
}

export const courseRosterDeleted = onDocumentDeleted(
  { document: 'users/{uid}/rosters/{rosterId}', maxInstances: 10, retry: true },
  (event) =>
    failUnlessStale(
      event.time,
      async () => {
        const { uid, rosterId } = event.params;
        await dropDeletedRoster(
          admin.firestore(),
          uid,
          rosterId,
          Date.now(),
          await teacherOrgId(uid)
        );
      },
      'courseRosterDeleted'
    )
);
