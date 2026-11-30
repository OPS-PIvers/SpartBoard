// S12/S22: at the school-year rollover delete every support staff doc from earlier years.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import type { Firestore } from 'firebase-admin/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { SUPPORT_STAFF_COLLECTIONS, schoolYearOf } from './shared.gen';

const PAGE = 400;

/** Deletes docs whose `schoolYear` is before the current one; returns the count per collection. */
export async function purgeOldSupportStaffDocs(
  db: Firestore,
  now: number
): Promise<Record<string, number>> {
  const current = schoolYearOf(now);
  const counts: Record<string, number> = {};
  for (const name of SUPPORT_STAFF_COLLECTIONS) {
    let deleted = 0;
    for (;;) {
      const snap = await db
        .collection(name)
        .where('schoolYear', '<', current)
        .limit(PAGE)
        .get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deleted += snap.size;
      if (snap.size < PAGE) break;
    }
    counts[name] = deleted;
  }
  return counts;
}

// Daily, so a missed 1 August run catches up the next night; an empty query costs one read.
export const purgeSupportStaffYear = onSchedule(
  {
    schedule: '30 3 * * *',
    timeZone: 'America/Chicago',
    timeoutSeconds: 540,
    memory: '256MiB',
    region: 'us-central1',
  },
  async () => {
    const counts = await purgeOldSupportStaffDocs(
      admin.firestore(),
      Date.now()
    );
    logger.info('purgeSupportStaffYear', counts);
  }
);
