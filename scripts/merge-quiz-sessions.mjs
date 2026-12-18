/**
 * Fold several launches of the same quiz, owned by one teacher, into one
 * assignment without dropping any student answer.
 *
 * A student who answered in only one launch is copied across as they are. A
 * student who answered in two keeps one answer (the graded one, else the longer
 * one, else the later one). The other is dropped from the app and kept only in
 * the backup file, unless `--keep-earlier` saves it as a closed earlier attempt
 * that Results shows under the same student.
 *
 * Two steps, so the sources stay intact until the copy is checked:
 *   node scripts/merge-quiz-sessions.mjs --owner t@x --into ID --from ID1,ID2            # dry run
 *   node scripts/merge-quiz-sessions.mjs --owner t@x --into ID --from ID1,ID2 --apply    # copy in
 *   node scripts/merge-quiz-sessions.mjs --owner t@x --into ID --from ID1,ID2 --delete-sources
 * Add `--project dev` for spartboard-dev (application-default credentials).
 *
 * `--delete-sources` re-checks that every source answer is in the target, then
 * deletes the source sessions, assignments, attempt ledgers and join codes.
 * Every doc changed or deleted is saved to scripts/output/ first. Re-running
 * `--apply` skips students already copied.
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const apply = args.includes('--apply');
const deleteSources = args.includes('--delete-sources');
const keepEarlier = args.includes('--keep-earlier');
const ownerEmail = flag('--owner');
const targetId = flag('--into');
const sourceIds = (flag('--from') ?? '').split(',').filter(Boolean);
const project = flag('--project') ?? 'prod';

if (
  !ownerEmail ||
  !targetId ||
  sourceIds.length === 0 ||
  sourceIds.includes(targetId) ||
  (apply && deleteSources)
) {
  console.error(
    'Usage: --owner <email> --into <sessionId> --from <id,id> [--apply | --delete-sources] [--project dev]'
  );
  process.exit(1);
}

if (project === 'dev') {
  initializeApp({
    credential: applicationDefault(),
    projectId: 'spartboard-dev',
  });
} else {
  const fromEnv = process.env.FIREBASE_SERVICE_ACCOUNT;
  const keyPath = join(__dirname, 'service-account-key.json');
  if (!fromEnv && !existsSync(keyPath)) {
    console.error(
      'No credentials: set FIREBASE_SERVICE_ACCOUNT or add scripts/service-account-key.json'
    );
    process.exit(1);
  }
  initializeApp({
    credential: cert(
      fromEnv ? JSON.parse(fromEnv) : JSON.parse(readFileSync(keyPath, 'utf8'))
    ),
  });
}

const db = getFirestore();
const now = Date.now();
const OWNER = (await getAuth().getUserByEmail(ownerEmail)).uid;
const report = {
  project,
  mode: deleteSources ? 'delete-sources' : apply ? 'apply' : 'dry-run',
  ranAt: new Date(now).toISOString(),
  owner: ownerEmail,
  into: targetId,
  from: sourceIds,
  sources: [],
  backup: {},
};

function fail(msg) {
  console.error(`STOPPED: ${msg}`);
  if (apply || deleteSources) save();
  process.exit(1);
}
function backup(snap) {
  if (snap.exists && !(snap.ref.path in report.backup))
    report.backup[snap.ref.path] = snap.data();
}
const sessionRef = (id) => db.doc(`quiz_sessions/${id}`);
const assignmentRef = (id) => db.doc(`users/${OWNER}/quiz_assignments/${id}`);
const ledgerRef = (sessionId, key) =>
  db.doc(`quiz_attempt_ledger/${sessionId}__${key}`);
const isGraded = (r) => !!r.grading && Object.keys(r.grading).length > 0;
const answerText = (r) =>
  (r.answers ?? [])
    .map((a) =>
      typeof a.answer === 'string' ? a.answer : JSON.stringify(a.answer ?? '')
    )
    .join('');
const answersKey = (r) =>
  JSON.stringify(
    (r.answers ?? []).map((a) => [a.questionId, a.answer ?? null])
  );

/** True when `a` should be the current attempt over `b`. */
function beats(a, b) {
  if (isGraded(a) !== isGraded(b)) return isGraded(a);
  const la = answerText(a).length;
  const lb = answerText(b).length;
  if (la !== lb) return la > lb;
  return (a.submittedAt ?? 0) >= (b.submittedAt ?? 0);
}

