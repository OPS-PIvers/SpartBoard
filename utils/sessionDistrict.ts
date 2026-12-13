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
  extra?: Record<string, string>,
  /** The session or run doc, whose district a joiner without the claim (anonymous) stamps. */
  parent?: unknown
): Promise<{ customMetadata?: Record<string, string> }> {
  // The parent's district wins: a PIN token's orgId claim is the ClassLink org, not the district.
  const orgId =
    parent === undefined
      ? (await sessionDistrictStamp()).orgId
      : districtOf(parent).orgId;
  if (orgId) return { customMetadata: { ...extra, orgId } };
  return extra ? { customMetadata: extra } : {};
}

/** The stamp a child doc copies from its parent session doc (none for Orono's unstamped sessions). */
export function districtOf(parent: unknown): { orgId?: string } {
  const orgId = (parent as { orgId?: unknown } | null | undefined)?.orgId;
  return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono'
    ? { orgId }
    : {};
}
