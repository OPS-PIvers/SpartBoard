import {
  onCall,
  HttpsError,
  type FunctionsErrorCode,
} from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { OPERATOR_ORG_ID, isLiveCaller } from './authz';
import { isDistrictStaffToken } from './districtStaff';
import { isGlobalFeatureGranted } from './featureGrant';
import {
  assignmentReaches,
  completePart,
  readAssignment,
  readModule,
  readProgress,
  type CompleteError,
} from './plProgressLogic';

const MESSAGES: Record<CompleteError, [FunctionsErrorCode, string]> = {
  'not-found': ['not-found', 'That Part is no longer in the module.'],
  'not-available': ['failed-precondition', 'This module is not available.'],
  'not-self-serve': [
    'failed-precondition',
    'This Part is finished in its activity.',
  ],
  locked: ['failed-precondition', 'Finish the Parts before this one first.'],
  'text-required': ['invalid-argument', 'Write a reflection first.'],
  'already-completed': [
    'failed-precondition',
    'This module is already completed.',
  ],
};

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.slice(0, max) : '';

/** Records one finished Part for the caller (PROFESSIONAL_LEARNING.md L8, L13); progress is written only here. */
export const plProgressV1 = onCall(
  { memory: '256MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const auth = request.auth;
    if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
    const email = (auth.token.email ?? '').toLowerCase();
    const db = admin.firestore();
    if (
      !email ||
      auth.token.email_verified !== true ||
      !(await isDistrictStaffToken(db, auth.token)) ||
      !(await isLiveCaller(db, auth.token)) ||
      !(await isGlobalFeatureGranted(
        db,
        'professional-learning',
        email,
        auth.uid
      ))
    ) {
      throw new HttpsError('permission-denied', 'Staff account required.');
    }

    const body: unknown = request.data;
    const data: Record<string, unknown> =
      body && typeof body === 'object' ? { ...body } : {};
    const moduleId = str(data.moduleId, 200);
    const partId = str(data.partId, 40);
    if (!moduleId || !partId) {
      throw new HttpsError('invalid-argument', 'Module and Part required.');
    }
    const text = str(data.text, 20000);

    const module = readModule(
      (await db.doc(`pl_modules/${moduleId}`).get()).data()
    );
    if (!module)
      throw new HttpsError('not-found', 'This module is not available.');

    // A Catalog module is open to all staff; otherwise an assignment has to reach the caller.
    let assignmentId: string | null = null;
    if (!module.catalog) {
      const member = (
        await db.doc(`organizations/${OPERATOR_ORG_ID}/members/${email}`).get()
      ).data();
      const me = {
        email,
        positionId:
          typeof member?.positionId === 'string' ? member.positionId : '',
        buildingIds: Array.isArray(member?.buildingIds)
          ? member.buildingIds.filter(
              (b: unknown): b is string => typeof b === 'string'
            )
          : [],
      };
      const assignments = await db
        .collection('pl_assignments')
        .where('moduleId', '==', moduleId)
        .get();
      const reaching = assignments.docs.find((d) => {
        const a = readAssignment(d.data());
        return a !== null && assignmentReaches(a, me);
      });
      if (!reaching) {
        throw new HttpsError(
          'permission-denied',
          'This module is not assigned to you.'
        );
      }
      assignmentId = reaching.id;
    }

    const ref = db.doc(`pl_progress/${email}/items/${moduleId}`);
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prior = readProgress(snap.data());
      const next = completePart(
        module,
        prior,
        { moduleId, partId, text, assignmentId },
        Date.now()
      );
      if (typeof next === 'string') return next;
      tx.set(ref, next);
      return next;
    });
    if (typeof result === 'string') {
      const [code, message] = MESSAGES[result];
      throw new HttpsError(code, message);
    }
    return { state: result.state };
  }
);