async function loadSession(id) {
  const [session, assignment, key] = await Promise.all([
    sessionRef(id).get(),
    assignmentRef(id).get(),
    assignmentRef(id).collection('key').doc('answers').get(),
  ]);
  if (!session.exists) fail(`session ${id} not found`);
  if (!assignment.exists) fail(`${ownerEmail} has no assignment ${id}`);
  const s = session.data();
  if (s.teacherUid !== OWNER)
    fail(`session ${id} is not owned by ${ownerEmail}`);
  if (s.status !== 'ended') fail(`session ${id} is ${s.status}, not ended`);
  if (s.scorePublishedAt || assignment.data().scorePublishedAt)
    fail(`session ${id} has published scores`);
  const responses = (await sessionRef(id).collection('responses').get()).docs;
  for (const r of responses) {
    const d = r.data();
    if (d.status !== 'completed')
      fail(`session ${id} has a response that is ${d.status}`);
    if ((d.completedAttempts ?? 0) > 1 && !d.mergedSessions)
      fail(`session ${id} already has a student with several attempts`);
  }
  if (
    (await sessionRef(id).collection('archived_responses').count().get()).data()
      .count > 0
  )
    fail(`session ${id} has removed-student copies`);
  return {
    id,
    session,
    assignment,
    responses,
    questionIds: JSON.stringify(
      (key.data()?.questions ?? []).map((q) => q.id).sort()
    ),
  };
}

/** The saved copy of a response's one finished attempt, renumbered. */
async function attemptDoc(sessionId, key, live, n, closed) {
  const snap = await sessionRef(sessionId)
    .collection('responses')
    .doc(key)
    .collection('attempts')
    .doc('1')
    .get();
  const base = snap.exists ? snap.data() : { ...live, eventAt: now };
  const {
    completedAttempts: _c,
    status: _s,
    unlocked: _u,
    lastWriteAt: _l,
    mergedSessions: _m,
    ...copy
  } = base;
  return { ...copy, n, ...(closed ? { closed: true } : {}) };
}
async function scoreEntry(sessionId, key, n) {
  const snap = await sessionRef(sessionId)
    .collection('attemptScores')
    .doc(key)
    .get();
  const entry = (snap.data()?.attempts ?? [])[0];
  return entry ? { ...entry, n } : null;
}

const target = await loadSession(targetId);
const sources = [];
for (const id of sourceIds) sources.push(await loadSession(id));
for (const s of sources) {
  if (s.questionIds !== target.questionIds)
    fail(`session ${s.id} does not have the same questions as the target`);
}
const targetSession = sessionRef(targetId);

if (deleteSources) {
  const missing = [];
  for (const s of sources) {
    for (const r of s.responses) {
      const live = await targetSession.collection('responses').doc(r.id).get();
      const attempts = (await live.ref.collection('attempts').get()).docs.map(
        (d) => d.data()
      );
      const want = answersKey(r.data());
      if (
        live.exists &&
        live.data().mergedSessions?.includes(s.id) &&
        answersKey(live.data()) !== want &&
        beats(live.data(), r.data())
      )
        continue;
      const found =
        live.exists &&
        (answersKey(live.data()) === want ||
          attempts.some((a) => answersKey(a) === want));
      const gradeKept =
        !isGraded(r.data()) ||
        [live.data(), ...attempts].some(
          (a) =>
            a &&
            answersKey(a) === want &&
            JSON.stringify(a.grading) === JSON.stringify(r.data().grading)
        );
      if (!found || !gradeKept) missing.push(`${s.id}/${r.id.slice(-6)}`);
    }
  }
  if (missing.length > 0)
    fail(
      `${missing.length} source answers are not in the target yet: ${missing.slice(0, 10).join(', ')}`
    );

  async function walk(ref) {
    backup(await ref.get());
    for (const c of await ref.listCollections())
      for (const d of (await c.get()).docs) await walk(d.ref);
  }
  for (const s of sources) {
    const ledgers = (
      await db.getAll(
        ...s.responses.map((r) => ledgerRef(s.id, r.id)),
        ledgerRef(s.id, '_')
      )
    ).filter((l) => l.exists);
    const code = s.session.data().code;
    const codeRef = code ? db.doc(`quiz_join_codes/${code}`) : null;
    const pointers = codeRef
      ? (await codeRef.collection('sessions').get()).docs
      : [];
    await walk(sessionRef(s.id));
    await walk(assignmentRef(s.id));
    ledgers.forEach(backup);
    pointers.forEach(backup);
    if (codeRef) backup(await codeRef.get());
    report.sources.push({
      id: s.id,
      responsesDeleted: s.responses.length,
      ledgersDeleted: ledgers.length,
      joinCode: code ?? null,
    });
  }
  save();
  for (const s of sources) {
    const code = s.session.data().code;
    await db.recursiveDelete(sessionRef(s.id));
    await db.recursiveDelete(assignmentRef(s.id));
    for (const r of s.responses) await ledgerRef(s.id, r.id).delete();
    if (code) {
      const codeRef = db.doc(`quiz_join_codes/${code}`);
      const pointers = (await codeRef.collection('sessions').get()).docs;
      if (pointers.every((p) => p.id === s.id))
        await db.recursiveDelete(codeRef);
      else await codeRef.collection('sessions').doc(s.id).delete();
    }
  }
  await targetSession.update({
    mergedFrom: FieldValue.arrayUnion(...sourceIds),
  });
  finish();
}

