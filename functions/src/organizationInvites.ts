import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import * as crypto from 'crypto';
import { assertViewAsAllowed } from './viewAsGuard';
import { isRevokedMemberStatus, isStrictSuperAdmin } from './authz';
import { safeErr } from './safeLog';

if (!admin.apps.length) {
  admin.initializeApp();
}

export type RoleId = string;
export type UserStatus = 'active' | 'invited' | 'inactive';

export interface RawInviteInput {
  email?: unknown;
  roleId?: unknown;
  buildingIds?: unknown;
  name?: unknown;
}

export interface NormalizedInvite {
  email: string;
  roleId: string;
  buildingIds: string[];
  name?: string;
}

export interface CreateInvitesPayload {
  orgId: string;
  invitations: NormalizedInvite[];
  message?: string;
  expiresInDays: number;
  skipExisting?: boolean;
}

export interface CreateInviteResult {
  email: string;
  token: string;
  claimUrl: string;
  status:
    | 'created'
    | 'already_active'
    | 'already_invited'
    | 'already_inactive'
    | 'skipped';
}

export interface CreateInviteError {
  email: string;
  reason: string;
}

export interface CreateOrganizationInvitesResponse {
  invitations: CreateInviteResult[];
  errors: CreateInviteError[];
}

export interface InvitationRecord {
  token: string;
  orgId: string;
  email: string;
  roleId: RoleId;
  buildingIds: string[];
  createdAt: string;
  expiresAt: string;
  issuedBy: string;
  claimedAt?: string;
  claimedByUid?: string;
}

export interface MemberRecord {
  email: string;
  orgId: string;
  roleId: RoleId;
  buildingIds: string[];
  status: UserStatus;
  uid?: string;
  name?: string;
  invitedAt?: string;
  lastActive?: string | null;
  addedBy?: string;
  addedBySource?: string;
}

export interface OrgLite {
  id: string;
  name: string;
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

export const ADMIN_ROLE_IDS: readonly RoleId[] = [
  'super_admin',
  'domain_admin',
];

const SUPER_ADMIN_ONLY_REASON = 'Only a super admin can invite a super admin.';

export const MAX_EXPIRES_IN_DAYS = 60;

export const DEFAULT_EXPIRES_IN_DAYS = 14;

export function clampExpiresInDays(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_EXPIRES_IN_DAYS;
  }
  const rounded = Math.floor(raw);
  if (rounded <= 0) return DEFAULT_EXPIRES_IN_DAYS;
  if (rounded > MAX_EXPIRES_IN_DAYS) return MAX_EXPIRES_IN_DAYS;
  return rounded;
}

export function normalizeInvite(
  raw: RawInviteInput
): { invite: NormalizedInvite } | { error: CreateInviteError } {
  const rawEmail = typeof raw.email === 'string' ? raw.email.trim() : '';
  if (!rawEmail) {
    return {
      error: {
        email: '',
        reason: 'Missing email.',
      },
    };
  }
  const email = rawEmail.toLowerCase();
  const atIdx = email.indexOf('@');
  if (
    atIdx < 1 ||
    /\s/.test(email) ||
    email.indexOf('.', atIdx + 1) < atIdx + 2
  ) {
    return { error: { email, reason: 'Malformed email address.' } };
  }

  const roleId = typeof raw.roleId === 'string' ? raw.roleId.trim() : '';
  if (!roleId) {
    return { error: { email, reason: 'Missing roleId.' } };
  }

  let buildingIds: string[] = [];
  if (Array.isArray(raw.buildingIds)) {
    buildingIds = raw.buildingIds
      .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      .map((b) => b.trim());
  }

  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim()
      : undefined;

  const invite: NormalizedInvite = { email, roleId, buildingIds };
  if (name !== undefined) invite.name = name;
  return { invite };
}

