/**
 * Read-only: for a teacher's recent quizzes, prints each reopened or multi-attempt response's score state
 * (stored score and points, grades, answer timing against the reopen, attempt copies). No names or answer text. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-reopened-quiz-scores.mjs --project <id> --teacher-email <email or prefix> [--since YYYY-MM-DD]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-reopened-quiz-scores.mjs ...
 */

import { createHash } from 'node:crypto';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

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
const hash = (s) =>
  typeof s === 'string'
    ? createHash('sha1').update(s).digest('hex').slice(0, 6)
    : '-';

const SESSION_KEYS = [
  'status',
  'showScoreOnSubmit',
  'attemptLimit',
  'resultsPublished',
  'publishedAt',
  'resultsVisibility',
  'sessionMode',
];

function gradingLine(grading) {
  return Object.entries(grading ?? {})
    .map(
      ([q, g]) =>
        `${q.slice(0, 8)}:${g?.pointsAwarded}${g?.override ? '(override)' : ''}${g?.excused ? '(excused)' : ''}@${when(g?.gradedAt)}`
    )
    .join(' ');
}

function answersLine(answers, unlockedAt) {
  return (answers ?? [])
    .map((a) => {
      const after =
        unlockedAt && ms(a.answeredAt) && ms(a.answeredAt) > unlockedAt
          ? '*'
          : '';
      return `${String(a.questionId).slice(0, 8)}=${hash(a.answer)}${after}${a.status === 'draft' ? '(d)' : ''}${a.isCorrect === undefined ? '' : a.isCorrect ? '(✓)' : '(✗)'}`;
    })
    .join(' ');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project || !args.email) {
    console.log(
      'Usage: node scripts/inspect-reopened-quiz-scores.mjs --project <id> --teacher-email <prefix> [--since YYYY-MM-DD]'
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
  console.log('Legend: answer=hash, * = answered after the reopen, (d) draft');
  for (const u of users.docs) {
    console.log(`Teacher uid=${u.id}`);
    const snap = await db
      .collection('quiz_sessions')
      .where('teacherUid', '==', u.id)
      .get();
    for (const s of snap.docs) {
      const d = s.data();
      const t = ms(d.createdAt) ?? ms(d.startedAt) ?? 0;
      if (t < since) continue;
      const responses = await s.ref.collection('responses').get();
      const picked = responses.docs.filter((r) => {
        const rd = r.data();
        return (
          rd.unlockedAt != null ||
          rd.unlockKind != null ||
          (rd.completedAttempts ?? 0) >= 2
        );
      });
      if (picked.length === 0) continue;
      console.log(`\nquiz_sessions/${s.id} "${d.quizTitle ?? d.title ?? ''}"`);
      for (const k of SESSION_KEYS) {
        if (d[k] === undefined) continue;
        console.log(
          `  ${k}: ${ms(d[k]) && k.endsWith('At') ? when(d[k]) : JSON.stringify(d[k])}`
        );
      }
      const assignment = await db
        .collection('users')
        .doc(u.id)
        .collection('quiz_assignments')
        .doc(d.assignmentId ?? s.id)
        .get();
      const a = assignment.data() ?? {};
      console.log(
        `  assignment: finalScore=${JSON.stringify(a.finalScore ?? a.behavior?.finalScore ?? null)} attemptPolicy=${JSON.stringify(a.attemptPolicy ?? null)} scoresPublishedAt=${when(a.scoresPublishedAt ?? a.publishedAt)}`
      );
      for (const r of picked) {
        const rd = r.data();
        const unlockedAt = ms(rd.unlockedAt);
        console.log(`\n  response ${r.id.slice(0, 10)}`);
        console.log(
          `    status=${rd.status} attempts=${rd.completedAttempts ?? '-'} score=${rd.score ?? '-'} scorePoints=${JSON.stringify(rd.scorePoints ?? null)} scoredOnSubmitAttempt=${rd.scoredOnSubmitAttempt ?? '-'}`
        );
        console.log(
          `    unlocked=${rd.unlocked ?? '-'} unlockKind=${rd.unlockKind ?? '-'} unlockedAt=${when(unlockedAt)} submittedAt=${when(rd.submittedAt)} resultsOverride=${JSON.stringify(Object.keys(rd.resultsOverride ?? {}))}`
        );
        console.log(`    answers: ${answersLine(rd.answers, unlockedAt)}`);
        if (rd.grading)
          console.log(`    grading: ${gradingLine(rd.grading)}`);
        const copies = await r.ref.collection('attempts').get();
        for (const c of copies.docs) {
          const cd = c.data();
          console.log(
            `    copy ${c.id}: n=${cd.n} closed=${cd.closed ?? false} score=${cd.score ?? '-'} submittedAt=${when(cd.submittedAt)} eventAt=${when(cd.eventAt)} answers: ${answersLine(cd.answers, unlockedAt)}`
          );
        }
        const list = await s.ref.collection('attemptScores').doc(r.id).get();
        if (list.exists)
          console.log(
            `    attemptScores: ${JSON.stringify(list.data()?.attempts ?? [])}`
          );
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
