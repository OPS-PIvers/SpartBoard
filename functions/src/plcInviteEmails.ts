import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import {
  createOrgEmailChecker,
  isWellFormedEmail,
  provenGoogleEmail,
} from './mailRecipients';

if (!admin.apps.length) {
  admin.initializeApp();
}

export type PlcInviteStatus = 'pending' | 'accepted' | 'declined';

export interface PlcInvitationDoc {
  plcId: string;
  plcName: string;
  inviteeEmailLower: string;
  invitedByUid: string;
  invitedByName: string;
  invitedAt: number;
  status: PlcInviteStatus;
  respondedAt?: number;
}

export interface InviteEmailConfig {
  enabled: boolean;
  from?: string;
  replyTo?: string;
}

export interface MailDoc {
  to: string[];
  from?: string;
  replyTo?: string;
  message: {
    subject: string;
    text: string;
    html: string;
  };
}

export const CLAIM_URL_ORIGIN = 'https://spartboard.web.app';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPlcAcceptUrl(inviteId: string): string {
  return `${CLAIM_URL_ORIGIN}/plc-invite/${inviteId}`;
}

export function parseInviteDoc(raw: unknown): PlcInvitationDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (
    typeof data.plcId !== 'string' ||
    typeof data.plcName !== 'string' ||
    typeof data.inviteeEmailLower !== 'string' ||
    typeof data.invitedByUid !== 'string' ||
    typeof data.invitedByName !== 'string' ||
    typeof data.invitedAt !== 'number'
  ) {
    return null;
  }
  const status = data.status;
  if (status !== 'pending' && status !== 'accepted' && status !== 'declined') {
    return null;
  }
  const doc: PlcInvitationDoc = {
    plcId: data.plcId,
    plcName: data.plcName,
    inviteeEmailLower: data.inviteeEmailLower,
    invitedByUid: data.invitedByUid,
    invitedByName: data.invitedByName,
    invitedAt: data.invitedAt,
    status,
  };
  if (typeof data.respondedAt === 'number') {
    doc.respondedAt = data.respondedAt;
  }
  return doc;
}

export function shouldSendEmail(
  before: PlcInvitationDoc | null,
  after: PlcInvitationDoc | null
): boolean {
  if (!after) return false;
  if (after.status !== 'pending') return false;
  if (!before) return true;
  if (before.status !== 'pending') return true;
  return before.invitedAt !== after.invitedAt;
}

export function buildPlcInvitationEmail(opts: {
  plcName: string;
  invitedByName: string;
  acceptUrl: string;
}): { subject: string; text: string; html: string } {
  const { plcName, invitedByName, acceptUrl } = opts;

  const subject = `${invitedByName} invited you to join "${plcName}" on SpartBoard`;

  const text = [
    `${invitedByName} has invited you to join the Professional Learning Community "${plcName}" on SpartBoard.`,
    '',
    'Accept your invitation:',
    acceptUrl,
    '',
    "If you weren't expecting this email, you can safely ignore it.",
  ].join('\n');

  const safePlc = escapeHtml(plcName);
  const safeInviter = escapeHtml(invitedByName);
  const safeUrl = escapeHtml(acceptUrl);

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
      <tr><td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="padding:0 0 16px 0;">
            <div style="font-size:20px;font-weight:600;color:#1d2a5d;">You're invited to a PLC</div>
          </td></tr>
          <tr><td style="padding:0 0 16px 0;color:#334155;font-size:15px;line-height:1.5;">
            <strong>${safeInviter}</strong> has invited you to join the Professional Learning Community <strong>${safePlc}</strong> on SpartBoard.
          </td></tr>
          <tr><td style="padding:16px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#2d3f89;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px;">Accept invitation</a>
          </td></tr>
          <tr><td style="padding:16px 0 0 0;color:#64748b;font-size:13px;line-height:1.5;">
            If the button doesn't work, paste this link into your browser:<br>
            <span style="word-break:break-all;color:#2d3f89;">${safeUrl}</span>
          </td></tr>
          <tr><td style="padding:24px 0 0 0;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:1.5;">
            If you weren't expecting this email, you can safely ignore it.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, text, html };
}

export function isPlcMembershipManager(
  plcData: admin.firestore.DocumentData | undefined,
  uid: string
): boolean {
  if (!plcData || !uid) return false;
  const memberUids: unknown = plcData.memberUids;
  if (!Array.isArray(memberUids) || !memberUids.includes(uid)) return false;
  if (plcData.leadUid === uid) return true;
  const members: unknown = plcData.members;
  const entry =
    members && typeof members === 'object'
      ? (members as Record<string, unknown>)[uid]
      : undefined;
  if (!entry || typeof entry !== 'object') return false;
  const { role, status } = entry as { role?: unknown; status?: unknown };
  return (role === 'lead' || role === 'coLead') && status !== 'removed';
}

