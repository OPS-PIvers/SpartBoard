import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

export type ShareMembershipRequest =
  | {
      action: 'joinBoard';
      shareId: string;
      role: 'collaborator' | 'viewer';
      displayName?: string;
    }
  | { action: 'leaveBoard'; shareId: string }
  | { action: 'joinCollection'; linkId: string; name?: string }
  | { action: 'leaveCollection'; linkId: string };

const MESSAGES: Record<string, string> = {
  notAllowed: 'Missing or insufficient permissions.',
  notFound: 'No document to update.',
};

export async function callShareMembership(
  req: ShareMembershipRequest
): Promise<void> {
  const fn = httpsCallable<ShareMembershipRequest, { changed: boolean }>(
    functions,
    'shareMembershipV1'
  );
  try {
    await fn(req);
  } catch (err) {
    const details = (err as { details?: unknown } | null)?.details;
    const reason =
      details && typeof details === 'object'
        ? (details as { reason?: unknown }).reason
        : undefined;
    if (typeof reason !== 'string' || !(reason in MESSAGES)) throw err;
    throw Object.assign(new Error(MESSAGES[reason]), {
      code: firestoreCode((err as { code?: unknown }).code),
    });
  }
}

function firestoreCode(code: unknown): unknown {
  return typeof code === 'string' ? code.replace(/^functions\//, '') : code;
}

export interface ShareHostInfo {
  hostStaff: boolean;
  hostName?: string;
  shareNewer?: boolean;
}

export async function fetchShareHost(
  shareId: string,
  boardId?: string
): Promise<ShareHostInfo> {
  const fn = httpsCallable<
    { action: 'shareHost'; shareId: string; boardId?: string },
    ShareHostInfo
  >(functions, 'shareMembershipV1');
  const res = await fn({
    action: 'shareHost',
    shareId,
    ...(boardId ? { boardId } : {}),
  });
  return res.data;
}
