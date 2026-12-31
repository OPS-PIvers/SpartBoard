import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { staffNameForUid } from './staffName';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isGlobalFeatureGranted } from './featureGrant';
import { missingDocAccess } from './featureMissingDoc';
import { isWellFormedEmail } from './mailRecipients';
import { safeErr } from './safeLog';
import { plCanEdit, plEditorRole } from './plRoles';
import { learnerProgress, reportCaller, staffMembers } from './plReports';
import {
  isHeld,
  readAssignment,
  readProgress,
  type PlProgress,
} from './plProgressLogic';
import { settleHeldModule } from './plProgress';
import { learnerFromAuth } from './plStaffFold';
import {
  assignedMail,
  dayKey,
  digestMail,
  dueSoon,
  dueSoonMail,
  openWork,
  remindMail,
  type PlAssignmentRow,
  type PlMail,
  type PlOpenItem,
} from './plReminderLogic';
import { assignedPeople } from './plReportLogic';
import { finiteOrNull } from './utils/guards';
import { projectOrigin } from './projectOrigin';

type Db = admin.firestore.Firestore;

function assignmentRow(
  id: string,
  data: admin.firestore.DocumentData | undefined
): PlAssignmentRow | null {
  const a = readAssignment(data);
  if (!a) return null;
  return {
    id,
    a,
    dueAt: finiteOrNull(data?.dueAt),
    createdAt: finiteOrNull(data?.createdAt) ?? 0,
  };
}

async function loadWork(db: Db, moduleId?: string) {
  const base = db.collection('pl_assignments');
  const snap = await (
    moduleId ? base.where('moduleId', '==', moduleId) : base
  ).get();
  const assignments = snap.docs.flatMap((d) => {
    const row = assignmentRow(d.id, d.data());
    return row ? [row] : [];
  });
  const ids = [...new Set(assignments.map((r) => r.a.moduleId))];
  const [items, staff, progress] = await Promise.all([
    ids.length
      ? db.getAll(...ids.map((id) => db.doc(`pl_modules/${id}`)))
      : Promise.resolve([]),
    staffMembers(db),
    Promise.all(ids.map((id) => learnerProgress(db, id))),
  ]);
  const titles = new Map<string, string>();
  for (const item of items) {
    const data = item.data();
    if (data?.status !== 'published') continue;
    titles.set(item.id, typeof data.title === 'string' ? data.title : '');
  }
  const byItem = new Map<string, Map<string, PlProgress>>(
    ids.map((id, i) => [id, progress[i]])
  );
  return { assignments, titles, staff, progress: byItem };
}

const granted = (db: Db, feature: string, email: string, uid = '') =>
  isGlobalFeatureGranted(db, feature, email, uid).catch((err: unknown) => {
    logger.warn('plReminders: flag check failed', { err: safeErr(err) });
    return false;
  });

const REMINDER_FEATURES = ['professional-learning', 'pl-reminder-emails'];

export interface ReminderAudience {
  anyoneMayGet: () => Promise<boolean>;
  mayGet: (email: string, uid: string) => Promise<boolean>;
  uidsFor: (emails: readonly string[]) => Promise<Map<string, string>>;
}

async function featureCanPass(db: Db, featureId: string): Promise<boolean> {
  const snap = await db.doc(`global_permissions/${featureId}`).get();
  if (!snap.exists) return missingDocAccess(featureId).audience !== 'nobody';
  return snap.get('enabled') === true;
}

const AUTH_BATCH = 100;

async function authUidsByEmail(
  emails: readonly string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const valid = emails.filter(isWellFormedEmail);
  for (let i = 0; i < valid.length; i += AUTH_BATCH) {
    try {
      const { users } = await admin
        .auth()
        .getUsers(valid.slice(i, i + AUTH_BATCH).map((email) => ({ email })));
      for (const u of users) {
        if (u.email) out.set(u.email.trim().toLowerCase(), u.uid);
      }
    } catch (err) {
      logger.warn('plReminders: uid lookup failed', { err: safeErr(err) });
    }
  }
  return out;
}

export function liveAudience(db: Db): ReminderAudience {
  const cache = new Map<string, Promise<boolean>>();
  return {
    anyoneMayGet: async () =>
      (
        await Promise.all(
          REMINDER_FEATURES.map((f) =>
            featureCanPass(db, f).catch((err: unknown) => {
              logger.warn('plReminders: flag read failed', {
                err: safeErr(err),
              });
              return false;
            })
          )
        )
      ).every(Boolean),
    mayGet: (email, uid) => {
      let hit = cache.get(email);
      if (!hit) {
        hit = Promise.all(
          REMINDER_FEATURES.map((f) => granted(db, f, email, uid))
        ).then((all) => all.every(Boolean));
        cache.set(email, hit);
      }
      return hit;
    },
    uidsFor: authUidsByEmail,
  };
}

