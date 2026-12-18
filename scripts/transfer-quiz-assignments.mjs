/**
 * Move one teacher's assigned quizzes (assignment, answer key, live session
 * ownership, join codes, attempt ledger, student pointers) to another teacher,
 * keeping every assignment id so student responses and grading stay attached.
 *
 * Only handles quizzes both teachers hold through the same PLC sync group, and
 * classes both teachers have a ClassLink roster for. Anything else is skipped
 * and listed. Gradebook marks and columns are not moved; the script stops if
 * the source teacher has any.
 *
 * Usage:
 *   node scripts/transfer-quiz-assignments.mjs --from a@x --to b@x            # dry run
 *   node scripts/transfer-quiz-assignments.mjs --from a@x --to b@x --apply    # writes
 *   node scripts/transfer-quiz-assignments.mjs --from a@x --to b@x --project dev
 *   node scripts/transfer-quiz-assignments.mjs --from a@x --to b@x --skip id1,id2   # leave these behind
 *
 * Credentials: prod uses FIREBASE_SERVICE_ACCOUNT or scripts/service-account-key.json;
 * `--project dev` uses application-default credentials on spartboard-dev.
 * A JSON report with a full copy of every moved or changed doc is written to
 * scripts/output/ on every run. Re-running after a partial run finishes it.
 */

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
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
const fromEmail = flag('--from');
const toEmail = flag('--to');
const project = flag('--project') ?? 'prod';
const skipIds = new Set((flag('--skip') ?? '').split(',').filter(Boolean));

if (!fromEmail || !toEmail || fromEmail === toEmail) {
  console.error('Usage: --from <email> --to <email> [--apply] [--project dev]');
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
const auth = getAuth();
const now = Date.now();

const [fromUser, toUser] = await Promise.all([
  auth.getUserByEmail(fromEmail),
  auth.getUserByEmail(toEmail),
]);
const SRC = fromUser.uid;
const DST = toUser.uid;

const report = {
  project,
  apply,
  ranAt: new Date(now).toISOString(),
  from: { email: fromEmail, uid: SRC },
  to: { email: toEmail, uid: DST },
  moved: [],
  skipped: [],
  joinCodes: [],
  backup: {},
};

const outDir = join(__dirname, 'output');
const outPath = join(
  outDir,
  `transfer-quiz-assignments-${apply ? 'apply' : 'dry-run'}-${now}.json`
);
/** Writes the report and backup so far; runs before every commit. */
function save() {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2));
}

/** Keep a copy of a doc as it was before this run touched it. */
function backup(snap) {
  if (snap.exists && !(snap.ref.path in report.backup))
    report.backup[snap.ref.path] = snap.data();
}

async function readAll(col) {
  return (await db.collection(col).get()).docs;
}

for (const col of ['gradebook_marks', 'gradebook_columns']) {
  const n = (
    await db.collection(col).where('ownerUid', '==', SRC).count().get()
  ).data().count;
  if (n > 0) {
    console.error(
      `${fromEmail} has ${n} ${col} docs. This script does not move gradebook data. Stopping.`
    );
    process.exit(1);
  }
}

const srcQuizzes = new Map(
  (await readAll(`users/${SRC}/quizzes`)).map((d) => [d.id, d.data()])
);
const dstQuizByGroup = new Map();
for (const d of await readAll(`users/${DST}/quizzes`)) {
  const groupId = d.data().sync?.groupId;
  if (groupId) dstQuizByGroup.set(groupId, { id: d.id, ...d.data() });
}

const srcRosters = new Map(
  (await readAll(`users/${SRC}/rosters`)).map((d) => [d.id, d.data()])
);
const dstRosterByClass = new Map();
for (const d of await readAll(`users/${DST}/rosters`)) {
  const classId = d.data().classlinkClassId;
  if (classId) dstRosterByClass.set(classId, { id: d.id, name: d.data().name });
}
/** Source roster id -> the receiving teacher's roster for the same ClassLink class. */
function mapRosterId(rosterId) {
  const classId = srcRosters.get(rosterId)?.classlinkClassId;
  return classId ? dstRosterByClass.get(classId)?.id : undefined;
}

