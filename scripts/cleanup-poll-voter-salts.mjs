/**
 * Poll voter salt cleanup (AB-436).
 *
 * Deletes each `poll_voter_salts/{sessionId}` doc whose poll session is missing
 * or retired (stopped with its questions cleared). The pollCodePointer trigger
 * does this for sessions that end now; this covers the ones that ended before
 * it. A stopped session that can still be resumed keeps its salt.
 * scripts/cleanup-poll-voter-salts.test.ts checks this end-state rule against
 * the trigger's.
 *
 * Usage:
 *   node scripts/cleanup-poll-voter-salts.mjs --project dev            # dry run
 *   node scripts/cleanup-poll-voter-salts.mjs --project dev --apply    # delete
 *   node scripts/cleanup-poll-voter-salts.mjs --project dev --after <sessionId>
 *   scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs          # dev, cloud session
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/cleanup-poll-voter-salts.mjs
 *
 * Each delete re-reads the session in a transaction, so a salt whose session
 * came back during the run is kept. Each page logs the `--after <id>` to resume
 * from.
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
const SALTS = 'poll_voter_salts';
const SESSIONS = 'poll_sessions';
const SALT_PAGE = 100;

/** 'missing', 'retired' or null when the salt has to stay. Mirrors isJoinable in functions/src/pollCodePointer.ts. */
export function endedReason(session) {
  if (!session.exists) return 'missing';
  const data = session.data();
  if (!data) return 'missing';
  return data.active !== true &&
    Array.isArray(data.questions) &&
    data.questions.length === 0
    ? 'retired'
    : null;
}

export function emptyTotals() {
  return {
    salts: 0,
    missing: 0,
    retired: 0,
    live: 0,
    deleted: 0,
    changedMeanwhile: 0,
    failed: 0,
  };
}

function deleteIfStillEnded(db, saltRef, sessionRef) {
  return db.runTransaction(async (tx) => {
    const session = await tx.get(sessionRef);
    const salt = await tx.get(saltRef);
    if (!salt.exists || endedReason(session) === null) return false;
    tx.delete(saltRef);
    return true;
  });
}

/** Walks the salts in id order; with apply, deletes those whose session has ended. */
export async function runCleanup(db, opts) {
  const {
    apply = false,
    after = null,
    log = console.log,
    pageSize = SALT_PAGE,
  } = opts ?? {};
  const totals = emptyTotals();
  let cursor = after;
  for (;;) {
    let query = db
      .collection(SALTS)
      .orderBy(FieldPath.documentId())
      .select()
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const sessionRefs = page.docs.map((d) => db.collection(SESSIONS).doc(d.id));
    const sessions = await db.getAll(...sessionRefs);
    for (const [i, salt] of page.docs.entries()) {
      totals.salts++;
      const reason = endedReason(sessions[i]);
      if (!reason) {
        totals.live++;
        continue;
      }
      totals[reason]++;
      if (!apply) continue;
      try {
        if (await deleteIfStillEnded(db, salt.ref, sessionRefs[i]))
          totals.deleted++;
        else totals.changedMeanwhile++;
      } catch (err) {
        totals.failed++;
        log(`  ${salt.ref.path}: ${err?.message ?? err}`);
      }
    }
    cursor = page.docs[page.docs.length - 1].id;
    log(`  ${totals.salts} salts so far; resume with --after ${cursor}`);
    if (page.docs.length < pageSize) break;
  }
  log(
    `${totals.salts} salts. ${totals.missing} with no session, ` +
      `${totals.retired} with a retired session, ${totals.live} kept.` +
      (apply
        ? ` Deleted ${totals.deleted}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
        : '')
  );
  return totals;
}

export function parseArgs(argv, env = {}) {
  /** @type {{ apply: boolean, project: string | null, after: string | null, projectId: string | null }} */
  const args = { apply: false, project: null, after: null, projectId: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const next = argv[++i];
      if (!next || next.startsWith('--'))
        throw new Error(`${a} needs a value.`);
      return next;
    };
    if (a === '--apply') args.apply = true;
    else if (a === '--project') args.project = value();
    else if (a === '--after') args.after = value();
    else throw new Error(`Unknown argument ${a}.`);
  }
  const fromFlag = args.project
    ? (PROJECTS[args.project] ?? args.project)
    : null;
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

export function exitCode(totals, apply) {
  return apply && totals.failed > 0 ? 1 : 0;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err.message);
    console.error(
      'Usage: node scripts/cleanup-poll-voter-salts.mjs --project dev|prod [--apply] [--after <sessionId>]'
    );
    process.exit(1);
  }
  initializeApp({
    credential: credential(args.projectId),
    projectId: args.projectId,
  });
  const db = getFirestore();
  console.log(
    `${args.projectId}: ${args.apply ? 'deleting' : 'dry run, nothing deleted'}.`
  );
  const totals = await runCleanup(db, {
    apply: args.apply,
    after: args.after,
  });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to delete.');
    return;
  }
  if (exitCode(totals, args.apply) !== 0) {
    console.log('Some deletes failed; fix them and re-run.');
    process.exit(1);
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
