import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as crypto from 'crypto';
import {
  ADMIN_ROLE_IDS,
  type MemberRecord,
  type MailDoc,
  type InviteEmailConfig,
  escapeHtml,
} from './organizationInvites';
import { assertViewAsAllowed } from './viewAsGuard';
import { isRevokedMemberStatus, isStrictSuperAdmin } from './authz';
import { normalizeEmailDomain } from './classlinkShared';
import { isDomainVerifiedOnlyFor } from './orgDomainOwnership';
import { safeErr } from './safeLog';

if (!admin.apps.length) {
  admin.initializeApp();
}

export interface ResetPasswordPayload {
  orgId: string;
  email: string;
}

export interface ResetPasswordResponse {
  sent: boolean;
  email: string;
  resetUrl?: string;
}

function parsePayload(data: unknown): ResetPasswordPayload {
  if (!data || typeof data !== 'object') {
    throw new HttpsError('invalid-argument', 'Payload must be an object.');
  }
  const raw = data as Record<string, unknown>;
  const orgId = typeof raw.orgId === 'string' ? raw.orgId.trim() : '';
  const email = typeof raw.email === 'string' ? raw.email.trim() : '';
  if (!orgId) throw new HttpsError('invalid-argument', 'orgId is required.');
  if (!email) throw new HttpsError('invalid-argument', 'email is required.');
  return { orgId, email: email.toLowerCase() };
}

async function loadMember(
  db: admin.firestore.Firestore,
  orgId: string,
  emailLower: string
): Promise<MemberRecord> {
  const snap = await db
    .collection('organizations')
    .doc(orgId)
    .collection('members')
    .doc(emailLower)
    .get();
  if (!snap.exists) {
    throw new HttpsError(
      'not-found',
      `No member record for ${emailLower} in this organization.`
    );
  }
  return snap.data() as MemberRecord;
}

async function assertCallerIsOrgAdmin(
  db: admin.firestore.Firestore,
  orgId: string,
  callerEmailLower: string
): Promise<MemberRecord> {
  const caller = await loadMember(db, orgId, callerEmailLower).catch(() => {
    throw new HttpsError(
      'permission-denied',
      'Caller is not a member of this organization.'
    );
  });
  if (
    !ADMIN_ROLE_IDS.includes(caller.roleId) ||
    isRevokedMemberStatus(caller.status)
  ) {
    throw new HttpsError(
      'permission-denied',
      'Caller does not have permission to reset passwords.'
    );
  }
  return caller;
}

async function assertCallerOutranksTarget(
  db: admin.firestore.Firestore,
  callerEmailLower: string,
  target: MemberRecord,
  targetEmailLower: string
): Promise<void> {
  const targetIsSuper =
    target.roleId === 'super_admin' ||
    (await isStrictSuperAdmin(db, targetEmailLower));
  if (!targetIsSuper) return;
  if (await isStrictSuperAdmin(db, callerEmailLower)) return;
  throw new HttpsError(
    'permission-denied',
    "Only a super admin can reset a super admin's password."
  );
}

async function assertTargetOnOrgDomain(
  db: admin.firestore.Firestore,
  orgId: string,
  callerEmailLower: string,
  targetEmailLower: string
): Promise<void> {
  const domain = normalizeEmailDomain(targetEmailLower);
  if (domain && (await isDomainVerifiedOnlyFor(db, domain, orgId))) return;
  if (await isStrictSuperAdmin(db, callerEmailLower)) return;
  throw new HttpsError(
    'permission-denied',
    "Only accounts on this organization's verified domains can be reset here."
  );
}

async function loadEmailConfig(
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

function buildResetEmail(opts: { resetUrl: string; targetEmail: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const { resetUrl, targetEmail } = opts;
  const subject = 'Reset your SpartBoard password';
  const text = [
    `An administrator requested a password reset for ${targetEmail}.`,
    '',
    'Reset your password:',
    resetUrl,
    '',
    "If you weren't expecting this email, you can safely ignore it.",
  ].join('\n');
  const safeUrl = escapeHtml(resetUrl);
  const safeEmail = escapeHtml(targetEmail);
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
      <tr><td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="padding:0 0 16px 0;">
            <div style="font-size:20px;font-weight:600;color:#1d2a5d;">Reset your password</div>
          </td></tr>
          <tr><td style="padding:0 0 16px 0;color:#334155;font-size:15px;line-height:1.5;">
            An administrator requested a password reset for <strong>${safeEmail}</strong>.
          </td></tr>
          <tr><td style="padding:16px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#2d3f89;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px;">Reset password</a>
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

export const resetOrganizationUserPassword = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
  },
  async (request): Promise<ResetPasswordResponse> => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }
    const callerEmail = request.auth.token.email;
    if (!callerEmail) {
      throw new HttpsError(
        'invalid-argument',
        'Caller must have an email associated with their account.'
      );
    }
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }
    const callerEmailLower = callerEmail.toLowerCase();

    const { orgId, email } = parsePayload(request.data);
    const db = admin.firestore();

    await assertCallerIsOrgAdmin(db, orgId, callerEmailLower);
    const target = await loadMember(db, orgId, email);
    await assertCallerOutranksTarget(db, callerEmailLower, target, email);
    await assertTargetOnOrgDomain(db, orgId, callerEmailLower, email);

    let resetUrl: string;
    try {
      resetUrl = await admin.auth().generatePasswordResetLink(email);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'auth/user-not-found') {
        throw new HttpsError(
          'failed-precondition',
          `${email} has no Auth account yet. Ask them to claim their invite first.`
        );
      }
      console.error('[resetOrganizationUserPassword] Auth error', safeErr(err));
      throw new HttpsError('internal', 'Failed to mint password-reset link.');
    }

    const emailConfig = await loadEmailConfig(db);
    if (emailConfig.enabled) {
      const mailId = crypto.randomBytes(16).toString('hex');
      const mailRef = db.collection('mail').doc(`pwreset-${mailId}`);
      const body = buildResetEmail({ resetUrl, targetEmail: email });
      const mailDoc: MailDoc = {
        to: [email],
        message: body,
      };
      if (emailConfig.from) mailDoc.from = emailConfig.from;
      if (emailConfig.replyTo) mailDoc.replyTo = emailConfig.replyTo;
      await mailRef.set(mailDoc);
      return { sent: true, email };
    }

    return { sent: false, email, resetUrl };
  }
);
