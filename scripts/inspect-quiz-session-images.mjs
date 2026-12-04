/**
 * Read-only: for a teacher's recent quiz sessions, prints one question's picture and stimulus URLs as students receive them.
 * No student names or answers. Writes nothing.
 *
 * Usage:
 *   node scripts/inspect-quiz-session-images.mjs --project <id> --teacher-email <prefix> [--since YYYY-MM-DD] [--question N]
 * Cloud sessions: scripts/cloud-run.sh scripts/inspect-quiz-session-images.mjs ...
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') args.project = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
    else if (a === '--since') args.since = argv[++i];
    else if (a === '--question') args.question = Number(argv[++i]);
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

function urls(obj, path = '', out = []) {
  if (typeof obj === 'string') {
    if (/^(https?:|data:|gs:)/.test(obj))
      out.push(`${path} = ${obj.length > 160 ? obj.slice(0, 160) + '…' : obj}`);
    else if (/image|url|drive/i.test(path) && obj === '')
      out.push(`${path} = (empty)`);
  } else if (Array.isArray(obj))
    obj.forEach((v, i) => urls(v, `${path}[${i}]`, out));
  else if (obj && typeof obj === 'object')
    for (const [k, v] of Object.entries(obj))
      urls(v, path ? `${path}.${k}` : k, out);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project || !args.email) {
    console.log(
      'Usage: --project <id> --teacher-email <prefix> [--since YYYY-MM-DD] [--question N]'
    );
    process.exit(1);
  }
  const envProject = process.env.GOOGLE_CLOUD_PROJECT;
  if (envProject && envProject !== args.project) {
    console.log(
      `--project ${args.project} does not match the environment's ${envProject}.`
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
  if (users.empty)
    return console.log(`No user with an email starting ${args.email}.`);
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
      let qs = d.publicQuestions ?? [];
      let stimuli = d.stimuli ?? [];
      if (!qs.length) {
        const c = await s.ref.collection('content').doc('questions').get();
        if (c.exists) {
          qs = c.data().publicQuestions ?? [];
          stimuli = c.data().stimuli ?? stimuli;
        }
      }
      console.log(
        `\nquiz_sessions/${s.id} "${d.quizTitle ?? ''}" status=${d.status} created=${when(d.createdAt)} questions=${qs.length} stimuli=${stimuli.length}`
      );
      const pick = args.question
        ? [[args.question - 1, qs[args.question - 1]]]
        : qs.map((q, i) => [i, q]);
      for (const [i, q] of pick) {
        if (!q) {
          console.log(`  Q${i + 1}: (none)`);
          continue;
        }
        const found = urls({ ...q, rubricSnapshot: undefined });
        const sids = q.stimulusIds ?? [];
        if (!args.question && !found.length && !sids.length) continue;
        console.log(
          `  Q${i + 1} [${q.type}] "${String(q.text ?? '')
            .slice(0, 120)
            .replace(/\s+/g, ' ')}"`
        );
        for (const f of found) console.log(`    ${f}`);
        for (const id of sids) {
          const st = stimuli.find((x) => x.id === id);
          console.log(
            st
              ? `    stimulus ${id} type=${st.type} placement=${st.placement ?? '-'} driveFileId=${st.driveFileId ?? '-'} url=${st.url || '(empty)'}`
              : `    stimulus ${id} MISSING from session stimuli`
          );
        }
        const imgTags = String(q.text ?? '').match(/<img[^>]*>/g) ?? [];
        for (const tag of imgTags)
          console.log(`    inline ${tag.slice(0, 200)}`);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
