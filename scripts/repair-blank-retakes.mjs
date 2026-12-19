/**
 * Puts a student's last answered quiz attempt back where a blank retake replaced it, for retakes
 * submitted before the quizAttemptHistory fix. Same rules as restoreEarlierAttempt in
 * functions/src/quizAttemptHistory.ts: only blank attempts are ever dropped.
 *
 * Usage:
 *   node scripts/repair-blank-retakes.mjs --project spartboard-dev            # dry run
 *   node scripts/repair-blank-retakes.mjs --project spartboard-dev --apply
 *   ... --session <quizSessionId>      # only this session (repeatable)
 *   ... --teacher <teacherUid>         # only this teacher's sessions
 *   ... --teacher-email <email or prefix>
 * Cloud sessions: scripts/cloud-run.sh scripts/repair-blank-retakes.mjs --project spartboard-dev
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const COPIED_FIELDS = [
  'studentUid',
  'pin',
  'classPeriod',
  'classId',
  'joinedAt',
  'attemptStartedAt',
  'answers',
  'servedQuestionIds',
  'submittedAt',
  'turnIn',
  'autoSubmitted',
  'timeUp',
  'score',
  'grading',
  'tabSwitchWarnings',
  'tabExits',
  'artifactArchive',
  'preSyncVersion',
  'countedChoices',
  'paperBatchId',
  'paperWrittenBatchId',
];
const KEPT_ON_RESTORE = new Set([
  'studentUid',
  'pin',
  'classPeriod',
  'classId',
  'joinedAt',
  'artifactArchive',
]);
const GRADE_INDEX = 'grade_index';
const GRADE_INDEX_QUEUE = 'grade_index_sessions';
const GRADE_INDEX_SETTINGS_PATH = 'admin_settings/gradebook_index';

/** Mirrors attemptHasAnswers in functions/src/quizAttemptHistory.ts. */
export function attemptHasAnswers(d) {
  const answers = d?.answers;
  if (!Array.isArray(answers)) return false;
  return answers.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.unresponded) return false;
    if (entry.paperTranscript !== undefined) return true;
    if (Array.isArray(entry.artifacts) && entry.artifacts.length > 0)
      return true;
    return typeof entry.answer === 'string' && entry.answer.trim() !== '';
  });
}

/** Which saved attempt comes back and which blank copies go, or null when nothing needs repair. */
export function planRestore(live, copies) {
  if (!live || live.status !== 'completed' || attemptHasAnswers(live))
    return null;
  const sorted = copies
    .map((c) => ({ ...c, n: Number(c.data?.n) || Number(c.id) || 0 }))
    .sort((a, b) => b.n - a.n);
  const keep = sorted.find(
    (c) => c.data?.closed === true && attemptHasAnswers(c.data)
  );
  if (!keep) return null;
  const later = sorted.filter((c) => c.n > keep.n);
  if (later.some((c) => attemptHasAnswers(c.data))) return null;
  return { keep, later };
}

/** Mirrors restorePatch in functions/src/quizAttemptHistory.ts. */
export function restorePatch(copy, n, del) {
  const patch = { status: 'completed', unlocked: false, completedAttempts: n };
  for (const f of COPIED_FIELDS) {
    if (KEPT_ON_RESTORE.has(f)) continue;
    patch[f] = copy[f] !== undefined ? copy[f] : del;
  }
  patch.score = null;
  return patch;
}

const upTo = (raw, n) =>
  (Array.isArray(raw) ? raw : []).filter((a) => a.n <= n);

