import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { OPERATOR_ORG_ID, isRevokedMemberStatus } from './authz';
import {
  applyDeactivationClaim,
  deactivationClaimSyncNeeded,
  deactivationClaimTarget,
  accountInDistrict,
  holdsRevokedInDistricts,
} from './memberDeactivationClaim';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface MemberDocFields {
  roleId?: string;
  status?: string;
  email?: string;
  uid?: string;
}

async function liveOperatorMember(
  orgId: string,
  emailLower: string
): Promise<boolean> {
  const snap = await admin
    .firestore()
    .doc(`organizations/${orgId}/members/${emailLower}`)
    .get();
  return (
    snap.exists &&
    !isRevokedMemberStatus((snap.data() as MemberDocFields).status)
  );
}

export const ADMIN_ROLES: readonly string[] = [
  'super_admin',
  'domain_admin',
  'building_admin',
];

function isAdminEligible(
  m: MemberDocFields | null
): m is MemberDocFields & { roleId: string } {
  return (
    m !== null &&
    typeof m.roleId === 'string' &&
    ADMIN_ROLES.includes(m.roleId) &&
    m.status === 'active'
  );
}

export const PROVENANCE_SOURCE = 'organizationMembersSync';

export interface AdminCreatePayload {
  source: typeof PROVENANCE_SOURCE;
  orgId: string;
  roleId: string;
  email: string;
  updatedAt: string;
}

export interface AdminUpdatePayload {
  orgId: string;
  roleId: string;
  updatedAt: string;
}

export type AdminAction =
  | { type: 'create'; payload: AdminCreatePayload }
  | { type: 'update'; payload: AdminUpdatePayload }
  | { type: 'delete' }
  | { type: 'noop'; reason: string };

export function computeAdminAction(
  before: MemberDocFields | null,
  after: MemberDocFields | null,
  existingAdmin: { source?: string; orgId?: string } | null,
  orgId: string,
  emailLower: string,
  now: string,
  operatorMember: MemberDocFields | null = null
): AdminAction {
  if (orgId !== OPERATOR_ORG_ID) {
    if (
      existingAdmin?.source === PROVENANCE_SOURCE &&
      existingAdmin.orgId === orgId
    ) {
      if (isAdminEligible(operatorMember)) {
        return {
          type: 'update',
          payload: {
            orgId: OPERATOR_ORG_ID,
            roleId: operatorMember.roleId,
            updatedAt: now,
          },
        };
      }
      return { type: 'delete' };
    }
    return {
      type: 'noop',
      reason: 'Only operator-org roles mirror into /admins.',
    };
  }

  const shouldBeAdmin =
    after !== null &&
    typeof after.roleId === 'string' &&
    ADMIN_ROLES.includes(after.roleId) &&
    after.status === 'active';

  const wasAdmin =
    before !== null &&
    typeof before.roleId === 'string' &&
    ADMIN_ROLES.includes(before.roleId) &&
    before.status === 'active';

  if (shouldBeAdmin) {
    const afterRoleId = after.roleId as string;

    if (!existingAdmin) {
      return {
        type: 'create',
        payload: {
          source: PROVENANCE_SOURCE,
          orgId,
          roleId: afterRoleId,
          email: emailLower,
          updatedAt: now,
        },
      };
    }

    if (existingAdmin.source === PROVENANCE_SOURCE) {
      return {
        type: 'update',
        payload: {
          orgId,
          roleId: afterRoleId,
          updatedAt: now,
        },
      };
    }

    return {
      type: 'noop',
      reason:
        'Admin doc exists without organizationMembersSync provenance marker; leaving untouched.',
    };
  }

  if (wasAdmin) {
    if (existingAdmin && existingAdmin.source === PROVENANCE_SOURCE) {
      return { type: 'delete' };
    }
    if (existingAdmin) {
      return {
        type: 'noop',
        reason:
          'Admin doc exists without organizationMembersSync provenance marker; refusing to delete.',
      };
    }
    return {
      type: 'noop',
      reason: 'Member lost admin-eligible role/status but no admin doc exists.',
    };
  }

  return { type: 'noop', reason: 'No admin-status transition.' };
}

