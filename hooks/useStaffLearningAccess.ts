import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, isAuthBypass } from '@/config/firebase';
import { isAdminPreviewFeature } from '@/config/featureDefaults';
import { PROFESSIONAL_LEARNING_PATH } from '@/config/professionalLearning';
import type { GlobalFeaturePermission } from '@/types';
import { inRollout } from '@/functions/src/shared/rolloutBucket';

const FEATURE = 'professional-learning' as const;

const cache = new Map<string, Promise<boolean>>();
export const clearStaffLearningAccessCache = () => cache.clear();

const includesFeature = (list: unknown): boolean =>
  Array.isArray(list) && list.includes(FEATURE);

async function readAccess(email: string): Promise<boolean> {
  const [flagSnap, adminSnap, grantSnap] = await Promise.all([
    getDoc(doc(db, 'global_permissions_public', FEATURE)),
    getDoc(doc(db, 'admins', email)),
    getDoc(doc(db, 'beta_grants', email)),
  ]);
  const isAdmin = adminSnap.exists();
  if (!flagSnap.exists()) return isAdmin && isAdminPreviewFeature(FEATURE);
  const flag = flagSnap.data() as Partial<GlobalFeaturePermission>;
  const grants = grantSnap.data();
  if (!flag.enabled || includesFeature(grants?.excludedGlobal)) return false;
  if (isAdmin) return true;
  const granted = includesFeature(grants?.global);
  if (flag.accessLevel === 'beta') return granted;
  return (
    flag.accessLevel === 'public' &&
    (flag.buildings ?? []).length === 0 &&
    (granted || inRollout(FEATURE, email, flag.rolloutPercent))
  );
}

export function useStaffLearningAccess(active: boolean): boolean | null {
  const email = active
    ? (auth.currentUser?.email?.toLowerCase() ?? null)
    : null;
  const [checked, setChecked] = useState<{
    email: string;
    open: boolean;
  } | null>(null);

  useEffect(() => {
    if (!email || isAuthBypass) return;
    let cancelled = false;
    let pending = cache.get(email);
    if (!pending) {
      pending = readAccess(email).catch(() => {
        cache.delete(email);
        return false;
      });
      cache.set(email, pending);
    }
    void pending.then((open) => {
      if (!cancelled) setChecked({ email, open });
    });
    return () => {
      cancelled = true;
    };
  }, [email]);

  if (!active) return null;
  if (isAuthBypass) return true;
  if (!email) return false;
  return checked?.email === email ? checked.open : null;
}

export interface HomeLink {
  href: string;
  toBoard: boolean;
  ready: boolean;
}

export function useHomeLink(href: string): HomeLink {
  const toLearning = href === PROFESSIONAL_LEARNING_PATH;
  const open = useStaffLearningAccess(toLearning);
  const toBoard = toLearning && open === false;
  return {
    href: toBoard ? '/' : href,
    toBoard,
    ready: !toLearning || open !== null,
  };
}