function parseArgs(argv) {
  const args = { apply: false, sessions: [], teacher: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--project') args.project = argv[++i];
    else if (a === '--session') args.sessions.push(argv[++i]);
    else if (a === '--teacher') args.teacher = argv[++i];
    else if (a === '--teacher-email') args.email = argv[++i];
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

/** Responses with a saved earlier attempt, as `quiz_sessions/{s}/responses/{key}` refs. */
async function responsesWithCopies(db, sessions) {
  const paths = new Set();
  if (sessions.length > 0) {
    for (const s of sessions) {
      const responses = await db
        .collection('quiz_sessions')
        .doc(s)
        .collection('responses')
        .get();
      for (const r of responses.docs) {
        const copies = await r.ref.collection('attempts').limit(1).get();
        if (!copies.empty) paths.add(r.ref.path);
      }
    }
  } else {
    const all = await db.collectionGroup('attempts').select().get();
    for (const d of all.docs) {
      const parts = d.ref.path.split('/');
      if (
        parts.length === 6 &&
        parts[0] === 'quiz_sessions' &&
        parts[2] === 'responses'
      )
        paths.add(parts.slice(0, 4).join('/'));
    }
  }
  return [...paths].sort().map((p) => db.doc(p));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.project) {
    console.log(
      'Usage: node scripts/repair-blank-retakes.mjs --project <id> [--session <id>]... [--teacher <uid> | --teacher-email <email or prefix>] [--apply]'
    );
    process.exit(args.help ? 0 : 1);
  }
  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();
  const del = FieldValue.delete();

  if (args.email) {
    const users = await db
      .collection('users')
      .where('email', '>=', args.email)
      .where('email', '<', `${args.email}\uf8ff`)
      .get();
    if (users.size !== 1) {
      console.error(
        `Expected one user with an email starting ${args.email}, found ${users.size}.`
      );
      process.exit(1);
    }
    args.teacher = users.docs[0].id;
    console.log(`Teacher ${users.docs[0].data().email} uid=${args.teacher}`);
  }
  if (args.teacher && args.sessions.length === 0) {
    const s = await db
      .collection('quiz_sessions')
      .where('teacherUid', '==', args.teacher)
      .get();
    args.sessions = s.docs.map((d) => d.id);
  }
  const refs = await responsesWithCopies(db, args.sessions);
  const sessionCache = new Map();
  const plans = [];
  for (const liveRef of refs) {
    const sessionRef = liveRef.parent.parent;
    if (!sessionCache.has(sessionRef.id))
      sessionCache.set(sessionRef.id, (await sessionRef.get()).data() ?? {});
    const session = sessionCache.get(sessionRef.id);
    if (args.teacher && session.teacherUid !== args.teacher) continue;
    const live = (await liveRef.get()).data();
    if (!live || live.status !== 'completed' || attemptHasAnswers(live))
      continue;
    const copies = (await liveRef.collection('attempts').get()).docs.map(
      (d) => ({ id: d.id, ref: d.ref, data: d.data() })
    );
    const plan = planRestore(live, copies);
    if (!plan) continue;
    plans.push({ liveRef, sessionId: sessionRef.id, session, live, plan });
  }

  console.log(
    `${args.project}: ${refs.length} responses with saved attempts, ${plans.length} with a blank retake over an answered attempt.`
  );
  for (const p of plans) {
    console.log(
      `  ${p.sessionId} "${p.session.quizTitle ?? p.session.title ?? ''}" teacher=${p.session.teacherUid ?? '?'}  response=${p.liveRef.id}  restore attempt ${p.plan.keep.n}, drop blank ${p.plan.later.map((c) => c.n).join(', ') || '(none)'}`
    );
  }
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to apply.');
    return;
  }

  const indexOn =
    (await db.doc(GRADE_INDEX_SETTINGS_PATH).get()).data()?.enabled === true;
  let restored = 0;
  let skipped = 0;
  let failed = 0;
  const dirty = new Set();
  for (const p of plans) {
    try {
      const outcome = await db.runTransaction(async (tx) => {
        const live = (await tx.get(p.liveRef)).data();
        const copies = (
          await tx.get(p.liveRef.collection('attempts'))
        ).docs.map((d) => ({ id: d.id, ref: d.ref, data: d.data() }));
        const plan = planRestore(live, copies);
        if (!plan) return 'skipped';
        const listRef = db
          .collection('quiz_sessions')
          .doc(p.sessionId)
          .collection('attemptScores')
          .doc(p.liveRef.id);
        const list = await tx.get(listRef);
        const studentUid =
          typeof live.studentUid === 'string' ? live.studentUid : '';
        let row = null;
        if (indexOn && studentUid) {
          for (const id of [
            `quiz__${p.sessionId}__${studentUid}`,
            `${p.sessionId}__${studentUid}`,
          ]) {
            const snap = await tx.get(db.collection(GRADE_INDEX).doc(id));
            if (snap.exists) {
              row = snap;
              break;
            }
          }
        }
        const now = Date.now();
        tx.update(p.liveRef, restorePatch(plan.keep.data, plan.keep.n, del));
        tx.update(plan.keep.ref, { closed: del, eventAt: now + 1 });
        for (const c of plan.later) tx.delete(c.ref);
        if (list.exists) {
          tx.update(listRef, {
            attempts: upTo(list.data()?.attempts, plan.keep.n),
            updatedAt: now,
          });
        }
        if (row && (row.data()?.kind ?? 'quiz') === 'quiz') {
          tx.update(row.ref, {
            attempts: upTo(row.data()?.attempts, plan.keep.n),
            updatedAt: now,
          });
        }
        return 'restored';
      });
      if (outcome === 'restored') {
        restored++;
        dirty.add(p.sessionId);
      } else skipped++;
    } catch (err) {
      failed++;
      console.error(`  ${p.liveRef.path}: ${err?.message ?? err}`);
    }
  }
  if (indexOn) {
    for (const sessionId of dirty) {
      await db
        .collection(GRADE_INDEX_QUEUE)
        .doc(`quiz__${sessionId}`)
        .set(
          { kind: 'quiz', sessionId, dirtyAt: Date.now(), retryAt: 0 },
          { merge: true }
        );
    }
  }
  console.log(
    `Restored ${restored} of ${plans.length}; ${skipped} changed since the scan and were left alone; ${failed} failed.`
  );
  if (failed > 0) process.exit(1);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
