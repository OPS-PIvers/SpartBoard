/**
 * Moves one class row's close on a quiz session and its assignment mirror. Dry run unless --apply.
 *
 * Usage:
 *   node scripts/set-class-close.mjs --project <id> --session <quiz session id> --close <period key>=<ISO time> [--close ...] [--apply]
 * Cloud sessions: scripts/cloud-run.sh scripts/set-class-close.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = { closes: [], apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--session') args.session = argv[++i];
    else if (a === '--close') {
      const [key, iso] = argv[++i].split('=');
      // An ISO time without a zone would be read in the machine's zone (UTC in cloud sessions).
      const zoned = /(Z|[+-]\d\d:\d\d)$/.test(iso ?? '');
      args.closes.push({ key, at: zoned ? Date.parse(iso) : NaN });
    } else if (a === '--apply') args.apply = true;
  }
  return args;
}

const credential = () =>
  process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault();
const when = (ms) =>
  typeof ms === 'number'
    ? new Date(ms).toLocaleString('en-US', { timeZone: 'America/Chicago' })
    : String(ms);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (
    !args.project ||
    !args.session ||
    args.closes.length === 0 ||
    args.closes.some((c) => !c.key || !Number.isFinite(c.at))
  ) {
    console.log(
      'Usage: node scripts/set-class-close.mjs --project <id> --session <id> --close <key>=<ISO> [--apply]'
    );
    process.exit(1);
  }
  initializeApp({ credential: credential(), projectId: args.project });
  const db = getFirestore();
  const sessionRef = db.collection('quiz_sessions').doc(args.session);
  const session = (await sessionRef.get()).data();
  if (!session) throw new Error('No such session.');
  const assignmentRef = db
    .collection('users')
    .doc(session.teacherUid)
    .collection('quiz_assignments')
    .doc(args.session);
  const assignment = (await assignmentRef.get()).data();
  const updates = [];
  for (const { key, at } of args.closes) {
    const row = session.periodAccess?.[key];
    if (!row) throw new Error(`No class row ${key}.`);
    console.log(
      `${row.label ?? key}: state=${row.state} closeAt ${when(row.closeAt)} -> ${when(at)}`
    );
    updates.push(new FieldPath('periodAccess', key, 'closeAt'), at);
  }
  if (!args.apply) {
    console.log('Dry run. Nothing written. Add --apply to write.');
    return;
  }
  const batch = db.batch();
  batch.update(sessionRef, ...updates);
  if (assignment?.periodAccess) batch.update(assignmentRef, ...updates);
  await batch.commit();
  console.log(`Written to the session${assignment ? ' and assignment' : ''}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
