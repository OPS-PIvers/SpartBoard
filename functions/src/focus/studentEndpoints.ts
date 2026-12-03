// focusStatusV1 and focusReportV1: the student's extension, signed in with its Chrome Google token (CHROME_EXTENSION.md F3, H7).
import '../functionsInit';
import { createHash } from 'node:crypto';
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import {
  DISTRICT_DOMAIN,
  EXTENSION_OAUTH_CLIENTS,
  ExtensionCallError,
  bearerToken,
  fetchTokenInfo,
  verifiedTokenEmail,
} from '../extensionAuth';
import {
  StudentLookupError,
  resolveStudentByEmail,
} from '../studentEmailIdentity';
import {
  FOCUS_PUSH_COLLECTION,
  FOCUS_SESSIONS_COLLECTION,
  FOCUS_SETTINGS_DOC,
  FOCUS_STUDENTS_SUBCOLLECTION,
  FOCUS_TTL_FIELD,
  type FocusSessionDoc,
  type FocusStudentDoc,
} from './shared.gen';
import { PUSH_RETENTION_MS, pushSaveAction } from './push';
import {
  FocusCallError,
  focusReport,
  focusStatus,
  isSessionRunning,
  isStudentDeviceRequest,
  STUDENT_DEVICES_OFF,
  type FocusStudentStore,
} from './studentStatus';

type Firestore = admin.firestore.Firestore;

const SIGN_IN = 'Sign in to Chrome with your school account.';
const MAX_OPEN_SESSIONS = 10;
const CACHE_MAX = 5_000;
const TOKEN_CACHE_MS = 10 * 60_000;
const UID_CACHE_MS = 60 * 60_000;
const NO_UID_CACHE_MS = 10 * 60_000;
const SETTINGS_CACHE_MS = 30_000;

