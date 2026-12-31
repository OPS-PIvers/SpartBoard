import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { OPERATOR_ORG_ID } from './authz';
import { GL_TOURS_COLLECTION } from './glTours';
import { FRESHSERVICE_ARTICLES } from './freshservice';
import {
  PUBLIC_LINKS_DOC,
  PUBLIC_LINKS_SUBCOLLECTION,
} from './tourPublicLinkModel';
import './functionsInit';

export const WEB_TOURS_COLLECTION = 'building_web_tours';
export const WEB_TOUR_PICTURES_PREFIX = 'web_tour_pictures';
const GL_LIVE_DRAFTS_COLLECTION = 'building_guided_learning';

export interface WebTourCleanupDeps {
  db: admin.firestore.Firestore;
  deletePrefix: (prefix: string) => Promise<void>;
}

const districtOf = (orgId: unknown): string =>
  typeof orgId === 'string' && orgId !== '' ? orgId : OPERATOR_ORG_ID;

export async function cleanUpDeletedWebTour(
  setId: string,
  draftOrgId: unknown,
  deps: WebTourCleanupDeps
): Promise<void> {
  const draft = await deps.db.collection(WEB_TOURS_COLLECTION).doc(setId).get();
  if (draft.exists) return;
  const snapRef = deps.db.collection(GL_TOURS_COLLECTION).doc(setId);
  const [snap, liveDraft] = await Promise.all([
    snapRef.get(),
    deps.db.collection(GL_LIVE_DRAFTS_COLLECTION).doc(setId).get(),
  ]);
  if (
    snap.exists &&
    snap.get('surface') === 'web' &&
    districtOf(snap.get('orgId')) !== districtOf(draftOrgId)
  )
    return;
  const liveTour =
    liveDraft.exists || (snap.exists && snap.get('surface') !== 'web');
  if (!liveTour) {
    if (snap.exists) await snapRef.delete();
    await deps.db.collection(FRESHSERVICE_ARTICLES).doc(setId).delete();
    const linkRef = deps.db
      .doc(PUBLIC_LINKS_DOC)
      .collection(PUBLIC_LINKS_SUBCOLLECTION)
      .doc(setId);
    const link = await linkRef.get();
    if (link.exists && link.get('kind') === 'web') await linkRef.delete();
  }
  await deps.deletePrefix(`${WEB_TOUR_PICTURES_PREFIX}/${setId}/`);
}

export const webTourCleanup = onDocumentDeleted(
  { document: `${WEB_TOURS_COLLECTION}/{setId}`, maxInstances: 10 },
  async (event) => {
    const { setId } = event.params;
    const bucket = admin.storage().bucket();
    await cleanUpDeletedWebTour(setId, event.data?.get('orgId'), {
      db: admin.firestore(),
      deletePrefix: (prefix) => bucket.deleteFiles({ prefix, force: true }),
    });
    logger.info('[webTours] cleaned up deleted draft', { setId });
  }
);
