// Professional Learning Event Parts (docs/plans/PROFESSIONAL_LEARNING.md L9): the check-in and check-out codes a presenter shows.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { randomInt } from 'node:crypto';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { plCanEdit, plEditorRole } from './plRoles';
import { reportCaller } from './plReports';
import {
  CODE_ALPHABET_SIZE,
  EVENT_CODE_LENGTH,
  eventCode,
  readEventCodes,
  readModule,
} from './plProgressLogic';

const newCode = () =>
  eventCode(
    Uint8Array.from({ length: EVENT_CODE_LENGTH }, () =>
      randomInt(CODE_ALPHABET_SIZE)
    )
  );

/** An Event Part's codes for its module's editors, made on first ask or when they ask for new ones. */
export const plEventCodesV1 = onCall(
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
    const partId = typeof data.partId === 'string' ? data.partId : '';
    if (
      !moduleId ||
      moduleId.length > 200 ||
      moduleId.includes('/') ||
      !partId ||
      partId.length > 40
    ) {
      throw new HttpsError('invalid-argument', 'Module and Part required.');
    }
    const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
    const owner: unknown = moduleData?.ownerEmail;
    if (
      !moduleData ||
      !plCanEdit(
        await plEditorRole(db, email),
        email,
        typeof owner === 'string' ? owner : ''
      )
    ) {
      throw new HttpsError('not-found', 'Module not found.');
    }
    const part = readModule(moduleData)?.parts.find((p) => p.id === partId);
    if (part?.kind !== 'event') {
      throw new HttpsError('not-found', 'That Part is not an Event.');
    }
    const ref = db.doc(`pl_event_codes/${moduleId}`);
    const fresh = data.fresh === true;
    return db.runTransaction(async (tx) => {
      const kept = fresh
        ? null
        : readEventCodes((await tx.get(ref)).data(), partId);
      if (kept) return kept;
      const checkIn = newCode();
      let checkOut = newCode();
      while (checkOut === checkIn) checkOut = newCode();
      const codes = { checkIn, checkOut };
      tx.set(ref, { [partId]: { ...codes, at: Date.now() } }, { merge: true });
      return codes;
    });
  }
);
