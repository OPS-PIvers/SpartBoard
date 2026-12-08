/**
 * Re-reads a responses-only paper stack's scanned multiple choice answers through the teacher's editor order
 * (the order students lettered from), then stamps the stack so later scans and reprints agree. Dry run unless --apply.
 *
 * Usage:
 *   node scripts/repair-answers-only-letters.mjs --project <id> --teacher-uid <uid> --session <id> --order <file.json> [--apply]
 * --order: JSON { "<questionId>": ["option A", "option B", ...] } in the quiz editor's order.
 * Cloud sessions: scripts/cloud-run.sh scripts/repair-answers-only-letters.mjs ...
 */

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--project') args.project = argv[++i];
  else if (argv[i] === '--teacher-uid') args.teacher = argv[++i];
  else if (argv[i] === '--session') args.session = argv[++i];
  else if (argv[i] === '--order') args.order = argv[++i];
  else if (argv[i] === '--apply') args.apply = true;
}
if (!args.project || !args.teacher || !args.session || !args.order) {
  console.log(
    'Usage: node scripts/repair-answers-only-letters.mjs --project <id> --teacher-uid <uid> --session <id> --order <file.json> [--apply]'
  );
  process.exit(1);
}
const hash = (s) =>
  createHash('sha256').update(String(s)).digest('hex').slice(0, 10);
const editor = JSON.parse(readFileSync(args.order, 'utf8'));

initializeApp({
  credential: process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault(),
  projectId: args.project,
});
const db = getFirestore();

const sessionRef = db.collection('quiz_sessions').doc(args.session);
const session = (await sessionRef.get()).data();
if (!session || session.teacherUid !== args.teacher) {
  console.log('Session not found for this teacher.');
  process.exit(1);
}
const userRef = db.collection('users').doc(args.teacher);
const assignmentId =
  typeof session.assignmentId === 'string'
    ? session.assignmentId
    : sessionRef.id;
const key = (
  await userRef
    .collection('quiz_assignments')
    .doc(assignmentId)
    .collection('key')
    .doc('answers')
    .get()
).data();
const keyById = new Map((key?.questions ?? []).map((q) => [q.id, q]));
// The session doesn't record its stack; its paper responses do.
const all = await sessionRef.collection('responses').get();
const batchIds = [
  ...new Set(
    all.docs
      .map((r) => r.data().paperBatchId)
      .filter((b) => typeof b === 'string')
  ),
];
if (batchIds.length !== 1) {
  console.log(
    `Expected one paper stack on the session, found ${batchIds.length}.`
  );
  process.exit(1);
}
const batchId = batchIds[0];
const batchRef = userRef.collection('paper_batches').doc(String(batchId));
const batch = (await batchRef.get()).data();
if (!batch || batch.answersOnly !== true) {
  console.log('The session has no responses-only stack.');
  process.exit(1);
}
if (batch.editorLetters === true) {
  console.log('This stack already letters in editor order. Nothing to do.');
  process.exit(0);
}

// The editor order must hold exactly the recorded options, and only for multiple choice.
const nextOrder = { ...batch.choiceOrder };
for (const [qid, recorded] of Object.entries(batch.choiceOrder ?? {})) {
  const q = keyById.get(qid);
  if (!q || q.type !== 'MC') continue;
  const order = editor[qid];
  if (
    !Array.isArray(order) ||
    order.length !== recorded.length ||
    [...order].sort().join('\u0001') !== [...recorded].sort().join('\u0001')
  ) {
    console.log(
      `Question ${qid}: the editor order doesn't match the stack's options. Stopping.`
    );
    process.exit(1);
  }
  nextOrder[qid] = [...order];
}

const correct = (qid, text) => keyById.get(qid)?.correctAnswer === text;
const responses = {
  docs: all.docs.filter((r) => r.data().paperBatchId === batchId),
};
responses.size = responses.docs.length;
// Responses already re-read by an earlier, interrupted run; never re-read twice.
const done = new Set(Object.keys(batch.lettersRepaired ?? {}));
let changedAnswers = 0;
const writes = [];
for (const r of responses.docs) {
  if (done.has(r.id)) {
    console.log(`response #${hash(r.id)} already re-read`);
    continue;
  }
  const data = r.data();
  let before = 0;
  let after = 0;
  let changed = false;
  const answers = (data.answers ?? []).map((a) => {
    const recorded = batch.choiceOrder?.[a.questionId];
    if (correct(a.questionId, a.answer)) before++;
    if (!recorded || nextOrder[a.questionId] === recorded) {
      if (correct(a.questionId, a.answer)) after++;
      return a;
    }
    const i = recorded.indexOf(a.answer);
    const text = i >= 0 ? nextOrder[a.questionId][i] : a.answer;
    if (correct(a.questionId, text)) after++;
    if (text === a.answer) return a;
    changed = true;
    changedAnswers++;
    return { ...a, answer: text };
  });
  console.log(`response #${hash(r.id)} correct ${before} -> ${after}`);
  if (changed) writes.push({ id: r.id, ref: r.ref, answers });
}
console.log(
  `${responses.size} responses, ${writes.length} to update, ${changedAnswers} answers re-read.`
);
if (!args.apply) {
  console.log('Dry run. Nothing written. Add --apply to write.');
  process.exit(0);
}
// Each chunk records its responses on the stack in the same commit, so a rerun skips them.
for (let i = 0; i < writes.length; i += 200) {
  const wb = db.batch();
  const chunk = writes.slice(i, i + 200);
  for (const w of chunk) wb.update(w.ref, { answers: w.answers });
  const marks = chunk.flatMap((w) => [
    new FieldPath('lettersRepaired', w.id),
    true,
  ]);
  wb.update(batchRef, marks[0], marks[1], ...marks.slice(2));
  await wb.commit();
}
await batchRef.update({ choiceOrder: nextOrder, editorLetters: true });
console.log('Applied.');
process.exit(0);
