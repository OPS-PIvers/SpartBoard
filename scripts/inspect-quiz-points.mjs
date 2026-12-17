/**
 * Read-only: for a teacher's quiz sessions whose title contains a phrase, prints the choose-N sections,
 * question types and each response's answered questions and grades. No names or answer text. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-quiz-points.mjs --project <id> --teacher-email <email or prefix> --title <phrase>
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-quiz-points.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--title') args.title = argv[++i];
  }
  return args;
}

const credential = () =>
  process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault();

const short = (id) => String(id).slice(0, 8);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project || !args.email || !args.title) {
    console.log(
      'Usage: node scripts/inspect-quiz-points.mjs --project <id> --teacher-email <prefix> --title <phrase>'
    );
    process.exit(1);
  }
  initializeApp({ credential: credential(), projectId: args.project });
  const db = getFirestore();
  const users = await db
    .collection('users')
    .where('email', '>=', args.email)
    .where('email', '<', `${args.email}${String.fromCharCode(0xf8ff)}`)
    .get();
  const phrase = args.title.toLowerCase();
  for (const u of users.docs) {
    const snap = await db
      .collection('quiz_sessions')
      .where('teacherUid', '==', u.id)
      .get();
    for (const s of snap.docs) {
      const d = s.data();
      const title = String(d.quizTitle ?? d.title ?? '');
      if (!title.toLowerCase().includes(phrase)) continue;
      console.log(`\nquiz_sessions/${s.id} "${title}" status=${d.status}`);
      console.log(
        `  quizId=${d.quizId ?? '-'} totalQuestions=${d.totalQuestions ?? '-'} questionsInContent=${d.questionsInContent ?? false} bankSlots=${(d.bankSlots ?? []).length}`
      );
      console.log(
        `  sections: ${JSON.stringify((d.sections ?? []).map((x) => ({ id: x.id, chooseCount: x.chooseCount, questions: (x.questionIds ?? []).map(short) })))}`
      );
      let qs = d.publicQuestions ?? [];
      if (qs.length === 0 && d.questionsInContent) {
        const c = await s.ref.collection('content').doc('questions').get();
        qs = c.data()?.publicQuestions ?? [];
      }
      console.log(
        `  questions: ${qs.map((q) => `${short(q.id)}:${q.type}${q.points === undefined ? '' : `/${q.points}`}`).join(' ')}`
      );
      const responses = await s.ref.collection('responses').get();
      for (const r of responses.docs) {
        const rd = r.data();
        const answered = (rd.answers ?? [])
          .filter((a) => !a.unresponded || a.unresponded === 'passed')
          .map((a) => short(a.questionId));
        const grading = Object.entries(rd.grading ?? {})
          .map(
            ([q, g]) =>
              `${short(q)}:${g?.pointsAwarded ?? '-'}${g?.excused ? '(excused)' : ''}${g?.override ? '(override)' : ''}${g?.criteria ? '(rubric)' : ''}`
          )
          .join(' ');
        console.log(
          `  response ${r.id.slice(0, 6)} status=${rd.status} score=${rd.score ?? '-'} scorePoints=${JSON.stringify(rd.scorePoints ?? null)} served=${(rd.servedQuestionIds ?? []).length} counted=${JSON.stringify(rd.countedChoices ?? null)}`
        );
        console.log(`    answered: ${answered.join(' ')}`);
        console.log(`    grading: ${grading || '(none)'}`);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
