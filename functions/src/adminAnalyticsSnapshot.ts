import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import {
  computeAnalyticsForOrg,
  type AdminAnalyticsPayload,
} from './adminAnalyticsCompute';
import { chicagoHour, nextChicagoHourMs } from './adminAnalyticsHistory';

const ACTIVE_ORG_STATUSES = new Set(['active', 'trial']);

export const SNAPSHOT_SCHEMA_VERSION = 1;

const RUN_HOURS = [5, 12, 15] as const;

export interface AnalyticsSnapshotDoc {
  schemaVersion: number;
  computedAt: number;
  nextRecomputeAt: number;
  computeDurationMs: number;
  payload: AdminAnalyticsPayload;
}

export const recomputeAdminAnalytics = onSchedule(
  {
    schedule: '0 5,12,15 * * *',
    timeZone: 'America/Chicago',
    memory: '4GiB',
    timeoutSeconds: 540,
  },
  async () => {
    const startedAt = Date.now();
    const db = admin.firestore();
    const saveDay = chicagoHour(startedAt) < 6;

    const orgsSnap = await db.collection('organizations').get();
    const targetOrgs: string[] = [];
    for (const doc of orgsSnap.docs) {
      const data = doc.data() as { status?: unknown };
      const status = typeof data.status === 'string' ? data.status : 'active';
      if (ACTIVE_ORG_STATUSES.has(status)) {
        targetOrgs.push(doc.id);
      }
    }

    console.log('[recomputeAdminAnalytics] starting', {
      orgCount: targetOrgs.length,
      orgIds: targetOrgs,
    });

    let succeeded = 0;
    let failed = 0;

    for (const orgId of targetOrgs) {
      const orgStartedAt = Date.now();
      let payload;
      try {
        payload = await computeAnalyticsForOrg(
          orgId,
          { scheduled: true },
          { record: true, saveDay, estimate: true }
        );
      } catch (err) {
        failed += 1;
        console.error('[recomputeAdminAnalytics] org failed', {
          orgId,
          phase: 'compute',
          error: err instanceof Error ? err.message : String(err),
        });
        continue;
      }

      try {
        const computedAt = Date.now();
        const snapshot: AnalyticsSnapshotDoc = {
          schemaVersion: SNAPSHOT_SCHEMA_VERSION,
          computedAt,
          nextRecomputeAt: nextChicagoHourMs(computedAt, RUN_HOURS),
          computeDurationMs: computedAt - orgStartedAt,
          payload,
        };
        await db.doc(`organizations/${orgId}/analytics/snapshot`).set(snapshot);
        succeeded += 1;
      } catch (err) {
        failed += 1;
        console.error('[recomputeAdminAnalytics] org failed', {
          orgId,
          phase: 'write',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const totalDurationMs = Date.now() - startedAt;
    if (failed > 0 && succeeded === 0 && targetOrgs.length > 0) {
      console.error('[recomputeAdminAnalytics] all orgs failed', {
        failed,
        totalDurationMs,
      });
      throw new Error(
        `recomputeAdminAnalytics: all ${failed} org(s) failed; see prior log lines for per-org error details`
      );
    }

    if (targetOrgs.length === 0) {
      console.warn('[recomputeAdminAnalytics] no target orgs', {
        totalDurationMs,
      });
    }

    console.log('[recomputeAdminAnalytics] done', {
      succeeded,
      failed,
      totalDurationMs,
    });
  }
);

export async function readAnalyticsSnapshot(
  orgId: string
): Promise<AnalyticsSnapshotDoc | null> {
  const db = admin.firestore();
  const snap = await db.doc(`organizations/${orgId}/analytics/snapshot`).get();
  if (!snap.exists) {
    console.debug('[readAnalyticsSnapshot] missing', { orgId });
    return null;
  }
  const data = snap.data() as Partial<AnalyticsSnapshotDoc>;
  if (data.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    console.warn('[readAnalyticsSnapshot] stale-schema', {
      orgId,
      observedSchemaVersion: data.schemaVersion,
      expectedSchemaVersion: SNAPSHOT_SCHEMA_VERSION,
    });
    return null;
  }
  if (
    typeof data.computedAt !== 'number' ||
    typeof data.nextRecomputeAt !== 'number' ||
    typeof data.computeDurationMs !== 'number' ||
    !data.payload
  ) {
    console.error('[readAnalyticsSnapshot] malformed: required fields', {
      orgId,
      hasComputedAt: typeof data.computedAt === 'number',
      hasNextRecomputeAt: typeof data.nextRecomputeAt === 'number',
      hasComputeDurationMs: typeof data.computeDurationMs === 'number',
      hasPayload: !!data.payload,
    });
    return null;
  }
  return data as AnalyticsSnapshotDoc;
}
