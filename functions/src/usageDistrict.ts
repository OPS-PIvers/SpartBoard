import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';

/** A usage counter outside Orono carries the caller's district, so only that district's admins (and super admins) read it. */
export function usageDistrict(token: object): { orgId?: string } {
  const o = (token as { orgId?: unknown }).orgId;
  return typeof o === 'string' && o !== '' && o !== 'orono' ? { orgId: o } : {};
}

const uidCache = new Map<
  string,
  { district: { orgId?: string }; at: number }
>();

/** usageDistrict for an account that isn't the caller (a session's teacher), from its orgId claim; none on a lookup error. */
export async function uidUsageDistrict(
  uid: string,
  nowMs = Date.now()
): Promise<{ orgId?: string }> {
  const hit = uidCache.get(uid);
  if (hit && nowMs - hit.at < 60_000) return hit.district;
  try {
    const district = usageDistrict(
      (await admin.auth().getUser(uid)).customClaims ?? {}
    );
    if (uidCache.size >= 2000) uidCache.clear();
    uidCache.set(uid, { district, at: nowMs });
    return district;
  } catch (error) {
    console.warn('[usageDistrict] account lookup failed', safeErr(error));
    return {};
  }
}
