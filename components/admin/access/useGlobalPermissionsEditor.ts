import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { logError } from '@/utils/logError';
import { lowercasedEmails } from '@/utils/betaAccess';
import {
  PAPER_HANDWRITTEN_DEFAULT_DAILY_LIMIT,
  PAPER_HANDWRITTEN_FEATURE,
} from '@/utils/paperWritten';
import {
  SPEECH_AI_TRANSCRIPTION_FEATURE,
  SPEECH_DEFAULT_DAILY_LIMITS,
  SPEECH_ROW_KEYS,
  SPEECH_TIDY_UP_FEATURE,
  SPEECH_TO_TEXT_DEFAULT_CAPS,
} from '@/config/speechToText';
import type {
  GlobalFeature,
  GlobalFeaturePermission,
  SpeechToTextUsage,
} from '@/types';

/** Features with an AI daily usage limit. */
export const GEMINI_FEATURES: GlobalFeature[] = [
  'gemini-functions',
  'smart-poll',
  'video-activity-audio-transcription',
  PAPER_HANDWRITTEN_FEATURE,
  'quiz',
  'quiz-document-ai-reader',
  'video-activity-ai',
  'video-import-ai',
  'guided-learning-ai',
  'mini-app-ai',
  'flashcards-ai',
  'drawing-ai',
  'webcam-ai',
  'plc-meeting-ai-notes',
  'plc-goal-coach',
  'help-center-ai',
  'quiz-translation',
  'dashboard-layout',
  'instructional-routine',
  'ocr',
  SPEECH_AI_TRANSCRIPTION_FEATURE,
  SPEECH_TIDY_UP_FEATURE,
];

/** Daily limits the server applies to admins too. */
export const ADMIN_LIMITED_FEATURES: GlobalFeature[] = [
  'quiz-translation',
  'help-center-ai',
];

/** A second daily limit on a feature's row, saved beside `dailyLimit` in its config. */
export interface ExtraDailyLimit {
  title: string;
  limitKey: string;
  enabledKey: string;
  defaultValue: number;
  note: string;
}

/** Features with a second AI daily limit; the server reads the same config keys. */
export const EXTRA_DAILY_LIMITS: Partial<
  Record<GlobalFeature, ExtraDailyLimit>
> = {
  'quiz-translation': {
    title: 'Answer translations',
    limitKey: 'answerDailyLimit',
    enabledKey: 'answerDailyLimitEnabled',
    defaultValue: 200,
    note: 'per day. Admins included.',
  },
};

/** What a daily limit counts, where the default "per day" wording would mislead. */
export const DAILY_LIMIT_NOTES: Partial<Record<GlobalFeature, string>> = {
  [SPEECH_AI_TRANSCRIPTION_FEATURE]: 'phrases per student, per day.',
  [SPEECH_TIDY_UP_FEATURE]: 'tidy-ups per student, per day.',
};

/** A district-wide monthly limit on a feature's row, saved in its config. */
export interface MonthlyCap {
  capKey: string;
  /** In stored units. */
  defaultValue: number;
  /** Stored units per unit shown, e.g. 60 for seconds shown as minutes. */
  perUnit: number;
  unit: string;
  shortUnit: string;
  usageField: keyof SpeechToTextUsage;
}

/** Features with a monthly limit; the server reads the same config key. */
export const MONTHLY_CAPS: Partial<Record<GlobalFeature, MonthlyCap>> = {
  [SPEECH_AI_TRANSCRIPTION_FEATURE]: {
    capKey: SPEECH_ROW_KEYS.monthlyCapSeconds,
    defaultValue: SPEECH_TO_TEXT_DEFAULT_CAPS.monthlyCapSeconds,
    perUnit: 60,
    unit: 'minutes of speech',
    shortUnit: 'minutes',
    usageField: 'seconds',
  },
  [SPEECH_TIDY_UP_FEATURE]: {
    capKey: SPEECH_ROW_KEYS.monthlyCapTidyCalls,
    defaultValue: SPEECH_TO_TEXT_DEFAULT_CAPS.monthlyCapTidyCalls,
    perUnit: 1,
    unit: 'tidy-ups',
    shortUnit: 'tidy-ups',
    usageField: 'tidyCalls',
  },
};

