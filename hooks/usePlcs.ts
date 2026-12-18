import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  doc,
  getDoc,
} from 'firebase/firestore';
import { db, isAuthBypass, isEmulatorBackend } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  DEFAULT_PLC_FEATURE_SETTINGS,
  Plc,
  PlcFeatureSettings,
  PlcGroupType,
  PlcTeamLayout,
  PLC_GROUP_TYPES,
  PLC_MEMBER_ADDED_BY,
  PlcMeetingCadence,
  PlcNormingLevelLabels,
  PlcMember,
  PlcRole,
} from '@/types';
import { tsToMillis } from '@/utils/plc';
import {
  cadenceForWrite,
  parseMeetingCadence,
} from '@/utils/plcMeetingCadence';
import { writePlcActivityEvent } from '@/utils/plcActivity';
import { callPlcMembership } from '@/utils/plcMembershipClient';
import { callPlcSettings } from '@/utils/plcSettingsClient';
import { parseNormingLevelLabels } from '@/utils/plcNorming';
import { featuresForTeamLayout, parseTeamLayout } from '@/utils/teamLayout';
import { isSuperAdminActor } from '@/utils/superAdmin';
import i18n from '@/i18n/index';

const PLCS_COLLECTION = 'plcs';

function resolveActorName(user: {
  displayName?: string | null;
  email?: string | null;
  uid: string;
}): string {
  const displayName = user.displayName?.trim() ?? '';
  const email = user.email?.trim() ?? '';
  return displayName || email || user.uid;
}
const ADMIN_PLCS_LIMIT = 500;

interface UsePlcsResult {
  plcs: Plc[];
  loading: boolean;
  error: Error | null;
  createPlc: (
    name: string,
    groupType?: PlcGroupType,
    layout?: PlcTeamLayout
  ) => Promise<string>;
  renamePlc: (
    plcId: string,
    name: string,
    groupType?: PlcGroupType
  ) => Promise<void>;
  removeMember: (plcId: string, uid: string) => Promise<void>;
  leavePlc: (plcId: string) => Promise<void>;
  setMemberRole: (plcId: string, uid: string, role: PlcRole) => Promise<void>;
  transferLead: (plcId: string, toUid: string) => Promise<void>;
  deletePlc: (plcId: string) => Promise<void>;
  adminReassignLead: (plcId: string, toUid: string) => Promise<void>;
  adminSetMember: (
    plcId: string,
    target: { uid: string; email: string; displayName: string },
    role: Exclude<PlcRole, 'lead'>
  ) => Promise<void>;
  adminRemoveMember: (plcId: string, uid: string) => Promise<void>;
  setPlcSharedSheetUrl: (plcId: string, url: string) => Promise<string>;
  clearPlcSharedSheetUrl: (plcId: string) => Promise<void>;
  getPlcSharedSheetUrl: (plcId: string) => Promise<string | null>;
  updatePlcFeatures: (
    plcId: string,
    features: PlcFeatureSettings
  ) => Promise<void>;
  updatePlcDigestOptIn: (plcId: string, optIn: boolean) => Promise<void>;
  updatePlcMeetingCadence: (
    plcId: string,
    cadence: PlcMeetingCadence | null
  ) => Promise<void>;
  updatePlcNormingLabels: (
    plcId: string,
    labels: PlcNormingLevelLabels | null
  ) => Promise<void>;
}

const VALID_PLC_ROLES: ReadonlySet<PlcRole> = new Set<PlcRole>([
  'lead',
  'coLead',
  'member',
  'viewer',
]);

function parsePlcMembers(value: unknown): Record<string, PlcMember> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, PlcMember> = {};
  for (const [uid, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;
    const role = m.role;
    if (typeof role !== 'string' || !VALID_PLC_ROLES.has(role as PlcRole)) {
      continue;
    }
    const status = m.status === 'removed' ? 'removed' : 'active';
    const addedBy = PLC_MEMBER_ADDED_BY.find((a) => a === m.addedBy);
    out[uid] = {
      uid: typeof m.uid === 'string' ? m.uid : uid,
      email: typeof m.email === 'string' ? m.email.trim().toLowerCase() : '',
      displayName: typeof m.displayName === 'string' ? m.displayName : '',
      role: role as PlcRole,
      joinedAt: tsToMillis(m.joinedAt),
      status,
      ...(addedBy ? { addedBy } : {}),
      ...(m.mentorRole === 'mentor' || m.mentorRole === 'mentee'
        ? { mentorRole: m.mentorRole }
        : {}),
    };
  }
  return out;
}

