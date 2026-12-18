import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { resolveOrgIdForDomain } from './classlinkShared';
import { isSiteSuperAdmin } from './authz';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';

const PLCS_COLLECTION = 'plcs';

const MAX_OPS_PER_BATCH = 200;

const PLC_PAGE_SIZE = 200;

type MemberStatus = 'active' | 'removed';
type PlcRole = 'lead' | 'coLead' | 'member' | 'viewer';

const VALID_ROLES: ReadonlySet<PlcRole> = new Set([
  'lead',
  'coLead',
  'member',
  'viewer',
]);

interface MemberWrite {
  uid: string;
  email: string;
  displayName: string;
  role: PlcRole;
  status: MemberStatus;
  joinedAt: unknown;
}

export interface MigratePlcsResponse {
  scanned: number;
  migrated: number;
  alreadyMigrated: number;
  orgIdInferred: number;
  aggregatesSeeded: number;
  skippedEmpty: number;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function emailLocalPart(email: string): string {
  const at = email.indexOf('@');
  return at > 0 ? email.slice(0, at) : email;
}

function emailDomainWithAt(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 0 || at === email.length - 1) return null;
  return '@' + email.slice(at + 1).toLowerCase();
}

function isWellFormedMembersMap(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return false;
  let activeLeads = 0;
  for (const [key, raw] of entries) {
    if (!raw || typeof raw !== 'object') return false;
    const m = raw as Record<string, unknown>;
    if (!isNonEmptyString(m.uid) || m.uid !== key) return false;
    if (typeof m.email !== 'string') return false;
    if (typeof m.displayName !== 'string') return false;
    if (typeof m.role !== 'string' || !VALID_ROLES.has(m.role as PlcRole)) {
      return false;
    }
    if (m.status !== 'active' && m.status !== 'removed') return false;
    if (m.role === 'lead' && m.status === 'active') activeLeads += 1;
  }
  return activeLeads === 1;
}

async function lookupDisplayName(
  db: admin.firestore.Firestore,
  uid: string,
  cache: Map<string, string>
): Promise<string> {
  const cached = cache.get(uid);
  if (cached !== undefined) return cached;
  let name = '';
  try {
    const snap = await db.collection('users').doc(uid).get();
    if (snap.exists) {
      const data = (snap.data() ?? {}) as Record<string, unknown>;
      const candidate = data.displayName ?? data.name;
      if (isNonEmptyString(candidate)) name = candidate;
    }
  } catch {
    name = '';
  }
  cache.set(uid, name);
  return name;
}

