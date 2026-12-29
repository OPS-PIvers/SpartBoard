/**
 * One-off (AB-38): adds `rosterIds` to quizzes assigned before 2026-04-23,
 * which name their classes only by `periodNames` (or `periodName`). It fills
 * `users/{uid}/quiz_assignments/{id}` and `quiz_sessions/{id}` together, and
 * where only one of the two has the list, copies it to the other.
 *
 * A quiz gets the list only when every class name matches exactly one of the
 * teacher's rosters, and that roster is the class the quiz went to: its class id
 * is on the session, or it existed when the quiz was assigned. Everything else is
 * counted and left alone, and the app keeps matching those by name.
 * Quizzes that are still open are skipped, because a session with rosterIds
 * checks student PINs differently; run it again once they close.
 * No other field changes, `updatedAt` included.
 *
 * Usage:
 *   node scripts/backfill-quiz-roster-ids.mjs --project dev            # dry run
 *   node scripts/backfill-quiz-roster-ids.mjs --project dev --apply    # write
 *   scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs          # dev, cloud session
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-quiz-roster-ids.mjs
 *
 * Safe to run again; a quiz that has the list is skipped.
 *
 * Credentials: dev uses `gcloud auth application-default login`; prod uses
 * FIREBASE_SERVICE_ACCOUNT (JSON) or scripts/service-account-key.json.
 */

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };
const PAGE = 200;
const COMMITS_AT_ONCE = 20;
const NOT_FOUND = 5;
const FAILED_PRECONDITION = 9;
const ASSIGNMENT_PATH = /^users\/([^/]+)\/quiz_assignments\/([^/]+)$/;
const ASSIGNMENT_FIELDS = [
  'rosterIds',
  'periodNames',
  'periodName',
  'status',
  'targetMode',
  'createdAt',
];
const SESSION_FIELDS = [
  'rosterIds',
  'classIds',
  'classId',
  'status',
  'teacherUid',
  'orgId',
  'plcId',
  'individualTargeting',
];
const ROSTER_FIELDS = ['name', 'createdAt', 'classlinkClassId', 'testClassId'];

/** What each reason means, in the order the summary prints them. */
export const LEFT_ALONE = {
  hasRosterIds: 'already have rosterIds',
  open: 'still open',
  students: 'assigned to picked students',
  linkedOnly: 'assigned only through Schoology or Google Classroom',
  noNames: 'name no class',
  unmatched: 'name a class the teacher no longer has',
  ambiguous: 'name a class two rosters share',
  laterRoster: 'match only a roster made after the quiz',
  otherClass: 'match a roster for a different class',
  otherTeacher: 'have a session owned by someone else',
};

const strings = (v) =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x !== '') : [];

const isLinkedSection = (id) =>
  id.startsWith('schoology:') || id.startsWith('classroom:');

function sessionClassIds(session) {
  const prefix = session?.orgId ? `${session.orgId}:` : null;
  return [
    ...new Set([...strings(session?.classIds), ...strings([session?.classId])]),
  ].map((id) =>
    prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id
  );
}

/** Same reading as previousRosterIdsFor in utils/assignmentClassEdit.ts. */
export function classNames(assignment) {
  return [
    ...new Set(strings(assignment.periodNames ?? [assignment.periodName])),
  ];
}

/** Matches the names to rosters: `{ rosterIds }`, or `{ left }` with a LEFT_ALONE key. */
export function matchRosters(assignment, session, rosters) {
  const picked = [];
  for (const name of classNames(assignment)) {
    const sameName = rosters.filter((r) => r.name === name);
    if (sameName.length === 0) return { left: 'unmatched' };
    if (sameName.length > 1) return { left: 'ambiguous' };
    picked.push(sameName[0]);
  }
  const targeted = new Set(
    sessionClassIds(session).filter((id) => !isLinkedSection(id))
  );
  const covered = new Set();
  for (const roster of picked) {
    const own = strings([roster.classlinkClassId, roster.testClassId]);
    const shared = own.filter((id) => targeted.has(id));
    if (shared.length > 0) {
      shared.forEach((id) => covered.add(id));
      continue;
    }
    if (targeted.size > 0 && own.length > 0) return { left: 'otherClass' };
    if (!(roster.createdAt <= assignment.createdAt))
      return { left: 'laterRoster' };
  }
  if (covered.size < targeted.size) return { left: 'otherClass' };
  return { rosterIds: picked.map((r) => r.id) };
}

/** `{ rosterIds, copied }` when one side already has the list, `{ left }` when nothing is to do, null when the names must be matched. */
export function planFromDocs(uid, assignment, session) {
  const onAssignment = Array.isArray(assignment.rosterIds);
  const onSession = Array.isArray(session?.rosterIds);
  if (onAssignment && (onSession || !session)) return { left: 'hasRosterIds' };
  const known = strings(
    onAssignment ? assignment.rosterIds : session?.rosterIds
  );
  if ((onAssignment || onSession) && known.length === 0)
    return { left: 'hasRosterIds' };
  if (session && session.teacherUid !== uid) return { left: 'otherTeacher' };
  if (
    assignment.status !== 'inactive' ||
    (session && session.status !== 'ended')
  )
    return { left: 'open' };
  if (known.length > 0) return { rosterIds: known, copied: true };
  if (assignment.targetMode === 'students' || session?.individualTargeting)
    return { left: 'students' };
  if (classNames(assignment).length === 0) return { left: 'noNames' };
  const classIds = sessionClassIds(session);
  if (classIds.length > 0 && classIds.every(isLinkedSection))
    return { left: 'linkedOnly' };
  return null;
}

