import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import {
  departedMemberUids,
  revokeDepartedSyncSeats,
} from './plcDepartedSyncSeats';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { isStaffMemberData } from './districtStaff';

export interface PlcIndexMirror {
  name: string;
  orgId: string | null;
  buildingId: string | null;
  memberUids: string[];
  memberCount: number;
}

export function buildPlcIndexMirror(
  root: Record<string, unknown>
): PlcIndexMirror | null {
  if (typeof root.name !== 'string') return null;

  let memberUids: string[] = [];
  if (Array.isArray(root.memberUids)) {
    memberUids = (root.memberUids as unknown[]).filter(
      (u): u is string => typeof u === 'string'
    );
  } else if (root.members && typeof root.members === 'object') {
    memberUids = Object.entries(root.members as Record<string, unknown>)
      .filter(
        ([, m]) =>
          m !== null &&
          typeof m === 'object' &&
          (m as { status?: unknown }).status !== 'removed'
      )
      .map(([uid]) => uid);
  }

  return {
    name: root.name,
    orgId: typeof root.orgId === 'string' ? root.orgId : null,
    buildingId: typeof root.buildingId === 'string' ? root.buildingId : null,
    memberUids,
    memberCount: memberUids.length,
  };
}

export function discoveryOrgId(
  claimedOrgId: string | null,
  leadIsClaimedOrgMember: boolean
): string | null {
  return claimedOrgId !== null && leadIsClaimedOrgMember ? claimedOrgId : null;
}

async function verifiedAuthEmail(uid: string): Promise<string | null> {
  try {
    const user = await admin.auth().getUser(uid);
    return user.emailVerified && user.email ? user.email.toLowerCase() : null;
  } catch (err) {
    if ((err as { code?: unknown }).code === 'auth/user-not-found') return null;
    throw err;
  }
}

export const mirrorPlcIndex = onDocumentWritten(
  {
    document: 'plcs/{plcId}',
    memory: '256MiB',
    maxInstances: 5,
    timeoutSeconds: 300,
  },
  async (event) => {
    const { plcId } = event.params;
    const change = event.data;
    if (!change) {
      logger.warn('mirrorPlcIndex: received event without data', { plcId });
      return;
    }

    const db = admin.firestore();
    const indexRef = db.collection('plcIndex').doc(plcId);

    const departed = departedMemberUids(
      change.before.data(),
      change.after.data()
    );
    if (departed.length > 0) {
      await revokeDepartedSyncSeats(db, plcId, departed).catch((err) =>
        logger.error('mirrorPlcIndex: departed sync seat cleanup failed', {
          plcId,
          err: err instanceof Error ? err.message : String(err),
        })
      );
    }

    if (!change.before.exists && change.after.exists) {
      const leadUid: unknown = change.after.data()?.leadUid;
      if (typeof leadUid === 'string' && leadUid) {
        await db
          .collection('plcCreators')
          .doc(plcId)
          .set({
            creatorUid: leadUid,
            rootCreateMs: change.after.createTime?.toMillis() ?? null,
          });
      }
    }

    const rootData = change.after.exists ? (change.after.data() ?? {}) : null;
    const mirror = rootData ? buildPlcIndexMirror(rootData) : null;
    if (!mirror || !rootData) {
      await indexRef.delete().catch(() => {
        /* already absent — nothing to remove */
      });
      return;
    }

    let leadIsOrgMember = false;
    if (mirror.orgId) {
      const leadUid =
        typeof rootData.leadUid === 'string' ? rootData.leadUid : null;
      const leadEmail = leadUid ? await verifiedAuthEmail(leadUid) : null;
      if (leadEmail) {
        const memberSnap = await db
          .doc(`organizations/${mirror.orgId}/members/${leadEmail}`)
          .get();
        leadIsOrgMember = isStaffMemberData(memberSnap.data());
      }
      if (!leadIsOrgMember) {
        logger.warn(
          'mirrorPlcIndex: PLC lead is not a member of the claimed orgId; omitting orgId from the discovery mirror',
          { plcId, orgId: mirror.orgId }
        );
      }
    }

    await indexRef.set({
      ...mirror,
      orgId: discoveryOrgId(mirror.orgId, leadIsOrgMember),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }
);