export const organizationMembersSync = onDocumentWritten(
  { document: 'organizations/{orgId}/members/{emailLower}', retry: true },
  async (event) => {
    const { orgId, emailLower: rawEmail } = event.params;
    const emailLower = rawEmail.toLowerCase();

    const change = event.data;
    if (!change) {
      logger.warn('organizationMembersSync: received event without data', {
        orgId,
        emailLower,
      });
      return;
    }

    const beforeData = change.before.exists
      ? (change.before.data() as MemberDocFields)
      : null;
    const afterData = change.after.exists
      ? (change.after.data() as MemberDocFields)
      : null;

    let claimError: Error | undefined;
    if (deactivationClaimSyncNeeded(orgId, beforeData, afterData)) {
      try {
        const snap = await admin
          .firestore()
          .doc(`organizations/${orgId}/members/${emailLower}`)
          .get();
        const claimChange = deactivationClaimTarget(
          snap.exists ? (snap.data() as MemberDocFields) : null
        );
        if (claimChange) {
          const uids = await applyDeactivationClaim(
            admin.auth(),
            emailLower,
            afterData?.uid ?? beforeData?.uid,
            claimChange,
            (email) => liveOperatorMember(orgId, email),
            (user) => holdsRevokedInDistricts(admin.firestore(), orgId, user),
            orgId === OPERATOR_ORG_ID
              ? undefined
              : (user) => accountInDistrict(admin.firestore(), orgId, user)
          );
          logger.info('organizationMembersSync: deactivation claim', {
            orgId,
            emailLower,
            claimChange,
            uids,
          });
        }
      } catch (err) {
        claimError = err instanceof Error ? err : new Error(String(err));
        logger.error('organizationMembersSync: deactivation claim failed', {
          orgId,
          emailLower,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    await mirrorAdminDoc(orgId, emailLower, beforeData);
    if (claimError) throw claimError;
  }
);

async function mirrorAdminDoc(
  orgId: string,
  emailLower: string,
  beforeData: MemberDocFields | null
): Promise<void> {
  let afterData: MemberDocFields | null;
  try {
    const liveSnap = await admin
      .firestore()
      .doc(`organizations/${orgId}/members/${emailLower}`)
      .get();
    afterData = liveSnap.exists ? (liveSnap.data() as MemberDocFields) : null;
  } catch (err) {
    logger.error('organizationMembersSync: failed to read live member doc', {
      orgId,
      emailLower,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
  const beforeEligible =
    beforeData !== null &&
    typeof beforeData.roleId === 'string' &&
    ADMIN_ROLES.includes(beforeData.roleId) &&
    beforeData.status === 'active';
  const afterEligible =
    afterData !== null &&
    typeof afterData.roleId === 'string' &&
    ADMIN_ROLES.includes(afterData.roleId) &&
    afterData.status === 'active';
  const roleIdUnchanged = beforeData?.roleId === afterData?.roleId;

  if (beforeEligible === afterEligible && roleIdUnchanged) {
    logger.info('organizationMembersSync: no admin-relevant change', {
      orgId,
      emailLower,
      beforeEligible,
      afterEligible,
    });
    return;
  }

  const db = admin.firestore();
  const adminRef = db.doc(`admins/${emailLower}`);

  let existingAdmin: { source?: string; orgId?: string } | null;
  try {
    const adminSnap = await adminRef.get();
    existingAdmin = adminSnap.exists
      ? (adminSnap.data() as { source?: string; orgId?: string })
      : null;
  } catch (err) {
    logger.error('organizationMembersSync: failed to read existing admin doc', {
      orgId,
      emailLower,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }

  let operatorMember: MemberDocFields | null = null;
  if (
    orgId !== OPERATOR_ORG_ID &&
    existingAdmin?.source === PROVENANCE_SOURCE &&
    existingAdmin.orgId === orgId
  ) {
    try {
      const opSnap = await db
        .doc(`organizations/${OPERATOR_ORG_ID}/members/${emailLower}`)
        .get();
      operatorMember = opSnap.exists
        ? (opSnap.data() as MemberDocFields)
        : null;
    } catch (err) {
      logger.error(
        'organizationMembersSync: failed to read operator-org member doc',
        {
          orgId,
          emailLower,
          error: err instanceof Error ? err.message : String(err),
        }
      );
      throw err;
    }
  }

  const now = new Date().toISOString();
  const action = computeAdminAction(
    beforeData,
    afterData,
    existingAdmin,
    orgId,
    emailLower,
    now,
    operatorMember
  );

  try {
    if (action.type === 'create') {
      await adminRef.set(action.payload);
      logger.info('organizationMembersSync: created admin doc', {
        orgId,
        emailLower,
        roleId: action.payload.roleId,
      });
      return;
    }

    if (action.type === 'update') {
      await adminRef.update({ ...action.payload });
      logger.info('organizationMembersSync: updated admin doc', {
        orgId,
        emailLower,
        roleId: action.payload.roleId,
      });
      return;
    }

    if (action.type === 'delete') {
      await adminRef.delete();
      logger.info('organizationMembersSync: deleted admin doc', {
        orgId,
        emailLower,
      });
      return;
    }

    logger.info('organizationMembersSync: noop', {
      orgId,
      emailLower,
      reason: action.reason,
    });
  } catch (err) {
    logger.error('organizationMembersSync: admin write failed', {
      orgId,
      emailLower,
      actionType: action.type,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
