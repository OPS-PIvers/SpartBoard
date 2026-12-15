// Read-only: why a teacher's session create is refused. Prints ids, counts, flags and class names; no student data.
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const argv = process.argv.slice(2);
const email = argv[argv.indexOf('--email') + 1]?.toLowerCase();
if (!argv.includes('--email') || !email) {
  console.error(
    'Usage: inspect-assign-class-access.mjs --email <teacher email>'
  );
  process.exit(1);
}
initializeApp({
  credential: process.env.FIREBASE_SERVICE_ACCOUNT
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
    : applicationDefault(),
});
const db = getFirestore();
const since = Date.now() - 3 * 24 * 60 * 60 * 1000;

const users = await db
  .collection('users')
  .where('email', '==', email)
  .select()
  .get();
console.log('user docs', users.size);
const uid = users.docs[0]?.id;
const member = (
  await db.doc(`organizations/orono/members/${email}`).get()
).data();
console.log(
  'member',
  JSON.stringify({
    exists: !!member,
    status: member?.status,
    roleId: member?.roleId,
  })
);
const fill = (
  await db.doc('admin_settings/verified_classes_fill').get()
).data();
console.log('verified_classes_fill', JSON.stringify(fill ?? null));
if (!uid) process.exit(0);
const vc = (await db.doc(`verified_classes/${uid}`).get()).data();
const ids = new Set(vc?.ids ?? []);
console.log(
  'verified_classes',
  JSON.stringify({
    exists: !!vc,
    ids: vc?.ids?.length ?? 0,
    classlink: vc?.classlink?.length ?? 0,
    lms: vc?.lms?.length ?? 0,
    classlinkAt: vc?.classlinkAt
      ? new Date(vc.classlinkAt).toISOString()
      : null,
    refreshedAt: vc?.refreshedAt
      ? new Date(vc.refreshedAt).toISOString()
      : null,
    updatedAt: vc?.updatedAt ? new Date(vc.updatedAt).toISOString() : null,
  })
);
console.log('verified ids', JSON.stringify(vc?.ids ?? []));
const rosters = await db.collection(`users/${uid}/rosters`).get();
for (const r of rosters.docs) {
  const d = r.data();
  const cid = d.classlinkClassId || d.testClassId || null;
  const at = (v) =>
    typeof v === 'number'
      ? new Date(v).toISOString()
      : (v?.toDate?.().toISOString() ?? null);
  console.log(
    'roster',
    r.id,
    JSON.stringify({
      name: d.name,
      classId: cid,
      onList: cid ? ids.has(cid) : null,
      createdAt: at(d.createdAt),
      syncedAt: at(d.classlinkSyncedAt ?? d.lastSyncedAt ?? d.updatedAt),
      keys: Object.keys(d).sort(),
    })
  );
}
for (const coll of [
  'mini_app_sessions',
  'quiz_sessions',
  'video_activity_sessions',
]) {
  const s = await db.collection(coll).where('teacherUid', '==', uid).get();
  const recent = s.docs.filter((d) => (d.data().createdAt ?? 0) >= since);
  console.log(
    coll,
    JSON.stringify({
      total: s.size,
      last3Days: recent.length,
      recentClassIds: recent.map((d) =>
        (d.data().classIds ?? []).map(
          (c) => `${c}${ids.has(c) ? '' : ' (not on list)'}`
        )
      ),
    })
  );
}
