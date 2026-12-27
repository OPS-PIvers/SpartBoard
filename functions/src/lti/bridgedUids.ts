import type * as admin from '../firebaseAdmin';
import {
  LTI_IDENTITY_BRIDGE_COLLECTION,
  oneRosterUidsByUniqueEmail,
} from './classlinkBridge';

export const classlinkUidLookups = (
  db: admin.firestore.Firestore,
  creds: Parameters<typeof oneRosterUidsByUniqueEmail>[0],
  hmac: string
) => ({
  bridgeUids: async (subUids: string[]): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    if (subUids.length === 0) return out;
    const snaps = await db.getAll(
      ...subUids.map((u) => db.doc(`${LTI_IDENTITY_BRIDGE_COLLECTION}/${u}`))
    );
    snaps.forEach((snap, i) => {
      const uid = snap.data()?.classlinkUid as unknown;
      if (typeof uid === 'string' && uid) out.set(subUids[i], uid);
    });
    return out;
  },
  oneRosterUids: (classId: string) =>
    oneRosterUidsByUniqueEmail(creds, classId, hmac),
});