export function emptyTotals() {
  return {
    quizzes: 0,
    matched: 0,
    copied: 0,
    plc: 0,
    written: 0,
    changedMeanwhile: 0,
    failed: 0,
    left: Object.fromEntries(Object.keys(LEFT_ALONE).map((k) => [k, 0])),
  };
}

function rosterLoader(db) {
  const byTeacher = new Map();
  return (uid) => {
    if (!byTeacher.has(uid))
      byTeacher.set(
        uid,
        db
          .collection(`users/${uid}/rosters`)
          .select(...ROSTER_FIELDS)
          .get()
          .then((snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id })))
      );
    return byTeacher.get(uid);
  };
}

async function writePair(db, { doc, session, rosterIds }, totals, log) {
  const batch = db.batch();
  for (const snap of [doc, session])
    if (snap?.exists && !Array.isArray(snap.data().rosterIds))
      batch.update(
        snap.ref,
        { rosterIds },
        { lastUpdateTime: snap.updateTime }
      );
  try {
    await batch.commit();
    totals.written++;
  } catch (err) {
    if (err?.code === NOT_FOUND || err?.code === FAILED_PRECONDITION) {
      totals.changedMeanwhile++;
      return;
    }
    totals.failed++;
    log(`  ${doc.ref.path}: ${err?.message ?? err}`);
  }
}

/** Walks every teacher's quizzes; with apply, writes the missing lists. Returns the totals. */
export async function runBackfill(db, opts) {
  const { apply = false, log = console.log, pageSize = PAGE } = opts ?? {};
  const totals = emptyTotals();
  const rostersOf = rosterLoader(db);
  let cursor = null;
  for (;;) {
    let query = db
      .collectionGroup('quiz_assignments')
      .orderBy(FieldPath.documentId())
      .select(...ASSIGNMENT_FIELDS)
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const docs = page.docs.filter((d) => ASSIGNMENT_PATH.test(d.ref.path));
    const sessions =
      docs.length === 0
        ? []
        : await db.getAll(
            ...docs.map((d) => db.collection('quiz_sessions').doc(d.id)),
            { fieldMask: SESSION_FIELDS }
          );
    const writes = [];
    for (const [i, doc] of docs.entries()) {
      totals.quizzes++;
      const uid = ASSIGNMENT_PATH.exec(doc.ref.path)[1];
      const assignment = doc.data();
      const session = sessions[i].exists ? sessions[i].data() : undefined;
      const plan =
        planFromDocs(uid, assignment, session) ??
        matchRosters(assignment, session, await rostersOf(uid));
      if (plan.left) {
        totals.left[plan.left]++;
        continue;
      }
      totals[plan.copied ? 'copied' : 'matched']++;
      if (session?.plcId) totals.plc++;
      writes.push({ doc, session: sessions[i], rosterIds: plan.rosterIds });
    }
    if (apply)
      for (let i = 0; i < writes.length; i += COMMITS_AT_ONCE)
        await Promise.all(
          writes
            .slice(i, i + COMMITS_AT_ONCE)
            .map((w) => writePair(db, w, totals, log))
        );
    cursor = page.docs[page.docs.length - 1];
    if (page.docs.length < pageSize) break;
  }
  log(`${totals.quizzes} quizzes.`);
  log(
    `  ${totals.matched} to fill from class names, ${totals.copied} to copy from the quiz's other doc (${totals.plc} of these are PLC quizzes).`
  );
  log('Left alone:');
  for (const [key, meaning] of Object.entries(LEFT_ALONE))
    log(`  ${totals.left[key]} ${meaning}`);
  if (apply)
    log(
      `Wrote ${totals.written}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
    );
  return totals;
}

export function parseArgs(argv, env = {}) {
  /** @type {{ apply: boolean, projectId: string | null }} */
  const args = { apply: false, projectId: null };
  let project = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--project') {
      project = argv[++i];
      if (!project || project.startsWith('--'))
        throw new Error('--project needs a value.');
    } else throw new Error(`Unknown argument ${argv[i]}.`);
  }
  const fromFlag = project ? (PROJECTS[project] ?? project) : null;
  const cloudRun = cloudRunProject(env);
  if (fromFlag && cloudRun && fromFlag !== cloudRun)
    throw new Error(
      `--project ${fromFlag} does not match cloud-run's ${cloudRun}.`
    );
  args.projectId = fromFlag ?? cloudRun;
  if (!args.projectId) throw new Error('Pass --project dev|prod.');
  return args;
}

function cloudRunProject(env) {
  try {
    const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT ?? '');
    return account?.type === 'cloud-proxy'
      ? (env.GOOGLE_CLOUD_PROJECT ?? null)
      : null;
  } catch {
    return null;
  }
}

function credential(projectId) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT)
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  const keyPath = join(
    dirname(fileURLToPath(import.meta.url)),
    'service-account-key.json'
  );
  if (projectId === 'spartboard' && existsSync(keyPath))
    return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
  return applicationDefault();
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err.message);
    console.error(
      'Usage: node scripts/backfill-quiz-roster-ids.mjs --project dev|prod [--apply]'
    );
    process.exit(1);
  }
  initializeApp({
    credential: credential(args.projectId),
    projectId: args.projectId,
  });
  console.log(
    `${args.projectId}: ${args.apply ? 'writing' : 'dry run, nothing written'}.`
  );
  const totals = await runBackfill(getFirestore(), { apply: args.apply });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to write.');
    return;
  }
  console.log('Run the dry run again; it should have nothing to fill or copy.');
  process.exitCode = totals.failed > 0 ? 1 : 0;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
