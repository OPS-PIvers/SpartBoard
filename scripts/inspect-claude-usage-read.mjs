// Read-only: runs the Admin Analytics Claude usage reads and prints counts, any error, and the snapshot's sections. Writes nothing.
// Usage: node scripts/inspect-claude-usage-read.mjs --project <id> [--org orono]

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const projectId = arg('--project');
const orgId = arg('--org', 'orono');
if (!projectId) {
  console.error('Usage: --project <id> [--org orono]');
  process.exit(1);
}
const credential = process.env.FIREBASE_SERVICE_ACCOUNT
  ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT))
  : applicationDefault();
initializeApp({ credential, projectId });
const db = getFirestore();

async function tryGroup(group, fields) {
  const started = Date.now();
  let total = 0;
  let underUsers = 0;
  try {
    for await (const doc of db.collectionGroup(group).select(...fields).stream()) {
      total++;
      if (doc.ref.parent.parent?.parent.id === 'users') underUsers++;
    }
    console.log(`${group}: ok, ${total} docs, ${underUsers} under users/, ${Date.now() - started} ms`);
  } catch (err) {
    console.log(`${group}: FAILED after ${total} docs: ${err?.code ?? ''} ${err?.message ?? err}`);
  }
}

const snap = await db.doc(`organizations/${orgId}/analytics/snapshot`).get();
const data = snap.data() ?? {};
console.log('snapshot sections:', Object.keys(data.payload ?? {}).sort().join(', '));
console.log('snapshot computedAt:', data.computedAt ? new Date(data.computedAt).toISOString() : 'none', 'meta:', JSON.stringify(data.payload?.meta ?? null));
await tryGroup('claude_activity', ['action', 'itemType', 'at']);
await tryGroup('mcp_grants', ['createdAt', 'lastRefreshedAt', 'revokedAt']);
