import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useOrgSubscriptionReset } from '@/hooks/useOrgSubscriptionReset';
import type { MemberRecord, UserRecord } from '@/types/organization';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { devOrgFixture } from '@/utils/devOrgFixture';
import type { InviteIntent } from '@/utils/csvImport';

export interface InviteResult {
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
export interface InviteError {
  email: string;
  reason: string;
}
export interface InviteResponse {
  invitations: InviteResult[];
  errors: InviteError[];
}

export interface DeleteUserBlocker {
  kind: 'shared_board' | 'plc' | 'org_membership';
  id: string;
  label: string;
}
export interface DeleteUserSummary {
  uid: string | null;
  userDocsFound: number;
  storageObjectsFound: number;
  quizSessionsPreserved: number;
  memberDocRemoved: boolean;
  adminDocRemoved: boolean;
  authAccountRemoved: boolean;
}
export interface DeleteUserResponse {
  deleted: boolean;
  email: string;
  blockers: DeleteUserBlocker[];
  summary: DeleteUserSummary;
}

const BATCH_CHUNK = 1000;

const chunk = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const rewriteClaimUrls = (response: InviteResponse): InviteResponse => {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  return {
    ...response,
    invitations: response.invitations.map((inv) =>
      inv.token ? { ...inv, claimUrl: `${origin}/invite/${inv.token}` } : inv
    ),
  };
};

const nameFromEmail = (email: string): string => {
  const local = email.split('@')[0] ?? email;
  return local
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
};

const createMemberReader = () => {
  let kept = new Map<string, { signature: string; member: MemberRecord }>();
  return (docs: { id: string; data: () => object }[]): MemberRecord[] => {
    const next = new Map<string, { signature: string; member: MemberRecord }>();
    const members = docs.map((d) => {
      const read = { email: d.id, ...d.data() } as MemberRecord;
      const signature = JSON.stringify(read);
      const previous = kept.get(d.id);
      const entry =
        previous?.signature === signature
          ? previous
          : { signature, member: read };
      next.set(d.id, entry);
      return entry.member;
    });
    kept = next;
    return members;
  };
};

const userRecords = new WeakMap<
  MemberRecord,
  {
    orgId: string;
    activityMs: number | null | undefined;
    record: UserRecord;
  }
>();

const toUserRecord = (
  m: MemberRecord,
  orgId: string,
  activityMs: number | null | undefined
): UserRecord => {
  const cached = userRecords.get(m);
  if (cached?.orgId === orgId && cached.activityMs === activityMs) {
    return cached.record;
  }
  const record = buildUserRecord(m, orgId, activityMs);
  userRecords.set(m, { orgId, activityMs, record });
  return record;
};

const buildUserRecord = (
  m: MemberRecord,
  orgId: string,
  activityMs: number | null | undefined
): UserRecord => {
  const lastActive =
    activityMs != null
      ? new Date(activityMs).toISOString()
      : (m.lastActive ?? null);
  return {
    id: m.email,
    orgId,
    name: m.name ?? nameFromEmail(m.email),
    email: m.email,
    role: m.roleId,
    buildingIds: m.buildingIds ?? [],
    ...(m.positionId ? { positionId: m.positionId } : {}),
    status: m.status,
    lastActive,
    invitedAt: m.invitedAt,
  };
};

const userPatchToMemberPatch = (
  patch: Partial<UserRecord>
): Record<string, unknown> => {
  const {
    id: _omitId,
    email: _omitEmail,
    orgId: _omitOrg,
    role,
    ...rest
  } = patch;
  const memberPatch: Record<string, unknown> = { ...rest };
  if (role !== undefined) memberPatch.roleId = role;
  return memberPatch;
};

export const useOrgMembers = (orgId: string | null) => {
  const { user } = useAuth();
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [activityMs, setActivityMs] = useState<Map<string, number | null>>(
    () => new Map()
  );
  const [activityPartial, setActivityPartial] = useState<{
    partial: boolean;
    failedBatchCount: number;
  }>({ partial: false, failedBatchCount: 0 });

  const shouldSubscribe = !isAuthBypass && Boolean(user) && Boolean(orgId);
  const [loading, setLoading] = useState<boolean>(shouldSubscribe);

  useOrgSubscriptionReset(shouldSubscribe, orgId, (shouldClear) => {
    setLoading(shouldSubscribe);
    setActivityMs(new Map());
    setActivityPartial({ partial: false, failedBatchCount: 0 });
    if (shouldClear) {
      setMembers([]);
      setError(null);
    }
  });

  useEffect(() => {
    if (!shouldSubscribe || !orgId) return;

    const readMembers = createMemberReader();
    const unsub = onSnapshot(
      collection(db, 'organizations', orgId, 'members'),
      (snapshot) => {
        setMembers(readMembers(snapshot.docs));
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error(`[useOrgMembers:${orgId}] snapshot error:`, err);
        setError(err);
        setLoading(false);
      }
    );
    return unsub;
  }, [shouldSubscribe, orgId]);

  useEffect(() => {
    if (!shouldSubscribe || !orgId) return;
    let cancelled = false;
    const callable = httpsCallable<
      { orgId: string },
      {
        activity: { email: string; lastActiveMs: number | null }[];
        partial?: boolean;
        failedBatchCount?: number;
      }
    >(functions, 'getOrgUserActivity');
    callable({ orgId })
      .then((result) => {
        if (cancelled) return;
        const next = new Map<string, number | null>();
        for (const entry of result.data.activity) {
          next.set(entry.email.toLowerCase(), entry.lastActiveMs);
        }
        setActivityMs(next);
        setActivityPartial({
          partial: result.data.partial === true,
          failedBatchCount:
            typeof result.data.failedBatchCount === 'number'
              ? result.data.failedBatchCount
              : 0,
        });
      })
      .catch((err) => {
        console.error(`[useOrgMembers:${orgId}] getOrgUserActivity:`, err);
        if (!cancelled) {
          setActivityPartial({ partial: true, failedBatchCount: 0 });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldSubscribe, orgId]);

  const fixture = devOrgFixture(orgId);
  const shownMembers = fixture?.members ?? members;
  const users = useMemo<UserRecord[]>(
    () =>
      orgId
        ? shownMembers.map((m) =>
            toUserRecord(m, orgId, activityMs.get(m.email))
          )
        : [],
    [shownMembers, orgId, activityMs]
  );

  const updateMember = async (
    id: string,
    patch: Partial<UserRecord>
  ): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const memberPatch = userPatchToMemberPatch(patch);
    if (Object.keys(memberPatch).length === 0) return;
    await callOrgAdmin({
      action: 'updateMembers',
      orgId,
      ids: [id],
      patch: memberPatch,
    });
  };

  const bulkUpdateMembers = async (
    ids: string[],
    patch: Partial<UserRecord>
  ): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const memberPatch = userPatchToMemberPatch(patch);
    if (Object.keys(memberPatch).length === 0 || ids.length === 0) return;
    for (const part of chunk(ids, BATCH_CHUNK)) {
      await callOrgAdmin({
        action: 'updateMembers',
        orgId,
        ids: part,
        patch: memberPatch,
      });
    }
  };

  const removeMembers = async (ids: string[]): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    if (ids.length === 0) return;
    for (const part of chunk(ids, BATCH_CHUNK)) {
      await callOrgAdmin({ action: 'removeMembers', orgId, ids: part });
    }
  };

  const deleteUserAccount = async (
    email: string,
    opts: { dryRun: boolean }
  ): Promise<DeleteUserResponse> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const callable = httpsCallable<
      { orgId: string; email: string; dryRun: boolean },
      DeleteUserResponse
    >(functions, 'deleteOrganizationUser');
    const result = await callable({
      orgId,
      email: email.toLowerCase(),
      dryRun: opts.dryRun,
    });
    return result.data;
  };

