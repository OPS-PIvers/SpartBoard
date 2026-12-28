import * as admin from './firebaseAdmin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import './functionsInit';
import {
  ALLOWED_ORIGINS,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from './classlinkShared';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from './secrets';
import { loadConfirmableTeacherClassIds } from './studentIdentity';
import { requireIssuerOrg } from './issuerClassId';
import { isTestClassAuthority } from './studentTargetDirectory';
import { assertViewAsAllowed } from './viewAsGuard';
import { chunk } from './utils/chunk';
import {
  VERIFIED_CLASSES_COLLECTION,
  writeVerifiedClasses,
  staffEmailFromToken,
  type VerifiedClassesDoc,
} from './verifiedClassList';
import type { ClassLinkCreds } from './classlinkCredentials';

export const VERIFIED_CLASSES_FILL_PATH =
  'admin_settings/verified_classes_fill';
const MAX_TEST_CLASSES = 50;
export const REFRESH_COOLDOWN_MS = 60_000;
export const FILL_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const FILL_MAX_TEACHERS_PER_RUN = 400;
const FILL_BUDGET_MS = 420_000;
const FILL_CONCURRENCY = 4;
const AUTH_GET_USERS_MAX = 100;

export async function loadAuthorizedTestClassIds(
  db: admin.firestore.Firestore,
  email: string
): Promise<string[]> {
  const domain = normalizeEmailDomain(email);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (!orgId) return [];
  if (!(await isTestClassAuthority(db, email.toLowerCase(), orgId))) return [];
  const snap = await db
    .collection(`organizations/${orgId}/testClasses`)
    .select()
    .limit(MAX_TEST_CLASSES)
    .get();
  return snap.docs.map((d) => d.id);
}

const readCreds = (): ClassLinkCreds => ({
  classlinkClientId: CLASSLINK_CLIENT_ID.value(),
  classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
  tenantUrl: CLASSLINK_TENANT_URL.value(),
});

async function taughtClassIdsOrNull(
  email: string,
  creds: ClassLinkCreds
): Promise<string[] | null> {
  if (!creds.classlinkClientId || !creds.classlinkClientSecret) return null;
  if (!creds.tenantUrl) return null;
  try {
    const taught = await loadConfirmableTeacherClassIds(email, creds);
    return taught ? [...taught] : [];
  } catch {
    return null;
  }
}

export async function refreshVerifiedClasses(
  db: admin.firestore.Firestore,
  uid: string,
  email: string,
  creds: ClassLinkCreds = readCreds(),
  now: number = Date.now()
): Promise<VerifiedClassesDoc> {
  const issuerOrgId = await requireIssuerOrg(db, email).catch(() => null);
  if (!issuerOrgId) {
    console.warn('[verifiedClasses] no district for this account, no ids kept');
    return writeVerifiedClasses(db, uid, { classlink: null, test: null }, now);
  }
  const [classlink, test] = await Promise.all([
    taughtClassIdsOrNull(email, creds),
    loadAuthorizedTestClassIds(db, email).catch(() => null),
  ]);
  return writeVerifiedClasses(db, uid, { issuerOrgId, classlink, test }, now);
}

async function claimRefreshSlot(
  db: admin.firestore.Firestore,
  uid: string,
  now: number
): Promise<VerifiedClassesDoc | null> {
  const ref = db.doc(`${VERIFIED_CLASSES_COLLECTION}/${uid}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const at: unknown = snap.exists ? snap.get('refreshedAt') : null;
    if (typeof at === 'number' && now - at < REFRESH_COOLDOWN_MS) {
      return snap.data() as VerifiedClassesDoc;
    }
    tx.set(ref, { refreshedAt: now }, { merge: true });
    return null;
  });
}

export const refreshMyClassesV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const email = staffEmailFromToken(request.auth.token);
    if (!email) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }
    const db = admin.firestore();
    const recent = await claimRefreshSlot(db, request.auth.uid, Date.now());
    if (recent) {
      const ids: unknown = recent.ids;
      return {
        count: Array.isArray(ids) ? ids.length : 0,
        classlinkAt: recent.classlinkAt ?? null,
      };
    }
    const doc = await refreshVerifiedClasses(db, request.auth.uid, email);
    return { count: doc.ids.length, classlinkAt: doc.classlinkAt ?? null };
  }
);

type RosterOwnerRow = { uid: string; email: string };

async function rosterOwners(
  db: admin.firestore.Firestore
): Promise<RosterOwnerRow[]> {
  const snap = await db.collectionGroup('rosters').select().get();
  const uids = new Set<string>();
  for (const doc of snap.docs) {
    const owner = doc.ref.parent.parent;
    if (owner && owner.parent.id === 'users') uids.add(owner.id);
  }
  const out: RosterOwnerRow[] = [];
  for (const group of chunk([...uids], AUTH_GET_USERS_MAX)) {
    const res = await admin.auth().getUsers(group.map((uid) => ({ uid })));
    for (const user of res.users) {
      const claims = (user.customClaims ?? {}) as Record<string, unknown>;
      const email = staffEmailFromToken({
        ...claims,
        email: user.email,
        email_verified: user.emailVerified && !user.disabled,
      });
      if (email) out.push({ uid: user.uid, email });
    }
  }
  return out;
}

export async function runVerifiedClassesFill(
  db: admin.firestore.Firestore,
  now: number = Date.now(),
  creds: ClassLinkCreds = readCreds()
): Promise<{
  owners: number;
  written: number;
  skipped: number;
  remaining: number;
  attempted: number;
}> {
  const owners = await rosterOwners(db);
  const started = Date.now();
  let written = 0;
  let skipped = 0;
  const due: RosterOwnerRow[] = [];
  for (const group of chunk(owners, AUTH_GET_USERS_MAX)) {
    const snaps = await db.getAll(
      ...group.map((o) => db.doc(`${VERIFIED_CLASSES_COLLECTION}/${o.uid}`))
    );
    snaps.forEach((snap, i) => {
      const at: unknown = snap.exists ? snap.get('classlinkAt') : null;
      if (typeof at === 'number' && now - at < FILL_STALE_MS) skipped += 1;
      else due.push(group[i]);
    });
  }
  const batch = due.slice(0, FILL_MAX_TEACHERS_PER_RUN);
  let attempted = 0;
  for (const group of chunk(batch, FILL_CONCURRENCY)) {
    if (Date.now() - started > FILL_BUDGET_MS) break;
    attempted += group.length;
    const results = await Promise.allSettled(
      group.map((o) => refreshVerifiedClasses(db, o.uid, o.email, creds, now))
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value.classlinkAt === now) written += 1;
      else if (r.status === 'rejected') {
        console.error(
          '[verifiedClassesFill] refresh failed:',
          r.reason instanceof Error ? r.reason.message : 'unexpected'
        );
      }
    }
  }
  return {
    owners: owners.length,
    written,
    skipped,
    remaining: due.length - written,
    attempted,
  };
}

export const verifiedClassesFill = onSchedule(
  {
    schedule: '15 3 * * *',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async () => {
    const db = admin.firestore();
    const settings = await db.doc(VERIFIED_CLASSES_FILL_PATH).get();
    if (!(settings.exists && settings.get('enabled') === true)) return;
    const result = await runVerifiedClassesFill(db);
    console.log('[verifiedClassesFill] done', result);
  }
);