export function parseCreateInvitesPayload(raw: unknown): {
  payload: CreateInvitesPayload;
  perEntryErrors: CreateInviteError[];
} {
  if (!raw || typeof raw !== 'object') {
    throw new HttpsError('invalid-argument', 'Payload must be an object.');
  }
  const obj = raw as Record<string, unknown>;

  const orgId = typeof obj.orgId === 'string' ? obj.orgId.trim() : '';
  if (!orgId) {
    throw new HttpsError('invalid-argument', 'orgId is required.');
  }

  const invitationsRaw = obj.invitations;
  if (!Array.isArray(invitationsRaw) || invitationsRaw.length === 0) {
    throw new HttpsError(
      'invalid-argument',
      'invitations must be a non-empty array.'
    );
  }

  const invitations: NormalizedInvite[] = [];
  const perEntryErrors: CreateInviteError[] = [];
  for (const entry of invitationsRaw) {
    if (!entry || typeof entry !== 'object') {
      perEntryErrors.push({ email: '', reason: 'Invalid invite entry.' });
      continue;
    }
    const result = normalizeInvite(entry as RawInviteInput);
    if ('error' in result) {
      perEntryErrors.push(result.error);
    } else {
      invitations.push(result.invite);
    }
  }

  const expiresInDays = clampExpiresInDays(obj.expiresInDays);

  return {
    payload: {
      orgId,
      invitations,
      expiresInDays,
      ...(typeof obj.message === 'string' ? { message: obj.message } : {}),
      ...(obj.skipExisting === true ? { skipExisting: true } : {}),
    },
    perEntryErrors,
  };
}

export interface ClaimInvitePayload {
  token: string;
  orgId: string;
}

