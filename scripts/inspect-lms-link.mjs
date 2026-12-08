// Read-only: why a quiz session does or doesn't offer Push to Schoology. Prints LMS fields only, no names.
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const a = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--project') a.project = argv[++i];
  else if (argv[i] === '--teacher-uid') a.uid = argv[++i];
  else if (argv[i] === '--session') a.session = argv[++i];
}
initializeApp({
  credential: process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault(),
  projectId: a.project,
});
const db = getFirestore();
const pick = (o, keys) =>
  Object.fromEntries(
    keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]])
  );
const KEYS = [
  'status',
  'endedAt',
  'paper',
  'paperBatchId',
  'rosterIds',
  'classIds',
  'ltiAttachment',
  'ltiToolColumn',
  'classroomAttachments',
  'classroomAttachment',
  'updatedAt',
];
const s = (await db.collection('quiz_sessions').doc(a.session).get()).data();
const u = db.collection('users').doc(a.uid);
const asg = (
  await u
    .collection('quiz_assignments')
    .doc(s?.assignmentId ?? a.session)
    .get()
).data();
console.log('session', JSON.stringify(pick(s, KEYS)));
console.log('assignment', JSON.stringify(pick(asg, KEYS)));
const rosters = await u.collection('rosters').get();
for (const r of rosters.docs) {
  const d = r.data();
  console.log(
    'roster',
    r.id,
    JSON.stringify({
      linked: !!d.ltiContextId,
      classlink: !!d.classlinkClassId,
    })
  );
}
const paper = await db
  .collection('quiz_sessions')
  .doc(a.session)
  .collection('responses')
  .limit(3)
  .get();
for (const r of paper.docs)
  console.log(
    'response has studentUid',
    !!r.data().studentUid,
    'paperBatchId',
    !!r.data().paperBatchId
  );
process.exit(0);
