import { useCallback, useContext, useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import {
  FEATURE_DEFAULTS,
  previewOptInWidgets,
} from '@/config/featureDefaults';
import { AuthContext } from '@/context/AuthContextValue';
import {
  isOpenToOptIn,
  outrankedInChoiceGroup,
  previewChoiceRivals,
} from '@/utils/previewOptIn';
import { meetsMinTier } from '@/utils/userTier';
import type { GlobalFeature } from '@/types';

export interface PreviewOptIn {
  featureId: GlobalFeature;
  joined: boolean;
  /** On the Beta list as last read, before any switch this tab is waiting on. */
  listed: boolean;
  busy: boolean;
  failed: boolean;
}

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

  // Every row this person may switch, before narrowing to a widget, so one-choice groups see all members.
  const allItems = useMemo<PreviewOptIn[]>(() => {
    const rows = (globalPermissions ?? [])
      .filter((p) =>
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
      });
    const joinedIds = new Set(
      rows.filter((r) => r.joined).map((r) => r.featureId)
    );
    return rows.map((r) =>
      r.joined && outrankedInChoiceGroup(r.featureId, (id) => joinedIds.has(id))
        ? { ...r, joined: false }
        : r
    );
  }, [
    globalPermissions,
    email,
    selectedBuildings,
    userTier,
    pending,
    busy,
    failed,
  ]);

  const items = useMemo<PreviewOptIn[]>(
    () =>
      allItems
        .filter(
          (i) =>
            !widget ||
            previewOptInWidgets(i.featureId).some((w) => w === widget)
        )
        .sort((a, b) =>
          FEATURE_DEFAULTS[a.featureId].label.localeCompare(
            FEATURE_DEFAULTS[b.featureId].label
          )
        ),
    [allItems, widget]
  );

  const send = useCallback(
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

  // Turning one of a one-choice group on or off also leaves the others, so at most one stays on.
  const setOptIn = useCallback(
    async (featureId: GlobalFeature, optIn: boolean, wasListed: boolean) => {
      const rivals = previewChoiceRivals(featureId);
      const toLeave = allItems.filter(
        (i) =>
          rivals.includes(i.featureId) &&
          (i.listed || pending.get(i.featureId)?.optIn === true)
      );
      await Promise.all([
        send(featureId, optIn, wasListed),
        ...toLeave.map((i) => send(i.featureId, false, i.listed)),
      ]);
    },
    [allItems, pending, send]
  );

  return { items, setOptIn };
};
