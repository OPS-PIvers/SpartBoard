import { useCallback, useContext, useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import {
  FEATURE_DEFAULTS,
  previewOptInWidgets,
} from '@/config/featureDefaults';
import { canonicalizeBuildingIds } from '@/config/buildings';
import { AuthContext } from '@/context/AuthContextValue';
import { isExcludedUser } from '@/utils/betaAccess';
import { meetsMinTier } from '@/utils/userTier';
import type { GlobalFeature, GlobalFeaturePermission } from '@/types';

export interface PreviewOptIn {
  featureId: GlobalFeature;
  joined: boolean;
  /** On the Beta list as last read, before any switch this tab is waiting on. */
  listed: boolean;
  busy: boolean;
  failed: boolean;
}

/** A preview this person may join or leave themselves: admin allowed opt-in, Beta level, not excluded, in their buildings and tier. */
export const isOpenToOptIn = (
  p: GlobalFeaturePermission,
  email: string | null | undefined,
  selectedBuildings: readonly string[],
  meetsTier: (minTier: GlobalFeaturePermission['minTier']) => boolean
): boolean => {
  if (
    p.userOptIn !== true ||
    !p.enabled ||
    p.accessLevel !== 'beta' ||
    p.graduated === true ||
    FEATURE_DEFAULTS[p.featureId]?.stage !== 'preview'
  )
    return false;
  if (isExcludedUser(p.excludedUsers, email)) return false;
  // The server applies buildings and tier to admins too, so the switch only shows where it works.
  if (!meetsTier(p.minTier)) return false;
  if (p.buildings && p.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIds(p.buildings));
    if (!selectedBuildings.some((b) => allowed.has(b))) return false;
  }
  return true;
};

const onList = (list: readonly string[], email: string | null | undefined) => {
  const lower = email?.toLowerCase();
  return !!lower && list.some((e) => e.toLowerCase() === lower);
};

/** Previews the signed-in teacher can opt in to, optionally only one widget's, with a switch for each. */
export const usePreviewOptIns = (widget?: string) => {
  // Read directly so widget settings still render (with no previews) outside AuthProvider.
  const auth = useContext(AuthContext);
  const email = auth?.user?.email ?? null;
  const globalPermissions = auth?.globalPermissions;
  const selectedBuildings = auth?.selectedBuildings;
  const userTier = auth?.userTier;
  // What this tab last asked for, shown until the Beta list catches up.
  const [pending, setPending] = useState<
    Map<GlobalFeature, { optIn: boolean; wasListed: boolean }>
  >(new Map());
  const [busy, setBusy] = useState<Set<GlobalFeature>>(new Set());
  const [failed, setFailed] = useState<Set<GlobalFeature>>(new Set());

  const items = useMemo<PreviewOptIn[]>(
    () =>
      (globalPermissions ?? [])
        .filter(
          (p) =>
            (!widget ||
              previewOptInWidgets(p.featureId).some((w) => w === widget)) &&
            isOpenToOptIn(
              p,
              email,
              selectedBuildings ?? [],
              (minTier) => !!userTier && meetsMinTier(userTier, minTier)
            )
        )
        .map((p) => {
          const listed = onList(p.betaUsers ?? [], email);
          const asked = pending.get(p.featureId);
          return {
            featureId: p.featureId,
            joined: asked && asked.wasListed === listed ? asked.optIn : listed,
            listed,
            busy: busy.has(p.featureId),
            failed: failed.has(p.featureId),
          };
        })
        .sort((a, b) =>
          FEATURE_DEFAULTS[a.featureId].label.localeCompare(
            FEATURE_DEFAULTS[b.featureId].label
          )
        ),
    [
      globalPermissions,
      widget,
      email,
      selectedBuildings,
      userTier,
      pending,
      busy,
      failed,
    ]
  );

  const setOptIn = useCallback(
    async (featureId: GlobalFeature, optIn: boolean, wasListed: boolean) => {
      const edit = <T>(s: Set<T>, v: T, on: boolean) => {
        const next = new Set(s);
        if (on) next.add(v);
        else next.delete(v);
        return next;
      };
      setBusy((s) => edit(s, featureId, true));
      setFailed((s) => edit(s, featureId, false));
      setPending((m) => new Map(m).set(featureId, { optIn, wasListed }));
      try {
        await httpsCallable(
          functions,
          'setPreviewOptInV1'
        )({
          featureId,
          optIn,
        });
      } catch {
        setPending((m) => {
          const next = new Map(m);
          next.delete(featureId);
          return next;
        });
        setFailed((s) => edit(s, featureId, true));
      } finally {
        setBusy((s) => edit(s, featureId, false));
      }
    },
    []
  );

  return { items, setOptIn };
};