  const inviteMembers = async (
    emails: string[],
    roleId: string,
    buildingIds: string[],
    message?: string
  ): Promise<InviteResponse> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const callable = httpsCallable<
      {
        orgId: string;
        invitations: InviteIntent[];
        message?: string;
      },
      InviteResponse
    >(functions, 'createOrganizationInvites');
    const result = await callable({
      orgId,
      invitations: emails.map((email) => ({
        email,
        roleId,
        buildingIds,
      })),
      message,
    });
    return rewriteClaimUrls(result.data);
  };

  const bulkInviteMembers = async (
    intents: InviteIntent[],
    message?: string
  ): Promise<InviteResponse> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    if (intents.length === 0) {
      return { invitations: [], errors: [] };
    }
    const callable = httpsCallable<
      {
        orgId: string;
        invitations: InviteIntent[];
        message?: string;
        skipExisting: boolean;
      },
      InviteResponse
    >(functions, 'createOrganizationInvites');
    const result = await callable({
      orgId,
      invitations: intents,
      message,
      skipExisting: true,
    });
    return rewriteClaimUrls(result.data);
  };

  const resendInvite = async (email: string): Promise<InviteResponse> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const emailLower = email.toLowerCase();
    const existing = members.find((m) => m.email === emailLower);
    if (!existing) {
      throw new Error(`No member record for ${email}.`);
    }
    const callable = httpsCallable<
      {
        orgId: string;
        invitations: InviteIntent[];
        message?: string;
      },
      InviteResponse
    >(functions, 'createOrganizationInvites');
    const result = await callable({
      orgId,
      invitations: [
        {
          email: emailLower,
          roleId: existing.roleId,
          buildingIds: existing.buildingIds ?? [],
        },
      ],
    });
    return rewriteClaimUrls(result.data);
  };

  const resetPassword = async (
    email: string
  ): Promise<{ sent: boolean; email: string; resetUrl?: string }> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const callable = httpsCallable<
      { orgId: string; email: string },
      { sent: boolean; email: string; resetUrl?: string }
    >(functions, 'resetOrganizationUserPassword');
    const result = await callable({ orgId, email: email.toLowerCase() });
    return result.data;
  };

  return {
    members: shownMembers,
    users,
    loading: fixture ? false : loading,
    error,
    activityPartial: activityPartial.partial,
    updateMember,
    bulkUpdateMembers,
    removeMembers,
    deleteUserAccount,
    inviteMembers,
    bulkInviteMembers,
    resendInvite,
    resetPassword,
  };
};
