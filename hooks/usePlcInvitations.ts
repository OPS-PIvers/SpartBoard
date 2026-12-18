import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { PlcInvitation } from '@/types';
import { callPlcMembership } from '@/utils/plcMembershipClient';

const INVITATIONS_COLLECTION = 'plc_invitations';

export function plcInvitationDocId(plcId: string, emailLower: string): string {
  return `${plcId}_${emailLower}`;
}

interface SendInviteArgs {
  plcId: string;
  plcName: string;
  inviteeEmail: string;
  orgId?: string | null;
}

interface UsePlcInvitationsResult {
  pendingInvites: PlcInvitation[];
  sentInvites: PlcInvitation[];
  loading: boolean;
  inviteCount: number;
  sendInvite: (args: SendInviteArgs) => Promise<void>;
  acceptInvite: (invite: PlcInvitation) => Promise<void>;
  declineInvite: (invite: PlcInvitation) => Promise<void>;
  revokeInvite: (invite: PlcInvitation) => Promise<void>;
}

function parseInvite(
  id: string,
  data: Record<string, unknown>
): PlcInvitation | null {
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
  const invite: PlcInvitation = {
    id,
    plcId: data.plcId,
    plcName: data.plcName,
    inviteeEmailLower: data.inviteeEmailLower,
    invitedByUid: data.invitedByUid,
    invitedByName: data.invitedByName,
    invitedAt: data.invitedAt,
    status,
  };
  if (typeof data.respondedAt === 'number') {
    invite.respondedAt = data.respondedAt;
  }
  if (typeof data.orgId === 'string' && data.orgId !== '') {
    invite.orgId = data.orgId;
  }
  return invite;
}

interface UsePlcInvitationsOptions {
  enabled?: boolean;
}

export const usePlcInvitations = (
  options?: UsePlcInvitationsOptions
): UsePlcInvitationsResult => {
  const enabled = options?.enabled ?? true;
  const { user } = useAuth();
  const [pendingInvites, setPendingInvites] = useState<PlcInvitation[]>([]);
  const [sentInvites, setSentInvites] = useState<PlcInvitation[]>([]);
  const [pendingLoaded, setPendingLoaded] = useState(false);
  const [sentLoaded, setSentLoaded] = useState(false);

  const myEmailLower = (user?.email ?? '').toLowerCase();

  useEffect(() => {
    if (!enabled || !user || isAuthBypass || !myEmailLower) {
      const timer = setTimeout(() => {
        setPendingInvites([]);
        setPendingLoaded(true);
      }, 0);
      return () => clearTimeout(timer);
    }
    const q = query(
      collection(db, INVITATIONS_COLLECTION),
      where('inviteeEmailLower', '==', myEmailLower),
      where('status', '==', 'pending')
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: PlcInvitation[] = [];
        snap.forEach((d) => {
          const parsed = parseInvite(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        list.sort((a, b) => b.invitedAt - a.invitedAt);
        setPendingInvites(list);
        setPendingLoaded(true);
      },
      (err) => {
        console.error('PLC pending-invites snapshot error:', err);
        setPendingLoaded(true);
      }
    );
    return () => unsubscribe();
  }, [user, myEmailLower, enabled]);

  useEffect(() => {
    if (!enabled || !user || isAuthBypass) {
      const timer = setTimeout(() => {
        setSentInvites([]);
        setSentLoaded(true);
      }, 0);
      return () => clearTimeout(timer);
    }
    const q = query(
      collection(db, INVITATIONS_COLLECTION),
      where('invitedByUid', '==', user.uid)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: PlcInvitation[] = [];
        snap.forEach((d) => {
          const parsed = parseInvite(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        list.sort((a, b) => b.invitedAt - a.invitedAt);
        setSentInvites(list);
        setSentLoaded(true);
      },
      (err) => {
        console.error('PLC sent-invites snapshot error:', err);
        setSentLoaded(true);
      }
    );
    return () => unsubscribe();
  }, [user, enabled]);

  const sendInvite = useCallback(
    async ({ plcId, plcName, inviteeEmail, orgId }: SendInviteArgs) => {
      if (!user) throw new Error('Not signed in');
      const emailLower = inviteeEmail.trim().toLowerCase();
      if (!emailLower || !emailLower.includes('@')) {
        throw new Error('Valid email required');
      }
      if (emailLower === myEmailLower) {
        throw new Error('You are already a member of this PLC');
      }
      const trimmedDisplayName = user.displayName?.trim() ?? '';
      const invitedByName =
        trimmedDisplayName !== ''
          ? trimmedDisplayName
          : (user.email ?? 'A teacher');
      const inviteId = plcInvitationDocId(plcId, emailLower);
      const hasOrg = typeof orgId === 'string' && orgId !== '';
      await setDoc(doc(db, INVITATIONS_COLLECTION, inviteId), {
        plcId,
        plcName,
        inviteeEmailLower: emailLower,
        invitedByUid: user.uid,
        invitedByName,
        invitedAt: Date.now(),
        status: 'pending',
        ...(hasOrg ? { orgId } : {}),
      });
    },
    [user, myEmailLower]
  );

  const acceptInvite = useCallback(
    async (invite: PlcInvitation) => {
      if (!user) throw new Error('Not signed in');
      if (invite.inviteeEmailLower !== myEmailLower) {
        throw new Error('Invitation is addressed to a different account');
      }
      if (invite.status !== 'pending') {
        throw new Error('Invitation is no longer pending');
      }
      await callPlcMembership({ action: 'acceptInvite', inviteId: invite.id });
    },
    [user, myEmailLower]
  );

  const declineInvite = useCallback(
    async (invite: PlcInvitation) => {
      if (!user) throw new Error('Not signed in');
      if (invite.inviteeEmailLower !== myEmailLower) {
        throw new Error('Invitation is addressed to a different account');
      }
      await setDoc(
        doc(db, INVITATIONS_COLLECTION, invite.id),
        { status: 'declined', respondedAt: Date.now() },
        { merge: true }
      );
    },
    [user, myEmailLower]
  );

  const revokeInvite = useCallback(
    async (invite: PlcInvitation) => {
      if (!user) throw new Error('Not signed in');
      await deleteDoc(doc(db, INVITATIONS_COLLECTION, invite.id));
    },
    [user]
  );

  return useMemo(
    () => ({
      pendingInvites,
      sentInvites,
      loading: !pendingLoaded || !sentLoaded,
      inviteCount: pendingInvites.length,
      sendInvite,
      acceptInvite,
      declineInvite,
      revokeInvite,
    }),
    [
      pendingInvites,
      sentInvites,
      pendingLoaded,
      sentLoaded,
      sendInvite,
      acceptInvite,
      declineInvite,
      revokeInvite,
    ]
  );
};
