import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { type MemberRecord } from './organizationInvites';
import { isRevokedMemberStatus } from './authz';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  isEmailOnDomains,
  loadExclusiveOrgDomains,
} from './orgDomainOwnership';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface OrgUserActivityPayload {
  orgId: string;
}

export interface OrgUserActivityEntry {
  email: string;
  lastActiveMs: number | null;
}

export interface OrgUserActivityResponse {
  activity: OrgUserActivityEntry[];
  partial: boolean;
  failedBatchCount: number;
}

const ACTIVITY_ROLE_IDS: readonly string[] = [
  'super_admin',
  'domain_admin',
  'building_admin',
];

const AUTH_LOOKUP_BATCH = 100;

function parsePayload(data: unknown): OrgUserActivityPayload {
  if (!data || typeof data !== 'object') {
    throw new HttpsError('invalid-argument', 'Payload must be an object.');
  }
  const raw = data as Record<string, unknown>;
  const orgId = typeof raw.orgId === 'string' ? raw.orgId.trim() : '';
  if (!orgId) throw new HttpsError('invalid-argument', 'orgId is required.');
  return { orgId };
}

async function assertCallerIsAdminMember(
  db: admin.firestore.Firestore,
  orgId: string,
  callerEmailLower: string
): Promise<void> {
  const snap = await db
    .collection('organizations')
    .doc(orgId)
    .collection('members')
    .doc(callerEmailLower)
    .get();
  if (!snap.exists) {
    throw new HttpsError(
      'permission-denied',
      'Caller is not a member of this organization.'
    );
  }
  const data = snap.data() as MemberRecord;
  if (
    !ACTIVITY_ROLE_IDS.includes(data.roleId) ||
    isRevokedMemberStatus(data.status)
  ) {
    throw new HttpsError(
      'permission-denied',
      'Caller does not have permission to view member activity.'
    );
  }
}

interface MemberRow {
  email: string;
  uid?: string;
}

async function listMembers(
  db: admin.firestore.Firestore,
  orgId: string
): Promise<MemberRow[]> {
  const snap = await db
    .collection('organizations')
    .doc(orgId)
    .collection('members')
    .select('uid')
    .get();
  return snap.docs.map((d) => {
    const uid: unknown = d.get('uid');
    return typeof uid === 'string' && uid
      ? { email: d.id, uid }
      : { email: d.id };
  });
}

export function activityIdentifiers(
  members: MemberRow[],
  exclusiveDomains: ReadonlySet<string>
): Array<{ email: string; id: admin.auth.UserIdentifier }> {
  const out: Array<{ email: string; id: admin.auth.UserIdentifier }> = [];
  for (const m of members) {
    if (m.uid) out.push({ email: m.email, id: { uid: m.uid } });
    else if (isEmailOnDomains(m.email, exclusiveDomains)) {
      out.push({ email: m.email, id: { email: m.email } });
    }
  }
  return out;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function parseLastSignIn(metadata: admin.auth.UserMetadata): number | null {
  const times = [metadata.lastSignInTime, metadata.lastRefreshTime]
    .map((raw) => (raw ? Date.parse(raw) : NaN))
    .filter((ms) => Number.isFinite(ms));
  return times.length > 0 ? Math.max(...times) : null;
}

export const getOrgUserActivity = onCall<OrgUserActivityPayload>(
  { region: 'us-central1' },
  async (request): Promise<OrgUserActivityResponse> => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'Sign in to view member activity.'
      );
    }
    const callerEmail = request.auth.token.email;
    if (typeof callerEmail !== 'string' || callerEmail.length === 0) {
      throw new HttpsError(
        'invalid-argument',
        'Caller must have a verified email.'
      );
    }
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }
    const callerEmailLower = callerEmail.toLowerCase();

    const { orgId } = parsePayload(request.data);
    const db = admin.firestore();

    await assertCallerIsAdminMember(db, orgId, callerEmailLower);

    const members = await listMembers(db, orgId);
    if (members.length === 0) {
      return { activity: [], partial: false, failedBatchCount: 0 };
    }
    const emails = members.map((m) => m.email);
    const lookups = activityIdentifiers(
      members,
      await loadExclusiveOrgDomains(db, orgId)
    );
    const emailByUid = new Map<string, string>();
    const emailLookups = new Set<string>();
    for (const l of lookups) {
      if ('uid' in l.id) emailByUid.set(l.id.uid, l.email);
      else emailLookups.add(l.email);
    }

    const lastActive = new Map<string, number | null>();
    for (const email of emails) lastActive.set(email, null);

    const batches = chunk(lookups, AUTH_LOOKUP_BATCH);
    type BatchOutcome =
      | { ok: true; result: admin.auth.GetUsersResult }
      | { ok: false; error: unknown };
    const outcomes: BatchOutcome[] = await Promise.all(
      batches.map((batch) =>
        admin
          .auth()
          .getUsers(batch.map((l) => l.id))
          .then<BatchOutcome>((result) => ({ ok: true, result }))
          .catch<BatchOutcome>((error: unknown) => ({ ok: false, error }))
      )
    );

    let failedBatchCount = 0;
    let firstFailureCode: string | undefined;
    let firstFailureMessage: string | undefined;
    for (const outcome of outcomes) {
      if (outcome.ok) {
        for (const user of outcome.result.users) {
          const byEmail = user.email?.toLowerCase() ?? '';
          const email =
            emailByUid.get(user.uid) ??
            (emailLookups.has(byEmail) ? byEmail : undefined);
          if (!email) continue;
          lastActive.set(email, parseLastSignIn(user.metadata));
        }
      } else {
        failedBatchCount += 1;
        if (firstFailureCode === undefined) {
          const err = outcome.error as
            { code?: unknown; message?: unknown } | undefined;
          firstFailureCode =
            typeof err?.code === 'string' ? err.code : 'unknown';
          firstFailureMessage =
            typeof err?.message === 'string'
              ? err.message
              : err instanceof Error
                ? err.message
                : JSON.stringify(outcome.error);
        }
      }
    }

    const partial = failedBatchCount > 0;
    if (partial) {
      console.error('[getOrgUserActivity] partial response', {
        orgId,
        totalBatches: batches.length,
        failedBatchCount,
        firstFailureCode,
        firstFailureMessage,
      });
    }

    const activity: OrgUserActivityEntry[] = emails.map((email) => ({
      email,
      lastActiveMs: lastActive.get(email) ?? null,
    }));
    return { activity, partial, failedBatchCount };
  }
);
