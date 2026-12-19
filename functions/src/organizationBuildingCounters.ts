import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';

if (!admin.apps.length) {
  admin.initializeApp();
}

const MAX_EVENT_AGE_SECONDS = 600;

export const organizationBuildingCounters = onDocumentWritten(
  {
    document: 'organizations/{orgId}/buildings/{buildingId}',
    retry: true,
  },
  async (event) => {
    const { orgId, buildingId } = event.params;
    const change = event.data;

    const eventTimeMs = event.time ? Date.parse(event.time) : NaN;
    if (Number.isFinite(eventTimeMs)) {
      const ageSeconds = (Date.now() - eventTimeMs) / 1000;
      if (ageSeconds > MAX_EVENT_AGE_SECONDS) {
        logger.error(
          'organizationBuildingCounters: dropping event past retry budget; counter may be stale until next create/delete. action_required:run a manual recount if drift persists',
          {
            orgId,
            buildingId,
            ageSeconds,
            maxEventAgeSeconds: MAX_EVENT_AGE_SECONDS,
            eventTime: event.time,
            action_required: 'verify buildings counter; rerun create/delete',
          }
        );
        return;
      }
    }
    if (!change) {
      logger.warn('organizationBuildingCounters: received event without data', {
        orgId,
        buildingId,
      });
      return;
    }

    const created = !change.before.exists && change.after.exists;
    const deleted = change.before.exists && !change.after.exists;
    if (!created && !deleted) {
      return;
    }

    const db = admin.firestore();
    try {
      const snap = await db
        .collection(`organizations/${orgId}/buildings`)
        .count()
        .get();
      const count = snap.data().count;
      await db.doc(`organizations/${orgId}`).update({ buildings: count });
      logger.info('organizationBuildingCounters: updated count', {
        orgId,
        buildingId,
        count,
        trigger: created ? 'create' : 'delete',
      });
    } catch (err) {
      logger.error('organizationBuildingCounters: recount failed', {
        orgId,
        buildingId,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err instanceof Error
        ? err
        : new Error(
            `organizationBuildingCounters: recount failed for org ${orgId}, building ${buildingId}: ${String(err)}`
          );
    }
  }
);
