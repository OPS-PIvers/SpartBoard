import React, { useEffect, useState } from 'react';
import { auth } from '@/config/firebase';
import {
  enrollStaffMember,
  readStaffIdentity,
  type StaffIdentity,
} from '@/utils/staffAudience';
import { useStaffCopy } from '@/hooks/useStaffCopy';
import { StaffChecking, StaffSignInScreen } from './StaffSignInGate';

export type StaffGateStatus = 'off' | 'checking' | 'sign-in' | 'ok';

export interface StaffAudienceGate {
  status: StaffGateStatus;
  identity: StaffIdentity | null;
  screen: React.ReactNode;
}

interface Checked {
  uid: string | null;
  identity: StaffIdentity | null;
}

export function useStaffAudienceGate(active: boolean): StaffAudienceGate {
  const [checked, setChecked] = useState<Checked | null>(null);
  const uid = auth.currentUser?.uid ?? null;
  useStaffCopy(active);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const user = auth.currentUser;
    void readStaffIdentity(user)
      .catch(() => null)
      .then(async (identity) => {
        if (identity) await enrollStaffMember(auth);
        if (!cancelled) setChecked({ uid: user?.uid ?? null, identity });
      });
    return () => {
      cancelled = true;
    };
  }, [active, uid]);

  if (!active) return { status: 'off', identity: null, screen: null };
  if (!checked || checked.uid !== uid) {
    return { status: 'checking', identity: null, screen: <StaffChecking /> };
  }
  if (!checked.identity) {
    return { status: 'sign-in', identity: null, screen: <StaffSignInScreen /> };
  }
  return { status: 'ok', identity: checked.identity, screen: null };
}
