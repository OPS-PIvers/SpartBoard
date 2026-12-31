/**
 * One-off (AB-13): writes `classIds: [classId]` on session docs that carry only
 * the older `classId`, so the student list can use one query (AB-58). Covers
 * the four collections useStudentAssignments queries by `classId`.
 *
 * The script writes only `classIds`, and only where it is missing. Filling it
 * changes how the rules treat the session, ended ones included:
 * - Only signed-in students in the class get in, to join or to see their work.
 * - Quiz and video sessions refuse a PIN of 6 or more characters and a retired
 *   PIN (`pinOpen` in firestore.rules).
 * - On quizzes, support-staff start holds begin to apply.
 * - Each write refreshes gradebook and PLC figures, and can move the answer key
 *   off an ended video session (scrubVideoActivitySessionKeyV1).
 *
 * A session holding work from someone not known to be in its class is listed
 * as `outsideStudents` and left alone, unless --include-outside-students is
 * passed; that flag can cost those students their session and result. Student
 * classes come from `student_sections`, as of each student's last sign-in.
 * An anonymous uid has no such doc, and neither does a student who only ever
 * came in from Schoology, Classroom or a PIN sign-in, so both hold a session.
 * `pin-` responses are anonymous joins, so they hold one only if their uid is a
 * known outside student's. Nothing writes that today (claimPaperResponseV1 only
 * takes anonymous callers); the check is a safeguard. A student who joins
 * between the read and the write isn't seen, so run it outside school hours.
 * View-only sessions are counted and skipped: the student list never shows them.
 * The other states left alone are listed at `classListState`.
 *
 * Usage:
 *   node scripts/backfill-session-class-ids.mjs --project dev            # dry run
 *   node scripts/backfill-session-class-ids.mjs --project dev --apply    # write
 *   scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs          # dev, cloud session
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-session-class-ids.mjs
 *
 * Safe to stop and run again: a filled doc is skipped, and a doc that changed
 * after it was read is left for the next run.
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
const ORONO = 'orono';
/** Mirrors functions/src/shared/districtClassId.ts: ids from these sources never take a district prefix. */
const SOURCE_PREFIXES = ['schoology:', 'classroom:', 'local:', 'roster:'];
export const COLLECTIONS = [
  'quiz_sessions',
  'video_activity_sessions',
  'guided_learning_sessions',
  'activity_wall_sessions',
];
const WALLS = 'activity_wall_sessions';
const GUIDED = 'guided_learning_sessions';
const SECTIONS = 'student_sections';
const WORK = {
  [GUIDED]: ['responses', 'progress'],
  [WALLS]: ['submissions', 'comments', 'likes'],
};
const KEYED_FIELDS = ['classPeriodByClassId', 'dueAtByClassId', 'periodAccess'];
const FIELDS = [
  'classId',
  'classIds',
  'orgId',
  'status',
  'mode',
  'assignmentMode',
  'teacherUid',
  'individualTargeting',
  'studentTargetClassIds',
  'periodNames',
  'rosterIds',
  'memberClassIds',
  ...KEYED_FIELDS,
];
const PAGE = 200;
const READS_AT_ONCE = 20;
const GET_ALL_MAX = 300;
const NOT_FOUND = 5;
const FAILED_PRECONDITION = 9;

const isRecord = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether the id is stored in the form its session's district uses: raw for Orono, `{orgId}:` elsewhere. */
export function classIdFitsDistrict(classId, orgId) {
  if (SOURCE_PREFIXES.some((p) => classId.startsWith(p))) return true;
  if (orgId === undefined || orgId === null || orgId === ORONO)
    return !classId.includes(':');
  return (
    typeof orgId === 'string' &&
    orgId !== '' &&
    !orgId.includes(':') &&
    classId.startsWith(`${orgId}:`) &&
    classId.length > orgId.length + 1
  );
}

/**
 * What a session's class fields need:
 * - `none`: no class. `listed`: `classIds` already covers `classId`.
 * - `viewOnly`: the student list drops it, so a class list gains nothing.
 * - `missing`: only `classId`, so `classIds` can be filled in.
 * Listed and left alone:
 * - `cleared`: `classIds` is an empty list, so the teacher took the classes off.
 * - `differs`: `classIds` names other classes than `classId`.
 * - `targeted`: assigned to picked students, not a whole class.
 * - `otherClasses`: another field names a class besides `classId`, or it has several periods or rosters.
 * - `wrongDistrict`: `classId` isn't in the form its district uses.
 * - `odd`: `classIds` holds something other than a list.
 */
