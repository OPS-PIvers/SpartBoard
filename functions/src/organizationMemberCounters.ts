import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

const LEDGER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface CounterMemberFields {
  email?: string;
  buildingIds?: string[];
  status?: string;
}

export interface CounterDeltas {
  orgDelta: number;
  buildingDeltas: Map<string, number>;
  emailDomainDeltas: Map<string, number>;
}

export function emailDomain(email: unknown): string {
  if (typeof email !== 'string') return '';
  const at = email.lastIndexOf('@');
  if (at === -1) return '';
  return email
    .slice(at + 1)
    .trim()
    .toLowerCase();
}

export function isCountedMember(
  member: CounterMemberFields | null
): member is CounterMemberFields {
  return member !== null && member.status === 'active';
}

export function planMemberCounterDeltas(
  rawBefore: CounterMemberFields | null,
  rawAfter: CounterMemberFields | null
): CounterDeltas {
  const before = isCountedMember(rawBefore) ? rawBefore : null;
  const after = isCountedMember(rawAfter) ? rawAfter : null;
  const orgDelta = (after ? 1 : 0) - (before ? 1 : 0);

  const buildingDeltas = new Map<string, number>();
  const bumpBuilding = (id: unknown, n: number): void => {
    if (typeof id !== 'string' || id === '') return;
    buildingDeltas.set(id, (buildingDeltas.get(id) ?? 0) + n);
  };
  if (before && Array.isArray(before.buildingIds)) {
    for (const id of before.buildingIds) bumpBuilding(id, -1);
  }
  if (after && Array.isArray(after.buildingIds)) {
    for (const id of after.buildingIds) bumpBuilding(id, 1);
  }
  for (const [k, v] of [...buildingDeltas]) {
    if (v === 0) buildingDeltas.delete(k);
  }

  const emailDomainDeltas = new Map<string, number>();
  const bumpDomain = (d: string, n: number): void => {
    if (!d) return;
    emailDomainDeltas.set(d, (emailDomainDeltas.get(d) ?? 0) + n);
  };
  if (before) bumpDomain(emailDomain(before.email), -1);
  if (after) bumpDomain(emailDomain(after.email), 1);
  for (const [k, v] of [...emailDomainDeltas]) {
    if (v === 0) emailDomainDeltas.delete(k);
  }

  return { orgDelta, buildingDeltas, emailDomainDeltas };
}

export function resolveDomainDocId(
  bucket: string,
  domainDocs: { id: string; domain: unknown }[]
): string | null {
  if (!bucket) return null;
  for (const d of domainDocs) {
    const stored =
      typeof d.domain === 'string'
        ? d.domain.trim().toLowerCase().replace(/^@/, '')
        : '';
    if (stored && stored === bucket) return d.id;
  }
  return null;
}

export const organizationMemberCounters = onDocumentWritten(
  'organizations/{orgId}/members/{emailLower}',
  async (event) => {
    const { orgId, emailLower: rawEmailLower } = event.params;
    const emailLower =
      typeof rawEmailLower === 'string' ? rawEmailLower.toLowerCase() : '';
    const change = event.data;
    if (!change) {
      logger.warn('organizationMemberCounters: received event without data', {
        orgId,
        emailLower,
      });
      return;
    }

    const before = change.before.exists
      ? (change.before.data() as CounterMemberFields)
      : null;
    const after = change.after.exists
      ? (change.after.data() as CounterMemberFields)
      : null;

    const { orgDelta, buildingDeltas, emailDomainDeltas } =
      planMemberCounterDeltas(before, after);

    if (
      orgDelta === 0 &&
      buildingDeltas.size === 0 &&
      emailDomainDeltas.size === 0
    ) {
      logger.info('organizationMemberCounters: no counter-relevant change', {
        orgId,
        emailLower,
      });
      return;
    }

    const db = admin.firestore();

    if (event.id) {
      try {
        await db
          .doc(`organizations/${orgId}/counterEvents/${event.id}`)
          .create({
            createdAt: FieldValue.serverTimestamp(),
            expireAt: Timestamp.fromMillis(Date.now() + LEDGER_TTL_MS),
          });
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String(err.code)
            : undefined;
        if (code === '6' || code === 'already-exists') {
          logger.info(
            'organizationMemberCounters: duplicate delivery skipped',
            {
              orgId,
              emailLower,
              eventId: event.id,
            }
          );
          return;
        }
        logger.warn(
          'organizationMemberCounters: ledger write failed; counting anyway',
          {
            orgId,
            emailLower,
            eventId: event.id,
            error: err instanceof Error ? err.message : String(err),
          }
        );
      }
    }

    const memberDocPath = `organizations/${orgId}/members/${emailLower}`;

    if (orgDelta !== 0) {
      try {
        await db
          .doc(`organizations/${orgId}`)
          .update({ users: FieldValue.increment(orgDelta) });
      } catch (err) {
        const errCode =
          err && typeof err === 'object' && 'code' in err
            ? String(err.code)
            : undefined;
        logger.error(
          'organizationMemberCounters: org increment failed; skipping per-building and per-domain writes to avoid opposite-direction drift. action_required:run scripts/recount-org-members.js',
          {
            orgId,
            memberDocPath,
            orgDelta,
            pendingBuildingDeltas: Object.fromEntries(buildingDeltas),
            pendingDomainDeltas: Object.fromEntries(emailDomainDeltas),
            errorCode: errCode,
            error: err instanceof Error ? err.message : String(err),
            action_required: 'run scripts/recount-org-members.js',
          }
        );
        return;
      }
    }

    for (const [buildingId, delta] of buildingDeltas) {
      try {
        await db
          .doc(`organizations/${orgId}/buildings/${buildingId}`)
          .update({ users: FieldValue.increment(delta) });
      } catch (err) {
        logger.warn('organizationMemberCounters: building increment skipped', {
          orgId,
          emailLower,
          buildingId,
          delta,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (emailDomainDeltas.size > 0) {
      let domainDocs: { id: string; domain: unknown }[] = [];
      try {
        const snap = await db
          .collection(`organizations/${orgId}/domains`)
          .get();
        domainDocs = snap.docs.map((d) => ({
          id: d.id,
          domain: (d.data() as { domain?: unknown }).domain,
        }));
      } catch (err) {
        logger.warn('organizationMemberCounters: domain list read failed', {
          orgId,
          emailLower,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      for (const [bucket, delta] of emailDomainDeltas) {
        const domainId = resolveDomainDocId(bucket, domainDocs);
        if (!domainId) {
          logger.warn('organizationMemberCounters: no matching domain doc', {
            orgId,
            emailLower,
            bucket,
            delta,
          });
          continue;
        }
        try {
          await db
            .doc(`organizations/${orgId}/domains/${domainId}`)
            .update({ users: FieldValue.increment(delta) });
        } catch (err) {
          logger.warn('organizationMemberCounters: domain increment skipped', {
            orgId,
            emailLower,
            domainId,
            bucket,
            delta,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    logger.info('organizationMemberCounters: applied', {
      orgId,
      emailLower,
      orgDelta,
      buildingDeltas: Object.fromEntries(buildingDeltas),
      emailDomainDeltas: Object.fromEntries(emailDomainDeltas),
    });
  }
);