const MAX_NAME_LENGTH = 100;
const cleanName = (raw: unknown): string =>
  typeof raw === 'string'
    ? Array.from(raw.replace(/\s+/g, ' ').trim())
        .slice(0, MAX_NAME_LENGTH)
        .join('')
    : '';

export type InviteMailDecision =
  | { ok: true; inviterName: string; plcName: string }
  | { ok: false; reason: string };

export async function inviteMayBeMailed(
  db: admin.firestore.Firestore,
  auth: Pick<admin.auth.Auth, 'getUser'>,
  invite: PlcInvitationDoc,
  plcData: admin.firestore.DocumentData | undefined
): Promise<InviteMailDecision> {
  const no = (reason: string): InviteMailDecision => ({ ok: false, reason });
  if (!isWellFormedEmail(invite.inviteeEmailLower)) return no('bad recipient');
  if (!isPlcMembershipManager(plcData, invite.invitedByUid))
    return no('inviter does not manage the PLC');
  const plcName = cleanName(plcData?.name);
  if (!plcName) return no('PLC has no name');
  const inviter = await auth.getUser(invite.invitedByUid).catch(() => null);
  const inviterEmail = provenGoogleEmail(inviter);
  if (!inviterEmail) return no('inviter is not a verified Google account');
  const checker = createOrgEmailChecker(db);
  if (!(await checker.isStaff(inviterEmail))) return no('inviter is not staff');
  if (!(await checker.isOrgAddress(invite.inviteeEmailLower)))
    return no('recipient is not on an org domain');
  const googleName = inviter?.providerData.find(
    (p) => p.providerId === 'google.com'
  )?.displayName;
  const inviterName = cleanName(googleName) || inviterEmail;
  return { ok: true, inviterName, plcName };
}

export async function loadInviteEmailConfig(
  db: admin.firestore.Firestore
): Promise<InviteEmailConfig> {
  const snap = await db
    .collection('global_permissions')
    .doc('invite-emails')
    .get();
  if (!snap.exists) return { enabled: false };
  const data = snap.data() ?? {};
  return {
    enabled: data.enabled === true,
    from: typeof data.from === 'string' ? data.from : undefined,
    replyTo: typeof data.replyTo === 'string' ? data.replyTo : undefined,
  };
}

export const plcInvitationEmail = onDocumentWritten(
  'plc_invitations/{inviteId}',
  async (event) => {
    const { inviteId } = event.params;
    const change = event.data;
    if (!change) {
      logger.warn('plcInvitationEmail: received event without data', {
        inviteId,
      });
      return;
    }

    const before = change.before.exists
      ? parseInviteDoc(change.before.data())
      : null;
    const after = change.after.exists
      ? parseInviteDoc(change.after.data())
      : null;

    if (!shouldSendEmail(before, after)) {
      logger.info('plcInvitationEmail: skipping — not a fresh pending invite', {
        inviteId,
        beforeStatus: before?.status ?? null,
        afterStatus: after?.status ?? null,
      });
      return;
    }

    const invite = after as PlcInvitationDoc;

    const db = admin.firestore();
    const emailConfig = await loadInviteEmailConfig(db);
    if (!emailConfig.enabled) {
      logger.info(
        'plcInvitationEmail: kill switch off — skipping email queue',
        { inviteId }
      );
      return;
    }

    const plcSnap = await db.collection('plcs').doc(invite.plcId).get();
    if (!plcSnap.exists) {
      logger.warn('plcInvitationEmail: parent PLC missing — skipping', {
        inviteId,
        plcId: invite.plcId,
      });
      return;
    }

    let decision: InviteMailDecision;
    try {
      decision = await inviteMayBeMailed(
        db,
        admin.auth(),
        invite,
        plcSnap.data()
      );
    } catch (err) {
      logger.error('plcInvitationEmail: sender check failed', {
        inviteId,
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    if (!decision.ok) {
      logger.warn('plcInvitationEmail: not mailing invite', {
        inviteId,
        plcId: invite.plcId,
        reason: decision.reason,
      });
      return;
    }

    const body = buildPlcInvitationEmail({
      plcName: decision.plcName,
      invitedByName: decision.inviterName,
      acceptUrl: buildPlcAcceptUrl(inviteId),
    });
    const mailDoc: MailDoc = {
      to: [invite.inviteeEmailLower],
      message: body,
    };
    if (emailConfig.from) mailDoc.from = emailConfig.from;
    if (emailConfig.replyTo) mailDoc.replyTo = emailConfig.replyTo;

    try {
      await db.collection('mail').doc(inviteId).set(mailDoc);
      logger.info('plcInvitationEmail: queued mail', {
        inviteId,
        plcId: invite.plcId,
        to: invite.inviteeEmailLower,
      });
    } catch (err) {
      logger.error('plcInvitationEmail: failed to queue mail', {
        inviteId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
);