export function classListState(name, data) {
  const { classId, classIds, orgId } = data;
  if (typeof classId !== 'string' || classId === '') return 'none';
  const listed = Array.isArray(classIds);
  if (listed && classIds.includes(classId)) return 'listed';
  if (data[name === GUIDED ? 'assignmentMode' : 'mode'] === 'view-only')
    return 'viewOnly';
  if (listed) return classIds.length === 0 ? 'cleared' : 'differs';
  if (classIds !== undefined && classIds !== null) return 'odd';
  if (!classIdFitsDistrict(classId, orgId)) return 'wrongDistrict';
  if (data.individualTargeting === true) return 'targeted';
  const named = [
    ...(Array.isArray(data.studentTargetClassIds)
      ? data.studentTargetClassIds
      : []),
    ...KEYED_FIELDS.flatMap((f) =>
      isRecord(data[f]) ? Object.keys(data[f]) : []
    ),
    ...(isRecord(data.memberClassIds)
      ? Object.values(data.memberClassIds).flat()
      : []),
  ];
  const several = ['periodNames', 'rosterIds'].some(
    (f) => Array.isArray(data[f]) && new Set(data[f]).size > 1
  );
  return several || named.some((id) => id !== classId)
    ? 'otherClasses'
    : 'missing';
}

const BY_HAND = [
  'cleared',
  'differs',
  'targeted',
  'otherClasses',
  'wrongDistrict',
  'odd',
];

/**
 * The students with work in a session, as `{ uid, anonymousOk }`. A `pin-` key
 * is an anonymous join, which the class gate never checks; its uid is still
 * looked up as a safeguard, though only anonymous callers can claim one today.
 * `WORK` names what a student can write under the class gate before a response
 * exists; quiz and video seats need a response first. The teacher's own work never counts.
 */
export async function studentsWithWork(name, session, teacherUid) {
  const wall = name === WALLS;
  const field = wall ? 'authorUid' : 'studentUid';
  const snaps = await Promise.all(
    (WORK[name] ?? ['responses']).map((sub) =>
      session.collection(sub).select(field).get()
    )
  );
  return snaps
    .flatMap((snap) => snap.docs)
    .map((d) => {
      const owner = d.data()[field];
      const named = typeof owner === 'string' && owner !== '';
      return {
        uid: named ? owner : wall ? null : d.id,
        anonymousOk: !wall && d.id.startsWith('pin-'),
      };
    })
    .filter((s) => s.uid === null || s.uid !== teacherUid);
}

const districtOf = (orgId) => orgId ?? ORONO;

/** Whether a student_sections doc puts its student in the session's class; ids there may be raw. */
export function inSessionClass(sections, { classId, orgId }) {
  if (!Array.isArray(sections?.classIds)) return false;
  const district = districtOf(orgId);
  if (districtOf(sections.orgId) !== district) return false;
  return sections.classIds.some(
    (id) =>
      id === classId || (district !== ORONO && `${district}:${id}` === classId)
  );
}

async function loadSections(db, uids, cache) {
  const unread = [...new Set(uids)].filter((uid) => !cache.has(uid));
  for (let i = 0; i < unread.length; i += GET_ALL_MAX) {
    const ids = unread.slice(i, i + GET_ALL_MAX);
    const snaps = await db.getAll(
      ...ids.map((uid) => db.collection(SECTIONS).doc(uid)),
      { fieldMask: ['classIds', 'orgId'] }
    );
    snaps.forEach((snap, k) =>
      cache.set(ids[k], snap.exists ? snap.data() : null)
    );
  }
}

/** The ids of the sessions among `docs` with work from someone not known to be in the class. */
async function sessionsWithOutsiders(db, name, docs, cache) {
  const work = [];
  for (let i = 0; i < docs.length; i += READS_AT_ONCE)
    work.push(
      ...(await Promise.all(
        docs
          .slice(i, i + READS_AT_ONCE)
          .map((d) => studentsWithWork(name, d.ref, d.data().teacherUid))
      ))
    );
  const uids = work.flat().flatMap((s) => (s.uid === null ? [] : [s.uid]));
  await loadSections(db, uids, cache);
  return new Set(
    docs
      .filter((doc, i) =>
        work[i].some(({ uid, anonymousOk }) => {
          const sections = uid === null ? null : cache.get(uid);
          if (!sections) return !anonymousOk;
          return !inSessionClass(sections, doc.data());
        })
      )
      .map((d) => d.id)
  );
}

