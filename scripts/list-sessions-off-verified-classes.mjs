import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';

/** Session collections whose class targets are checked against the owner's verified_classes list on write. */
export const SESSION_COLLECTIONS = [
  'quiz_sessions',
  'video_activity_sessions',
  'mini_app_sessions',
  'guided_learning_sessions',
  'activity_wall_sessions',
  'flashcard_sessions',
  'writing_assignment_sessions',
];

const OPERATOR_ORG_ID = 'orono';
const PAGE = 1000;
const GET_ALL_CHUNK = 100;
const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };

/** The class ids a session targets: `classIds` plus a non-empty legacy `classId`, as the rules count them. */
export function classTargets(data) {
  const ids = Array.isArray(data?.classIds)
    ? data.classIds.filter((id) => typeof id === 'string' && id !== '')
    : [];
  if (typeof data?.classId === 'string' && data.classId !== '') {
    ids.push(data.classId);
  }
  return [...new Set(ids)];
}

/** The uid that owns a session: `teacherUid`, or the `{uid}_` id prefix on an Activity Wall. */
export function sessionOwner(collection, id, data) {
  if (typeof data?.teacherUid === 'string' && data.teacherUid !== '') {
    return data.teacherUid;
  }
  if (collection === 'activity_wall_sessions' && id.includes('_')) {
    return id.slice(0, id.indexOf('_'));
  }
  return null;
}

/** Targets not on the owner's list; a district-qualified id (`{orgId}:{raw}`) also matches its raw id. A missing list leaves every target off. */
export function offListIds(targets, verifiedIds, orgId) {
  if (!verifiedIds) return [...targets];
  const prefix =
    typeof orgId === 'string' && orgId !== '' && orgId !== OPERATOR_ORG_ID
      ? `${orgId}:`
      : null;
  return targets.filter((id) => {
    if (verifiedIds.has(id)) return false;
    return !(
      prefix &&
      id.startsWith(prefix) &&
      verifiedIds.has(id.slice(prefix.length))
    );
  });
}

/** The verified id set from a `verified_classes/{uid}` doc's data, or null when the doc is missing. */
export function verifiedIdSet(data) {
  if (!data) return null;
  return new Set(
    Array.isArray(data.ids)
      ? data.ids.filter((id) => typeof id === 'string')
      : []
  );
}

/** One finding per session with a target off its owner's list. */
export function findOffList(sessions, listsByUid) {
  const found = [];
  for (const s of sessions) {
    const targets = classTargets(s.data);
    if (targets.length === 0) continue;
    const list = s.owner ? (listsByUid.get(s.owner) ?? null) : null;
    const missing = offListIds(targets, list, s.data?.orgId);
    if (missing.length === 0) continue;
    found.push({
      collection: s.collection,
      id: s.id,
      owner: s.owner,
      status: typeof s.data?.status === 'string' ? s.data.status : null,
      noList: list === null,
      missing,
    });
  }
  return found;
}

export function parseArgs(argv) {
  const args = { project: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') {
      const p = argv[++i] ?? null;
      args.project = p ? (PROJECTS[p] ?? p) : null;
    } else if (a === '--help' || a === '-h') args.help = true;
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
      return applicationDefault();
    }
  }
  return applicationDefault();
}

async function scanCollection(db, name) {
  const sessions = [];
  let last = null;
  for (;;) {
    let q = db
      .collection(name)
      .select('teacherUid', 'classId', 'classIds', 'status', 'orgId')
      .orderBy(FieldPath.documentId())
      .limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    for (const d of snap.docs) {
      const data = d.data();
      sessions.push({
        collection: name,
        id: d.id,
        owner: sessionOwner(name, d.id, data),
        data,
      });
    }
    if (snap.size < PAGE) return sessions;
    last = snap.docs[snap.docs.length - 1];
  }
}

async function loadLists(db, uids) {
  const byUid = new Map();
  const list = [...new Set(uids)];
  for (let i = 0; i < list.length; i += GET_ALL_CHUNK) {
    const refs = list
      .slice(i, i + GET_ALL_CHUNK)
      .map((uid) => db.doc(`verified_classes/${uid}`));
    for (const snap of await db.getAll(...refs, { fieldMask: ['ids'] })) {
      byUid.set(snap.id, verifiedIdSet(snap.exists ? snap.data() : null));
    }
  }
  return byUid;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.project) {
    console.log(
      'Usage: node scripts/list-sessions-off-verified-classes.mjs --project dev|prod|<id>\nRead-only: lists sessions targeting a class id missing from the owner verified_classes list.'
    );
    process.exit(args.help ? 0 : 1);
  }

  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();

  const sessions = [];
  for (const name of SESSION_COLLECTIONS) {
    sessions.push(...(await scanCollection(db, name)));
  }
  const owners = sessions
    .filter((s) => s.owner && classTargets(s.data).length > 0)
    .map((s) => s.owner);
  const lists = await loadLists(db, owners);
  const found = findOffList(sessions, lists);

  for (const name of SESSION_COLLECTIONS) {
    const scanned = sessions.filter((s) => s.collection === name).length;
    const off = found.filter((f) => f.collection === name);
    console.log(
      `${name}: ${scanned} scanned, ${off.length} target a class off the owner's list (${off.filter((f) => f.noList).length} with no list)`
    );
    for (const f of off) {
      console.log(
        `  ${f.collection}/${f.id}  owner ${f.owner ? `${f.owner.slice(0, 8)}…` : 'unknown'}  status ${f.status ?? '-'}  ${f.noList ? 'no list' : `off list: ${f.missing.join(', ')}`}`
      );
    }
  }
  const ownersOff = new Set(found.map((f) => f.owner ?? '?'));
  console.log(
    `${args.project}: ${found.length} sessions from ${ownersOff.size} owners target a class off the owner's list. Read-only: nothing changed.`
  );
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
