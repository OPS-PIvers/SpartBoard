import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import './functionsInit';
import {
  createOrgEmailChecker,
  resolveStaffEmailsForUids,
} from './mailRecipients';

export const DIGEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const MAX_PLCS_PER_RUN = 5000;

export const PLC_PAGE_SIZE = 300;

export const MAX_ACTIVITY_PER_PLC = 500;

export const MAX_DIGEST_LINES = 25;

export const MAX_UPDATES_PER_PLC = 50;

export interface DigestEmailConfig {
  enabled: boolean;
  from?: string;
  replyTo?: string;
}

export interface MailDoc {
  to?: string[];
  bcc?: string[];
  from?: string;
  replyTo?: string;
  message: {
    subject: string;
    text: string;
    html: string;
  };
}

export interface DigestActivityEvent {
  type: string;
  actorName: string;
  targetTitle?: string;
  createdAt: number;
}

export interface DigestUpdate {
  title: string;
  authorName: string;
  createdAt: number;
  requiresAck?: boolean;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => unknown }).toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function isDigestOptIn(plc: { digestOptIn?: unknown }): boolean {
  return plc.digestOptIn === true;
}

export function isWithinDigestWindow(
  createdAt: unknown,
  now: number,
  windowMs: number = DIGEST_WINDOW_MS
): boolean {
  const ms = toMillis(createdAt);
  if (ms <= 0) return false;
  return ms > now - windowMs && ms <= now;
}

const EVENT_LABELS: Record<string, string> = {
  member_joined: 'joined the PLC',
  member_left: 'left the PLC',
  role_changed: 'changed a member role',
  assessment_created: 'created an assessment',
  assessment_shared: 'shared an assessment',
  assessment_results_ready: 'has results ready for an assessment',
  meeting_held: 'logged a meeting',
  note_created: 'added a note',
  comment_added: 'left a comment',
  item_deleted: 'deleted an item',
  item_restored: 'restored an item',
};

export const MAX_DIGEST_ACTOR = 80;
export const MAX_DIGEST_TARGET = 120;

function clip(raw: string, max: number): string {
  const chars = [...raw.trim()];
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : chars.join('');
}

export function describeDigestEvent(event: DigestActivityEvent): string {
  const verb =
    EVENT_LABELS[event.type] ?? clip(event.type.replace(/_/g, ' '), 40);
  const actor = clip(event.actorName, MAX_DIGEST_ACTOR) || 'A member';
  const target = event.targetTitle
    ? clip(event.targetTitle, MAX_DIGEST_TARGET)
    : undefined;
  return target ? `${actor} ${verb}: ${target}` : `${actor} ${verb}`;
}

