import { randomBytes } from 'node:crypto';
import type * as admin from '../firebaseAdmin';

type Db = admin.firestore.Firestore;

export const LTI_STATE_COLLECTION = 'lti_oidc_state';
export const LTI_LAUNCH_CODE_COLLECTION = 'lti_launch_codes';

const STATE_TTL_MS = 10 * 60 * 1000;
const LAUNCH_CODE_TTL_MS = 5 * 60 * 1000;

export function newOpaqueId(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function isExpired(data: { expiresAtMs?: number } | undefined): boolean {
  const exp = typeof data?.expiresAtMs === 'number' ? data.expiresAtMs : 0;
  return exp > 0 && exp < Date.now();
}

export interface OidcStateExtra {
  bindingHash?: string;
  loginParams?: Record<string, string | null>;
  topLevel?: boolean;
}

export interface OidcStateRecord {
  nonce: string;
  bindingHash: string | null;
  loginParams: Record<string, string | null> | null;
  topLevel: boolean;
}

export async function putOidcState(
  db: Db,
  state: string,
  nonce: string,
  extra: OidcStateExtra = {}
): Promise<void> {
  const now = Date.now();
  await db
    .collection(LTI_STATE_COLLECTION)
    .doc(state)
    .set({
      nonce,
      ...(extra.bindingHash ? { bindingHash: extra.bindingHash } : {}),
      ...(extra.loginParams ? { loginParams: extra.loginParams } : {}),
      ...(extra.topLevel ? { topLevel: true } : {}),
      createdAt: now,
      expiresAtMs: now + STATE_TTL_MS,
      expiresAt: new Date(now + STATE_TTL_MS),
    });
}

export async function consumeOidcStateRecord(
  db: Db,
  state: string
): Promise<OidcStateRecord | null> {
  if (!state) return null;
  const ref = db.collection(LTI_STATE_COLLECTION).doc(state);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() as {
      nonce?: string;
      expiresAtMs?: number;
      bindingHash?: unknown;
      loginParams?: unknown;
      topLevel?: unknown;
    };
    tx.delete(ref);
    if (isExpired(data)) return null;
    if (typeof data.nonce !== 'string' || !data.nonce) return null;
    return {
      nonce: data.nonce,
      bindingHash:
        typeof data.bindingHash === 'string' && data.bindingHash
          ? data.bindingHash
          : null,
      loginParams:
        data.loginParams && typeof data.loginParams === 'object'
          ? (data.loginParams as Record<string, string | null>)
          : null,
      topLevel: data.topLevel === true,
    };
  });
}

export async function consumeOidcState(
  db: Db,
  state: string
): Promise<string | null> {
  return (await consumeOidcStateRecord(db, state))?.nonce ?? null;
}

export interface StoredLaunch {
  role: 'student' | 'teacher' | 'unknown';
  messageType: string;
  sub: string;
  deploymentId: string;
  contextId: string | null;
  contextTitle: string | null;
  resourceLinkId: string | null;
  ags: unknown;
  nrps: unknown;
  deepLinking: unknown;
  custom: Record<string, unknown> | null;
  email: string | null;
  name: string | null;
  bindingHash?: string | null;
}

export async function mintLaunchCode(
  db: Db,
  launch: StoredLaunch
): Promise<string> {
  const code = newOpaqueId(32);
  const now = Date.now();
  await db
    .collection(LTI_LAUNCH_CODE_COLLECTION)
    .doc(code)
    .set({
      ...launch,
      createdAt: now,
      expiresAtMs: now + LAUNCH_CODE_TTL_MS,
      expiresAt: new Date(now + LAUNCH_CODE_TTL_MS),
    });
  return code;
}

export async function consumeLaunchCode(
  db: Db,
  code: string
): Promise<StoredLaunch | null>;
export async function consumeLaunchCode(
  db: Db,
  code: string,
  accept: (launch: StoredLaunch) => boolean
): Promise<StoredLaunch | null | 'refused'>;
export async function consumeLaunchCode(
  db: Db,
  code: string,
  accept?: (launch: StoredLaunch) => boolean
): Promise<StoredLaunch | null | 'refused'> {
  if (!code) return null;
  const ref = db.collection(LTI_LAUNCH_CODE_COLLECTION).doc(code);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() as
      (StoredLaunch & { expiresAtMs?: number }) | undefined;
    if (!data || isExpired(data)) {
      tx.delete(ref);
      return null;
    }
    const launch: StoredLaunch = {
      role: data.role,
      messageType: data.messageType,
      sub: data.sub,
      deploymentId: data.deploymentId,
      contextId: data.contextId ?? null,
      contextTitle: data.contextTitle ?? null,
      resourceLinkId: data.resourceLinkId ?? null,
      ags: data.ags ?? null,
      nrps: data.nrps ?? null,
      deepLinking: data.deepLinking ?? null,
      custom: data.custom ?? null,
      email: data.email ?? null,
      name: data.name ?? null,
      ...(typeof data.bindingHash === 'string' && data.bindingHash
        ? { bindingHash: data.bindingHash }
        : {}),
    };
    if (accept && !accept(launch)) return 'refused';
    tx.delete(ref);
    return launch;
  });
}
