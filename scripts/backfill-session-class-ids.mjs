/**
 * One-off (AB-13): writes `classIds: [classId]` on session docs that carry only
 * the older `classId`, so the student list can use one query (AB-58). Covers
 * the four collections useStudentAssignments queries by `classId`.
 *
 * It only fills in a missing `classIds` and touches no other field. A doc it
 * can't fill safely is listed and left alone; see `classListState`.
 *
 * A session with a class list admits only students in that class. Until its
 * list is filled, a `classId`-only session also admits a signed-in student from
 * another class who has the link.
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
/** Mirrors utils/districtClassId.ts: ids from these sources never take a district prefix. */
const SOURCE_PREFIXES = ['schoology:', 'classroom:', 'local:', 'roster:'];
export const COLLECTIONS = [
  'quiz_sessions',
  'video_activity_sessions',
  'guided_learning_sessions',
  'activity_wall_sessions',
];
const KEYED_FIELDS = ['classPeriodByClassId', 'dueAtByClassId', 'periodAccess'];
const FIELDS = [
  'classId',
  'classIds',
  'orgId',
  'status',
  'memberClassIds',
  ...KEYED_FIELDS,
];
const PAGE = 200;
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
 * - `missing`: only `classId`, so `classIds` can be filled in.
 * Listed and left alone:
 * - `cleared`: `classIds` is an empty list, so the teacher took the classes off.
 * - `differs`: `classIds` names other classes than `classId`.
 * - `otherClasses`: another field names a class besides `classId`.
 * - `wrongDistrict`: `classId` isn't in the form its district uses.
 * - `odd`: `classIds` holds something other than a list.
 */
export function classListState(data) {
  const { classId, classIds, orgId } = data;
  if (typeof classId !== 'string' || classId === '') return 'none';
  if (Array.isArray(classIds)) {
    if (classIds.includes(classId)) return 'listed';
    return classIds.length === 0 ? 'cleared' : 'differs';
  }
  if (classIds !== undefined && classIds !== null) return 'odd';
  if (!classIdFitsDistrict(classId, orgId)) return 'wrongDistrict';
  const named = [
    ...KEYED_FIELDS.flatMap((f) =>
      isRecord(data[f]) ? Object.keys(data[f]) : []
    ),
    ...(isRecord(data.memberClassIds)
      ? Object.values(data.memberClassIds).flat()
      : []),
  ];
  return named.some((id) => id !== classId) ? 'otherClasses' : 'missing';
}

const BY_HAND = ['cleared', 'differs', 'otherClasses', 'wrongDistrict', 'odd'];

export function emptyTotals() {
  return {
    docs: 0,
    none: 0,
    listed: 0,
    missing: 0,
    missingNotEnded: 0,
    cleared: 0,
    differs: 0,
    otherClasses: 0,
    wrongDistrict: 0,
    odd: 0,
    written: 0,
    changedMeanwhile: 0,
    failed: 0,
  };
}

async function backfillCollection(db, name, { apply, log, pageSize }) {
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
    const writes = [];
    for (const doc of page.docs) {
      const data = doc.data();
      const state = classListState(data);
      totals.docs++;
      totals[state]++;
      if (BY_HAND.includes(state)) log(`  ${name}/${doc.id}: ${state}`);
      if (state !== 'missing') continue;
      if (data.status !== 'ended') totals.missingNotEnded++;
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
    `${name}: ${totals.docs} docs. ${totals.missing} with only classId ` +
      `(${totals.missingNotEnded} not ended), ${totals.listed} already listed, ` +
      `${totals.none} with no classId. To check by hand: ` +
      `${BY_HAND.map((s) => `${totals[s]} ${s}`).join(', ')}.` +
      (apply
        ? ` Filled ${totals.written}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
        : '')
  );
  return totals;
}

/** Walks the four collections; with apply, fills `classIds` on the docs that need it. Returns totals by collection. */
export async function runBackfill(db, opts) {
  const { apply = false, log = console.log, pageSize = PAGE } = opts ?? {};
  /** @type {Record<string, ReturnType<typeof emptyTotals>>} */
  const totals = {};
  for (const name of COLLECTIONS)
    totals[name] = await backfillCollection(db, name, { apply, log, pageSize });
  return totals;
}

export function exitCode(totals) {
  return Object.values(totals).some((t) => t.failed > 0) ? 1 : 0;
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
      'Usage: node scripts/backfill-session-class-ids.mjs --project dev|prod [--apply]'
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
  const totals = await runBackfill(getFirestore(), { apply: args.apply });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to fill.');
    return;
  }
  console.log(
    'Run the dry run again; every count with only classId should be 0.'
  );
  process.exitCode = exitCode(totals);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
