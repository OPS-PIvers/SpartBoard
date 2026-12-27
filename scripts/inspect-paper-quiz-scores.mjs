/**
 * Read-only: for a teacher's recent quizzes with scanned paper responses, writes the session, assignment,
 * answer key, paper batch and every response (student ids hashed, no names) to one JSON file. Writes nothing to Firestore.
 *
 * Usage:
 *   node scripts/inspect-paper-quiz-scores.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--out file.json]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-paper-quiz-scores.mjs ...
 */

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--project') args.project = argv[++i];
  else if (argv[i] === '--teacher-email') args.email = argv[++i];
  else if (argv[i] === '--since') args.since = argv[++i];
  else if (argv[i] === '--out') args.out = argv[++i];
}
if (!args.project || !args.email) {
  console.log(
    'Usage: node scripts/inspect-paper-quiz-scores.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD] [--out file.json]'
  );
  process.exit(1);
}

const hash = (s) =>
  createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
const ms = (v) =>
  typeof v === 'number'
    ? v
    : typeof v?.toMillis === 'function'
      ? v.toMillis()
      : null;
const plain = (v) =>
  JSON.parse(
    JSON.stringify(v, (_k, x) =>
      x && typeof x.toMillis === 'function'
        ? new Date(x.toMillis()).toISOString()
        : x
    )
  );
const ID_KEYS = new Set(['studentUid', 'pin', 'email', 'studentEmail']);
function scrub(v) {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (ID_KEYS.has(k) && x != null) out[k] = `#${hash(x)}`;
      else if (/name/i.test(k) && typeof x === 'string') out[k] = '[name]';
      else out[k] = scrub(x);
    }
    return out;
  }
  return v;
}
const scrubKeys = (obj) =>
  obj && typeof obj === 'object'
    ? Object.fromEntries(
        Object.entries(obj).map(([k, v]) => [`#${hash(k)}`, scrub(v)])
      )
    : obj;

initializeApp({
  credential: process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault(),
  projectId: args.project,
});
const db = getFirestore();

const users = await db
  .collection('users')
  .where('email', '>=', args.email)
  .where('email', '<', `${args.email}\uf8ff`)
  .get();
if (users.empty) {
  console.log(`No user with an email starting ${args.email}.`);
  process.exit(0);
}
const since = args.since ? Date.parse(args.since) : Date.now() - 21 * 864e5;
const report = [];
for (const u of users.docs) {
  console.log(`Teacher uid=${u.id}`);
  const sessions = await db
    .collection('quiz_sessions')
    .where('teacherUid', '==', u.id)
    .get();
  for (const s of sessions.docs) {
    let sd = s.data();
    const started = ms(sd.startedAt) ?? ms(sd.createdAt) ?? 0;
    if (started < since) continue;
    const responses = await s.ref.collection('responses').get();
    const paper = responses.docs.filter(
      (r) =>
        typeof r.data().paperBatchId === 'string' ||
        typeof r.data().paperWrittenBatchId === 'string'
    );
    if (paper.length === 0) continue;
    if (sd.questionsInContent === true) {
      const c = await s.ref.collection('content').doc('questions').get();
      sd = { ...sd, ...(c.data() ?? {}) };
    }
    const assignmentId =
      typeof sd.assignmentId === 'string' ? sd.assignmentId : s.id;
    const aRef = u.ref.collection('quiz_assignments').doc(assignmentId);
    const [aSnap, keySnap] = await Promise.all([
      aRef.get(),
      aRef.collection('key').doc('answers').get(),
    ]);
    const batchIds = [
      ...new Set(
        paper.map((r) => r.data().paperBatchId ?? r.data().paperWrittenBatchId)
      ),
    ];
    const batches = {};
    for (const b of batchIds) {
      const bs = await u.ref.collection('paper_batches').doc(b).get();
      batches[b] = bs.exists ? scrub(plain(bs.data())) : null;
    }
    const assignment = aSnap.exists ? plain(aSnap.data()) : null;
    if (assignment?.overridesByStudentUid)
      assignment.overridesByStudentUid = scrubKeys(
        assignment.overridesByStudentUid
      );
    console.log(
      `Session ${s.id} "${sd.quizTitle ?? ''}" started ${new Date(started).toISOString()} responses=${responses.size} paper=${paper.length}`
    );
    report.push({
      sessionId: s.id,
      session: scrub({
        ...plain(sd),
        studentAccess: undefined,
        studentAccessFrom: undefined,
      }),
      assignment: scrub(assignment),
      key: keySnap.exists ? plain(keySnap.data()) : null,
      batches,
      responses: responses.docs.map((r) => ({
        id: `#${hash(r.id)}`,
        ...scrub(plain(r.data())),
      })),
    });
  }
}
let out = args.out;
if (!out) {
  const dir = join(import.meta.dirname, 'output');
  mkdirSync(dir, { recursive: true });
  out = join(dir, 'paper-quiz-scores.json');
}
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`Wrote ${report.length} session(s) to ${out}`);
process.exit(0);