export function buildPlcDigestEmail(opts: {
  plcName: string;
  events: DigestActivityEvent[];
  updates?: DigestUpdate[];
}): { subject: string; text: string; html: string } {
  const { plcName, events } = opts;
  const updates = [...(opts.updates ?? [])]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_DIGEST_LINES);
  const sorted = [...events].sort((a, b) => b.createdAt - a.createdAt);
  const shown = sorted.slice(0, MAX_DIGEST_LINES);
  const overflow = sorted.length - shown.length;
  const count = sorted.length + updates.length;
  const updateLines = updates.map((u) => {
    const line = u.authorName.trim()
      ? `${u.title} (${u.authorName.trim()})`
      : u.title;
    return u.requiresAck ? `${line} · Needs acknowledgement` : line;
  });

  const subject =
    count === 1
      ? `1 update this week in "${plcName}"`
      : `${count} updates this week in "${plcName}"`;

  const lines = shown.map((e) => describeDigestEvent(e));
  const textLines = [
    `Here's what happened in your Professional Learning Community "${plcName}" this past week.`,
    '',
    ...(updateLines.length > 0
      ? ['Updates', ...updateLines.map((l) => `• ${l}`), '']
      : []),
    ...lines.map((l) => `• ${l}`),
  ];
  if (overflow > 0) {
    textLines.push(`…and ${overflow} more update${overflow === 1 ? '' : 's'}.`);
  }
  textLines.push(
    '',
    'You are receiving this because your PLC opted in to the weekly digest. A PLC member can turn it off in PLC Settings.'
  );
  const text = textLines.join('\n');

  const safePlc = escapeHtml(plcName);
  const itemHtml = lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 0;color:#334155;font-size:14px;line-height:1.5;border-bottom:1px solid #f1f5f9;">${escapeHtml(
          l
        )}</td></tr>`
    )
    .join('');
  const updatesHtml =
    updateLines.length > 0
      ? `<tr><td style="padding:0 0 4px 0;color:#1d2a5d;font-size:14px;font-weight:600;">Updates</td></tr>${updateLines
          .map(
            (l) =>
              `<tr><td style="padding:6px 0;color:#334155;font-size:14px;line-height:1.5;border-bottom:1px solid #f1f5f9;">${escapeHtml(
                l
              )}</td></tr>`
          )
          .join('')}<tr><td style="padding:0 0 12px 0;"></td></tr>`
      : '';
  const overflowHtml =
    overflow > 0
      ? `<tr><td style="padding:8px 0 0 0;color:#64748b;font-size:13px;">…and ${overflow} more update${
          overflow === 1 ? '' : 's'
        }.</td></tr>`
      : '';

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
      <tr><td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="padding:0 0 8px 0;">
            <div style="font-size:20px;font-weight:600;color:#1d2a5d;">Your weekly PLC digest</div>
          </td></tr>
          <tr><td style="padding:0 0 16px 0;color:#334155;font-size:15px;line-height:1.5;">
            Here's what happened in <strong>${safePlc}</strong> this past week.
          </td></tr>
          <tr><td>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              ${updatesHtml}
              ${itemHtml}
              ${overflowHtml}
            </table>
          </td></tr>
          <tr><td style="padding:24px 0 0 0;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:1.5;">
            You are receiving this because your PLC opted in to the weekly digest. A PLC member can turn it off in PLC Settings.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

type Firestore = admin.firestore.Firestore;

export async function loadDigestConfig(
  db: Firestore
): Promise<DigestEmailConfig> {
  const snap = await db
    .collection('global_permissions')
    .doc('plc-digest')
    .get();
  if (!snap.exists) return { enabled: false };
  const data = snap.data() ?? {};
  return {
    enabled: data.enabled === true,
    from: typeof data.from === 'string' ? data.from : undefined,
    replyTo: typeof data.replyTo === 'string' ? data.replyTo : undefined,
  };
}

export const MAX_RECIPIENT_UIDS = 500;

export function collectRecipientUids(plc: {
  memberEmails?: unknown;
  members?: unknown;
  memberUids?: unknown;
}): string[] {
  const removed = new Set<string>();
  const fromMembers: string[] = [];
  if (plc.members && typeof plc.members === 'object') {
    for (const [uid, member] of Object.entries(
      plc.members as Record<string, unknown>
    )) {
      if (!member || typeof member !== 'object') continue;
      if ((member as { status?: unknown }).status === 'removed') {
        removed.add(uid);
      } else {
        fromMembers.push(uid);
      }
    }
  }
  const candidates = Array.isArray(plc.memberUids)
    ? (plc.memberUids as unknown[])
    : [
        ...fromMembers,
        ...(plc.memberEmails && typeof plc.memberEmails === 'object'
          ? Object.keys(plc.memberEmails)
          : []),
      ];
  const out = new Set<string>();
  for (const uid of candidates) {
    if (typeof uid !== 'string' || !uid || removed.has(uid)) continue;
    out.add(uid);
  }
  return [...out].sort().slice(0, MAX_RECIPIENT_UIDS);
}

async function readWindowedActivity(
  plcRef: admin.firestore.DocumentReference,
  now: number
): Promise<DigestActivityEvent[]> {
  const snap = await plcRef
    .collection('activity')
    .orderBy('createdAt', 'desc')
    .limit(MAX_ACTIVITY_PER_PLC)
    .get();
  const events: DigestActivityEvent[] = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    if (!isWithinDigestWindow(data.createdAt, now)) continue;
    if (typeof data.type !== 'string') continue;
    events.push({
      type: data.type,
      actorName: typeof data.actorName === 'string' ? data.actorName : '',
      targetTitle:
        typeof data.targetTitle === 'string' ? data.targetTitle : undefined,
      createdAt: toMillis(data.createdAt),
    });
  }
  return events;
}

async function readWindowedUpdates(
  plcRef: admin.firestore.DocumentReference,
  now: number
): Promise<DigestUpdate[]> {
  const snap = await plcRef
    .collection('updates')
    .orderBy('createdAt', 'desc')
    .limit(MAX_UPDATES_PER_PLC)
    .get();
  const out: DigestUpdate[] = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.inDigest !== true || typeof data.title !== 'string') continue;
    if (!isWithinDigestWindow(data.createdAt, now)) continue;
    out.push({
      title: data.title,
      authorName: typeof data.authorName === 'string' ? data.authorName : '',
      createdAt: toMillis(data.createdAt),
      requiresAck: data.requiresAck === true,
    });
  }
  return out;
}

function staffRecipientResolver(
  db: Firestore
): (uids: string[]) => Promise<string[]> {
  const checker = createOrgEmailChecker(db);
  return (uids) => resolveStaffEmailsForUids(admin.auth(), checker, uids);
}

interface DigestRunCounts {
  plcsConsidered: number;
  optedIn: number;
  mailQueued: number;
  skippedNoActivity: number;
  skippedNoRecipients: number;
}

export async function runPlcWeeklyDigest(
  db: Firestore,
  now: number = Date.now(),
  resolveRecipients?: (uids: string[]) => Promise<string[]>
): Promise<DigestRunCounts> {
  const counts: DigestRunCounts = {
    plcsConsidered: 0,
    optedIn: 0,
    mailQueued: 0,
    skippedNoActivity: 0,
    skippedNoRecipients: 0,
  };

  const config = await loadDigestConfig(db);
  if (!config.enabled) {
    logger.info('plcWeeklyDigest: kill switch off — skipping run');
    return counts;
  }

  const recipientsFor = resolveRecipients ?? staffRecipientResolver(db);

  let lastDoc: admin.firestore.QueryDocumentSnapshot | undefined;
  while (counts.plcsConsidered < MAX_PLCS_PER_RUN) {
    let pageQuery = db
      .collection('plcs')
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(PLC_PAGE_SIZE);
    if (lastDoc) pageQuery = pageQuery.startAfter(lastDoc);
    const page = await pageQuery.get();
    if (page.size === 0) break;

    for (const plcDoc of page.docs) {
      counts.plcsConsidered += 1;
      const plc = plcDoc.data();
      if (!isDigestOptIn(plc)) continue;
      counts.optedIn += 1;

      const events = await readWindowedActivity(plcDoc.ref, now);
      const updates = await readWindowedUpdates(plcDoc.ref, now);
      if (events.length === 0 && updates.length === 0) {
        counts.skippedNoActivity += 1;
        continue;
      }

      let recipients: string[];
      try {
        recipients = await recipientsFor(collectRecipientUids(plc));
      } catch (err) {
        logger.error('plcWeeklyDigest: failed to resolve recipients', {
          plcId: plcDoc.id,
          error: err instanceof Error ? err.message : String(err),
        });
        continue;
      }
      if (recipients.length === 0) {
        counts.skippedNoRecipients += 1;
        continue;
      }

      const plcName = typeof plc.name === 'string' ? plc.name : 'your PLC';
      const body = buildPlcDigestEmail({ plcName, events, updates });

      const weekStamp = Math.floor(now / DIGEST_WINDOW_MS);
      const mailId = `plc-digest_${plcDoc.id}_${weekStamp}`;
      const mailDoc: MailDoc = { bcc: recipients, message: body };
      if (config.from) {
        mailDoc.from = config.from;
        mailDoc.to = [config.from];
      }
      if (config.replyTo) mailDoc.replyTo = config.replyTo;

      try {
        await db.collection('mail').doc(mailId).set(mailDoc);
        counts.mailQueued += 1;
        logger.info('plcWeeklyDigest: queued digest mail', {
          plcId: plcDoc.id,
          recipients: recipients.length,
          events: events.length,
          updates: updates.length,
        });
      } catch (err) {
        logger.error('plcWeeklyDigest: failed to queue digest mail', {
          plcId: plcDoc.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (page.size < PLC_PAGE_SIZE) break;
    lastDoc = page.docs[page.docs.length - 1];
  }

  if (counts.plcsConsidered >= MAX_PLCS_PER_RUN) {
    logger.warn(
      'plcWeeklyDigest: hit MAX_PLCS_PER_RUN safety ceiling — raise it or shard the sweep',
      { cap: MAX_PLCS_PER_RUN }
    );
  }

  return counts;
}

export const plcWeeklyDigest = onSchedule(
  {
    schedule: 'every monday 06:00',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  async () => {
    const counts = await runPlcWeeklyDigest(admin.firestore(), Date.now());
    logger.info('plcWeeklyDigest: run complete', counts);
  }
);