export function emptyTotals() {
  return {
    docs: 0,
    none: 0,
    listed: 0,
    viewOnly: 0,
    missing: 0,
    missingNotEnded: 0,
    outsideStudents: 0,
    cleared: 0,
    differs: 0,
    targeted: 0,
    otherClasses: 0,
    wrongDistrict: 0,
    odd: 0,
    written: 0,
    changedMeanwhile: 0,
    failed: 0,
  };
}

async function backfillCollection(
  db,
  name,
  { apply, includeOutsideStudents, log, pageSize, sections }
) {
  const totals = emptyTotals();
  const writer = apply ? db.bulkWriter() : null;
  writer?.onWriteError(
    (err) =>
      err.code !== NOT_FOUND &&
      err.code !== FAILED_PRECONDITION &&
      err.failedAttempts < 3
  );
  let cursor = null;
  for (;;) {
    let query = db
      .collection(name)
      .orderBy(FieldPath.documentId())
      .select(...FIELDS)
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const outsiders = await sessionsWithOutsiders(
      db,
      name,
      page.docs.filter((d) => classListState(name, d.data()) === 'missing'),
      sections
    );
    const writes = [];
    for (const doc of page.docs) {
      const data = doc.data();
      const held = outsiders.has(doc.id);
      const state =
        held && !includeOutsideStudents
          ? 'outsideStudents'
          : classListState(name, data);
      totals.docs++;
      if (held) log(`  ${name}/${doc.id}: outsideStudents`);
      totals[state]++;
      if (BY_HAND.includes(state)) log(`  ${name}/${doc.id}: ${state}`);
      if (state !== 'missing') continue;
      if (name !== WALLS && data.status !== 'ended') totals.missingNotEnded++;
      if (!writer) continue;
      writes.push(
        writer
          .update(
            doc.ref,
            { classIds: [data.classId] },
            { lastUpdateTime: doc.updateTime }
          )
          .then(
            () => totals.written++,
            (err) => {
              if (err?.code === NOT_FOUND || err?.code === FAILED_PRECONDITION)
                return totals.changedMeanwhile++;
              log(`  ${name}/${doc.id}: ${err?.message ?? err}`);
              return totals.failed++;
            }
          )
      );
    }
    await writer?.flush();
    await Promise.all(writes);
    cursor = page.docs[page.docs.length - 1].id;
    if (page.docs.length < pageSize) break;
  }
  await writer?.close();
  log(
    `${name}: ${totals.docs} docs. ${totals.missing} ` +
      `to fill${name === WALLS ? '' : ` (${totals.missingNotEnded} not ended)`}, ` +
      `${totals.outsideStudents} held for outsideStudents, ` +
      `${totals.listed} already listed, ${totals.viewOnly} view-only, ${totals.none} with no classId. ` +
      `To check by hand: ` +
      `${BY_HAND.map((s) => `${totals[s]} ${s}`).join(', ')}.` +
      (apply
        ? ` Filled ${totals.written}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
        : '')
  );
  return totals;
}

/** Walks the four collections; with apply, fills `classIds` on the docs that need it. Returns totals by collection. */
export async function runBackfill(db, opts) {
  const {
    apply = false,
    includeOutsideStudents = false,
    log = console.log,
    pageSize = PAGE,
  } = opts ?? {};
  const sections = new Map();
  /** @type {Record<string, ReturnType<typeof emptyTotals>>} */
  const totals = {};
  for (const name of COLLECTIONS)
    totals[name] = await backfillCollection(db, name, {
      apply,
      includeOutsideStudents,
      log,
      pageSize,
      sections,
    });
  return totals;
}

export function exitCode(totals) {
  return Object.values(totals).some((t) => t.failed > 0) ? 1 : 0;
}

export function parseArgs(argv, env = {}) {
  /** @type {{ apply: boolean, includeOutsideStudents: boolean, projectId: string | null }} */
  const args = {
    apply: false,
    includeOutsideStudents: false,
    projectId: null,
  };
  let project = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--include-outside-students')
      args.includeOutsideStudents = true;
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
      'Usage: node scripts/backfill-session-class-ids.mjs --project dev|prod [--apply] [--include-outside-students]'
    );
    process.exit(1);
  }
  initializeApp({
    credential: credential(args.projectId),
    projectId: args.projectId,
  });
  console.log(
    `${args.projectId}: ${args.apply ? 'filling classIds' : 'dry run, nothing written'}.`
  );
  const totals = await runBackfill(getFirestore(), {
    apply: args.apply,
    includeOutsideStudents: args.includeOutsideStudents,
  });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to fill.');
    return;
  }
  console.log('Run the dry run again; every count to fill should be 0.');
  process.exitCode = exitCode(totals);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