async function buildMembers(
  db: admin.firestore.Firestore,
  data: Record<string, unknown>,
  serverTimestamp: () => unknown,
  nameCache: Map<string, string>
): Promise<Record<string, MemberWrite> | null> {
  const existing =
    data.members && typeof data.members === 'object'
      ? (data.members as Record<string, unknown>)
      : {};

  const leadUid = isNonEmptyString(data.leadUid) ? data.leadUid : '';
  const memberUids = Array.isArray(data.memberUids)
    ? (data.memberUids as unknown[]).filter(isNonEmptyString)
    : [];
  const emails =
    data.memberEmails && typeof data.memberEmails === 'object'
      ? (data.memberEmails as Record<string, unknown>)
      : {};

  const allUids = new Set<string>(memberUids);
  for (const key of Object.keys(existing)) allUids.add(key);
  if (leadUid) allUids.add(leadUid);

  if (allUids.size === 0) return null;

  const out: Record<string, MemberWrite> = {};
  for (const uid of allUids) {
    const prior =
      existing[uid] && typeof existing[uid] === 'object'
        ? (existing[uid] as Record<string, unknown>)
        : undefined;

    const rawEmail =
      (prior && typeof prior.email === 'string' && prior.email) ||
      (typeof emails[uid] === 'string' ? emails[uid] : '');
    const email = rawEmail.trim().toLowerCase();

    let displayName =
      prior && isNonEmptyString(prior.displayName) ? prior.displayName : '';
    if (!displayName) displayName = await lookupDisplayName(db, uid, nameCache);
    if (!displayName) displayName = emailLocalPart(email);

    let role: PlcRole;
    if (
      prior &&
      typeof prior.role === 'string' &&
      VALID_ROLES.has(prior.role as PlcRole)
    ) {
      role = prior.role as PlcRole;
    } else {
      role = uid === leadUid ? 'lead' : 'member';
    }

    const status: MemberStatus =
      prior && (prior.status === 'active' || prior.status === 'removed')
        ? prior.status
        : 'active';

    const joinedAt =
      prior && prior.joinedAt !== undefined && prior.joinedAt !== null
        ? prior.joinedAt
        : serverTimestamp();

    out[uid] = { uid, email, displayName, role, status, joinedAt };
  }

  const activeMembers = Object.values(out).filter((m) => m.status === 'active');
  if (activeMembers.length === 0) {
    return out;
  }
  const activeLeads = activeMembers.filter((m) => m.role === 'lead');
  if (activeLeads.length === 0) {
    const sorted = [...activeMembers].sort((a, b) =>
      a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0
    );
    const promote = sorted.find((m) => m.uid === leadUid) ?? sorted[0];
    promote.role = 'lead';
  } else if (activeLeads.length > 1) {
    const keep =
      activeLeads.find((m) => m.uid === leadUid) ??
      [...activeLeads].sort((a, b) =>
        a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0
      )[0];
    for (const lead of activeLeads) {
      if (lead.uid !== keep.uid) lead.role = 'coLead';
    }
  }

  return out;
}

function deriveLeadUid(members: Record<string, MemberWrite>): string {
  for (const m of Object.values(members)) {
    if (m.role === 'lead' && m.status === 'active') return m.uid;
  }
  return '';
}

function deriveMemberUids(members: Record<string, MemberWrite>): string[] {
  return Object.values(members)
    .filter((m) => m.status === 'active')
    .map((m) => m.uid);
}

function deriveMemberEmails(
  members: Record<string, MemberWrite>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of Object.values(members)) {
    if (m.status === 'active' && m.email) out[m.uid] = m.email;
  }
  return out;
}

async function inferOrgId(
  db: admin.firestore.Firestore,
  members: Record<string, MemberWrite>
): Promise<string | null> {
  const active = Object.values(members)
    .filter((m) => m.status === 'active' && m.email)
    .sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const triedDomains = new Set<string>();
  for (const m of active) {
    const domain = emailDomainWithAt(m.email);
    if (!domain || triedDomains.has(domain)) continue;
    triedDomains.add(domain);
    const orgId = await resolveOrgIdForDomain(db, domain);
    if (orgId) return orgId;
  }
  return null;
}