const dstAssignments = new Map(
  (await readAll(`users/${DST}/quiz_assignments`)).map((d) => [d.id, d.data()])
);
const assignments = await readAll(`users/${SRC}/quiz_assignments`);
const movedSessionIds = new Set();
const srcLedger = (
  await db
    .collection('quiz_attempt_ledger')
    .where('teacherUid', '==', SRC)
    .get()
).docs;

/** Copy every subcollection doc under `from` to the same relative path under `to`. */
async function copyTree(from, to, writes) {
  for (const col of await from.listCollections()) {
    for (const d of (await col.get()).docs) {
      backup(d);
      writes.push({
        op: 'set',
        ref: to.collection(col.id).doc(d.id),
        data: d.data(),
      });
      await copyTree(d.ref, to.collection(col.id).doc(d.id), writes);
    }
  }
}

async function commit(writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 400)) {
      if (w.op === 'set') batch.set(w.ref, w.data);
      else batch.update(w.ref, w.data);
    }
    await batch.commit();
  }
}

for (const doc of assignments) {
  const a = doc.data();
  const row = {
    id: doc.id,
    title: a.quizTitle ?? null,
    created: new Date(a.createdAt).toISOString().slice(0, 10),
  };
  const problems = [];
  if (skipIds.has(doc.id)) problems.push('left in place by --skip');

  const sessionRef = db.doc(`quiz_sessions/${doc.id}`);
  const sessionSnap = await sessionRef.get();
  const session = sessionSnap.data();
  if (!sessionSnap.exists) problems.push('no live session doc');
  else if (session.teacherUid !== SRC && session.teacherUid !== DST)
    problems.push('session is owned by someone else');
  if (session && session.status !== 'ended')
    problems.push(`session is still ${session.status}`);
  if (a.status === 'active') problems.push('assignment is still active');
  const existingCopy = dstAssignments.get(doc.id);
  const resumed = existingCopy?.transferredFrom?.uid === SRC;
  if (existingCopy && !resumed)
    problems.push('receiving teacher already has an assignment with this id');
  if (a.frozenDriveFileId || a.resolvedDriveFileId)
    problems.push('has a frozen quiz copy in the source Drive');
  if (Object.keys(a).some((k) => k.toLowerCase().includes('paper')))
    problems.push('has paper answer sheet data');

  const groupId =
    a.sync?.groupId ??
    srcQuizzes.get(a.quizId)?.sync?.groupId ??
    session?.syncGroupId;
  const dstQuiz = groupId ? dstQuizByGroup.get(groupId) : undefined;
  if (!dstQuiz)
    problems.push(
      'receiving teacher does not have this quiz through a shared PLC sync group'
    );

  const rosterIds = a.rosterIds ?? [];
  const mappedRosterIds = rosterIds.map(mapRosterId);
  if (mappedRosterIds.some((id) => !id))
    problems.push('receiving teacher has no roster for one of the classes');

  const responses = sessionSnap.exists
    ? (await sessionRef.collection('responses').get()).docs
    : [];
  row.responses = responses.length;
  row.graded = responses.filter(
    (r) => r.data().grading && Object.keys(r.data().grading).length > 0
  ).length;

  if (problems.length > 0) {
    report.skipped.push({ ...row, problems });
    continue;
  }

  const stamp = { uid: SRC, email: fromEmail, at: now };
  const remapAccess = (periodAccess) =>
    periodAccess &&
    Object.fromEntries(
      Object.entries(periodAccess).map(([classId, v]) => [
        classId,
        v && v.rosterId
          ? { ...v, rosterId: mapRosterId(v.rosterId) ?? v.rosterId }
          : v,
      ])
    );

  const newAssignment = {
    ...a,
    teacherUid: DST,
    teacherName: toUser.displayName ?? a.teacherName ?? null,
    quizId: dstQuiz.id,
    quizDriveFileId: dstQuiz.driveFileId,
    ...(a.rosterIds ? { rosterIds: mappedRosterIds } : {}),
    ...(a.periodAccess ? { periodAccess: remapAccess(a.periodAccess) } : {}),
    transferredFrom: stamp,
    updatedAt: now,
  };
  delete newAssignment.exportUrl;
  delete newAssignment.exportedResponseIds;
  delete newAssignment.exportedAttempts;

  const sessionPatch = {
    teacherUid: DST,
    quizId: dstQuiz.id,
    transferredFrom: stamp,
    ...(session.rosterIds
      ? { rosterIds: session.rosterIds.map((id) => mapRosterId(id) ?? id) }
      : {}),
    ...(session.periodAccess
      ? { periodAccess: remapAccess(session.periodAccess) }
      : {}),
  };

  const before = [];
  const after = [];
  backup(doc);
  backup(sessionSnap);
  const destRef = db.doc(`users/${DST}/quiz_assignments/${doc.id}`);
  before.push({ op: 'set', ref: destRef, data: newAssignment });
  await copyTree(doc.ref, destRef, before);
  const subDocs = before.length - 1;

  after.push({ op: 'update', ref: sessionRef, data: sessionPatch });

  const ledger = srcLedger.filter((l) => l.id.startsWith(`${doc.id}__`));
  for (const l of ledger) {
    backup(l);
    after.push({ op: 'update', ref: l.ref, data: { teacherUid: DST } });
  }

  let pointers = 0;
  const studentUids = [
    ...new Set(responses.map((r) => r.data().studentUid).filter(Boolean)),
  ];
  for (let i = 0; i < studentUids.length; i += 100) {
    const refs = studentUids
      .slice(i, i + 100)
      .map((uid) => db.doc(`student_assignments/${uid}/items/${doc.id}`));
    for (const p of await db.getAll(...refs)) {
      if (p.exists && p.data().teacherUid === SRC) {
        backup(p);
        after.push({ op: 'update', ref: p.ref, data: { teacherUid: DST } });
        pointers++;
      }
    }
  }

  const keySnap = await doc.ref.collection('key').doc('answers').get();
  const syncedSnap = await db.doc(`synced_quizzes/${groupId}`).get();
  const syncedIds = new Set(
    (syncedSnap.data()?.questions ?? []).map((q) => q.id)
  );
  const keyIds = (keySnap.data()?.questions ?? []).map((q) => q.id);
  const gradedIds = new Set(
    responses.flatMap((r) => Object.keys(r.data().grading ?? {}))
  );
  const unknownQuestionIds = [...new Set([...keyIds, ...gradedIds])].filter(
    (id) => !syncedIds.has(id)
  );

  Object.assign(row, {
    quiz: `${a.quizId} -> ${dstQuiz.id}`,
    rosters: rosterIds.map(
      (id) =>
        `${srcRosters.get(id)?.name} -> ${dstRosterByClass.get(srcRosters.get(id)?.classlinkClassId)?.name}`
    ),
    answerKey: keySnap.exists,
    assignmentSubDocs: subDocs,
    ledgerRows: ledger.length,
    studentPointers: pointers,
    questionIdsMissingFromSharedQuiz: unknownQuestionIds,
    droppedExportLink: !!a.exportUrl,
    resumedPartialRun: resumed,
  });

  if (apply) {
    save();
    await commit(before);
    await commit(after);
    await db.recursiveDelete(doc.ref);
  }
  movedSessionIds.add(doc.id);
  report.moved.push(row);
}

for (const code of (
  await db.collection('quiz_join_codes').where('teacherUid', '==', SRC).get()
).docs) {
  const pointers = (await code.ref.collection('sessions').get()).docs;
  const moving = pointers.filter((p) => movedSessionIds.has(p.id));
  const allMove = pointers.length > 0 && moving.length === pointers.length;
  const writes = moving.map((p) => {
    backup(p);
    return { op: 'update', ref: p.ref, data: { teacherUid: DST } };
  });
  if (allMove) {
    backup(code);
    writes.push({ op: 'update', ref: code.ref, data: { teacherUid: DST } });
  }
  if (apply) {
    save();
    await commit(writes);
  }
  report.joinCodes.push({
    code: code.id,
    sessions: pointers.length,
    sessionsMoved: moving.length,
    ownerMoved: allMove,
  });
}

save();

const { backup: saved, ...summary } = report;
console.log(JSON.stringify(summary, null, 2));
console.log(
  `\n${apply ? 'APPLIED' : 'DRY RUN, nothing written'}: ${report.moved.length} to move, ${report.skipped.length} skipped.`
);
console.log(
  `Backup of ${Object.keys(saved).length} docs and full report: ${outPath}`
);
