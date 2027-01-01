import { auth } from '@/config/firebase';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';

async function readSessionClaims(): Promise<Record<string, unknown> | null> {
  try {
    const user = auth.currentUser;
    if (typeof user?.getIdTokenResult !== 'function') return null;
    return (await user.getIdTokenResult()).claims;
  } catch {
    return null;
  }
}

export async function sessionDistrictStamp(): Promise<{ orgId?: string }> {
  return districtOf(await readSessionClaims());
}

export async function ownDistrictStamp(): Promise<{ orgId?: string }> {
  const claims = await readSessionClaims();
  return claims ? { orgId: districtOf(claims).orgId ?? OPERATOR_ORG_ID } : {};
}

export async function uploadDistrictMetadata(
  extra?: Record<string, string>,
  parent?: unknown
): Promise<{ customMetadata?: Record<string, string> }> {
  const orgId =
    parent === undefined
      ? (await sessionDistrictStamp()).orgId
      : districtOf(parent).orgId;
  if (orgId) return { customMetadata: { ...extra, orgId } };
  return extra ? { customMetadata: extra } : {};
}

export function districtOf(parent: unknown): { orgId?: string } {
  const orgId = (parent as { orgId?: unknown } | null | undefined)?.orgId;
  return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono'
    ? { orgId }
    : {};
}
