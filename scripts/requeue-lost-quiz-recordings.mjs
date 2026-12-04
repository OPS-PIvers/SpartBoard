/**
 * Puts a teacher's quiz recordings that gave up archiving back in the hourly retry queue.
 * Default: only recordings that failed because the teacher's Google Drive was not connected.
 * --all-lost also requeues recordings that failed for any other reason, except uploads that never finished.
 * Dry run unless --apply. The sweep then copies each one to Drive, or marks it lost again if Storage no longer has it.
 *
 * Usage:
 *   node scripts/requeue-lost-quiz-recordings.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--all-lost] [--apply]
 * Cloud sessions: scripts/cloud-run.sh scripts/requeue-lost-quiz-recordings.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const NEVER_UPLOADED = 'The upload never finished';

/** Lost archive entries worth another try, as [artifactId, entry] pairs. */
export function requeueCandidates(archive, { allLost = false } = {}) {
  return Object.entries(archive ?? {}).filter(([, e]) => {
    if (e?.archiveStatus !== 'lost' || typeof e.driveFileId === 'string')
      return false;
    const error = String(e.archiveError ?? '');
    if (error === NEVER_UPLOADED) return false;
    return allLost || error.startsWith('needs-consent');
  });
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--since') args.since = argv[++i];
    else if (a === '--all-lost') args.allLost = true;
    else if (a === '--apply') args.apply = true;
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

function credential(project) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  }
  if (project === 'spartboard') {
    const keyPath = join(
      dirname(fileURLToPath(import.meta.url)),
      'service-account-key.json'
    );
    try {
      return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
    } catch {
      // Fall through to ADC.
    }
  }
  return applicationDefault();
}

const ms = (v) =>
  typeof v === 'number'
    ? v
    : typeof v?.toMillis === 'function'
      ? v.toMillis()
      : null;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.project || !args.email) {
    console.log(
      'Usage: node scripts/requeue-lost-quiz-recordings.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--all-lost] [--apply]'
    );
    process.exit(args.help ? 0 : 1);
  }
  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();
  const since = args.since ? Date.parse(args.since) : 0;
  const users = await db
    .collection('users')
    .where('email', '>=', args.email)
    .where('email', '<', `${args.email}\uf8ff`)
    .get();
  if (users.empty) {
    console.log(`No user with an email starting ${args.email}.`);
    return;
  }
  let total = 0;
  for (const u of users.docs) {
    console.log(`Teacher ${u.data().email} uid=${u.id}`);
    const sessions = await db
      .collection('quiz_sessions')
      .where('teacherUid', '==', u.id)
      .get();
    for (const s of sessions.docs) {
      const t = ms(s.data().startedAt) ?? ms(s.data().createdAt) ?? 0;
      if (t < since) continue;
      const responses = await s.ref.collection('responses').get();
      for (const r of responses.docs) {
        const found = requeueCandidates(r.data().artifactArchive, args);
        if (found.length === 0) continue;
        for (const [id, e] of found)
          console.log(
            `  ${s.id} "${s.data().quizTitle ?? ''}" response=${r.id} artifact=${id} error="${e.archiveError ?? ''}"`
          );
        total += found.length;
        if (!args.apply) continue;
        // Re-read in a transaction so a delete that started since the scan is never overwritten.
        await db.runTransaction(async (tx) => {
          const fresh = requeueCandidates(
            (await tx.get(r.ref)).data()?.artifactArchive,
            args
          );
          if (fresh.length === 0) return;
          // lastAttemptAt 0 makes the next hourly sweep pick it up at once.
          const entries = Object.fromEntries(
            fresh.map(([id]) => [
              id,
              {
                archiveStatus: 'failed',
                attemptCount: FieldValue.delete(),
                lastAttemptAt: 0,
                archiveStartedAt: FieldValue.delete(),
                awaitingDriveSince: FieldValue.delete(),
                driveNoticeSent: FieldValue.delete(),
              },
            ])
          );
          tx.set(
            r.ref,
            { artifactArchive: entries, hasStuckArchive: true },
            { merge: true }
          );
        });
      }
    }
  }
  console.log(
    `\n${total} recording(s) ${args.apply ? 'requeued' : 'would be requeued (dry run)'}.`
  );
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
