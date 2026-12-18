import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import type { LearningRole } from '@/config/professionalLearning';
import { isSiteAdminActor } from '@/utils/superAdmin';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { readOwnLearningRole } from './data/learningRoles';

export interface LearningRoleState {
  ready: boolean;
  role: LearningRole | null;
  buildingAdmin: boolean;
}

export function useLearningRole(): LearningRoleState {
  const auth = useContext(AuthContext);
  const email = auth?.user?.email?.toLowerCase() ?? null;
  const isAdmin = auth?.isAdmin ?? null;
  const admin =
    isAdmin === null ? null : isSiteAdminActor(isAdmin, auth?.adminDoc ?? null);
  const buildingAdmin =
    auth?.roleId === 'building_admin' && auth.orgId === OPERATOR_ORG_ID;
  const [listed, setListed] = useState<{
    email: string;
    role: LearningRole | null;
  } | null>(null);

  useEffect(() => {
    if (!email || admin !== false) return;
    let cancelled = false;
    readOwnLearningRole(email).then(
      (role) => {
        if (!cancelled) setListed({ email, role });
      },
      () => {
        if (!cancelled) setListed({ email, role: null });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [email, admin]);

  if (!auth || auth.loading || admin === null)
    return { ready: false, role: null, buildingAdmin: false };
  if (admin) return { ready: true, role: 'manager', buildingAdmin };
  if (!email) return { ready: true, role: null, buildingAdmin };
  const known = listed?.email === email ? listed : null;
  return { ready: known !== null, role: known?.role ?? null, buildingAdmin };
}