async function planMigration(
  db: admin.firestore.Firestore,
  docSnap: admin.firestore.QueryDocumentSnapshot,
  serverTimestamp: () => unknown,
  nameCache: Map<string, string>
): Promise<{
  patch: Record<string, unknown> | null;
  seedAggregates: boolean;
  orgIdInferred: boolean;
  alreadyMigrated: boolean;
  skippedEmpty: boolean;
}> {
  const data = (docSnap.data() ?? {}) as Record<string, unknown>;

  const hasMarker = data.membersMigratedAt !== undefined;
  const wellFormed = isWellFormedMembersMap(data.members);
  if (hasMarker && wellFormed) {
    return {
      patch: null,
      seedAggregates: false,
      orgIdInferred: false,
      alreadyMigrated: true,
      skippedEmpty: false,
    };
  }

  const members = await buildMembers(db, data, serverTimestamp, nameCache);
  if (!members) {
    return {
      patch: null,
      seedAggregates: false,
      orgIdInferred: false,
      alreadyMigrated: false,
      skippedEmpty: true,
    };
  }

  const patch: Record<string, unknown> = {
    members,
    leadUid: deriveLeadUid(members),
    memberUids: deriveMemberUids(members),
    memberEmails: deriveMemberEmails(members),
    membersMigratedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  let orgIdInferred = false;
  const existingOrgId = data.orgId;
  if (existingOrgId === undefined || existingOrgId === null) {
    const inferred = await inferOrgId(db, members);
    patch.orgId = inferred;
    if (inferred) orgIdInferred = true;
  }
  if (data.buildingId === undefined) {
    patch.buildingId = null;
  }

  let seedAggregates = false;
  const aggMarkerRef = docSnap.ref.collection('aggregates').doc('_migration');
  const aggMarkerSnap = await aggMarkerRef.get();
  if (!aggMarkerSnap.exists) {
    const contribSnap = await docSnap.ref
      .collection('contributions')
      .limit(1)
      .get();
    if (!contribSnap.empty) seedAggregates = true;
  }

  return {
    patch,
    seedAggregates,
    orgIdInferred,
    alreadyMigrated: false,
    skippedEmpty: false,
  };
}

export async function runMigratePlcs(
  db: admin.firestore.Firestore,
  serverTimestamp: () => unknown
): Promise<MigratePlcsResponse> {
  const result: MigratePlcsResponse = {
    scanned: 0,
    migrated: 0,
    alreadyMigrated: 0,
    orgIdInferred: 0,
    aggregatesSeeded: 0,
    skippedEmpty: 0,
  };

  const nameCache = new Map<string, string>();

  let lastDoc: admin.firestore.QueryDocumentSnapshot | null = null;
  let batch = db.batch();
  let opsInBatch = 0;
  const flush = async (): Promise<void> => {
    if (opsInBatch > 0) {
      await batch.commit();
      batch = db.batch();
      opsInBatch = 0;
    }
  };

  for (;;) {
    let query = db
      .collection(PLCS_COLLECTION)
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(PLC_PAGE_SIZE);
    if (lastDoc) query = query.startAfter(lastDoc);
    const page = await query.get();
    if (page.empty) break;

    for (const docSnap of page.docs) {
      result.scanned += 1;
      const plan = await planMigration(db, docSnap, serverTimestamp, nameCache);

      if (plan.alreadyMigrated) {
        result.alreadyMigrated += 1;
        continue;
      }
      if (plan.skippedEmpty) {
        result.skippedEmpty += 1;
        continue;
      }
      if (!plan.patch) continue;

      batch.set(docSnap.ref, plan.patch, { merge: true });
      opsInBatch += 1;
      result.migrated += 1;
      if (plan.orgIdInferred) result.orgIdInferred += 1;

      if (plan.seedAggregates) {
        const aggRef = docSnap.ref.collection('aggregates').doc('_migration');
        batch.set(
          aggRef,
          {
            schemaVersion: 0,
            placeholder: true,
            seededBy: 'migratePlcs',
            ranAt: serverTimestamp(),
          },
          { merge: true }
        );
        opsInBatch += 1;
        result.aggregatesSeeded += 1;
      }

      if (opsInBatch >= MAX_OPS_PER_BATCH) await flush();
    }

    lastDoc = page.docs[page.docs.length - 1];
    if (page.size < PLC_PAGE_SIZE) break;
  }

  await flush();
  return result;
}

async function assertCallerIsAdmin(
  db: admin.firestore.Firestore,
  emailLower: string
): Promise<void> {
  if (!(await isSiteSuperAdmin(db, emailLower))) {
    throw new HttpsError(
      'permission-denied',
      'Only site administrators can run the PLC migration.'
    );
  }
}

export const migratePlcs = onCall(
  {
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  async (request): Promise<MigratePlcsResponse> => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }
    const callerEmail = request.auth.token.email;
    if (!callerEmail) {
      throw new HttpsError(
        'invalid-argument',
        'Caller must have an email associated with their account.'
      );
    }
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }
    const db = admin.firestore();
    await assertCallerIsAdmin(db, callerEmail.toLowerCase());

    return runMigratePlcs(db, () =>
      admin.firestore.FieldValue.serverTimestamp()
    );
  }
);
