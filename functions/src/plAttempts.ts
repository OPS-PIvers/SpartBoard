// Professional Learning attempt caps (docs/plans/PROFESSIONAL_LEARNING.md L15): an author gives a stuck learner one more attempt.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { plCanEdit, plEditorRole } from './plRoles';
import { reportCaller } from './plReports';
import {
  grantAttempt,
  readModule,
  readProgress,
  type PlProgress,
} from './plProgressLogic';

const EMAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;

/** One more attempt on every capped Part a learner is stuck on, for the module's editors. */
export const plGrantAttemptV1 = onCall(
  { memory: '256MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    // A view-as tab never counts as an editor, as in the rules' plSees.
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
    const { db, email } = await reportCaller(request);
    const body: unknown = request.data;
    const data: Record<string, unknown> =
      body && typeof body === 'object' ? { ...body } : {};
    const moduleId = typeof data.moduleId === 'string' ? data.moduleId : '';
    const learner =
      typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!moduleId || moduleId.length > 200 || moduleId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Module required.');
    }
    if (learner.length > 200 || !EMAIL.test(learner)) {
      throw new HttpsError('invalid-argument', 'Enter a full email address.');
    }
    const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
    const owner: unknown = moduleData?.ownerEmail;
    const module = moduleData ? readModule(moduleData) : null;
    if (
      !module ||
      !plCanEdit(
        await plEditorRole(db, email),
        email,
        typeof owner === 'string' ? owner : ''
      )
    ) {
      throw new HttpsError('not-found', 'Module not found.');
    }
    const ref = db.doc(`pl_progress/${learner}/items/${moduleId}`);
    const granted = await db.runTransaction(async (tx) => {
      let next: PlProgress | null = readProgress((await tx.get(ref)).data());
      let count = 0;
      for (const part of module.parts) {
        const after = grantAttempt(module, part.id, next, Date.now());
        if (typeof after === 'string') continue;
        next = after;
        count++;
      }
      if (count && next) {
        tx.set(
          ref,
          { attempts: next.attempts, updatedAt: next.updatedAt },
          { merge: true }
        );
      }
      return count;
    });
    if (!granted) {
      throw new HttpsError(
        'failed-precondition',
        'This person still has attempts left on this module.'
      );
    }
    return { granted };
  }
);