export function parseClaimInvitePayload(raw: unknown): ClaimInvitePayload {
  if (!raw || typeof raw !== 'object') {
    throw new HttpsError('invalid-argument', 'Payload must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const token = typeof obj.token === 'string' ? obj.token.trim() : '';
  const orgId = typeof obj.orgId === 'string' ? obj.orgId.trim() : '';
  if (!token) throw new HttpsError('invalid-argument', 'token is required.');
  if (!orgId) throw new HttpsError('invalid-argument', 'orgId is required.');
  return { token, orgId };
}

export function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function buildClaimUrl(token: string, orgId: string): string {
  return `${CLAIM_URL_ORIGIN}/invite/${token}?org=${encodeURIComponent(orgId)}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRoleLabel(roleId: string): string {
  return roleId
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function buildInvitationEmail(opts: {
  orgName: string;
  roleId: string;
  claimUrl: string;
  expiresAt: string;
  personalMessage?: string;
}): { subject: string; text: string; html: string } {
  const { orgName, roleId, claimUrl, expiresAt, personalMessage } = opts;
  const roleLabel = formatRoleLabel(roleId);
  const expiryDate = new Date(expiresAt);
  const expiryFormatted = expiryDate.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });

  const subject = `You're invited to ${orgName} on SpartBoard`;

  const textLines = [
    `You've been invited to join ${orgName} on SpartBoard as a ${roleLabel}.`,
    '',
  ];
  if (personalMessage && personalMessage.trim()) {
    textLines.push('A note from your administrator:');
    for (const line of personalMessage.trim().split('\n')) {
      textLines.push(`  ${line}`);
    }
    textLines.push('');
  }
  textLines.push(
    'Accept your invitation:',
    claimUrl,
    '',
    `This invitation expires on ${expiryFormatted} (UTC).`,
    '',
    "If you weren't expecting this email, you can safely ignore it."
  );
  const text = textLines.join('\n');

  const safeOrg = escapeHtml(orgName);
  const safeRole = escapeHtml(roleLabel);
  const safeExpiry = escapeHtml(expiryFormatted);
  const safeUrl = escapeHtml(claimUrl);
  const messageBlock =
    personalMessage && personalMessage.trim()
      ? `
        <tr><td style="padding:0 0 16px 0;">
          <div style="border-left:3px solid #2d3f89;padding:8px 12px;color:#334155;font-style:italic;background:#f8fafc;">
            ${escapeHtml(personalMessage.trim()).replace(/\n/g, '<br>')}
          </div>
        </td></tr>`
      : '';

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 0;">
      <tr><td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td style="padding:0 0 16px 0;">
            <div style="font-size:20px;font-weight:600;color:#1d2a5d;">You're invited to ${safeOrg}</div>
          </td></tr>
          <tr><td style="padding:0 0 16px 0;color:#334155;font-size:15px;line-height:1.5;">
            You've been invited to join <strong>${safeOrg}</strong> on SpartBoard as a <strong>${safeRole}</strong>.
          </td></tr>
          ${messageBlock}
          <tr><td style="padding:16px 0;">
            <a href="${safeUrl}" style="display:inline-block;background:#2d3f89;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;font-size:15px;">Accept invitation</a>
          </td></tr>
          <tr><td style="padding:16px 0 0 0;color:#64748b;font-size:13px;line-height:1.5;">
            This invitation expires on <strong>${safeExpiry}</strong> (UTC).<br>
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

export function computeExpiresAt(now: Date, expiresInDays: number): string {
  const clamped = clampExpiresInDays(expiresInDays);
  const expiresAt = new Date(now.getTime() + clamped * 24 * 60 * 60 * 1000);
  return expiresAt.toISOString();
}

export function planMemberWrite(
  existing: MemberRecord | undefined,
  invite: NormalizedInvite,
  {
    orgId,
    now,
    addedBy,
    skipExisting = false,
  }: {
    orgId: string;
    now: Date;
    addedBy: string;
    skipExisting?: boolean;
  }
):
  | { action: 'already_active' | 'already_invited' | 'already_inactive' }
  | {
      action: 'create';
      patch: Partial<MemberRecord> & Pick<MemberRecord, 'email' | 'orgId'>;
    } {
  if (existing?.status === 'active') {
    return { action: 'already_active' };
  }
  if (skipExisting && existing) {
    return {
      action:
        existing.status === 'inactive' ? 'already_inactive' : 'already_invited',
    };
  }

  const patch: Partial<MemberRecord> & Pick<MemberRecord, 'email' | 'orgId'> = {
    email: invite.email,
    orgId,
    roleId: invite.roleId,
    buildingIds: invite.buildingIds,
    status: 'invited',
    invitedAt: now.toISOString(),
    addedBy,
  };
  if (invite.name !== undefined) {
    patch.name = invite.name;
  } else if (existing?.name !== undefined) {
    patch.name = existing.name;
  }
  return { action: 'create', patch };
}

export type ClaimVerdict =
  | {
      ok: true;
      memberPatch: Partial<MemberRecord>;
      invitationPatch: Partial<InvitationRecord>;
    }
  | {
      ok: false;
      code:
        | 'not-found'
        | 'failed-precondition'
        | 'deadline-exceeded'
        | 'permission-denied'
        | 'internal';
      message: string;
    };

export function evaluateClaim({
  invitation,
  member,
  signedInEmailLower,
  signedInEmailVerified,
  signedInUid,
  now,
}: {
  invitation: InvitationRecord | undefined;
  member: MemberRecord | undefined;
  signedInEmailLower: string;
  signedInEmailVerified: boolean;
  signedInUid: string;
  now: Date;
}): ClaimVerdict {
  if (!signedInEmailVerified) {
    return {
      ok: false,
      code: 'permission-denied',
      message:
        'Your email address must be verified before claiming an invitation.',
    };
  }
  if (!invitation) {
    return {
      ok: false,
      code: 'not-found',
      message: 'Invitation not found or already used.',
    };
  }
  if (invitation.claimedAt) {
    if (
      invitation.email === signedInEmailLower &&
      member?.status === 'active' &&
      member.uid === signedInUid
    ) {
      return { ok: true, memberPatch: {}, invitationPatch: {} };
    }
    return {
      ok: false,
      code: 'failed-precondition',
      message: 'Invitation already claimed.',
    };
  }
  if (new Date(invitation.expiresAt).getTime() < now.getTime()) {
    return {
      ok: false,
      code: 'deadline-exceeded',
      message: 'Invitation expired.',
    };
  }
  if (invitation.email !== signedInEmailLower) {
    return {
      ok: false,
      code: 'permission-denied',
      message: 'This invitation is not for this account.',
    };
  }
  if (!member) {
    return {
      ok: false,
      code: 'internal',
      message:
        'Invitation is valid but no matching member record exists. Contact an administrator.',
    };
  }
  const nowIso = now.toISOString();
  const invitationPatch = { claimedAt: nowIso, claimedByUid: signedInUid };
  if (member.status === 'active') {
    return {
      ok: true,
      memberPatch: { uid: signedInUid, lastActive: nowIso },
      invitationPatch,
    };
  }
  if (member.status !== 'invited') {
    return {
      ok: false,
      code: 'not-found',
      message: 'Invitation not found or already used.',
    };
  }
  return {
    ok: true,
    memberPatch: { uid: signedInUid, status: 'active', lastActive: nowIso },
    invitationPatch,
  };
}

async function assertCallerIsOrgAdmin(
  db: admin.firestore.Firestore,
  orgId: string,
  callerEmailLower: string
): Promise<MemberRecord> {
  const memberRef = db
    .collection('organizations')
    .doc(orgId)
    .collection('members')
    .doc(callerEmailLower);
  const snap = await memberRef.get();
  if (!snap.exists) {
    throw new HttpsError(
      'permission-denied',
      'Caller is not a member of this organization.'
    );
  }
  const data = snap.data() as MemberRecord;
  if (
    !ADMIN_ROLE_IDS.includes(data.roleId) ||
    isRevokedMemberStatus(data.status)
  ) {
    throw new HttpsError(
      'permission-denied',
      'Caller does not have permission to invite members.'
    );
  }
  return data;
}

async function loadOrg(
  db: admin.firestore.Firestore,
  orgId: string
): Promise<OrgLite> {
  const orgRef = db.collection('organizations').doc(orgId);
  const snap = await orgRef.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', `Organization '${orgId}' not found.`);
  }
  const data = snap.data() ?? {};
  const name = typeof data.name === 'string' && data.name ? data.name : orgId;
  return { id: orgId, name };
}

async function loadInviteEmailConfig(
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

async function loadRoleIds(
  db: admin.firestore.Firestore,
  orgId: string
): Promise<Set<string>> {
  const rolesSnap = await db
    .collection('organizations')
    .doc(orgId)
    .collection('roles')
    .get();
  return new Set(rolesSnap.docs.map((d) => d.id));
}

async function loadBuildingIds(
  db: admin.firestore.Firestore,
  orgId: string
): Promise<Set<string>> {
  const snap = await db
    .collection('organizations')
    .doc(orgId)
    .collection('buildings')
    .get();
  return new Set(snap.docs.map((d) => d.id));
}

export function filterValidBuildingIds(
  requested: string[],
  known: Set<string>,
  email: string
): string[] {
  const valid: string[] = [];
  const dropped: string[] = [];
  for (const id of requested) {
    if (known.has(id)) {
      valid.push(id);
    } else {
      dropped.push(id);
    }
  }
  if (dropped.length > 0) {
    console.warn(
      `[organizationInvites] Dropped unknown buildingIds for ${email}: ${dropped.join(', ')}`
    );
  }
  return valid;
}

export const createOrganizationInvites = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
  },
  async (request): Promise<CreateOrganizationInvitesResponse> => {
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
    const callerUid = request.auth.uid;

    const { payload, perEntryErrors } = parseCreateInvitesPayload(request.data);

    const db = admin.firestore();

    const org = await loadOrg(db, payload.orgId);
    await assertCallerIsOrgAdmin(db, payload.orgId, callerEmailLower);
    let callerSuperCheck: Promise<boolean> | undefined;
    const callerIsSuperAdmin = () =>
      (callerSuperCheck ??= isStrictSuperAdmin(db, callerEmailLower));

    const validRoleIds = await loadRoleIds(db, payload.orgId);
    const validBuildingIds = await loadBuildingIds(db, payload.orgId);
    const emailConfig = await loadInviteEmailConfig(db);

    const results: CreateInviteResult[] = [];
    const errors: CreateInviteError[] = [...perEntryErrors];

    const byEmail = new Map<string, NormalizedInvite>();
    for (const invite of payload.invitations) {
      byEmail.set(invite.email, invite);
    }

    for (const invite of byEmail.values()) {
      if (!validRoleIds.has(invite.roleId)) {
        errors.push({
          email: invite.email,
          reason: `Unknown roleId '${invite.roleId}'.`,
        });
        continue;
      }
      if (invite.roleId === 'super_admin' && !(await callerIsSuperAdmin())) {
        errors.push({
          email: invite.email,
          reason: SUPER_ADMIN_ONLY_REASON,
        });
        continue;
      }
      const scopedBuildingIds = filterValidBuildingIds(
        invite.buildingIds,
        validBuildingIds,
        invite.email
      );
      const scopedInvite: NormalizedInvite = {
        ...invite,
        buildingIds: scopedBuildingIds,
      };

      try {
        const result = await writeInvitation(db, {
          orgId: payload.orgId,
          orgName: org.name,
          invite: scopedInvite,
          expiresInDays: payload.expiresInDays,
          issuedBy: callerUid,
          personalMessage: payload.message,
          emailConfig,
          callerIsSuperAdmin,
          skipExisting: payload.skipExisting === true,
        });
        results.push(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error.';
        console.error(
          `[organizationInvites] Failed to create invite for ${invite.email}:`,
          safeErr(err)
        );
        errors.push({ email: invite.email, reason: message });
      }
    }

    return { invitations: results, errors };
  }
);

async function writeInvitation(
  db: admin.firestore.Firestore,
  opts: {
    orgId: string;
    orgName: string;
    invite: NormalizedInvite;
    expiresInDays: number;
    issuedBy: string;
    personalMessage?: string;
    emailConfig: InviteEmailConfig;
    callerIsSuperAdmin: () => Promise<boolean>;
    skipExisting?: boolean;
  }
): Promise<CreateInviteResult> {
  const {
    orgId,
    orgName,
    invite,
    expiresInDays,
    issuedBy,
    personalMessage,
    emailConfig,
    callerIsSuperAdmin,
    skipExisting,
  } = opts;
  const now = new Date();

  const memberRef = db
    .collection('organizations')
    .doc(orgId)
    .collection('members')
    .doc(invite.email);

  const token = generateToken();
  const invitationRef = db
    .collection('organizations')
    .doc(orgId)
    .collection('invitations')
    .doc(token);
  const mailRef = db.collection('mail').doc(token);

  type SkipStatus = 'already_active' | 'already_invited' | 'already_inactive';
  const status = await db.runTransaction(
    async (tx): Promise<'created' | SkipStatus> => {
      const memberSnap = await tx.get(memberRef);
      const existing = memberSnap.exists
        ? (memberSnap.data() as MemberRecord)
        : undefined;

      const plan = planMemberWrite(existing, invite, {
        orgId,
        now,
        addedBy: issuedBy,
        skipExisting,
      });

      if (plan.action !== 'create') return plan.action;
      if (existing?.roleId === 'super_admin' && !(await callerIsSuperAdmin())) {
        throw new Error(SUPER_ADMIN_ONLY_REASON);
      }

      tx.set(memberRef, plan.patch, { merge: true });
      tx.delete(
        db.doc(`organizations/${orgId}/removedMembers/${invite.email}`)
      );

      const expiresAt = computeExpiresAt(now, expiresInDays);
      const invitation: InvitationRecord = {
        token,
        orgId,
        email: invite.email,
        roleId: invite.roleId,
        buildingIds: invite.buildingIds,
        createdAt: now.toISOString(),
        expiresAt,
        issuedBy,
      };
      tx.set(invitationRef, invitation);

      if (emailConfig.enabled) {
        const body = buildInvitationEmail({
          orgName,
          roleId: invite.roleId,
          claimUrl: buildClaimUrl(token, orgId),
          expiresAt,
          personalMessage,
        });
        const mailDoc: MailDoc = {
          to: [invite.email],
          message: body,
        };
        if (emailConfig.from) mailDoc.from = emailConfig.from;
        if (emailConfig.replyTo) mailDoc.replyTo = emailConfig.replyTo;
        tx.set(mailRef, mailDoc);
      }
      return 'created';
    }
  );

  if (status !== 'created') {
    return { email: invite.email, token: '', claimUrl: '', status };
  }
  await clearUidTombstones(db, orgId, invite.email);

  return {
    email: invite.email,
    token,
    claimUrl: buildClaimUrl(token, orgId),
    status: 'created',
  };
}

async function clearUidTombstones(
  db: admin.firestore.Firestore,
  orgId: string,
  email: string
): Promise<void> {
  try {
    const user = await admin.auth().getUserByEmail(email);
    const held = await db
      .collection(`organizations/${orgId}/removedMembers`)
      .where('uid', '==', user.uid)
      .get();
    await Promise.all(held.docs.map((d) => d.ref.delete()));
  } catch (err) {
    if ((err as { code?: unknown }).code === 'auth/user-not-found') return;
    console.warn(
      '[organizationInvites] removal tombstone cleanup failed',
      safeErr(err)
    );
  }
}

export interface ClaimOrganizationInviteResponse {
  orgId: string;
  roleId: RoleId;
  buildingIds: string[];
}

export const claimOrganizationInvite = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
  },
  async (request): Promise<ClaimOrganizationInviteResponse> => {
    await assertViewAsAllowed(request);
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
        'Your email address must be verified before claiming an invitation.'
      );
    }
    const { token, orgId } = parseClaimInvitePayload(request.data);
    const signedInEmailLower = callerEmail.toLowerCase();
    const signedInUid = request.auth.uid;

    const db = admin.firestore();

    const invitationRef = db
      .collection('organizations')
      .doc(orgId)
      .collection('invitations')
      .doc(token);

    const result = await db.runTransaction(async (tx) => {
      const invitationSnap = await tx.get(invitationRef);
      const invitation = invitationSnap.exists
        ? (invitationSnap.data() as InvitationRecord)
        : undefined;

      const memberEmail = invitation?.email ?? signedInEmailLower;
      const memberRef = db
        .collection('organizations')
        .doc(orgId)
        .collection('members')
        .doc(memberEmail);
      const memberSnap = await tx.get(memberRef);
      const member = memberSnap.exists
        ? (memberSnap.data() as MemberRecord)
        : undefined;

      const verdict = evaluateClaim({
        invitation,
        member,
        signedInEmailLower,
        signedInEmailVerified: request.auth?.token.email_verified === true,
        signedInUid,
        now: new Date(),
      });

      if (!verdict.ok) {
        throw new HttpsError(verdict.code, verdict.message);
      }

      if (Object.keys(verdict.memberPatch).length > 0) {
        tx.update(memberRef, verdict.memberPatch);
      }
      if (Object.keys(verdict.invitationPatch).length > 0) {
        tx.update(invitationRef, verdict.invitationPatch);
      }

      if (!member) {
        throw new HttpsError(
          'internal',
          'Member record disappeared mid-transaction.'
        );
      }

      return {
        orgId,
        roleId: member.roleId,
        buildingIds: member.buildingIds,
      };
    });

    return result;
  }
);
