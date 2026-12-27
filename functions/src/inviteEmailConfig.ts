import * as admin from './firebaseAdmin';

export interface InviteEmailConfig {
  enabled: boolean;
  from?: string;
  replyTo?: string;
}

export async function loadEmailConfig(
  db: admin.firestore.Firestore,
  permissionId: string
): Promise<InviteEmailConfig> {
  const snap = await db
    .collection('global_permissions')
    .doc(permissionId)
    .get();
  if (!snap.exists) return { enabled: false };
  const data = snap.data() ?? {};
  return {
    enabled: data.enabled === true,
    from: typeof data.from === 'string' ? data.from : undefined,
    replyTo: typeof data.replyTo === 'string' ? data.replyTo : undefined,
  };
}

export const loadInviteEmailConfig = (db: admin.firestore.Firestore) =>
  loadEmailConfig(db, 'invite-emails');
