// Professional Learning reminder emails (docs/plans/PROFESSIONAL_LEARNING.md L29), sent through the mail collection.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { appOriginForProject } from './googleTasksCore';
import { isGlobalFeatureGranted } from './featureGrant';
import { isWellFormedEmail } from './mailRecipients';
import { safeErr } from './safeLog';
import { plCanEdit, plEditorRole } from './plRoles';
import { learnerProgress, reportCaller, staffMembers } from './plReports';
import { readAssignment, type PlProgress } from './plProgressLogic';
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
} from './plReminderLogic';

type Db = admin.firestore.Firestore;

const origin = () =>
  appOriginForProject(
    process.env.GCLOUD_PROJECT ||
      (
        JSON.parse(process.env.FIREBASE_CONFIG ?? '{}') as {
          projectId?: string;
        }
      ).projectId
  );

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function assignmentRow(
  id: string,
  data: admin.firestore.DocumentData | undefined
): PlAssignmentRow | null {
  const a = readAssignment(data);
  if (!a) return null;
  return {
    id,
    a,
    dueAt: num(data?.dueAt),
    createdAt: num(data?.createdAt) ?? 0,
  };
}

/** Everything needed to say who has open required work: assignments, published titles, staff and progress. */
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

/** Whether a person may get Professional Learning mail: the page and its reminder emails are both on for them. */
function flagChecker(db: Db) {
  const cache = new Map<string, Promise<boolean>>();
  return (email: string) => {
    let hit = cache.get(email);
    if (!hit) {
      hit = Promise.all([
        granted(db, 'professional-learning', email),
        granted(db, 'pl-reminder-emails', email),
      ]).then(([page, mail]) => page && mail);
      cache.set(email, hit);
    }
    return hit;
  };
}

/** Queues one email; the id makes it send once, so a retry or a second run is a no-op. */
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

/** One email to each person a new required assignment reaches (L29). */
export async function sendAssignedEmails(
  db: Db,
  assignmentId: string,
  data: admin.firestore.DocumentData | undefined,
  now = Date.now()
): Promise<number> {
  const row = assignmentRow(assignmentId, data);
  if (!row) return 0;
  const work = await loadWork(db, row.a.moduleId);
  const open = openWork({
    ...work,
    assignments: work.assignments.filter((r) => r.id === assignmentId),
    now,
  });
  const mayGet = flagChecker(db);
  let sent = 0;
  for (const [email, items] of open) {
    if (!(await mayGet(email))) continue;
    const item = items[0];
    const ok = await queue(
      db,
      `pl-assigned_${assignmentId}_${mailKey(email)}`,
      email,
      assignedMail(item.title, row.dueAt, origin())
    );
    if (ok) sent++;
  }
  return sent;
}

/** One due-soon email per person and assignment, and on Mondays a digest of everything open (L29). */
export async function sendScheduledReminders(
  db: Db,
  now: number,
  digest: boolean
): Promise<{ dueSoon: number; digests: number }> {
  const work = await loadWork(db);
  const created = new Map(work.assignments.map((r) => [r.id, r.createdAt]));
  const open = openWork({ ...work, now });
  const mayGet = flagChecker(db);
  const counts = { dueSoon: 0, digests: 0 };
  for (const [email, items] of open) {
    if (!(await mayGet(email))) continue;
    for (const item of items) {
      if (item.dueAt === null) continue;
      if (!dueSoon(item, created.get(item.assignmentId) ?? 0, now)) continue;
      const ok = await queue(
        db,
        `pl-due_${item.assignmentId}_${mailKey(email)}_${dayKey(item.dueAt)}`,
        email,
        dueSoonMail(item.title, item.dueAt, origin())
      );
      if (ok) counts.dueSoon++;
    }
    if (digest) {
      const ok = await queue(
        db,
        `pl-digest_${mailKey(email)}_${dayKey(now)}`,
        email,
        digestMail(items, now, origin())
      );
      if (ok) counts.digests++;
    }
  }
  return counts;
}

export const plAssignedEmails = onDocumentCreated(
  { document: 'pl_assignments/{assignmentId}', memory: '512MiB' },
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
    // Daily at 07:00 in Minnesota; Mondays also send the weekly digest.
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
    const counts = await sendScheduledReminders(admin.firestore(), now, monday);
    logger.info('plLearningReminders: run', counts);
  }
);

/** A Manager or the module's Author reminds everyone assigned who hasn't finished, once a day (L29). */
export const plRemindNotFinishedV1 = onCall(
  { memory: '512MiB', cors: ALLOWED_ORIGINS, invoker: 'public' },
  async (request) => {
    // A view-as tab never counts as an editor, as in the rules' plSees.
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
    const open = openWork({ ...(await loadWork(db, moduleId)), now });
    const mayGet = flagChecker(db);
    const token: Record<string, unknown> = { ...request.auth?.token };
    const sender = typeof token.name === 'string' ? token.name : '';
    let sent = 0;
    let reached = 0;
    for (const [to, items] of open) {
      if (!(await mayGet(to))) continue;
      reached++;
      const item = items[0];
      const ok = await queue(
        db,
        `pl-remind_${moduleId}_${mailKey(to)}_${dayKey(now)}`,
        to,
        remindMail(item.title, item.dueAt, sender, origin())
      );
      if (ok) sent++;
    }
    return { sent, open: reached };
  }
);
