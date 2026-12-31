import { isLiveAdmin, isLiveCaller } from '../authz';
import { HttpsError } from 'firebase-functions/v2/https';
import type * as admin from '../firebaseAdmin';
import {
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from '../classlinkShared';
import {
  FOCUS_CLASS_LOCKS_COLLECTION,
  canUseFocusWidget,
  handleFocusEnd,
  handleFocusOpen,
  handleFocusExtend,
  handleFocusRelease,
  handleFocusStart,
  verifyTeacher,
  type FocusCaller,
  type FocusDeps,
} from './sessions';
import {
  DEFAULT_FOCUS_LEVEL,
  FOCUS_SESSIONS_COLLECTION,
  type FocusPanelClass,
  type FocusPanelListReply,
  type FocusPanelSession,
  type FocusSessionDoc,
} from '../shared/focus/contract';

type Firestore = admin.firestore.Firestore;

const MAX_CLASS_ID = 128;
const MAX_CLASSES = 100;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function panelClasses(
  db: Firestore,
  uid: string,
  includeMock: boolean
): Promise<FocusPanelClass[]> {
  const snap = await db.collection(`users/${uid}/rosters`).get();
  const byId = new Map<string, FocusPanelClass>();
  for (const doc of snap.docs) {
    const data = doc.data();
    const classId =
      str(data.classlinkClassId) || (includeMock ? str(data.testClassId) : '');
    if (!classId || classId.length > MAX_CLASS_ID || classId.includes('/'))
      continue;
    if (byId.has(classId)) continue;
    byId.set(classId, {
      classId,
      name: str(data.name).trim().slice(0, 100) || 'Class',
    });
  }
  return [...byId.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MAX_CLASSES);
}

export async function panelSessions(
  db: Firestore,
  uid: string,
  now: number
): Promise<FocusPanelSession[]> {
  const snap = await db
    .collection(FOCUS_SESSIONS_COLLECTION)
    .where('teacherUids', 'array-contains', uid)
    .where('endedAt', '==', null)
    .get();
  return snap.docs
    .map((doc) => ({ id: doc.id, s: doc.data() as FocusSessionDoc }))
    .filter(({ s }) => s.endedAt === null && s.endsAt > now)
    .sort((a, b) => a.s.startedAt - b.s.startedAt)
    .map(({ id, s }) => ({
      sessionId: id,
      classId: s.classId,
      className: s.className,
      level: s.level,
      sites: s.sites,
      endsAt: s.endsAt,
      studentCount: s.studentUids.length,
    }));
}

async function joinCoTaughtSessions(
  db: Firestore,
  caller: FocusCaller,
  email: string,
  classes: readonly FocusPanelClass[],
  deps: FocusDeps
): Promise<number> {
  const domain = normalizeEmailDomain(email);
  const orgId = domain ? await resolveOrgIdForDomain(db, domain) : null;
  if (!orgId || classes.length === 0) return 0;
  const locks = await Promise.all(
    classes.map((c) =>
      db
        .collection(FOCUS_CLASS_LOCKS_COLLECTION)
        .doc(`${orgId}__${c.classId}`)
        .get()
    )
  );
  const ids = await Promise.all(
    classes.map(async (c, i) => {
      const sessionId: unknown = locks[i].get('sessionId');
      if (typeof sessionId !== 'string' || !sessionId) return null;
      const session = await db
        .collection(FOCUS_SESSIONS_COLLECTION)
        .doc(sessionId)
        .get();
      const data = session.data() as FocusSessionDoc | undefined;
      if (!data || data.teacherUids.includes(caller.uid)) return null;
      return handleFocusOpen(db, caller, { classId: c.classId }, deps)
        .then((r) => r.sessionId)
        .catch(() => null);
    })
  );
  return ids.filter(Boolean).length;
}

async function assertLiveCaller(
  db: Firestore,
  caller: FocusCaller,
  email: string
): Promise<void> {
  const claims =
    typeof caller.claims === 'object' && caller.claims !== null
      ? caller.claims
      : {};
  if (!(await isLiveCaller(db, { ...claims, email })))
    throw new HttpsError(
      'permission-denied',
      'This account has been deactivated.'
    );
}

export async function handleFocusPanel(
  db: Firestore,
  caller: FocusCaller,
  body: unknown,
  deps: FocusDeps
): Promise<unknown> {
  const { email } = verifyTeacher(caller);
  const input = (body ?? {}) as Record<string, unknown>;
  if (
    input.action === 'list' ||
    input.action === 'start' ||
    input.action === 'extend'
  )
    await assertLiveCaller(db, caller, email);
  switch (input.action) {
    case 'list': {
      const canStart = await canUseFocusWidget(db, email, caller.claims);
      const includeMock =
        deps.mockClassesOpen() || (await isLiveAdmin(db, email, caller.claims));
      const classes = await panelClasses(db, caller.uid, includeMock);
      await joinCoTaughtSessions(db, caller, email, classes, deps);
      const sessions = await panelSessions(db, caller.uid, deps.now());
      if (!canStart && sessions.length === 0)
        throw new HttpsError(
          'permission-denied',
          'Focus is not turned on for your account.'
        );
      return {
        canStart,
        classes: canStart ? classes : [],
        sessions,
      } satisfies FocusPanelListReply;
    }
    case 'start':
      return handleFocusStart(
        db,
        caller,
        {
          classId: input.classId,
          className: input.className,
          minutes: input.minutes,
          sites: input.sites,
          level: DEFAULT_FOCUS_LEVEL,
        },
        deps
      );
    case 'extend':
      return handleFocusExtend(
        db,
        caller,
        { sessionId: input.sessionId },
        deps
      );
    case 'release':
      return handleFocusRelease(
        db,
        caller,
        { sessionId: input.sessionId },
        deps
      );
    case 'end':
      return handleFocusEnd(db, caller, { sessionId: input.sessionId }, deps);
    default:
      throw new HttpsError('invalid-argument', 'Unknown action.');
  }
}
