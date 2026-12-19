import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';

const KEPT_SUBCOLLECTIONS = new Set(['meta']);

export interface CascadeDeps {
  listSubcollections: (plcId: string) => Promise<{ id: string }[]>;
  deleteSubcollection: (plcId: string, name: string) => Promise<void>;
  deleteStoragePrefix: (prefix: string) => Promise<void>;
  deleteRecomputeFailures: (plcId: string) => Promise<void>;
  markDeleted: (plcId: string) => Promise<void>;
}

export async function cascadePlcDelete(
  deps: CascadeDeps,
  plcId: string
): Promise<string[]> {
  await deps.markDeleted(plcId);
  const subs = (await deps.listSubcollections(plcId)).filter(
    (s) => !KEPT_SUBCOLLECTIONS.has(s.id)
  );
  for (const sub of subs) await deps.deleteSubcollection(plcId, sub.id);
  const prefixes = [
    `plc_meeting_audio/${plcId}/`,
    `plc_norming_media/${plcId}/`,
  ];
  for (const prefix of prefixes) await deps.deleteStoragePrefix(prefix);
  await deps.deleteRecomputeFailures(plcId);
  return subs.map((s) => s.id);
}

function defaultCascadeDeps(): CascadeDeps {
  const db = admin.firestore();
  const bucket = admin.storage().bucket();
  return {
    listSubcollections: (plcId) =>
      db.collection('plcs').doc(plcId).listCollections(),
    deleteSubcollection: (plcId, name) =>
      db.recursiveDelete(db.collection('plcs').doc(plcId).collection(name)),
    deleteStoragePrefix: async (prefix) => {
      await bucket.deleteFiles({ prefix, force: true });
    },
    deleteRecomputeFailures: (plcId) =>
      db.recursiveDelete(
        db
          .collection('plc_recompute_failures')
          .doc(plcId)
          .collection('recompute_failures')
      ),
    markDeleted: async (plcId) => {
      await db
        .collection('plcCreators')
        .doc(plcId)
        .set({ deletedAtMs: Date.now() }, { merge: true });
    },
  };
}

export const cascadePlcDeleteV1 = onDocumentDeleted(
  {
    document: 'plcs/{plcId}',
    memory: '512MiB',
    timeoutSeconds: 540,
    maxInstances: 5,
    retry: true,
  },
  async (event) => {
    const { plcId } = event.params;
    const removed = await cascadePlcDelete(defaultCascadeDeps(), plcId);
    logger.info('cascadePlcDeleteV1 cleared a deleted PLC', { plcId, removed });
  }
);
