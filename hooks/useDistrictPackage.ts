import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import {
  packageFromOrgDoc,
  type DistrictPackage,
} from '@/functions/src/shared/districtPackages';
import type { UserTier } from '@/types';

export const LOADING_PACKAGE: DistrictPackage = {
  plan: 'basic',
  aiAddOn: false,
};

export interface DistrictPackageInput {
  bypass: boolean;
  signedIn: boolean;
  isStudentRole: boolean;
  userTier: UserTier;
  orgId: string | null;
  membershipResolved: boolean;
}

export function districtPackageOrg(input: DistrictPackageInput): string | null {
  if (input.bypass || !input.signedIn || input.isStudentRole) return null;
  if (input.userTier === 'internal') return null;
  if (input.orgId === OPERATOR_ORG_ID) return null;
  if (!input.membershipResolved) return null;
  return input.orgId;
}

export function useDistrictPackage(
  input: DistrictPackageInput
): DistrictPackage | null {
  const orgId = districtPackageOrg(input);
  const [loaded, setLoaded] = useState<{
    orgId: string;
    pkg: DistrictPackage;
  } | null>(null);

  useEffect(() => {
    if (!orgId) return;
    const watchId = orgId;
    return onSnapshot(
      doc(db, 'organizations', watchId),
      (snap) =>
        setLoaded({
          orgId: watchId,
          pkg: packageFromOrgDoc(snap.exists() ? snap.data() : null),
        }),
      (error) => {
        console.error('[useDistrictPackage] org doc read failed', error);
        setLoaded({ orgId: watchId, pkg: LOADING_PACKAGE });
      }
    );
  }, [orgId]);

  if (orgId === null) return null;
  return loaded?.orgId === orgId ? loaded.pkg : LOADING_PACKAGE;
}
