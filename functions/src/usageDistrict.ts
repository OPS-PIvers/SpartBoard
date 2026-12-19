import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';

export function usageDistrict(token: object): { orgId?: string } {
  const o = (token as { orgId?: unknown }).orgId;
  return typeof o === 'string' && o !== '' && o !== 'orono' ? { orgId: o } : {};
}

const uidCache = new Map<
  string,
  { district: { orgId?: string }; at: number }
>();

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