const PLC_FEATURE_KEYS: readonly (keyof PlcFeatureSettings)[] = [
  'quizzes',
  'videoActivities',
  'notes',
  'todos',
  'sharedBoards',
  'printForTeammates',
  'meeting',
];

function parsePlc(id: string, data: Record<string, unknown>): Plc | null {
  if (
    typeof data.name !== 'string' ||
    typeof data.leadUid !== 'string' ||
    !Array.isArray(data.memberUids) ||
    !data.memberUids.every((u): u is string => typeof u === 'string')
  ) {
    return null;
  }
  const rawEmails = (data.memberEmails ?? {}) as Record<string, unknown>;
  const memberEmails: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawEmails)) {
    if (typeof v === 'string') memberEmails[k] = v;
  }
  let sharedSheetUrl: string | null = null;
  if (typeof data.sharedSheetUrl === 'string') {
    sharedSheetUrl = data.sharedSheetUrl;
  }
  let features: Partial<PlcFeatureSettings> | undefined;
  if (data.features && typeof data.features === 'object') {
    const raw = data.features as Record<string, unknown>;
    features = {};
    for (const key of PLC_FEATURE_KEYS) {
      if (typeof raw[key] === 'boolean') features[key] = raw[key];
    }
  }
  const digestOptIn = data.digestOptIn === true;
  const meetingCadence = parseMeetingCadence(data.meetingCadence);
  const normingLevelLabels = parseNormingLevelLabels(data.normingLevelLabels);
  const layout = parseTeamLayout(data.layout);
  const orgId = typeof data.orgId === 'string' ? data.orgId : null;
  const buildingId =
    typeof data.buildingId === 'string' ? data.buildingId : null;
  const groupType = PLC_GROUP_TYPES.find((g) => g === data.groupType);
  const autoRoster = data.autoRoster === true;
  const members = parsePlcMembers(data.members);
  return {
    id,
    name: data.name,
    orgId,
    buildingId,
    members,
    leadUid: data.leadUid,
    memberUids: data.memberUids,
    memberEmails,
    sharedSheetUrl,
    digestOptIn,
    ...(features ? { features } : {}),
    ...(groupType ? { groupType } : {}),
    ...(autoRoster ? { autoRoster } : {}),
    ...(meetingCadence ? { meetingCadence } : {}),
    ...(normingLevelLabels ? { normingLevelLabels } : {}),
    ...(layout ? { layout } : {}),
    createdAt: tsToMillis(data.createdAt),
    updatedAt: tsToMillis(data.updatedAt),
  };
}

interface UsePlcsOptions {
  enabled?: boolean;
  asAdmin?: boolean;
}

