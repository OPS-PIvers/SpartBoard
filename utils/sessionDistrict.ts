import { auth } from '@/config/firebase';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';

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
    return {};
  }
}

export async function ownDistrictStamp(): Promise<{ orgId: string }> {
  return { orgId: (await sessionDistrictStamp()).orgId ?? OPERATOR_ORG_ID };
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