/** Features whose admin card picks the Gemini model tier. */
export const MODEL_TIER_FEATURES: GlobalFeature[] = [PAPER_HANDWRITTEN_FEATURE];

export type AiModelTier = 'standard' | 'advanced';
export const DEFAULT_MODEL_TIER: AiModelTier = 'standard';

export const defaultDailyLimit = (featureId: GlobalFeature): number => {
  if (featureId === 'video-activity-audio-transcription') return 5;
  if (featureId === 'quiz-translation') return 40;
  if (featureId === PAPER_HANDWRITTEN_FEATURE)
    return PAPER_HANDWRITTEN_DEFAULT_DAILY_LIMIT;
  if (featureId === SPEECH_AI_TRANSCRIPTION_FEATURE)
    return SPEECH_DEFAULT_DAILY_LIMITS.transcription;
  if (featureId === SPEECH_TIDY_UP_FEATURE)
    return SPEECH_DEFAULT_DAILY_LIMITS.tidyUp;
  return 20;
};

const lower = (e: string) => e.trim().toLowerCase();

/** The live Beta list with only this admin's adds and removes (against what the page loaded) applied. */
export const mergeBetaEdits = (
  live: readonly string[],
  baseline: readonly string[],
  edited: readonly string[]
): string[] => {
  const base = new Set(baseline.map(lower));
  const now = new Set(edited.map(lower));
  const removed = new Set([...base].filter((e) => !now.has(e)));
  const kept = live.filter((e) => !removed.has(lower(e)));
  const have = new Set(kept.map(lower));
  return [
    ...kept,
    ...edited.filter((e) => !base.has(lower(e)) && !have.has(lower(e))),
  ];
};