/** Insertion-ordered map that drops its oldest entry when full. */
class BoundedCache<V> {
  private readonly map = new Map<string, V>();
  get(key: string): V | undefined {
    return this.map.get(key);
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    if (this.map.size >= CACHE_MAX) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

// Instance memory only: each student device checks every 5 minutes, so Google and ClassLink see a fraction of the calls.
const tokenCache = new BoundedCache<{ email: string; until: number }>();
const uidCache = new BoundedCache<{ uid: string | null; until: number }>();
const pushCache = new BoundedCache<{ print: string; until: number }>();
const PUSH_CACHE_MS = 10 * 60_000;
let settingsCache: {
  showLiveSite: boolean;
  studentDevices: boolean;
  until: number;
} | null = null;

/** `admin_settings/focus_sessions`, cached briefly; only an explicit true turns either switch on. */
async function focusSwitches(
  db: Firestore
): Promise<{ showLiveSite: boolean; studentDevices: boolean }> {
  const now = Date.now();
  if (settingsCache && settingsCache.until > now) return settingsCache;
  const snap = await db
    .collection('admin_settings')
    .doc(FOCUS_SETTINGS_DOC)
    .get();
  settingsCache = {
    showLiveSite: snap.get('showLiveSite') === true,
    studentDevices: snap.get('studentDevices') === true,
    until: now + SETTINGS_CACHE_MS,
  };
  return settingsCache;
}

async function tokenEmail(
  token: string,
  clientId: string,
  now: number
): Promise<string> {
  const key = sha256(token);
  const hit = tokenCache.get(key);
  if (hit && hit.until > now) return hit.email;
  let expiresIn = 0;
  const email = await verifiedTokenEmail(
    token,
    {
      clientId,
      tokenInfo: async (t) => {
        const info = await fetchTokenInfo(t);
        expiresIn = Number(info?.expires_in) || 0;
        return info;
      },
    },
    // Staff and students share the district domain; the roster lookup tells them apart.
    DISTRICT_DOMAIN,
    SIGN_IN
  );
  tokenCache.set(key, {
    email,
    until: now + Math.min(expiresIn * 1000, TOKEN_CACHE_MS),
  });
  return email;
}

/** The student's pseudonym uid, or null when they aren't a ClassLink student or in a mock class. */
async function studentUid(
  db: Firestore,
  email: string,
  now: number
): Promise<string | null> {
  const key = sha256(email);
  const hit = uidCache.get(key);
  if (hit && hit.until > now) return hit.uid;
  const secrets = {
    hmacSecret: STUDENT_PSEUDONYM_HMAC_SECRET.value(),
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  };
  if (Object.values(secrets).some((v) => !v)) {
    console.error('[focusStudent] Missing required server configuration.');
    throw new FocusCallError(503, 'Focus sessions are not set up yet.');
  }
  let uid: string | null;
  try {
    uid = (
      await resolveStudentByEmail(
        db,
        // Access-token tokeninfo has no `hd`; students sit in the district Workspace, which studentLoginV1 sees as `hd`.
        { email, hd: DISTRICT_DOMAIN },
        secrets,
        'focusStudent'
      )
    ).uid;
  } catch (err) {
    if (!(err instanceof StudentLookupError)) throw err;
    if (err.reason === 'roster-unavailable')
      throw new FocusCallError(503, 'Roster service unavailable.');
    uid = null;
  }
  uidCache.set(key, {
    uid,
    until: now + (uid ? UID_CACHE_MS : NO_UID_CACHE_MS),
  });
  return uid;
}

// Fixed field order: Firestore returns map keys sorted, the client sends them in its own order.
const pushFingerprint = (
  p: { endpoint: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
) =>
  p
    ? sha256(
        JSON.stringify([
          String(p.endpoint),
          String(p.keys?.p256dh),
          String(p.keys?.auth),
        ])
      )
    : '';

function firestoreStore(db: Firestore): FocusStudentStore {
  const sessions = db.collection(FOCUS_SESSIONS_COLLECTION);
  const studentRef = (sessionId: string, uid: string) =>
    sessions.doc(sessionId).collection(FOCUS_STUDENTS_SUBCOLLECTION).doc(uid);
  return {
    async openSessionsFor(uid, now) {
      const snap = await sessions
        .where('studentUids', 'array-contains', uid)
        .where('endedAt', '==', null)
        .where('endsAt', '>', now)
        .limit(MAX_OPEN_SESSIONS)
        .get();
      if (snap.empty) return [];
      const students = await db.getAll(
        ...snap.docs.map((d) => studentRef(d.id, uid))
      );
      return snap.docs.map((d, i) => ({
        id: d.id,
        session: d.data() as FocusSessionDoc,
        student: students[i].exists
          ? (students[i].data() as FocusStudentDoc)
          : null,
      }));
    },
    promote(sessionId, uid, now) {
      return db.runTransaction(async (tx) => {
        const [session, student] = await Promise.all([
          tx.get(sessions.doc(sessionId)),
          tx.get(studentRef(sessionId, uid)),
        ]);
        if (
          !session.exists ||
          !isSessionRunning(session.data() as FocusSessionDoc, now) ||
          !student.exists
        )
          return false;
        const status: unknown = student.get('status');
        // Another check may have handed the student over a moment ago.
        if (status === 'waiting' || status === 'on-task' || status === 'away')
          return true;
        if (status !== 'other-session') return false;
        tx.update(student.ref, { status: 'waiting', otherSessionEndsAt: null });
        return true;
      });
    },
    async savePush(uid, push, now) {
      const print = pushFingerprint(push);
      const hit = pushCache.get(uid);
      if (hit && hit.print === print && hit.until > now) return;
      const ref = db.collection(FOCUS_PUSH_COLLECTION).doc(uid);
      const snap = await ref.get();
      const stored = snap.exists
        ? pushFingerprint({
            endpoint: snap.get('endpoint') as unknown,
            keys: snap.get('keys') as { p256dh?: unknown; auth?: unknown },
          })
        : '';
      const expiry: unknown = snap.get(FOCUS_TTL_FIELD);
      const expireAtMs =
        expiry instanceof admin.firestore.Timestamp ? expiry.toMillis() : null;
      const action = pushSaveAction(stored !== print, !!push, expireAtMs, now);
      if (action === 'write' && push)
        await ref.set({
          ...push,
          updatedAt: now,
          [FOCUS_TTL_FIELD]: admin.firestore.Timestamp.fromMillis(
            now + PUSH_RETENTION_MS
          ),
        });
      else if (action === 'delete') await ref.delete();
      pushCache.set(uid, { print, until: now + PUSH_CACHE_MS });
    },
    async showLiveSite() {
      return (await focusSwitches(db)).showLiveSite;
    },
    report(sessionId, uid, apply) {
      return db.runTransaction(async (tx) => {
        const [session, student] = await Promise.all([
          tx.get(sessions.doc(sessionId)),
          tx.get(studentRef(sessionId, uid)),
        ]);
        const sessionDoc = session.exists
          ? (session.data() as FocusSessionDoc)
          : null;
        const { write, active } = apply(
          sessionDoc,
          student.exists ? (student.data() as FocusStudentDoc) : null
        );
        if (write && student.exists) tx.update(student.ref, { ...write });
        else if (write)
          // The start normally writes this doc; a missing one keeps the session's TTL so it still expires.
          tx.set(student.ref, {
            ...write,
            otherSessionEndsAt: null,
            ...(sessionDoc?.[FOCUS_TTL_FIELD] !== undefined
              ? { [FOCUS_TTL_FIELD]: sessionDoc[FOCUS_TTL_FIELD] }
              : {}),
          });
        return active;
      });
    },
  };
}

type Handler = (
  body: unknown,
  uid: string,
  store: FocusStudentStore,
  now: number
) => Promise<unknown>;

const studentEndpoint = (handler: Handler) =>
  onRequest(
    {
      memory: '256MiB',
      timeoutSeconds: 30,
      invoker: 'public',
      maxInstances: 30,
      secrets: [
        CLASSLINK_CLIENT_ID,
        CLASSLINK_CLIENT_SECRET,
        CLASSLINK_TENANT_URL,
        STUDENT_PSEUDONYM_HMAC_SECRET,
      ],
    },
    async (req, res) => {
      try {
        if (req.method !== 'POST') throw new FocusCallError(405, 'Use POST.');
        const clientId =
          EXTENSION_OAUTH_CLIENTS[process.env.GCLOUD_PROJECT ?? ''] ?? '';
        if (!clientId)
          throw new FocusCallError(503, 'Focus sessions are not set up yet.');
        const now = Date.now();
        const db = admin.firestore();
        const email = await tokenEmail(
          bearerToken(req.get('authorization')),
          clientId,
          now
        );
        // A student-mode device follows Focus only once an admin turns it on, checked before the roster lookup.
        if (
          isStudentDeviceRequest(req.body) &&
          !(await focusSwitches(db)).studentDevices
        )
          throw new FocusCallError(403, STUDENT_DEVICES_OFF);
        const uid = await studentUid(db, email, now);
        // Staff never enforce (F3): only a ClassLink student or a mock-class member gets past here.
        if (!uid) throw new FocusCallError(403, "You aren't a student.");
        res.json(await handler(req.body, uid, firestoreStore(db), now));
      } catch (error) {
        if (
          error instanceof FocusCallError ||
          error instanceof ExtensionCallError
        ) {
          res.status(error.status).json({ error: error.message });
          return;
        }
        // Class of failure only: never the token, the email or the request.
        console.error(
          '[focusStudent] failed:',
          error instanceof Error ? error.name : 'unknown'
        );
        res.status(500).json({ error: 'Something went wrong.' });
      }
    }
  );

/** The student's one running session, or none; also keeps their Web Push subscription. */
export const focusStatusV1 = studentEndpoint((body, uid, store, now) =>
  focusStatus(body, uid, store, now)
);

/** On task, away and blocked tries for the student's session, at most once a minute plus each change. */
export const focusReportV1 = studentEndpoint((body, uid, store, now) =>
  focusReport(body, uid, store, now)
);
