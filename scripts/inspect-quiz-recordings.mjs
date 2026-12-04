/**
 * Read-only: lists every recording a teacher's quiz sessions hold, per student and attempt, and the
 * archived recordings no answer points at any more. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-quiz-recordings.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--session <id>]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-quiz-recordings.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

/** The recording artifacts on a response or copy's answers, keyed by artifact id. */
export function answerArtifacts(doc) {
  const out = new Map();
  for (const a of Array.isArray(doc?.answers) ? doc.answers : []) {
    for (const art of Array.isArray(a?.artifacts) ? a.artifacts : []) {
      if (!art?.id || art.kind === 'text') continue;
      out.set(art.id, { questionId: a.questionId, ...art });
    }
  }
  return out;
}

/** Archived recordings no answer on the live doc or any copy points at. */
export function orphanedArchive(live, copies) {
  const referenced = new Set(answerArtifacts(live).keys());
  for (const c of copies)
    for (const id of answerArtifacts(c).keys()) referenced.add(id);
  const archive = live?.artifactArchive ?? {};
  return Object.entries(archive)
    .filter(([id]) => !referenced.has(id))
    .map(([id, e]) => ({ id, ...e }));
}

function parseArgs(argv) {
  const args = { sessions: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--since') args.since = argv[++i];
    else if (a === '--session') args.sessions.push(argv[++i]);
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
const when = (v) => (ms(v) ? new Date(ms(v)).toISOString() : '-');

function describeTake(art, archive) {
  const arc = archive?.[art.id];
  return `${art.questionId ?? '?'} ${art.slot ?? ''} ${art.kind} upload=${art.uploadState ?? '?'}${art.storagePath ? ' storage' : ''} archive=${arc?.archiveStatus ?? 'none'}${arc?.driveFileId ? ` drive=${arc.driveFileId}` : ''}${arc?.attemptCount ? ` tries=${arc.attemptCount}` : ''}${arc?.lastAttemptAt ? ` last=${when(arc.lastAttemptAt)}` : ''}${arc?.archiveError ? ` error="${arc.archiveError}"` : ''}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (
    args.help ||
    !args.project ||
    (!args.email && args.sessions.length === 0)
  ) {
    console.log(
      'Usage: node scripts/inspect-quiz-recordings.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--session <id>]'
    );
    process.exit(args.help ? 0 : 1);
  }
  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();

  let sessionDocs = [];
  if (args.sessions.length > 0) {
    for (const s of args.sessions) {
      const d = await db.collection('quiz_sessions').doc(s).get();
      if (d.exists) sessionDocs.push(d);
    }
  } else {
    const users = await db
      .collection('users')
      .where('email', '>=', args.email)
      .where('email', '<', `${args.email}\uf8ff`)
      .get();
    if (users.empty) {
      console.log(`No user with an email starting ${args.email}.`);
      return;
    }
    for (const u of users.docs) {
      console.log(`Teacher ${u.data().email} uid=${u.id}`);
      // Never prints the token: only whether one is stored, when and for which scopes.
      const auth = (
        await db.doc(`users/${u.id}/private/googleAuth`).get()
      ).data();
      console.log(
        auth
          ? `  Drive connection stored, updated ${when(auth.updatedAt)}, drive.file=${String(auth.scope ?? '').includes('drive.file')}`
          : "  No Drive connection stored (SpartBoard cannot reach this teacher's Drive from the server)"
      );
      const s = await db
        .collection('quiz_sessions')
        .where('teacherUid', '==', u.id)
        .get();
      sessionDocs.push(...s.docs);
    }
  }
  const since = args.since ? Date.parse(args.since) : 0;
  sessionDocs = sessionDocs.filter((d) => {
    const t = ms(d.data().startedAt) ?? ms(d.data().createdAt) ?? 0;
    return t >= since;
  });

  for (const s of sessionDocs) {
    const sd = s.data();
    console.log(
      `\nSession ${s.id} "${sd.quizTitle ?? ''}" started ${when(sd.startedAt)} status=${sd.status ?? '?'}`
    );
    const responses = await s.ref.collection('responses').get();
    for (const r of responses.docs) {
      const live = r.data();
      const copies = (await r.ref.collection('attempts').get()).docs.map(
        (d) => ({
          id: d.id,
          ...d.data(),
        })
      );
      const liveTakes = [...answerArtifacts(live).values()];
      const copyTakes = copies.map((c) => [
        c,
        [...answerArtifacts(c).values()],
      ]);
      const orphans = orphanedArchive(live, copies);
      const anyTakes =
        liveTakes.length > 0 ||
        copyTakes.some(([, t]) => t.length > 0) ||
        orphans.length > 0;
      const flag =
        live.status === 'completed' && liveTakes.length === 0
          ? '  <-- live attempt has no recording'
          : '';
      console.log(
        `  response=${r.id} period=${live.classPeriod ?? '-'} status=${live.status} attempts=${live.completedAttempts ?? '-'} submitted=${when(live.submittedAt)}${anyTakes ? '' : '  (no recordings anywhere)'}${flag}`
      );
      for (const t of liveTakes)
        console.log(`    live: ${describeTake(t, live.artifactArchive)}`);
      for (const [c, takes] of copyTakes) {
        console.log(
          `    attempt ${c.n ?? c.id}${c.closed ? ' (earlier)' : ''} submitted=${when(c.submittedAt)} takes=${takes.length}`
        );
        for (const t of takes)
          console.log(`      ${describeTake(t, live.artifactArchive)}`);
      }
      for (const o of orphans)
        console.log(
          `    NOT ON ANY ANSWER: artifact ${o.id} archive=${o.archiveStatus}${o.driveFileId ? ` drive=${o.driveFileId}` : ''} archived=${when(o.archivedAt)}`
        );
    }
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
