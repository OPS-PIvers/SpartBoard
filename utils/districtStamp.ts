import { auth } from '@/config/firebase';

const OPERATOR_ORG_ID = 'orono';

/** The district field a shared or synced doc carries: the token's orgId claim, or nothing for Orono (so Orono writes are unchanged). */
export async function districtStamp(): Promise<{ orgId?: string }> {
  let orgId: unknown;
  try {
    orgId = (await auth.currentUser?.getIdTokenResult())?.claims.orgId;
  } catch {
    // No token to read: write as before (Orono shape).
    return {};
  }
  return typeof orgId === 'string' && orgId && orgId !== OPERATOR_ORG_ID
    ? { orgId }
    : {};
}