export const usePlcs = (options?: UsePlcsOptions): UsePlcsResult => {
  const enabled = options?.enabled ?? true;
  const asAdmin = options?.asAdmin ?? false;
  const {
    user,
    orgId = null,
    selectedBuildings = [],
    buildingIds = [],
    roleId = null,
  } = useAuth();
  const isSuperAdmin = isSuperAdminActor(user?.email, roleId, orgId);
  const firstSelectedBuilding = selectedBuildings?.[0];
  const firstBuildingId = buildingIds?.[0];
  const [plcs, setPlcs] = useState<Plc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const plcsRef = useRef<Plc[]>(plcs);
  // eslint-disable-next-line react-hooks/refs
  plcsRef.current = plcs;

  useEffect(() => {
    if (
      !enabled ||
      !user ||
      (isAuthBypass && !isEmulatorBackend) ||
      (asAdmin && !isSuperAdmin && !orgId)
    ) {
      const timer = setTimeout(() => {
        setPlcs([]);
        setLoading(false);
        setError(null);
      }, 0);
      return () => clearTimeout(timer);
    }

    const q = asAdmin
      ? isSuperAdmin
        ? query(collection(db, PLCS_COLLECTION), limit(ADMIN_PLCS_LIMIT))
        : query(
            collection(db, PLCS_COLLECTION),
            where('orgId', '==', orgId),
            limit(ADMIN_PLCS_LIMIT)
          )
      : query(
          collection(db, PLCS_COLLECTION),
          where('memberUids', 'array-contains', user.uid)
        );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: Plc[] = [];
        snap.forEach((d) => {
          const parsed = parsePlc(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        list.sort((a, b) => a.name.localeCompare(b.name));
        setPlcs(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('PLC snapshot error:', err);
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsubscribe();
  }, [user, enabled, asAdmin, isSuperAdmin, orgId]);

  const createPlc = useCallback(
    async (
      name: string,
      groupType?: PlcGroupType,
      layout?: PlcTeamLayout
    ): Promise<string> => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      const trimmed = name.trim();
      if (!trimmed) throw new Error(i18n.t('plc.errors.nameRequired'));
      const email = (user.email ?? '').toLowerCase();
      if (!email) {
        throw new Error(i18n.t('plc.errors.accountEmailRequired'));
      }
      if (orgId === null) {
        throw new Error(i18n.t('plc.errors.orgRequired'));
      }
      const displayName = user.displayName ?? '';
      const creatorBuildingId =
        firstSelectedBuilding ?? firstBuildingId ?? null;
      const newTeamSwitches = layout
        ? featuresForTeamLayout({ groupType }, layout)
        : {};
      const { plcId } = await callPlcSettings({
        action: 'create',
        name: trimmed,
        displayName,
        orgId,
        buildingId: creatorBuildingId,
        ...(groupType && groupType !== 'plc' ? { groupType } : {}),
        ...(layout ? { layout } : {}),
        ...(layout && Object.keys(newTeamSwitches).length
          ? { features: newTeamSwitches }
          : {}),
      });
      if (!plcId) throw new Error(i18n.t('plc.errors.plcNotFound'));
      return plcId;
    },
    [user, orgId, firstSelectedBuilding, firstBuildingId]
  );

  const renamePlc = useCallback(
    async (plcId: string, name: string, groupType?: PlcGroupType) => {
      if (!user) return;
      const trimmed = name.trim();
      if (!trimmed) throw new Error(i18n.t('plc.errors.nameRequired'));
      await callPlcSettings({
        action: 'rename',
        plcId,
        name: trimmed,
        ...(groupType ? { groupType } : {}),
      });
    },
    [user]
  );

  const removeMember = useCallback(
    async (plcId: string, uid: string) => {
      if (!user) return;
      const { changed, targetName } = await callPlcMembership({
        action: 'removeMember',
        plcId,
        uid,
      });
      if (changed) {
        void writePlcActivityEvent(plcId, {
          type: 'member_left',
          actorUid: user.uid,
          actorName: resolveActorName(user),
          targetType: 'member',
          targetId: uid,
          ...(targetName ? { targetTitle: targetName } : {}),
        });
      }
    },
    [user]
  );

  const leavePlc = useCallback(
    async (plcId: string) => {
      if (!user) return;
      await callPlcMembership({ action: 'leave', plcId });
      void writePlcActivityEvent(plcId, {
        type: 'member_left',
        actorUid: user.uid,
        actorName: resolveActorName(user),
      });
    },
    [user]
  );

  const setMemberRole = useCallback(
    async (plcId: string, uid: string, role: PlcRole) => {
      if (!user) return;
      if (role === 'lead') {
        throw new Error(i18n.t('plc.errors.cannotDemoteLead'));
      }
      const { targetName } = await callPlcMembership({
        action: 'setRole',
        plcId,
        uid,
        role,
      });
      void writePlcActivityEvent(plcId, {
        type: 'role_changed',
        actorUid: user.uid,
        actorName: resolveActorName(user),
        targetType: 'member',
        targetId: uid,
        ...(targetName ? { targetTitle: targetName } : {}),
      });
    },
    [user]
  );

  const transferLead = useCallback(
    async (plcId: string, toUid: string) => {
      if (!user) return;
      const { changed, targetName } = await callPlcMembership({
        action: 'transferLead',
        plcId,
        uid: toUid,
      });
      if (changed) {
        void writePlcActivityEvent(plcId, {
          type: 'role_changed',
          actorUid: user.uid,
          actorName: resolveActorName(user),
          targetType: 'member',
          targetId: toUid,
          ...(targetName ? { targetTitle: targetName } : {}),
        });
      }
    },
    [user]
  );

  const adminReassignLead = useCallback(
    async (plcId: string, toUid: string) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      await callPlcMembership({
        action: 'adminReassignLead',
        plcId,
        uid: toUid,
      });
    },
    [user]
  );

  const adminSetMember = useCallback(
    async (
      plcId: string,
      target: { uid: string; email: string; displayName: string },
      role: Exclude<PlcRole, 'lead'>
    ) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      await callPlcMembership({
        action: 'adminSetMember',
        plcId,
        target,
        role,
      });
    },
    [user]
  );

  const adminRemoveMember = useCallback(
    async (plcId: string, uid: string) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      await callPlcMembership({ action: 'adminRemoveMember', plcId, uid });
    },
    [user]
  );

  const deletePlc = useCallback(
    async (plcId: string) => {
      if (!user) return;
      await callPlcSettings({ action: 'delete', plcId });
    },
    [user]
  );

  const setPlcSharedSheetUrl = useCallback(
    async (plcId: string, url: string): Promise<string> => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      const res = await callPlcSettings({
        action: 'setSharedSheetUrl',
        plcId,
        url,
      });
      return res.url ?? url;
    },
    [user]
  );

  const clearPlcSharedSheetUrl = useCallback(
    async (plcId: string) => {
      if (!user) return;
      await callPlcSettings({ action: 'clearSharedSheetUrl', plcId });
    },
    [user]
  );

  const getPlcSharedSheetUrl = useCallback(
    async (plcId: string): Promise<string | null> => {
      const cached = plcsRef.current.find((p) => p.id === plcId);
      if (cached) {
        const url = cached.sharedSheetUrl;
        return typeof url === 'string' && url.length > 0 ? url : null;
      }
      const snap = await getDoc(doc(db, PLCS_COLLECTION, plcId));
      if (!snap.exists()) return null;
      const raw = (snap.data() as { sharedSheetUrl?: unknown }).sharedSheetUrl;
      return typeof raw === 'string' && raw.length > 0 ? raw : null;
    },
    []
  );

  const updatePlcFeatures = useCallback(
    async (plcId: string, features: PlcFeatureSettings) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      const merged: PlcFeatureSettings = {
        ...DEFAULT_PLC_FEATURE_SETTINGS,
        ...features,
      };
      await callPlcSettings({ action: 'setFeatures', plcId, features: merged });
    },
    [user]
  );

  const updatePlcDigestOptIn = useCallback(
    async (plcId: string, optIn: boolean) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      await callPlcSettings({ action: 'setDigestOptIn', plcId, optIn });
    },
    [user]
  );

  const updatePlcMeetingCadence = useCallback(
    async (plcId: string, cadence: PlcMeetingCadence | null) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      await callPlcSettings({
        action: 'setMeetingCadence',
        plcId,
        cadence: cadence ? cadenceForWrite(cadence, Date.now()) : null,
      });
    },
    [user]
  );

  const updatePlcNormingLabels = useCallback(
    async (plcId: string, labels: PlcNormingLevelLabels | null) => {
      if (!user) throw new Error(i18n.t('plc.errors.notSignedIn'));
      const clean = parseNormingLevelLabels(labels);
      await callPlcSettings({
        action: 'setNormingLabels',
        plcId,
        labels: clean ?? null,
      });
    },
    [user]
  );

  return useMemo(
    () => ({
      plcs,
      loading,
      error,
      createPlc,
      renamePlc,
      removeMember,
      leavePlc,
      setMemberRole,
      transferLead,
      deletePlc,
      adminReassignLead,
      adminSetMember,
      adminRemoveMember,
      setPlcSharedSheetUrl,
      clearPlcSharedSheetUrl,
      getPlcSharedSheetUrl,
      updatePlcFeatures,
      updatePlcDigestOptIn,
      updatePlcMeetingCadence,
      updatePlcNormingLabels,
    }),
    [
      plcs,
      loading,
      error,
      createPlc,
      renamePlc,
      removeMember,
      leavePlc,
      setMemberRole,
      transferLead,
      deletePlc,
      adminReassignLead,
      adminSetMember,
      adminRemoveMember,
      setPlcSharedSheetUrl,
      clearPlcSharedSheetUrl,
      getPlcSharedSheetUrl,
      updatePlcFeatures,
      updatePlcDigestOptIn,
      updatePlcMeetingCadence,
      updatePlcNormingLabels,
    ]
  );
};