/** Load, edit and save `global_permissions/*` docs for an admin page. */
export const useGlobalPermissionsEditor = () => {
  const { user, isAdmin } = useAuth();
  const { addToast } = useDashboard();
  const [permissions, setPermissionsState] = useState<
    Map<string, GlobalFeaturePermission>
  >(new Map());
  // Mirrors `permissions` synchronously so a save right after an edit sees it.
  const permissionsRef = useRef<Map<string, GlobalFeaturePermission>>(
    new Map()
  );
  const setPermissions = useCallback(
    (
      update:
        | Map<string, GlobalFeaturePermission>
        | ((
            prev: Map<string, GlobalFeaturePermission>
          ) => Map<string, GlobalFeaturePermission>)
    ) => {
      permissionsRef.current =
        typeof update === 'function' ? update(permissionsRef.current) : update;
      setPermissionsState(permissionsRef.current);
    },
    []
  );
  // Last state read from or written to Firestore, for discarding unsaved edits.
  const [stored, setStored] = useState<Map<string, GlobalFeaturePermission>>(
    new Map()
  );
  // Written with every setStored so a discard from a stale closure sees fresh saves.
  const storedRef = useRef<Map<string, GlobalFeaturePermission>>(new Map());
  // Bumped per edit so a save can tell whether the user edited the feature while it was in flight.
  const editVersionsRef = useRef<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  // In-flight save count per feature, so overlapping saves keep it marked saving.
  const inFlightRef = useRef<Map<string, number>>(new Map());
  const [unsavedChanges, setUnsavedChanges] = useState<Set<string>>(new Set());

  const showMessage = useCallback(
    (type: 'success' | 'error', text: string) => {
      addToast(text, type);
    },
    [addToast]
  );

  useEffect(() => {
    if (isAuthBypass) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auth-bypass path of the Firestore load
      setLoading(false);
      return;
    }
    if (isAdmin === null) return;
    let cancelled = false;
    // Org-only admins can't read the original (beta rosters); they get the stripped mirror.
    getDocs(
      collection(
        db,
        isAdmin === true ? 'global_permissions' : 'global_permissions_public'
      )
    )
      .then((snapshot) => {
        if (cancelled) return;
        const permMap = new Map<string, GlobalFeaturePermission>();
        snapshot.forEach((d) => {
          const data = d.data() as GlobalFeaturePermission;
          permMap.set(data.featureId, data);
        });
        setPermissions(permMap);
        storedRef.current = new Map(permMap);
        setStored(storedRef.current);
      })
      .catch((error: unknown) => {
        console.error('Error loading global permissions:', error);
        if (!cancelled) showMessage('error', 'Failed to load permissions');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showMessage, setPermissions, isAdmin]);

  const resolvePermission = useCallback(
    (
      source: Map<string, GlobalFeaturePermission>,
      featureId: GlobalFeature
    ): GlobalFeaturePermission => {
      const defaults = FEATURE_DEFAULTS[featureId];
      return (
        source.get(featureId) ?? {
          featureId,
          accessLevel: defaults.defaultAccessLevel,
          betaUsers: [],
          enabled: defaults.defaultEnabled,
          buildings: [],
          // Show the in-code tier floor the runtime already enforces on a missing doc.
          ...(defaults.defaultMinTier
            ? { minTier: defaults.defaultMinTier }
            : {}),
          config: GEMINI_FEATURES.includes(featureId)
            ? {
                dailyLimit: defaultDailyLimit(featureId),
                dailyLimitEnabled: true,
                ...(MODEL_TIER_FEATURES.includes(featureId)
                  ? { modelTier: DEFAULT_MODEL_TIER }
                  : {}),
              }
            : {},
        }
      );
    },
    []
  );

  const getPermission = useCallback(
    (featureId: GlobalFeature) => resolvePermission(permissions, featureId),
    [permissions, resolvePermission]
  );

  /** The permission as last saved, ignoring unsaved edits. */
  const getSavedPermission = useCallback(
    (featureId: GlobalFeature) => resolvePermission(stored, featureId),
    [stored, resolvePermission]
  );

  const isSaved = useCallback(
    (featureId: GlobalFeature) => permissions.has(featureId),
    [permissions]
  );

  const updatePermission = useCallback(
    (featureId: GlobalFeature, updates: Partial<GlobalFeaturePermission>) => {
      editVersionsRef.current.set(
        featureId,
        (editVersionsRef.current.get(featureId) ?? 0) + 1
      );
      // Functional update so several changes in one tick all merge.
      setPermissions((prev) => {
        const current =
          prev.get(featureId) ?? resolvePermission(prev, featureId);
        return new Map(prev).set(featureId, { ...current, ...updates });
      });
      setUnsavedChanges((prev) => new Set(prev).add(featureId));
    },
    [resolvePermission, setPermissions]
  );

  const graduated = useMemo(
    () =>
      new Set(
        [...stored.values()]
          .filter((p) => p.graduated === true)
          .map((p) => p.featureId)
      ) as ReadonlySet<GlobalFeature>,
    [stored]
  );

  /** Drop unsaved edits to these features, back to their stored state. */
  const discardChanges = useCallback(
    (featureIds: readonly GlobalFeature[]) => {
      setPermissions((prev) => {
        const next = new Map(prev);
        for (const id of featureIds) {
          const original = storedRef.current.get(id);
          if (original) next.set(id, original);
          else next.delete(id);
        }
        return next;
      });
      setUnsavedChanges((prev) => {
        const next = new Set(prev);
        for (const id of featureIds) next.delete(id);
        return next;
      });
    },
    [setPermissions]
  );

  const savePermission = async (
    featureId: GlobalFeature,
    extra?: Partial<GlobalFeaturePermission>,
    successText?: string
  ): Promise<boolean> => {
    inFlightRef.current.set(
      featureId,
      (inFlightRef.current.get(featureId) ?? 0) + 1
    );
    try {
      setSaving((prev) => new Set(prev).add(featureId));
      const versionAtSave = editVersionsRef.current.get(featureId) ?? 0;
      const draft = {
        ...resolvePermission(permissionsRef.current, featureId),
        ...extra,
      };
      // Opt-in only works at the Beta level; leaving Beta closes it.
      const optInFixed =
        draft.userOptIn && draft.accessLevel !== 'beta'
          ? { ...draft, userOptIn: false }
          : draft;
      // A rollout only applies at Public; leaving Public clears it so a later Public means everyone.
      const edited =
        optInFixed.accessLevel !== 'public' &&
        optInFixed.rolloutPercent !== undefined
          ? (({ rolloutPercent: _r, ...rest }) => rest)(optInFixed)
          : optInFixed;
      const ref = doc(db, 'global_permissions', featureId);
      const storedPerm = storedRef.current.get(featureId);
      const baseline = storedPerm?.betaUsers ?? [];
      // Firestore rejects `undefined`; "no minimum tier" is an absent field.
      const withoutUndefined = (p: GlobalFeaturePermission) => {
        const { minTier, ...rest } = p;
        return minTier === undefined ? rest : p;
      };
      // Teachers may opt in or out while this page is open, so apply only this admin's Beta list edits.
      const permission = await runTransaction(db, async (tx) => {
        const live = await tx.get(ref);
        const liveBeta = live.exists()
          ? ((live.data() as Partial<GlobalFeaturePermission>).betaUsers ?? [])
          : baseline;
        const next = {
          ...edited,
          betaUsers: mergeBetaEdits(liveBeta, baseline, edited.betaUsers),
          // Stored lower-case so firestore.rules' exact-match exclude check sees every entry.
          ...(Array.isArray(edited.excludedUsers)
            ? { excludedUsers: lowercasedEmails(edited.excludedUsers) }
            : {}),
        };
        tx.set(ref, withoutUndefined(next));
        return next;
      });

      if (
        featureId === 'gemini-functions' &&
        (permission.config?.advancedModel || permission.config?.standardModel)
      ) {
        try {
          await addDoc(collection(db, 'admin_audit_log'), {
            action: 'model_config_change',
            email: user?.email ?? '(unknown)',
            timestamp: serverTimestamp(),
            advancedModel:
              (permission.config?.advancedModel as string) || '(default)',
            standardModel:
              (permission.config?.standardModel as string) || '(default)',
          });
        } catch (auditErr) {
          // Non-blocking: the save succeeded; only the audit trail is missing.
          logError(
            'GlobalPermissionsManager.savePermission.auditLog',
            auditErr,
            { featureId, email: user?.email ?? null }
          );
        }
      }

      storedRef.current = new Map(storedRef.current).set(featureId, permission);
      setStored(storedRef.current);
      // An edit made during the save stays in state and stays unsaved.
      if ((editVersionsRef.current.get(featureId) ?? 0) === versionAtSave) {
        setPermissions((prev) => new Map(prev).set(featureId, permission));
        setUnsavedChanges((prev) => {
          const next = new Set(prev);
          next.delete(featureId);
          return next;
        });
      } else {
        // Keep the newer edit, rebased onto the Beta list that was just saved.
        setPermissions((prev) => {
          const cur = prev.get(featureId);
          return cur
            ? new Map(prev).set(featureId, {
                ...cur,
                ...extra,
                ...(extra?.excludedUsers
                  ? { excludedUsers: lowercasedEmails(extra.excludedUsers) }
                  : {}),
                betaUsers: mergeBetaEdits(
                  permission.betaUsers,
                  edited.betaUsers,
                  cur.betaUsers
                ),
              })
            : prev;
        });
      }
      if (successText !== '')
        showMessage(
          'success',
          successText ?? `Saved ${FEATURE_DEFAULTS[featureId].label}`
        );
      return true;
    } catch (error) {
      console.error('Error saving permission:', error);
      showMessage(
        'error',
        `Failed to save ${FEATURE_DEFAULTS[featureId].label}`
      );
      return false;
    } finally {
      const left = (inFlightRef.current.get(featureId) ?? 1) - 1;
      if (left > 0) inFlightRef.current.set(featureId, left);
      else {
        inFlightRef.current.delete(featureId);
        setSaving((prev) => {
          const next = new Set(prev);
          next.delete(featureId);
          return next;
        });
      }
    }
  };

  return {
    permissions,
    loading,
    saving,
    unsavedChanges,
    showMessage,
    getPermission,
    getSavedPermission,
    isSaved,
    updatePermission,
    savePermission,
    graduated,
    discardChanges,
  };
};

export type GlobalPermissionsEditor = ReturnType<
  typeof useGlobalPermissionsEditor
>;