const inTarget = new Map(
  target.responses.map((r) => [r.id, { data: r.data(), sessionId: targetId }])
);
let ops = [];
async function flush(force) {
  if (!apply) {
    ops = [];
    return;
  }
  if (!force && ops.length < 300) return;
  save();
  for (let i = 0; i < ops.length; i += 450) {
    const batch = db.batch();
    for (const [ref, data] of ops.slice(i, i + 450)) {
      if (data === null) batch.delete(ref);
      else batch.set(ref, data);
    }
    await batch.commit();
  }
  ops = [];
}

for (const s of sources) {
  const row = {
    id: s.id,
    responses: s.responses.length,
    copied: 0,
    answeredTwice: 0,
    alreadyDone: 0,
    kept: [],
  };
  for (const r of s.responses) {
    const key = r.id;
    const incoming = r.data();
    const existing = inTarget.get(key);
    const liveRef = targetSession.collection('responses').doc(key);
    if (existing?.data.mergedSessions?.includes(s.id)) {
      row.alreadyDone++;
      continue;
    }
    const history = (await r.ref.collection('history').get()).docs;
    const srcLedger = await ledgerRef(s.id, key).get();
    const tgtLedger = await ledgerRef(targetId, key).get();
    const stamp = [...(existing?.data.mergedSessions ?? []), s.id];
    const student = [];

    if (!existing) {
      student.push([liveRef, { ...incoming, mergedSessions: stamp }]);
      student.push([
        liveRef.collection('attempts').doc('1'),
        await attemptDoc(s.id, key, incoming, 1, false),
      ]);
      const entry = await scoreEntry(s.id, key, 1);
      if (entry)
        student.push([
          targetSession.collection('attemptScores').doc(key),
          {
            sessionId: targetId,
            studentUid: incoming.studentUid,
            attempts: [entry],
            updatedAt: now,
          },
        ]);
      student.push([
        targetSession.collection('seats').doc(key),
        { responseKey: key },
      ]);
      if (srcLedger.exists)
        student.push([
          ledgerRef(targetId, key),
          { ...srcLedger.data(), lastSessionId: targetId },
        ]);
      inTarget.set(key, {
        data: { ...incoming, mergedSessions: stamp },
        sessionId: s.id,
      });
      row.copied++;
    } else {
      if (
        (existing.data.completedAttempts ?? 0) > 1 ||
        (keepEarlier && existing.data.mergedSessions)
      )
        fail(
          `student …${key.slice(-6)} answered in three launches; not handled`
        );
      const incomingWins = beats(incoming, existing.data);
      const winner = incomingWins
        ? { data: incoming, sessionId: s.id }
        : existing;
      const loser = incomingWins
        ? existing
        : { data: incoming, sessionId: s.id };
      backup(await liveRef.get());
      backup(await liveRef.collection('attempts').doc('1').get());
      backup(await targetSession.collection('attemptScores').doc(key).get());
      backup(tgtLedger);
      const { mergedSessions: _m, ...winnerData } = winner.data;
      if (keepEarlier) {
        student.push([
          liveRef,
          { ...winnerData, completedAttempts: 2, mergedSessions: stamp },
        ]);
        student.push([
          liveRef.collection('attempts').doc('1'),
          await attemptDoc(loser.sessionId, key, loser.data, 1, true),
        ]);
        student.push([
          liveRef.collection('attempts').doc('2'),
          await attemptDoc(winner.sessionId, key, winner.data, 2, false),
        ]);
        const entries = [
          await scoreEntry(loser.sessionId, key, 1),
          await scoreEntry(winner.sessionId, key, 2),
        ].filter(Boolean);
        student.push([
          targetSession.collection('attemptScores').doc(key),
          {
            sessionId: targetId,
            studentUid: incoming.studentUid,
            attempts: entries,
            updatedAt: now,
          },
        ]);
        const ledger = tgtLedger.exists
          ? tgtLedger.data()
          : srcLedger.exists
            ? srcLedger.data()
            : null;
        if (ledger) {
          student.push([
            ledgerRef(targetId, key),
            {
              ...ledger,
              completedAttempts: 2,
              lastAttemptAt: Math.max(
                tgtLedger.data()?.lastAttemptAt ?? 0,
                srcLedger.data()?.lastAttemptAt ?? 0
              ),
              lastSessionId: targetId,
            },
          ]);
        }
        inTarget.set(key, {
          data: { ...winnerData, completedAttempts: 2, mergedSessions: stamp },
          sessionId: targetId,
        });
      } else if (incomingWins) {
        for (const h of (await liveRef.collection('history').get()).docs) {
          backup(h);
          student.push([h.ref, null]);
        }
        student.push([liveRef, { ...winnerData, mergedSessions: stamp }]);
        student.push([
          liveRef.collection('attempts').doc('1'),
          await attemptDoc(s.id, key, incoming, 1, false),
        ]);
        const entry = await scoreEntry(s.id, key, 1);
        if (entry)
          student.push([
            targetSession.collection('attemptScores').doc(key),
            {
              sessionId: targetId,
              studentUid: incoming.studentUid,
              attempts: [entry],
              updatedAt: now,
            },
          ]);
        if (srcLedger.exists)
          student.push([
            ledgerRef(targetId, key),
            { ...srcLedger.data(), lastSessionId: targetId },
          ]);
        inTarget.set(key, {
          data: { ...winnerData, mergedSessions: stamp },
          sessionId: s.id,
        });
      } else {
        student.push([liveRef, { ...winnerData, mergedSessions: stamp }]);
        inTarget.set(key, {
          data: { ...winnerData, mergedSessions: stamp },
          sessionId: existing.sessionId,
        });
      }
      row.answeredTwice++;
      row.kept.push({
        student: `…${key.slice(-6)}`,
        kept: `${winner.sessionId.slice(0, 6)} graded=${isGraded(winner.data)} chars=${answerText(winner.data).length}`,
        [keepEarlier ? 'earlierAttempt' : 'dropped']:
          `${loser.sessionId.slice(0, 6)} graded=${isGraded(loser.data)} chars=${answerText(loser.data).length}`,
      });
    }
    const dropIncoming =
      existing && !keepEarlier && !beats(incoming, existing.data);
    if (!dropIncoming)
      for (const h of history)
        student.push([liveRef.collection('history').doc(h.id), h.data()]);
    if (ops.length + student.length > 450) await flush(true);
    ops.push(...student);
    await flush(false);
  }
  await flush(true);
  report.sources.push(row);
}
report.targetBefore = target.responses.length;
report.targetAfter = inTarget.size;
save();
finish();

function save() {
  const outDir = join(__dirname, 'output');
  mkdirSync(outDir, { recursive: true });
  report.outPath = join(
    outDir,
    `merge-quiz-sessions-${report.mode}-${now}.json`
  );
  writeFileSync(report.outPath, JSON.stringify(report, null, 2));
}
function finish() {
  const { backup: saved, ...summary } = report;
  console.log(JSON.stringify(summary, null, 2));
  console.log(
    `\n${report.mode.toUpperCase()}${report.mode === 'dry-run' ? ', nothing written' : ''}. Backup of ${Object.keys(saved).length} docs: ${report.outPath}`
  );
  process.exit(0);
}