const CHECK_BATCH = 20;

async function recipients(
  open: ReadonlyMap<string, PlOpenItem[]>,
  staffEmails: ReadonlySet<string>,
  audience: ReminderAudience
): Promise<[string, PlOpenItem[]][]> {
  const candidates = [...open].filter(([email]) => staffEmails.has(email));
  if (!candidates.length) return [];
  const uids = await audience.uidsFor(candidates.map(([email]) => email));
  const out: [string, PlOpenItem[]][] = [];
  for (let i = 0; i < candidates.length; i += CHECK_BATCH) {
    const chunk = candidates.slice(i, i + CHECK_BATCH);
    const allowed = await Promise.all(
      chunk.map(([email]) => audience.mayGet(email, uids.get(email) ?? ''))
    );
    chunk.forEach((entry, j) => {
      if (allowed[j]) out.push(entry);
    });
  }
  return out;
}

async function queue(
  db: Db,
  id: string,
  to: string,
  message: PlMail
): Promise<boolean> {
  if (!isWellFormedEmail(to)) return false;
  try {
    await db
      .collection('mail')
      .doc(id)
      .create({ to: [to], message });
    return true;
  } catch (err) {
    const code = (err as { code?: unknown }).code;
    if (code !== 6 && code !== 'already-exists') {
      logger.error('plReminders: failed to queue mail', {
        id,
        err: safeErr(err),
      });
    }
    return false;
  }
}

const mailKey = (email: string) => email.replace(/[/]/g, '_');

export async function sendAssignedEmails(
  db: Db,
  assignmentId: string,
  data: admin.firestore.DocumentData | undefined,
  now = Date.now(),
  audience: ReminderAudience = liveAudience(db)
): Promise<number> {
  const row = assignmentRow(assignmentId, data);
  if (!row) return 0;
  if (!(await audience.anyoneMayGet())) return 0;
  const work = await loadWork(db, row.a.moduleId);
  const reached = new Set(assignedPeople([row.a], work.staff));
  const open = new Map(
    [...openWork({ ...work, now })].filter(([email]) => reached.has(email))
  );
  let sent = 0;
  for (const [email, items] of await recipients(
    open,
    work.staff.staffEmails,
    audience
  )) {
    const item = items[0];
    const ok = await queue(
      db,
      `pl-assigned_${assignmentId}_${mailKey(email)}`,
      email,
      assignedMail(item.title, row.dueAt, projectOrigin())
    );
    if (ok) sent++;
  }
  return sent;
}

async function heldModules(db: Db): Promise<Map<string, string[]>> {
  const snap = await db
    .collectionGroup('items')
    .where('completesAt', '>', 0)
    .get();
  const held = new Map<string, string[]>();
  for (const d of snap.docs) {
    const owner = d.ref.parent.parent;
    if (!owner || owner.parent.id !== 'pl_progress') continue;
    if (!isHeld(readProgress(d.data()))) continue;
    held.set(owner.id, [...(held.get(owner.id) ?? []), d.id]);
  }
  return held;
}

async function settleLearner(
  db: Db,
  email: string,
  uid: string,
  moduleIds: readonly string[]
): Promise<{ completed: number; reopened: number }> {
  const counts = { completed: 0, reopened: 0 };
  if (!(await granted(db, 'professional-learning', email, uid))) return counts;
  const learner = await learnerFromAuth(db, uid);
  if (learner?.email !== email) return counts;
  for (const moduleId of moduleIds) {
    try {
      const settled = await settleHeldModule(db, { ...learner, uid }, moduleId);
      if (settled?.state === 'completed') counts.completed++;
      else if (settled && !isHeld(settled)) counts.reopened++;
    } catch (err) {
      logger.error('plReminders: held module failed', {
        moduleId,
        err: safeErr(err),
      });
    }
  }
  return counts;
}

const SETTLE_BUDGET_MS = 5 * 60_000;

export async function settleHeldModules(
  db: Db
): Promise<{ completed: number; reopened: number }> {
  const counts = { completed: 0, reopened: 0 };
  const stopAt = Date.now() + SETTLE_BUDGET_MS;
  try {
    if (!(await featureCanPass(db, 'professional-learning'))) return counts;
    const held = await heldModules(db);
    if (!held.size) return counts;
    const { staffEmails } = await staffMembers(db);
    const uids = await authUidsByEmail(
      [...held.keys()].filter((email) => staffEmails.has(email))
    );
    const people = [...uids];
    for (let i = 0; i < people.length; i += CHECK_BATCH) {
      if (Date.now() >= stopAt) {
        logger.warn('plReminders: held modules ran out of time', {
          peopleLeft: people.length - i,
        });
        break;
      }
      const settled = await Promise.all(
        people
          .slice(i, i + CHECK_BATCH)
          .map(([email, uid]) =>
            settleLearner(db, email, uid, held.get(email) ?? [])
          )
      );
      for (const s of settled) {
        counts.completed += s.completed;
        counts.reopened += s.reopened;
      }
    }
  } catch (err) {
    logger.error('plReminders: held modules failed', { err: safeErr(err) });
  }
  return counts;
}

