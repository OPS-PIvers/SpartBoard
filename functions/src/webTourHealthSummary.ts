import type * as admin from './firebaseAdmin';
import { GL_TOURS_COLLECTION } from './glTours';
import { isWebTourSnapshot } from './mcp/webTours';
import { healthCountsOf, type FieldRun } from './shared/tour/webTourHealthRule';

export const TOUR_HEALTH_PATH = (setId: string) =>
  `${GL_TOURS_COLLECTION}/${setId}/stats/health`;

const TOUR_FIELDS = ['publishedAt', 'surface', 'set.surface'];
const RUN_FIELDS = ['v', 'surface', 'done', 'misses', 'weak'];

function contributionOf(run: FieldRun | undefined): string {
  if (!run || !Number.isInteger(run.v)) return '';
  const counts = healthCountsOf([run], run.v as number);
  return counts.runs ? JSON.stringify(counts) : '';
}

export const healthChanged = (
  before: FieldRun | undefined,
  after: FieldRun | undefined
): boolean => contributionOf(before) !== contributionOf(after);

export async function refreshTourHealth(
  db: admin.firestore.Firestore,
  setId: string
): Promise<void> {
  const tourRef = db.collection(GL_TOURS_COLLECTION).doc(setId);
  const healthRef = db.doc(TOUR_HEALTH_PATH(setId));
  await db.runTransaction(async (tx) => {
    const [tour] = await tx.getAll(tourRef, { fieldMask: TOUR_FIELDS });
    const snapshot = tour.data();
    const published: unknown = snapshot?.publishedAt;
    if (!isWebTourSnapshot(snapshot) || !Number.isInteger(published)) return;
    const version = published as number;
    const stored = (await tx.get(healthRef)).data();
    const runs = await tx.get(
      tourRef
        .collection('runs')
        .where('v', '==', version)
        .select(...RUN_FIELDS)
    );
    tx.set(healthRef, {
      ...healthCountsOf(
        runs.docs.map((d) => d.data()),
        version
      ),
      alerted:
        stored?.v === version && Array.isArray(stored.alerted)
          ? (stored.alerted as unknown[])
          : [],
      updatedAt: Date.now(),
    });
  });
}
