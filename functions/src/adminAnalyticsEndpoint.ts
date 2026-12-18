import { HttpsError, onRequest } from 'firebase-functions/v2/https';
import type { DecodedIdToken } from 'firebase-admin/auth';
import * as admin from './firebaseAdmin';
import { randomUUID } from 'node:crypto';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { readAnalyticsSnapshot } from './adminAnalyticsSnapshot';
import { isRevokedMemberStatus, isSiteSuperAdmin } from './authz';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';

export const adminAnalytics = onRequest(
  {
    memory: '1GiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (req, res) => {
    const requestId = randomUUID();
    res.setHeader('X-Request-Id', requestId);

    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      console.error('[getAdminAnalytics] Unauthenticated access attempt', {
        requestId,
      });
      res.status(401).json({ error: 'unauthenticated', requestId });
      return;
    }

    let email: string;
    let decodedToken: DecodedIdToken;
    try {
      const idToken = authHeader.split('Bearer ')[1];
      decodedToken = await admin.auth().verifyIdToken(idToken);
      if (!decodedToken.email || decodedToken.email_verified !== true) {
        res.status(401).json({ error: 'unauthenticated', requestId });
        return;
      }
      email = decodedToken.email.toLowerCase();
    } catch {
      res.status(401).json({ error: 'unauthenticated', requestId });
      return;
    }

    const viewAsRequest = {
      auth: { uid: decodedToken.uid, token: decodedToken },
    };
    try {
      await assertViewAsAllowed(viewAsRequest, { read: true });
    } catch (err) {
      if (err instanceof HttpsError) {
        res.status(403).json({ error: 'permission-denied', requestId });
      } else {
        res.status(500).json({ error: 'internal', requestId });
      }
      return;
    }

    const rawBody = req.body as { orgId?: unknown } | undefined;
    const orgId =
      rawBody && typeof rawBody.orgId === 'string' ? rawBody.orgId.trim() : '';
    if (!orgId) {
      res.status(400).json({
        error: 'invalid-argument',
        message: 'orgId is required',
        requestId,
      });
      return;
    }

    const db = admin.firestore();

    const ORG_ADMIN_ROLE_IDS = new Set([
      'super_admin',
      'domain_admin',
      'building_admin',
    ]);
    const [isSuperAdmin, memberDoc] = await Promise.all([
      isSiteSuperAdmin(db, email),
      db.doc(`organizations/${orgId}/members/${email}`).get(),
    ]);
    const memberData = memberDoc.exists
      ? (memberDoc.data() as { roleId?: unknown; status?: unknown })
      : undefined;
    const memberRoleId =
      typeof memberData?.roleId === 'string' ? memberData.roleId.trim() : '';
    const isOrgAdmin =
      memberDoc.exists &&
      ORG_ADMIN_ROLE_IDS.has(memberRoleId) &&
      !isRevokedMemberStatus(memberData?.status);
    if (!isSuperAdmin && !isOrgAdmin) {
      console.error('[getAdminAnalytics] Unauthorized access', {
        requestId,
        email,
        orgId,
      });
      res.status(403).json({ error: 'permission-denied', requestId });
      return;
    }

    try {
      const snapshot = await readAnalyticsSnapshot(orgId);
      if (!snapshot) {
        console.log('[getAdminAnalytics] no snapshot available', {
          requestId,
          orgId,
        });
        res.status(503).json({
          error: 'not-yet-computed',
          message:
            'Analytics for this organization have not been computed yet. The next scheduled refresh runs at 5:00 AM Central daily.',
          requestId,
        });
        return;
      }

      const { meta: payloadMeta, ...payloadWithoutMeta } = snapshot.payload;
      res.json({
        ...payloadWithoutMeta,
        meta: {
          ...(payloadMeta ?? {}),
          computedAt: snapshot.computedAt,
          nextRecomputeAt: snapshot.nextRecomputeAt,
          computeDurationMs: snapshot.computeDurationMs,
        },
      });
    } catch (err: unknown) {
      console.error('[getAdminAnalytics] Error reading snapshot', {
        requestId,
        orgId,
        error: err instanceof Error ? err.message : String(err),
      });
      const errorMessage =
        err instanceof Error
          ? err.message
          : 'An internal error occurred reading analytics.';
      res
        .status(500)
        .json({ error: 'internal', message: errorMessage, requestId });
    }
  }
);