export async function runLearningSweep(
  db: Db,
  now: number,
  digest: boolean,
  audience: ReminderAudience = liveAudience(db)
) {
  const held = await settleHeldModules(db);
  return {
    ...held,
    ...(await sendScheduledReminders(db, now, digest, audience)),
  };
}

export async function sendScheduledReminders(
  db: Db,
  now: number,
  digest: boolean,
  audience: ReminderAudience = liveAudience(db)
): Promise<{ dueSoon: number; digests: number }> {
  const counts = { dueSoon: 0, digests: 0 };
  if (!(await audience.anyoneMayGet())) return counts;
  const work = await loadWork(db);
  const open = openWork({ ...work, now });
  for (const [email, items] of await recipients(
    open,
    work.staff.staffEmails,
    audience
  )) {
    for (const item of items) {
      if (item.dueAt === null) continue;
      if (!dueSoon(item, item.openedAt, now)) continue;
      const ok = await queue(
        db,
        `pl-due_${item.assignmentId}_${mailKey(email)}_${dayKey(item.dueAt)}`,
        email,
        dueSoonMail(item.title, item.dueAt, projectOrigin())
      );
      if (ok) counts.dueSoon++;
    }
    if (digest) {
      const ok = await queue(
        db,
        `pl-digest_${mailKey(email)}_${dayKey(now)}`,
        email,
        digestMail(items, now, projectOrigin())
      );
      if (ok) counts.digests++;
    }
  }
  return counts;
}

export const plAssignedEmails = onDocumentCreated(
  {
    document: 'pl_assignments/{assignmentId}',
    memory: '512MiB',
    timeoutSeconds: 300,
  },
  async (event) => {
    const sent = await sendAssignedEmails(
      admin.firestore(),
      event.params.assignmentId,
      event.data?.data()
    );
    if (sent) logger.info('plAssignedEmails: queued', { sent });
  }
);

export const plLearningReminders = onSchedule(
  {
    schedule: 'every day 07:00',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  async () => {
    const now = Date.now();
    const monday =
      new Date(now).toLocaleDateString('en-US', {
        timeZone: 'America/Chicago',
        weekday: 'short',
      }) === 'Mon';
    const counts = await runLearningSweep(admin.firestore(), now, monday);
    logger.info('plLearningReminders: run', counts);
  }
);

export const plRemindNotFinishedV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    if (await assertViewAsAllowed(request, { read: true })) {
      throw new HttpsError('permission-denied', 'Open your own account.');
    }
    const { db, email } = await reportCaller(request);
    if (
      !(await granted(db, 'pl-reminder-emails', email, request.auth?.uid ?? ''))
    ) {
      throw new HttpsError('permission-denied', 'Reminder emails are off.');
    }
    const body: unknown = request.data;
    const data: Record<string, unknown> =
      body && typeof body === 'object' ? { ...body } : {};
    const moduleId = typeof data.moduleId === 'string' ? data.moduleId : '';
    if (!moduleId || moduleId.length > 200 || moduleId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Module required.');
    }
    const moduleData = (await db.doc(`pl_modules/${moduleId}`).get()).data();
    const owner: unknown = moduleData?.ownerEmail;
    if (
      !moduleData ||
      !plCanEdit(
        await plEditorRole(db, email),
        email,
        typeof owner === 'string' ? owner : ''
      )
    ) {
      throw new HttpsError('not-found', 'Module not found.');
    }
    const now = Date.now();
    const work = await loadWork(db, moduleId);
    const open = openWork({ ...work, now });
    const sender = request.auth
      ? await staffNameForUid(db, admin.auth(), request.auth.uid)
      : '';
    let sent = 0;
    let reached = 0;
    for (const [to, items] of await recipients(
      open,
      work.staff.staffEmails,
      liveAudience(db)
    )) {
      reached++;
      const item = items[0];
      const ok = await queue(
        db,
        `pl-remind_${moduleId}_${mailKey(to)}_${dayKey(now)}`,
        to,
        remindMail(item.title, item.dueAt, sender, projectOrigin())
      );
      if (ok) sent++;
    }
    return { sent, open: reached };
  }
);
