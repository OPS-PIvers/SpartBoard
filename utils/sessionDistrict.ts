import { auth } from '@/config/firebase';

/** The `orgId` a new session carries outside Orono (firestore.rules sessionOrgOk); Orono's sessions stay unstamped. */
export async function sessionDistrictStamp(): Promise<{ orgId?: string }> {
  try {
    const user = auth.currentUser;
    if (typeof user?.getIdTokenResult !== 'function') return {};
    const { claims } = await user.getIdTokenResult();
    const orgId = claims.orgId;
    return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono'
      ? { orgId }
      : {};
  } catch {
    // No stamp: Orono's write is unchanged, and the rules refuse another district's unstamped session.
    return {};
  }
}
