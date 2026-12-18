import type * as admin from '../firebaseAdmin';
import {
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from '../classlinkShared';
import { CONNECTOR_FEATURE_ID } from './config';
import { isDeactivatedOperatorMember } from '../authz';
import { isStaffMemberData } from '../districtStaff';

type Firestore = admin.firestore.Firestore;

export type IneligibleReason = 'not-member' | 'feature-off';

export interface Eligibility {
  ok: boolean;
  reason?: IneligibleReason;
  orgId?: string | null;
}

export { isDeactivatedOperatorMember };

export async function isActiveOrgMemberOrAdmin(
  db: Firestore,
  email: string
): Promise<{ ok: boolean; orgId: string | null }> {
  const lower = email.toLowerCase();
  const [adminDoc, deactivated] = await Promise.all([
    db.collection('admins').doc(lower).get(),
    isDeactivatedOperatorMember(db, lower),
  ]);
  const domain = normalizeEmailDomain(lower);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (deactivated) return { ok: false, orgId };
  if (adminDoc.exists) return { ok: true, orgId };
  if (!orgId) return { ok: false, orgId: null };
  const member = await db.doc(`organizations/${orgId}/members/${lower}`).get();
  return { ok: isStaffMemberData(member.data()), orgId };
}

export async function isConnectorFeatureGranted(
  db: Firestore,
  email: string,
  uid: string
): Promise<boolean> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  return isGlobalFeatureGranted(db, CONNECTOR_FEATURE_ID, email, uid);
}

export async function checkEligibility(
  db: Firestore,
  uid: string,
  email: string
): Promise<Eligibility> {
  const membership = await isActiveOrgMemberOrAdmin(db, email);
  if (!membership.ok) {
    return { ok: false, reason: 'not-member', orgId: membership.orgId };
  }
  if (!(await isConnectorFeatureGranted(db, email, uid))) {
    return { ok: false, reason: 'feature-off', orgId: membership.orgId };
  }
  return { ok: true, orgId: membership.orgId };
}
