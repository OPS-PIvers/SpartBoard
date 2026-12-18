import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import type { LearningRole } from '@/config/professionalLearning';
import { isSiteAdminActor } from '@/utils/superAdmin';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { readOwnLearningRole } from './data/learningRoles';

export interface LearningRoleState {
  /** False until the role is known. */
  ready: boolean;
  /** Site admins count as Managers (L17); everyone else needs a list entry. */
  role: LearningRole | null;
  /** A building admin sees their buildings' required training with no role (L17). */
  buildingAdmin: boolean;
}

/** The signed-in person's Author or Manager role, read once per email. */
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
