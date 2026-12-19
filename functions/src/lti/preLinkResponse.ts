import type * as admin from '../firebaseAdmin';

import {
  resolveLtiTargetSession,
  QUIZ_SESSIONS_COLLECTION,
  VIDEO_ACTIVITY_SESSIONS_COLLECTION,
} from './nrpsStore';
import type { LtiTargetSessionArgs } from './nrpsStore';
import { safeErr } from '../safeLog';

export interface LaunchUidChoice {
  subUid: string;
  bridgedUid: string;
  target: LtiTargetSessionArgs | null;
}

export async function chooseLaunchUid(
  db: admin.firestore.Firestore,
  { subUid, bridgedUid, target }: LaunchUidChoice
): Promise<string> {
  if (!target || bridgedUid === subUid) return bridgedUid;
  try {
    const session = await resolveLtiTargetSession(db, target);
    if (!session) return bridgedUid;
    const responses = db
      .collection(
        target.kind === 'va'
          ? VIDEO_ACTIVITY_SESSIONS_COLLECTION
          : QUIZ_SESSIONS_COLLECTION
      )
      .doc(session.sessionId)
      .collection('responses');
    const [bridgedSnap, subSnap] = await Promise.all([
      responses.doc(bridgedUid).get(),
      responses.doc(subUid).get(),
    ]);
    if (bridgedSnap.exists) return bridgedUid;
    return subSnap.exists ? subUid : bridgedUid;
  } catch (err) {
    console.warn(
      '[ltiPreLinkResponse] lookup failed; using bridged uid:',
      safeErr(err)
    );
    return bridgedUid;
  }
}
