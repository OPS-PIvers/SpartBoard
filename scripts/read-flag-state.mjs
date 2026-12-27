import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const ids = process.argv.slice(2);
const sa = process.env.FIREBASE_SERVICE_ACCOUNT
  ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
  : null;
initializeApp(
  sa && sa.type !== 'cloud-proxy'
    ? { credential: cert(sa) }
    : {
        credential: applicationDefault(),
        projectId: process.env.GOOGLE_CLOUD_PROJECT,
      }
);
const db = getFirestore();
for (const id of ids) {
  const path = id.startsWith('widget:')
    ? 'feature_permissions/' + id.slice('widget:'.length)
    : 'global_permissions/' + id;
  const snap = await db.doc(path).get();
  if (!snap.exists) {
    console.log(`${id}: NO DOC`);
    continue;
  }
  const d = snap.data();
  console.log(
    `${id}: enabled=${d.enabled} accessLevel=${d.accessLevel} buildings=${JSON.stringify(d.buildings ?? d.buildingIds ?? null)} betaUsers=${(d.betaUsers ?? []).length}`
  );
}
process.exit(0);
