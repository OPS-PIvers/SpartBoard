/**
 * Read-only: prints a teacher's recent assignment sessions' timing (status, mode, open/close/due, each class row)
 * and response counts by status and submit time. No student names or answers. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-assignment-timing.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-assignment-timing.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const COLLECTIONS = [
  'quiz_sessions',
  'writing_assignment_sessions',
  'video_activity_sessions',
  'mini_app_sessions',
  'guided_learning_sessions',
  'flashcard_sessions',
];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--since') args.since = argv[++i];
  }
  return args;
}

const credential = () =>
  process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault();

const ms = (v) =>
  typeof v === 'number'
    ? v
    : typeof v?.toMillis === 'function'
      ? v.toMillis()
      : null;
const when = (v) =>
  ms(v)
    ? new Date(ms(v)).toLocaleString('en-US', { timeZone: 'America/Chicago' })
    : '-';

const TIME_KEYS = [
  'status',
  'accessMode',
  'createdAt',
  'startedAt',
  'openAt',
  'closeAt',
  'dueAt',
  'dueLocks',
  'endedAt',
  'pausedAt',
  'allowLate',
  'workKind',
  'passHold',
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project || !args.email) {
    console.log(
      'Usage: node scripts/inspect-assignment-timing.mjs --project <id> --teacher-email <prefix> [--since YYYY-MM-DD]'
    );
    process.exit(1);
  }
  initializeApp({ credential: credential(), projectId: args.project });
  const db = getFirestore();
  const since = args.since ? Date.parse(args.since) : 0;
  const users = await db
    .collection('users')
    .where('email', '>=', args.email)
    .where('email', '<', `${args.email}${String.fromCharCode(0xf8ff)}`)
    .get();
  if (users.empty) {
    console.log(`No user with an email starting ${args.email}.`);
    return;
  }
  for (const u of users.docs) {
    console.log(`Teacher uid=${u.id}`);
    for (const col of COLLECTIONS) {
      const snap = await db
        .collection(col)
        .where('teacherUid', '==', u.id)
        .get();
      for (const s of snap.docs) {
        const d = s.data();
        const t = ms(d.createdAt) ?? ms(d.startedAt) ?? ms(d.openAt) ?? 0;
        if (t < since) continue;
        console.log(`\n${col}/${s.id} "${d.quizTitle ?? d.title ?? ''}"`);
        for (const k of TIME_KEYS) {
          if (d[k] === undefined) continue;
          const v =
            ms(d[k]) && k !== 'status' ? when(d[k]) : JSON.stringify(d[k]);
          console.log(`  ${k}: ${v}`);
        }
        for (const [r, v] of Object.entries(d.dueAtByRosterId ?? {}))
          console.log(`  dueAtByRosterId[${r}]: ${when(v)}`);
        if (d.dueAtByClassId)
          for (const [c, v] of Object.entries(d.dueAtByClassId))
            console.log(`  dueAtByClassId[${c}]: ${when(v)}`);
        for (const [key, row] of Object.entries(d.periodAccess ?? {})) {
          console.log(
            `  class ${row.label ?? key}: state=${row.state} openAt=${when(row.openAt)} closeAt=${when(row.closeAt)} closedAt=${when(row.closedAt)} pausedAt=${when(row.pausedAt)} bell=${row.bellPeriodId ?? '-'}`
          );
        }
        const sa = Object.values(d.studentAccess ?? {});
        if (sa.length) console.log(`  studentAccess passes: ${sa.length}`);
        const responses = await s.ref.collection('responses').get();
        const counts = {};
        const submits = [];
        let auto = 0;
        for (const r of responses.docs) {
          const rd = r.data();
          counts[rd.status ?? '?'] = (counts[rd.status ?? '?'] ?? 0) + 1;
          if (ms(rd.submittedAt)) submits.push(ms(rd.submittedAt));
          if (rd.autoSubmitted) auto++;
        }
        submits.sort((a, b) => a - b);
        console.log(
          `  responses: ${responses.size} ${JSON.stringify(counts)} autoSubmitted=${auto}`
        );
        if (submits.length)
          console.log(
            `  submitted from ${when(submits[0])} to ${when(submits[submits.length - 1])}`
          );
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
