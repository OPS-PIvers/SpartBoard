import * as admin from './firebaseAdmin';

export const VA_LIVE_FEATURE = 'video-activity-live';
export const VA_LIVE_LAUNCH_FEATURE = 'video-activity-live-launch';

async function verifiedHostEmail(hostUid: string): Promise<string | null> {
  return admin
    .auth()
    .getUser(hostUid)
    .then((u) => (u.emailVerified ? (u.email ?? null) : null))
    .catch(() => null);
}

export async function liveHostHasFeature(
  db: admin.firestore.Firestore,
  hostUid: string,
  featureId: string
): Promise<boolean> {
  const email = await verifiedHostEmail(hostUid);
  const { isGlobalFeatureGranted } = await import('./featureGrant');
  return isGlobalFeatureGranted(db, featureId, email, hostUid).catch(
    () => false
  );
}

export async function hostHasLiveLaunch(
  hasFeature: (featureId: string) => Promise<boolean>
): Promise<boolean> {
  return (
    (await hasFeature(VA_LIVE_FEATURE)) &&
    (await hasFeature(VA_LIVE_LAUNCH_FEATURE))
  );
}
