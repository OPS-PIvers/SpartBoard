import { auth } from '@/config/firebase';

/** The `orgId` a new session, share or synced group carries outside Orono; Orono docs stay unstamped. */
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

/** Upload metadata outside Orono: the district goes in customMetadata.orgId (storage.rules uploadStampOk); Orono uploads stay as they were. */
export async function uploadDistrictMetadata(
  extra?: Record<string, string>
): Promise<{ customMetadata?: Record<string, string> }> {
  const { orgId } = await sessionDistrictStamp();
  if (orgId) return { customMetadata: { ...extra, orgId } };
  return extra ? { customMetadata: extra } : {};
}
