/**
 * Read-only: prints each student's written answers on a teacher's quiz sessions, from the live
 * response, every kept attempt copy and any archived response, to find lost work. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-quiz-answers.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--session <id>] [--response <id prefix>] [--full]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-quiz-answers.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

function parseArgs(argv) {
  const args = { sessions: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--since') args.since = argv[++i];
    else if (a === '--session') args.sessions.push(argv[++i]);
    else if (a === '--full') args.full = true;
    else if (a === '--response')
      args.responses = [...(args.responses ?? []), argv[++i]];
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

function credential(project) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT)
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  if (project === 'spartboard') {
    try {
      return cert(
        JSON.parse(
          readFileSync(
            join(
              dirname(fileURLToPath(import.meta.url)),
              'service-account-key.json'
            ),
            'utf8'
          )
        )
      );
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

function textOf(a) {
  const parts = [];
  if (typeof a?.answer === 'string' && a.answer) parts.push(a.answer);
  for (const art of Array.isArray(a?.artifacts) ? a.artifacts : []) {
    if (art?.kind === 'text' && typeof art.text === 'string')
      parts.push(art.text);
  }
  return parts.join(' | ');
}

function describeAnswers(doc, full) {
  const out = [];
  for (const a of Array.isArray(doc?.answers) ? doc.answers : []) {
    const t = textOf(a);
    const shown = full
      ? JSON.stringify(t)
      : JSON.stringify(t.slice(0, 50)) + (t.length > 50 ? '…' : '');
    out.push(
      `${a.questionId} ${a.status ?? '-'} len=${t.length} at=${when(a.answeredAt)} ${shown}`
    );
  }
  return out;
}

const KEYS = [
  'status',
  'completedAttempts',
  'unlocked',
  'unlockKind',
  'autoSubmitted',
  'timeUp',
  'classPeriod',
  'classId',
];
const summary = (d) =>
  KEYS.filter((k) => d[k] !== undefined)
    .map((k) => `${k}=${d[k]}`)
    .join(' ') +
  ` joined=${when(d.joinedAt)} started=${when(d.attemptStartedAt)} submitted=${when(d.submittedAt)} lastWrite=${when(d.lastWriteAt)} answers=${Array.isArray(d.answers) ? d.answers.length : 0}`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (
    args.help ||
    !args.project ||
    (!args.email && args.sessions.length === 0)
  ) {
    console.log(
      'Usage: node scripts/inspect-quiz-answers.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--session <id>] [--response <id prefix>] [--full]'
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
      const s = await db
        .collection('quiz_sessions')
        .where('teacherUid', '==', u.id)
        .get();
      sessionDocs.push(...s.docs);
    }
  }
  const since = args.since ? Date.parse(args.since) : 0;
  sessionDocs = sessionDocs.filter(
    (d) => (ms(d.data().startedAt) ?? ms(d.data().createdAt) ?? 0) >= since
  );

  for (const s of sessionDocs) {
    const sd = s.data();
    const writtenQs = (
      Array.isArray(sd.publicQuestions) ? sd.publicQuestions : []
    ).filter((q) =>
      /short|long|written|free|essay|response/i.test(String(q?.type ?? ''))
    ).length;
    console.log(
      `\nSession ${s.id} "${sd.quizTitle ?? ''}" started ${when(sd.startedAt)} status=${sd.status ?? '?'} closeAt=${when(sd.closeAt)} writtenQuestions=${writtenQs}`
    );
    const responses = await s.ref.collection('responses').get();
    for (const r of responses.docs) {
      if (args.responses && !args.responses.some((p) => r.id.startsWith(p)))
        continue;
      const live = r.data();
      console.log(
        `  response=${r.id} uid=${live.studentUid ?? '-'} ${summary(live)}`
      );
      for (const line of describeAnswers(live, args.full))
        console.log(`    live ${line}`);
      const copies = await r.ref.collection('attempts').get();
      for (const c of copies.docs) {
        const cd = c.data();
        console.log(`    attempt ${c.id} ${summary(cd)}`);
        for (const line of describeAnswers(cd, args.full))
          console.log(`      ${line}`);
      }
      const history = await r.ref.collection('history').get();
      for (const h of history.docs) {
        const hd = h.data();
        console.log(
          `    history ${h.id} snapshotAt=${when(hd.snapshotAt)} ${describeAnswers({ answers: [hd] }, args.full)[0] ?? ''}`
        );
      }
    }
    const archived = await s.ref.collection('archived_responses').get();
    for (const a of archived.docs) {
      const ad = a.data();
      console.log(
        `  ARCHIVED ${a.id} uid=${ad.studentUid ?? '-'} ${summary(ad)}`
      );
      for (const line of describeAnswers(ad, args.full))
        console.log(`    ${line}`);
    }
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
