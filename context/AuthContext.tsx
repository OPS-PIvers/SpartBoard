import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import {
  User,
  signInWithPopup,
  signInAnonymously,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  FieldPath,
  deleteField,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  onSnapshot,
  limit,
  query,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  packageAllowsFeature,
  packageAllowsWidget,
} from '@/config/districtPackages';
import {
  districtPackageOrg,
  useDistrictPackage,
} from '@/hooks/useDistrictPackage';
import { useDistrictSettings } from '@/hooks/useDistrictSettings';
import {
  districtAllowsFeature,
  districtAllowsWidget,
} from '@/config/districtSettings';
import {
  auth,
  googleProvider,
  driveConsentProvider,
  db,
  functions,
  isAuthBypass,
  GOOGLE_OAUTH_SCOPES,
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_SHEETS_SCOPE,
  GOOGLE_CALENDAR_READONLY_SCOPE,
} from '@/config/firebase';
import { endKeptListeners, setKeptListenersOwner } from '@/utils/keptListeners';
import { resolveAuthBypassFeatureOverride } from '@/utils/authBypassFeatureOverrides';
import {
  FeaturePermission,
  WidgetType,
  GlobalFeaturePermission,
  GlobalFeature,
  GradeLevel,
  WidgetConfig,
  UserRolesConfig,
  AppSettings,
  DockPosition,
  AssignmentMode,
  AssignmentWidgetKey,
  UserTier,
  MaterialDefinition,
  MaterialsPreferences,
  RubricLevelOrder,
} from '@/types';
import type { MemberRecord, BuildingRecord } from '@/types/organization';
import {
  AuthContext,
  type AuthContextType,
  UserPreferenceKey,
} from './AuthContextValue';
import {
  buildingRecordToBuilding,
  canonicalizeBuildingIds,
  getBuildingGradeLevels,
} from '@/config/buildings';
import { firstBoardId } from '@/utils/starterBoard';
import {
  bandsFromGrades,
  gradesFromBands,
  normalizeGrades,
} from '@/utils/gradeMatch';
import i18n from '@/i18n';
import { GoogleDriveService } from '@/utils/googleDriveService';
import type { AdminDocProvenance } from '@/utils/superAdmin';
import { onDriveTokenChange } from '@/utils/driveAuthErrors';
import { reportGlobalPermissionsError } from '@/utils/globalPermissionsErrors';
import {
  refreshAccessTokenViaBackend,
  requestAndExchangeAuthCode,
  revokeBackendRefreshToken,
  type BackendRefreshOutcome,
} from '@/utils/googleOAuthRefresh';
import { logError } from '@/utils/logError';
import { LAST_ACTIVITY_KEY } from '@/utils/teacherSession';
import { usePageSpellCheck } from '@/hooks/usePageSpellCheck';
import {
  FEATURE_DEFAULTS,
  isAdminPreviewFeature,
} from '@/config/featureDefaults';
import { resolveWidgetAccess } from '@/utils/widgetAccess';
import {
  canAccessQuizMediaResponse,
  QUIZ_MEDIA_FEATURE_ID,
} from '@/utils/quizMediaAccess';
import { normalizeTimerStartSeconds } from '@/utils/timeToolClock';
import {
  migrateSavedWidgetConfigs,
  pickAppearanceKeys,
  type SavedWidgetConfigMap,
} from '@/utils/widgetConfigPersistence';
import { resolveAssignmentMode } from '@/utils/assignmentModesConfig';
import {
  canWriteLastActive,
  stampLastActive,
} from '@/utils/lastActiveThrottle';
import {
  isViewAsTab,
  viewAsBlocksWrite,
  viewAsSuppressesBackgroundWrites,
} from '@/utils/viewAsTab';
import { endViewAsSession } from '@/utils/viewAsSession';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import { fetchViewAsDriveToken } from '@/utils/viewAsDrive';
import {
  deriveUserTier,
  INTERNAL_TIER_DOMAINS,
  meetsMinTier,
} from '@/utils/userTier';
import {
  isBetaUser as isBetaUserShared,
  isExcludedUser,
  withOwnGrants,
} from '@/utils/betaAccess';
import { isOnOwnSwitch, isOpenToOptIn } from '@/utils/previewOptIn';
import { inRollout } from '@/utils/rolloutBucket';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { normalizePenColors } from '@/utils/penColors';
import { AppPickersSwitch } from '@/components/common/AppPickersSwitch';

const RESOLVED_ORG_CACHE_PREFIX = 'spart_resolved_org:v2:';

async function resolveOrgIdForUser(emailLower: string): Promise<{
  orgId: string | null;
  rosterStudent?: true;
  enrollFailed?: true;
  unlicensed?: true;
}> {
  try {
    const cached = sessionStorage.getItem(
      RESOLVED_ORG_CACHE_PREFIX + emailLower
    );
    const claims = cached
      ? (await auth.currentUser?.getIdTokenResult().catch(() => undefined))
          ?.claims
      : undefined;
    if (cached && claims?.deactivated !== true && claims?.unlicensed !== true)
      return { orgId: cached };
  } catch {
    // sessionStorage unavailable (private mode / SSR) — fall through to the call.
  }

  const callable = httpsCallable<
    unknown,
    {
      orgId: string | null;
      enrollFailed?: true;
      rosterStudent?: true;
      claimCleared?: true;
      unlicensed?: true;
      orgIdClaimSet?: true;
    }
  >(functions, 'resolveOrgForUser');
  const { data } = await callable({});
  if (data?.claimCleared || data?.unlicensed || data?.orgIdClaimSet) {
    await auth.currentUser?.getIdToken(true).catch(() => undefined);
  }
  const orgId = data?.orgId ?? null;
  if (data?.unlicensed) return { orgId: null, unlicensed: true };
  if (data?.rosterStudent) return { orgId, rosterStudent: true };

  if (data?.enrollFailed) return { orgId, enrollFailed: true };
  if (orgId) {
    try {
      sessionStorage.setItem(RESOLVED_ORG_CACHE_PREFIX + emailLower, orgId);
    } catch {
      // Best-effort cache only.
    }
  }
  return { orgId };
}

const MOCK_TOKEN = 'mock-token';
const MOCK_ACCESS_TOKEN = 'mock-google-access-token';
const MOCK_TIME = new Date().toISOString();

const GOOGLE_ACCESS_TOKEN_KEY = 'spart_google_access_token';
const GOOGLE_TOKEN_EXPIRY_KEY = 'spart_google_token_expiry';
const OFFLINE_GRANT_PROBED_KEY = 'spart_offline_grant_probed';
type OfflineGrantProbe = 'unknown' | 'missing' | 'present';

const readOfflineGrantProbe = (uid: string): OfflineGrantProbe | null => {
  try {
    const stored = sessionStorage.getItem(OFFLINE_GRANT_PROBED_KEY);
    if (!stored) return null;
    if (stored === '1') return null;
    const [owner, answer] = stored.split(':');
    if (owner !== uid) return null;
    return answer === 'missing' || answer === 'present' ? answer : 'unknown';
  } catch {
    return null;
  }
};

const writeOfflineGrantProbe = (
  uid: string | undefined,
  answer: OfflineGrantProbe
): void => {
  if (!uid) return;
  try {
    sessionStorage.setItem(OFFLINE_GRANT_PROBED_KEY, `${uid}:${answer}`);
  } catch {
    // Non-fatal; see above.
  }
};

const clearOfflineGrantProbe = (): void => {
  try {
    sessionStorage.removeItem(OFFLINE_GRANT_PROBED_KEY);
  } catch {
    // Non-fatal; see above.
  }
};
const GOOGLE_TOKEN_TTL_MS = 3600 * 1000;
const GOOGLE_TOKEN_CHECK_INTERVAL_MS = 60 * 1000;
const GOOGLE_TOKEN_REFRESH_THRESHOLD_MS = 10 * 60 * 1000;
const GOOGLE_TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const GOOGLE_TOKEN_DISCONNECTED_RETRY_MS = 5 * 60 * 1000;
const GOOGLE_BACKEND_LATCHED_RETRY_MS = 30 * 60 * 1000;

const MIN_SETTINGS_DRAWER_WIDTH = 360;
const MAX_SETTINGS_DRAWER_WIDTH = 560;
const DEFAULT_SETTINGS_DRAWER_WIDTH = 400;
const clampSettingsDrawerWidth = (n: number): number =>
  Math.min(MAX_SETTINGS_DRAWER_WIDTH, Math.max(MIN_SETTINGS_DRAWER_WIDTH, n));

const INACTIVITY_TIMEOUT_MS = 30 * 24 * 60 * 60 * 1000;
const ACTIVITY_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

const MOCK_USER = {
  uid: 'mock-user-id',
  email: 'mock@example.com',
  displayName: 'Mock User',
  emailVerified: true,
  isAnonymous: false,
  photoURL: null,
  phoneNumber: null,
  providerData: [],
  metadata: {
    creationTime: MOCK_TIME,
    lastSignInTime: MOCK_TIME,
  },
  tenantId: null,
  delete: () => {
    return Promise.resolve();
  },
  getIdToken: () => {
    return Promise.resolve(MOCK_TOKEN);
  },
  getIdTokenResult: () => {
    return Promise.resolve({
      token: MOCK_TOKEN,
      expirationTime: new Date(
        new Date(MOCK_TIME).getTime() + 3600000
      ).toISOString(),
      authTime: MOCK_TIME,
      issuedAtTime: MOCK_TIME,
      signInProvider: 'google',
      signInSecondFactor: null,
      claims: {},
    });
  },
  reload: () => {
    return Promise.resolve();
  },
  toJSON: () => ({}),
} as unknown as User;

const makeHybridBypassUser = (anonUser: User): User =>
  new Proxy(anonUser, {
    get(target, prop, receiver) {
      if (prop === 'email') return MOCK_USER.email;
      if (prop === 'displayName') return MOCK_USER.displayName;
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });

interface BackendConsentLatch {
  uid: string | null;
  latched: boolean;
  lastBackendAttemptAt: number;
  focusArmed: boolean;
}

const newBackendConsentLatch = (uid: string | null): BackendConsentLatch => ({
  uid,
  latched: false,
  lastBackendAttemptAt: 0,
  focusArmed: false,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [offlineGrantMissing, setOfflineGrantMissing] = useState(false);
  const [offlineGrantPresent, setOfflineGrantPresent] = useState(false);
  const [offlineGrantAbsent, setOfflineGrantAbsent] = useState(false);
  const [probeRetry, setProbeRetry] = useState(0);
  const probeInFlightUid = useRef<string | null>(null);
  const [offlineGrantUid, setOfflineGrantUid] = useState(user?.uid);
  if (offlineGrantUid !== user?.uid) {
    setOfflineGrantUid(user?.uid);
    setOfflineGrantMissing(false);
    setOfflineGrantPresent(false);
    setOfflineGrantAbsent(false);
    setProbeRetry(0);
  }
  const recordOfflineGrant = useCallback((uid: string | undefined) => {
    if (!uid || auth.currentUser?.uid !== uid) return;
    setOfflineGrantMissing(false);
    setOfflineGrantAbsent(false);
    setOfflineGrantPresent(true);
    writeOfflineGrantProbe(uid, 'present');
  }, []);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(
    () => {
      if (isAuthBypass) return MOCK_ACCESS_TOKEN;
      const token = localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY);
      const expiry = localStorage.getItem(GOOGLE_TOKEN_EXPIRY_KEY);

      if (
        token &&
        expiry &&
        Date.now() > parseInt(expiry, 10) - GOOGLE_TOKEN_EXPIRY_BUFFER_MS
      ) {
        localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
        localStorage.removeItem(GOOGLE_TOKEN_EXPIRY_KEY);
        return null;
      }
      return token;
    }
  );
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(
    isAuthBypass ? true : null
  );
  const [adminDoc, setAdminDoc] = useState<AdminDocProvenance | null>(null);
  const [userRoles, setUserRoles] = useState<UserRolesConfig | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [publicFeaturePermissions, setFeaturePermissions] = useState<
    FeaturePermission[]
  >([]);
  const [adminFeaturePermissions, setAdminFeaturePermissions] = useState<
    FeaturePermission[] | null
  >(null);
  const [featurePermissionsLoadedRaw, setFeaturePermissionsLoaded] =
    useState(isAuthBypass);
  const [publicGlobalPermissions, setGlobalPermissions] = useState<
    GlobalFeaturePermission[]
  >([]);
  const [adminGlobalPermissions, setAdminGlobalPermissions] = useState<
    GlobalFeaturePermission[] | null
  >(null);
  const [globalPermissionsLoadedRaw, setGlobalPermissionsLoaded] =
    useState(isAuthBypass);
  const [betaGrants, setBetaGrants] = useState<{
    email: string | null;
    features: string[];
    global: string[];
    excludedFeatures: string[];
    excludedGlobal: string[];
  } | null>(null);
  const [selectedBuildings, setSelectedBuildingsState] = useState<string[]>([]);
  const [gradesTaught, setGradesTaughtState] = useState<string[] | null>(null);
  const [subjectsTaught, setSubjectsTaughtState] = useState<string[]>([]);
  const [savedWidgetConfigs, setSavedWidgetConfigs] = useState<
    Partial<Record<WidgetType, Partial<WidgetConfig>>>
  >({});
  const [savedWidgetPresets, setSavedWidgetPresets] = useState<
    Partial<Record<WidgetType, Partial<WidgetConfig>>>
  >({});
  const [customMaterials, setCustomMaterials] = useState<MaterialDefinition[]>(
    []
  );
  const [materialsPreferences, setMaterialsPreferences] =
    useState<MaterialsPreferences>({});
  const [penColors, setPenColors] = useState<string[] | null>(null);
  const [language, setLanguageState] = useState<string>(
    () => i18n.language ?? 'en'
  );
  const [profileLoaded, setProfileLoaded] = useState(isAuthBypass);
  const [setupCompleted, setSetupCompletedState] = useState(isAuthBypass);
  const [returningCheckedUid, setReturningCheckedUid] = useState<string | null>(
    null
  );
  const returningTeacherChecked =
    isAuthBypass || (!!user && returningCheckedUid === user.uid);
  const [disableCloseConfirmation, setDisableCloseConfirmationState] =
    useState(false);
  const [remoteControlEnabled, setRemoteControlEnabledState] = useState(true);
  const [dockPosition, setDockPositionState] = useState<DockPosition>('bottom');
  const [settingsDrawerWidth, setSettingsDrawerWidthState] = useState<number>(
    DEFAULT_SETTINGS_DRAWER_WIDTH
  );
  const [quizMonitorColorsEnabled, setQuizMonitorColorsEnabledState] =
    useState(true);
  const [quizMonitorScoreDisplay, setQuizMonitorScoreDisplayState] = useState<
    'percent' | 'count' | 'hidden'
  >('percent');
  const [quizGraderMode, setQuizGraderModeState] = useState<
    'question' | 'student'
  >('question');
  const [quizGraderAutoAdvance, setQuizGraderAutoAdvanceState] = useState(true);
  const [rubricLevelOrder, setRubricLevelOrderState] =
    useState<RubricLevelOrder>('high-first');
  const [rubricAutoAdvance, setRubricAutoAdvanceState] = useState(false);
  const [rubricOpenNext, setRubricOpenNextState] = useState(true);
  const [spartyEnabled, setSpartyEnabledState] = useState(true);
  const [alignmentGuidesEnabled, setAlignmentGuidesEnabledState] =
    useState(false);
  const [spellCheckEnabled, setSpellCheckEnabledState] = useState(true);
  const [timeToolStartSeconds, setTimeToolStartSecondsState] = useState(0);
  const [lastActiveCollectionId, setLastActiveCollectionIdState] = useState<
    string | null | undefined
  >(undefined);
  const [lastBoardIdByCollection, setLastBoardIdByCollectionState] = useState<
    Record<string, string> | undefined
  >(undefined);
  const [orgId, setOrgId] = useState<string | null>(
    isAuthBypass ? OPERATOR_ORG_ID : null
  );
  const [roleId, setRoleId] = useState<string | null>(
    isAuthBypass ? 'super_admin' : null
  );
  const [accessDeactivated, setAccessDeactivated] = useState<boolean>(false);
  const [roleUnconfirmed, setRoleUnconfirmed] = useState<boolean>(false);
  const [unlicensedUid, setUnlicensedUid] = useState<string | null>(null);
  const signInUnlicensed = !!user && unlicensedUid === user.uid;
  const [isStudentRole, setIsStudentRole] = useState<boolean>(false);
  const [studentRoleResolved, setStudentRoleResolved] =
    useState<boolean>(isAuthBypass);
  const [membershipResolved, setMembershipResolved] =
    useState<boolean>(isAuthBypass);
  const everResolvedOrgIdRef = useRef<boolean>(false);
  const [resolvedForUser, setResolvedForUser] = useState<User | null>(null);
  const [buildingIds, setBuildingIds] = useState<string[]>([]);
  const [orgBuildings, setOrgBuildings] = useState<BuildingRecord[]>([]);
  const [orgBuildingsLoaded, setOrgBuildingsLoaded] =
    useState<boolean>(isAuthBypass);
  const [favoriteBackgrounds, setFavoriteBackgrounds] = useState<string[]>([]);
  const [recentBackgrounds, setRecentBackgrounds] = useState<string[]>([]);
  const favoritesRef = useRef<string[]>([]);
  const recentsRef = useRef<string[]>([]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  favoritesRef.current = favoriteBackgrounds;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  recentsRef.current = recentBackgrounds;
  const writeTokenRef = useRef(0);
  const pendingConfigTypesRef = useRef<Set<WidgetType>>(new Set());
  const savedWidgetConfigsRef = useRef(savedWidgetConfigs);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/timers
  savedWidgetConfigsRef.current = savedWidgetConfigs;
  const debouncedWritesRef = useRef(
    new Map<
      string,
      { timer: NodeJS.Timeout; run: () => Promise<void> | void }
    >()
  );
  const migratedConfigsForUidRef = useRef<string | null>(null);
  const isRefreshingRef = useRef(false);
  const nextDisconnectedRetryAtRef = useRef(0);
  const backendConsentLatchRef = useRef<BackendConsentLatch>(
    newBackendConsentLatch(null)
  );
  // eslint-disable-next-line react-hooks/refs -- resets the per-user latch when the uid changes
  if (backendConsentLatchRef.current.uid !== (user?.uid ?? null)) {
    // eslint-disable-next-line react-hooks/refs -- resets the per-user latch when the uid changes
    backendConsentLatchRef.current = newBackendConsentLatch(user?.uid ?? null);
  }
  const rootDocSyncedRef = useRef(false);
  const memberLastActiveSyncedKeyRef = useRef<string | null>(null);
  const driveProbedForUidRef = useRef<string | null>(null);
  const firestoreProbedForUidRef = useRef<string | null>(null);

  if (resolvedForUser !== user) {
    setResolvedForUser(user);
    setStudentRoleResolved(isAuthBypass);
    setMembershipResolved(isAuthBypass);
    setIsStudentRole(false);
    setProfileLoaded(isAuthBypass);
  }
  const roleResolved = studentRoleResolved && membershipResolved;

  const hasLiveUser = !isAuthBypass && !!user;

  useEffect(() => {
    const handleLanguageChange = (lng: string) => {
      setLanguageState(lng);
    };
    i18n.on('languageChanged', handleLanguageChange);
    if (i18n.language && i18n.language !== language) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs with i18next detection that finished before mount
      setLanguageState(i18n.language);
    }
    return () => {
      i18n.off('languageChanged', handleLanguageChange);
    };
    // language intentionally omitted — we only want to subscribe once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inFlightSilentRefreshRef = useRef<Promise<string | null> | null>(null);

  const onDemandScopesRef = useRef<Set<string>>(new Set());

  const buildPersistScope = useCallback(
    (): string =>
      Array.from(
        new Set([...GOOGLE_OAUTH_SCOPES, ...onDemandScopesRef.current])
      ).join(' '),
    []
  );

  type GisTokenResult =
    | { kind: 'token'; token: string }
    | { kind: 'denied' }
    | { kind: 'unavailable'; reason: string };

  const refreshGoogleToken = useCallback(
    async (silent: boolean = true): Promise<string | null> => {
      if (isAuthBypass) return MOCK_ACCESS_TOKEN;
      if (isViewAsTab) {
        const viewAsToken = await fetchViewAsDriveToken();
        if (!viewAsToken) return null;
        const seconds =
          Number.isFinite(viewAsToken.expiresIn) && viewAsToken.expiresIn > 0
            ? viewAsToken.expiresIn
            : 3600;
        localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, viewAsToken.accessToken);
        localStorage.setItem(
          GOOGLE_TOKEN_EXPIRY_KEY,
          (Date.now() + seconds * 1000).toString()
        );
        setGoogleAccessToken(viewAsToken.accessToken);
        return viewAsToken.accessToken;
      }
      if (silent && inFlightSilentRefreshRef.current) {
        return inFlightSilentRefreshRef.current;
      }

      const computeExpiryMs = (raw: unknown): number => {
        const seconds =
          typeof raw === 'number' && Number.isFinite(raw) && raw > 0
            ? raw
            : 3600;
        return Date.now() + seconds * 1000;
      };

      const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
        string | undefined;
      const email = user?.email;

      const runRefreshChain = async (): Promise<string | null> => {
        let backendOutcome: BackendRefreshOutcome | null = null;
        const uid = user?.uid;
        if (
          uid &&
          !backendConsentLatchRef.current.latched &&
          onDemandScopesRef.current.size === 0 &&
          readOfflineGrantProbe(uid) === 'present'
        ) {
          backendOutcome = await refreshAccessTokenViaBackend();
          if (backendOutcome.status === 'ok') {
            backendConsentLatchRef.current.latched = false;
            const expiryMs = computeExpiryMs(backendOutcome.expiresIn);
            localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, backendOutcome.token);
            localStorage.setItem(GOOGLE_TOKEN_EXPIRY_KEY, expiryMs.toString());
            setGoogleAccessToken(backendOutcome.token);
            return backendOutcome.token;
          }
          if (backendOutcome.status === 'needs-consent') {
            writeOfflineGrantProbe(uid, 'missing');
            setOfflineGrantPresent(false);
            setOfflineGrantMissing(true);
            setOfflineGrantAbsent(true);
          }
        }

        if (clientId && email && typeof window.google !== 'undefined') {
          let gisResult: GisTokenResult;
          try {
            gisResult = await new Promise<GisTokenResult>((resolve) => {
              const tokenClient =
                window.google?.accounts?.oauth2?.initTokenClient({
                  client_id: clientId,
                  scope: buildPersistScope(),
                  hint: email,
                  callback: (
                    response: google.accounts.oauth2.TokenResponse
                  ) => {
                    try {
                      if (response.access_token) {
                        const expiryMs = computeExpiryMs(
                          parseInt(response.expires_in ?? '3600', 10)
                        );
                        localStorage.setItem(
                          GOOGLE_ACCESS_TOKEN_KEY,
                          response.access_token
                        );
                        localStorage.setItem(
                          GOOGLE_TOKEN_EXPIRY_KEY,
                          expiryMs.toString()
                        );
                        setGoogleAccessToken(response.access_token);
                        resolve({
                          kind: 'token',
                          token: response.access_token,
                        });
                      } else {
                        resolve({
                          kind: 'unavailable',
                          reason: 'empty-token-response',
                        });
                      }
                    } catch (err) {
                      console.error('Failed to handle GIS token response', err);
                      resolve({
                        kind: 'unavailable',
                        reason: 'token-callback-threw',
                      });
                    }
                  },
                  error_callback: () => resolve({ kind: 'denied' }),
                });
              if (!tokenClient) {
                resolve({ kind: 'unavailable', reason: 'null-token-client' });
                return;
              }
              tokenClient.requestAccessToken({ prompt: silent ? 'none' : '' });
            });
          } catch {
            gisResult = { kind: 'unavailable', reason: 'gis-init-threw' };
          }

          if (gisResult.kind === 'token') return gisResult.token;

          if (gisResult.kind === 'denied') {
            logError(
              'AuthContext.refreshGoogleToken.gisDenied',
              new Error(
                `GIS declined to silently reissue (silent=${silent}); ` +
                  're-consent required.'
              )
            );
          } else {
            logError(
              'AuthContext.refreshGoogleToken.gisUnavailable',
              new Error(`GIS unavailable: ${gisResult.reason}`)
            );
          }
        }

        const latch = backendConsentLatchRef.current;
        if (!backendOutcome) {
          if (silent && latch.latched) {
            if (
              !latch.focusArmed ||
              Date.now() - latch.lastBackendAttemptAt <
                GOOGLE_BACKEND_LATCHED_RETRY_MS
            ) {
              return null;
            }
            latch.focusArmed = false;
            latch.lastBackendAttemptAt = Date.now();
          }
          backendOutcome = await refreshAccessTokenViaBackend();
        }
        if (backendOutcome.status === 'needs-consent') {
          latch.latched = true;
          latch.lastBackendAttemptAt = Date.now();
        }
        if (backendOutcome.status === 'ok') {
          latch.latched = false;
          recordOfflineGrant(user?.uid);
          const expiryMs = computeExpiryMs(backendOutcome.expiresIn);
          localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, backendOutcome.token);
          localStorage.setItem(GOOGLE_TOKEN_EXPIRY_KEY, expiryMs.toString());
          setGoogleAccessToken(backendOutcome.token);
          return backendOutcome.token;
        }

        if (backendOutcome.status === 'needs-consent' && !silent) {
          const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
            string | undefined;
          if (clientId) {
            const exchanged = await requestAndExchangeAuthCode(
              clientId,
              email ?? undefined,
              Array.from(onDemandScopesRef.current)
            );
            if (exchanged.kind === 'success') {
              backendConsentLatchRef.current.latched = false;
              const result = exchanged.result;
              if (result.hasRefreshToken) recordOfflineGrant(user?.uid);
              const expiryMs = computeExpiryMs(result.expiresIn);
              localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, result.accessToken);
              localStorage.setItem(
                GOOGLE_TOKEN_EXPIRY_KEY,
                expiryMs.toString()
              );
              setGoogleAccessToken(result.accessToken);
              return result.accessToken;
            }
            if (exchanged.kind === 'error') {
              logError(
                'AuthContext.requestAndExchangeAuthCode',
                exchanged.reason
              );
            } else if (exchanged.kind === 'needs-consent') {
              logError(
                'AuthContext.requestAndExchangeAuthCode.needsConsent',
                new Error(`needs-consent: ${exchanged.cause}`)
              );
            }
            // exchanged.kind === 'cancelled' → silent user dismissal, no log
          }
        }

        if (silent) return null;

        try {
          const result = await signInWithPopup(auth, driveConsentProvider);
          const credential = GoogleAuthProvider.credentialFromResult(result);
          if (credential) {
            const token = credential.accessToken ?? null;
            setGoogleAccessToken(token);
            if (token) {
              localStorage.setItem(
                GOOGLE_TOKEN_EXPIRY_KEY,
                (Date.now() + GOOGLE_TOKEN_TTL_MS).toString()
              );
            }
            return token;
          }
          return null;
        } catch (error) {
          console.error('Error refreshing Google token:', error);
          return null;
        }
      };

      if (silent) {
        const promise = runRefreshChain().finally(() => {
          inFlightSilentRefreshRef.current = null;
        });
        inFlightSilentRefreshRef.current = promise;
        return promise;
      }
      return runRefreshChain();
    },
    [user?.email, user?.uid, buildPersistScope, recordOfflineGrant]
  );

  const connectGoogleDrive = useCallback(async (): Promise<void> => {
    if (isAuthBypass) {
      setGoogleAccessToken(MOCK_ACCESS_TOKEN);
      localStorage.setItem(
        GOOGLE_TOKEN_EXPIRY_KEY,
        (Date.now() + GOOGLE_TOKEN_TTL_MS).toString()
      );
      return;
    }
    const token = await refreshGoogleToken(true);
    if (!token) {
      await refreshGoogleToken(false);
    }
  }, [refreshGoogleToken]);

  const captureOfflineGrant = useCallback(async (): Promise<boolean> => {
    if (isAuthBypass || isViewAsTab) return false;
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
      string | undefined;
    if (!clientId) return false;

    const outcome = await requestAndExchangeAuthCode(
      clientId,
      user?.email ?? undefined,
      Array.from(onDemandScopesRef.current)
    );

    if (outcome.kind === 'success') {
      backendConsentLatchRef.current.latched = false;
      const { accessToken, expiresIn } = outcome.result;
      const expiryMs = Date.now() + (expiresIn || 3600) * 1000;
      localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, accessToken);
      localStorage.setItem(GOOGLE_TOKEN_EXPIRY_KEY, expiryMs.toString());
      setGoogleAccessToken(accessToken);
      if (outcome.result.hasRefreshToken) {
        recordOfflineGrant(user?.uid);
        return true;
      }
      logError(
        'AuthContext.captureOfflineGrant.noRefreshToken',
        new Error('Exchange succeeded but Google withheld the refresh_token.')
      );
      return false;
    }

    if (outcome.kind === 'error') {
      logError('AuthContext.captureOfflineGrant', new Error(outcome.reason));
    } else if (outcome.kind === 'needs-consent') {
      logError(
        'AuthContext.captureOfflineGrant.needsConsent',
        new Error(`needs-consent: ${outcome.cause}`)
      );
    }
    return false;
  }, [user?.email, user?.uid, recordOfflineGrant]);

  const probeCanRun =
    !isAuthBypass &&
    !isViewAsTab &&
    !!user &&
    !!googleAccessToken &&
    !!(import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined);
  useEffect(() => {
    if (!probeCanRun || !user) return;

    const known = readOfflineGrantProbe(user.uid);
    if (known === 'missing') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring from sessionStorage
      setOfflineGrantMissing(true);
      setOfflineGrantAbsent(true);
      return;
    }
    if (known === 'present') {
      setOfflineGrantPresent(true);
      return;
    }
    if (known === 'unknown' || probeInFlightUid.current === user.uid) return;
    const uid = user.uid;
    probeInFlightUid.current = uid;

    void (async () => {
      const outcome = await refreshAccessTokenViaBackend();
      if (probeInFlightUid.current === uid) probeInFlightUid.current = null;
      if (auth.currentUser?.uid !== uid) return;
      if (outcome.status === 'needs-consent') {
        setOfflineGrantMissing(true);
        setOfflineGrantAbsent(true);
        writeOfflineGrantProbe(uid, 'missing');
      } else if (outcome.status === 'ok') {
        recordOfflineGrant(uid);
      } else if (probeRetry < 2) {
        setTimeout(() => setProbeRetry((n) => n + 1), 30_000);
      } else {
        writeOfflineGrantProbe(uid, 'unknown');
      }
    })();
  }, [user, probeCanRun, recordOfflineGrant, probeRetry]);

  const ensureGoogleScope = useCallback(
    async (
      scope: string,
      opts?: { interactive?: boolean }
    ): Promise<string | null> => {
      if (isAuthBypass) return MOCK_ACCESS_TOKEN;
      if (isViewAsTab) return null;

      const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
        string | undefined;
      const email = user?.email;
      if (!clientId || !email || typeof window.google === 'undefined') {
        return null;
      }

      const SCOPE_ALIASES: Record<string, string> = {
        'drive.file': GOOGLE_DRIVE_FILE_SCOPE,
        spreadsheets: GOOGLE_SHEETS_SCOPE,
        'calendar.readonly': GOOGLE_CALENDAR_READONLY_SCOPE,
      };
      const resolvedScope = scope.startsWith('https://')
        ? scope
        : (SCOPE_ALIASES[scope] ?? scope);

      if (
        (onDemandScopesRef.current.has(resolvedScope) ||
          GOOGLE_OAUTH_SCOPES.includes(resolvedScope)) &&
        googleAccessToken
      ) {
        return googleAccessToken;
      }

      const requestScope = Array.from(
        new Set([
          ...GOOGLE_OAUTH_SCOPES,
          ...onDemandScopesRef.current,
          resolvedScope,
        ])
      ).join(' ');

      const computeExpiryMs = (raw: unknown): number => {
        const seconds =
          typeof raw === 'number' && Number.isFinite(raw) && raw > 0
            ? raw
            : 3600;
        return Date.now() + seconds * 1000;
      };

      const persist = (token: string, expiresInRaw: string | undefined) => {
        const expiryMs = computeExpiryMs(parseInt(expiresInRaw ?? '3600', 10));
        localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, token);
        localStorage.setItem(GOOGLE_TOKEN_EXPIRY_KEY, expiryMs.toString());
        setGoogleAccessToken(token);
      };

      const runGis = (prompt: '' | 'none'): Promise<string | null> =>
        new Promise<string | null>((resolve) => {
          try {
            const tokenClient =
              window.google?.accounts?.oauth2?.initTokenClient({
                client_id: clientId,
                scope: requestScope,
                hint: email,
                callback: (response: google.accounts.oauth2.TokenResponse) => {
                  try {
                    if (response.access_token) {
                      persist(response.access_token, response.expires_in);
                      resolve(response.access_token);
                    } else {
                      resolve(null);
                    }
                  } catch (err) {
                    console.error(
                      'Failed to handle GIS ensureGoogleScope response',
                      err
                    );
                    resolve(null);
                  }
                },
                error_callback: () => resolve(null),
              });
            if (!tokenClient) {
              resolve(null);
              return;
            }
            tokenClient.requestAccessToken({ prompt });
          } catch {
            resolve(null);
          }
        });

      const markGranted = () => onDemandScopesRef.current.add(resolvedScope);

      if (opts?.interactive) {
        const interactive = await runGis('');
        if (interactive) {
          markGranted();
          return interactive;
        }
        return null;
      }

      const silent = await runGis('none');
      if (silent) {
        markGranted();
        return silent;
      }
      return null;
    },
    [user?.email, googleAccessToken]
  );

  useEffect(() => {
    if (isAuthBypass || !user) return;
    if (isViewAsTab) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- refreshes the Google token from the server for View as
      void refreshGoogleToken(true);
      return;
    }

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as
      string | undefined;
    if (!clientId) return;

    const stored = localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY);
    const expiry = localStorage.getItem(GOOGLE_TOKEN_EXPIRY_KEY);
    const hasValidToken =
      stored &&
      expiry &&
      Date.now() < parseInt(expiry, 10) - GOOGLE_TOKEN_EXPIRY_BUFFER_MS;

    if (hasValidToken) return;

    const pollGis = setInterval(() => {
      if (typeof window.google !== 'undefined') {
        clearInterval(pollGis);
        clearTimeout(pollTimeout);
        void refreshGoogleToken(true);
      }
    }, 200);
    const pollTimeout = setTimeout(() => clearInterval(pollGis), 10000);

    return () => {
      clearInterval(pollGis);
      clearTimeout(pollTimeout);
    };
  }, [user, refreshGoogleToken]);

  useEffect(() => {
    if (!hasLiveUser) return;

    const checkToken = async () => {
      if (isRefreshingRef.current) return;

      const now = Date.now();
      const expiryRaw = localStorage.getItem(GOOGLE_TOKEN_EXPIRY_KEY);
      const expiryTime = expiryRaw ? parseInt(expiryRaw, 10) : NaN;
      const hasStoredToken =
        !!localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY) &&
        Number.isFinite(expiryTime);

      if (
        hasStoredToken &&
        now <= expiryTime - GOOGLE_TOKEN_REFRESH_THRESHOLD_MS
      )
        return;
      if (!hasStoredToken && now < nextDisconnectedRetryAtRef.current) return;

      isRefreshingRef.current = true;
      try {
        const token = await refreshGoogleToken(true);
        if (token) {
          nextDisconnectedRetryAtRef.current = 0;
          return;
        }
        nextDisconnectedRetryAtRef.current =
          Date.now() + GOOGLE_TOKEN_DISCONNECTED_RETRY_MS;
        if (hasStoredToken && Date.now() > expiryTime) {
          setGoogleAccessToken(null);
          localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
          localStorage.removeItem(GOOGLE_TOKEN_EXPIRY_KEY);
        }
      } finally {
        isRefreshingRef.current = false;
      }
    };

    const interval = setInterval(() => {
      void checkToken();
    }, GOOGLE_TOKEN_CHECK_INTERVAL_MS);
    const onResume = () => {
      if (!document.hidden) void checkToken();
    };
    const onFocus = () => {
      const latch = backendConsentLatchRef.current;
      if (
        document.hidden ||
        !latch.latched ||
        Date.now() - latch.lastBackendAttemptAt <
          GOOGLE_BACKEND_LATCHED_RETRY_MS
      ) {
        onResume();
        return;
      }
      latch.focusArmed = true;
      nextDisconnectedRetryAtRef.current = 0;
      void checkToken().finally(() => {
        latch.focusArmed = false;
      });
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === GOOGLE_ACCESS_TOKEN_KEY && e.newValue) {
        backendConsentLatchRef.current.latched = false;
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onResume);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onResume);
      window.removeEventListener('storage', onStorage);
    };
  }, [hasLiveUser, refreshGoogleToken]);

  const disconnectGoogleDrive = useCallback(async (): Promise<void> => {
    localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
    localStorage.removeItem(GOOGLE_TOKEN_EXPIRY_KEY);
    setGoogleAccessToken(null);
    try {
      await revokeBackendRefreshToken();
    } catch (err) {
      logError('AuthContext.disconnectGoogleDrive.revoke', err);
      throw err;
    } finally {
      clearOfflineGrantProbe();
      setOfflineGrantMissing(false);
      setOfflineGrantPresent(false);
      setOfflineGrantAbsent(true);
    }
  }, []);

  useEffect(() => {
    if (isAuthBypass) return;
    if (googleAccessToken) {
      localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, googleAccessToken);
    } else {
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
    }
  }, [googleAccessToken]);

  useEffect(() => {
    onDriveTokenChange(googleAccessToken);
  }, [googleAccessToken]);

  useEffect(() => {
    if (isAuthBypass) return;
    if (!user || isAdmin !== true) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears admin config when the Firestore listener is not needed
      setUserRoles(null);
      setAppSettings(null);
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'admin_settings', 'user_roles'),
      (doc) => {
        if (doc.exists()) {
          setUserRoles(doc.data() as UserRolesConfig);
        } else {
          setUserRoles(null);
        }
      },
      (error) => {
        console.error('Error loading user roles:', error);
      }
    );

    const appSettingsUnsubscribe = onSnapshot(
      doc(db, 'admin_settings', 'app_settings'),
      (doc) => {
        if (doc.exists()) {
          setAppSettings(doc.data() as AppSettings);
        } else {
          setAppSettings(null);
        }
      },
      (error) => {
        console.error('Error loading app settings:', error);
      }
    );

    return () => {
      unsubscribe();
      appSettingsUnsubscribe();
    };
  }, [user, isAdmin]);

  useEffect(() => {
    if (isAuthBypass) return;

    // Reset to the loading state immediately when the user changes so the
    // settings listener effect (gated on isAdmin === true) doesn't act on
    // stale admin status from a previous user during a sign-out → sign-in
    // transition while AuthContext stays mounted.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets admin status before the new user's Firestore check
    setIsAdmin(null);
    setAdminDoc(null);

    const checkAdminStatus = async () => {
      if (!user?.email) return;

      try {
        const adminDoc = await getDoc(
          doc(db, 'admins', user.email.toLowerCase())
        );

        const data = adminDoc.data();
        setAdminDoc(
          data
            ? {
                source:
                  typeof data.source === 'string' ? data.source : undefined,
                orgId: typeof data.orgId === 'string' ? data.orgId : undefined,
                roleId:
                  typeof data.roleId === 'string' ? data.roleId : undefined,
              }
            : null
        );
        setIsAdmin(adminDoc.exists());
      } catch (error) {
        console.error('Error checking admin status:', error);
        setAdminDoc(null);
        setIsAdmin(false);
      }
    };

    void checkAdminStatus();
  }, [user]);

  useEffect(() => {
    if (isAuthBypass) return;
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears role state when there is no user to subscribe for
      setIsStudentRole(false);
      setStudentRoleResolved(true);
      return;
    }
    const startUid = user.uid;
    let cancelled = false;
    user
      .getIdTokenResult()
      .then((result) => {
        if (cancelled || auth.currentUser?.uid !== startUid) return;
        setIsStudentRole(result.claims.studentRole === true);
        setStudentRoleResolved(true);
      })
      .catch((err) => {
        if (cancelled || auth.currentUser?.uid !== startUid) return;
        console.error('[AuthContext] Failed to read studentRole claim:', err);
        setIsStudentRole(false);
        setStudentRoleResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (isAuthBypass) return;
    everResolvedOrgIdRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new user starts unflagged until their membership resolves
    setRoleUnconfirmed(false);
    setUnlicensedUid(null);
    if (!user?.email) {
      setOrgId(null);
      setRoleId(null);
      setBuildingIds([]);
      setMembershipResolved(true);
      return;
    }

    const startUid = user.uid;
    const emailLower = user.email.toLowerCase();
    let cancelled = false;
    let unsub: (() => void) | null = null;

    const subscribeToMembership = (
      candidateOrgId: string,
      unconfirmedIfMissing: boolean
    ) => {
      if (cancelled || auth.currentUser?.uid !== startUid) return;
      let flagDecided = false;
      unsub = onSnapshot(
        doc(db, 'organizations', candidateOrgId, 'members', emailLower),
        (snap) => {
          if (auth.currentUser?.uid !== startUid) return;
          if (snap.exists()) {
            const member = snap.data() as MemberRecord;
            const resolvedOrgId = member.orgId ?? candidateOrgId;
            setOrgId(resolvedOrgId);
            setRoleId(member.roleId ?? null);
            setBuildingIds(member.buildingIds ?? []);
            const status: unknown = member.status;
            if (
              status !== undefined &&
              status !== 'active' &&
              status !== 'invited'
            ) {
              setAccessDeactivated(true);
            }
            if (resolvedOrgId) everResolvedOrgIdRef.current = true;
            setRoleUnconfirmed(false);
          } else if (!flagDecided) {
            setRoleUnconfirmed(
              unconfirmedIfMissing && snap.metadata?.fromCache !== true
            );
          }
          flagDecided = true;
          if (!snap.exists()) {
            setOrgId(null);
            setRoleId(null);
            setBuildingIds([]);
          }
          setMembershipResolved(true);
        },
        (error) => {
          if (auth.currentUser?.uid !== startUid) return;
          console.error('[AuthContext] Error loading org membership:', error);
          const code = (error as { code?: string }).code;
          if (code === 'permission-denied') {
            setOrgId(null);
            setRoleId(null);
            setBuildingIds([]);
          } else if (everResolvedOrgIdRef.current) {
            // Transient error (network blip, a permission race mid rules-deploy)
            // AFTER we've already resolved a real org this session: PRESERVE the
            // last-known orgId/roleId/buildingIds so a paying org user isn't
            // briefly demoted by a blip. The listener restores correct state on
            // recovery, and Firestore rules enforce real access server-side.
          } else {
            setOrgId(null);
            setRoleId(null);
            setBuildingIds([]);
          }
          setMembershipResolved(true);
        }
      );
    };

    const isRosteredDistrict =
      user.emailVerified &&
      INTERNAL_TIER_DOMAINS.includes(emailLower.split('@')[1] ?? '');
    resolveOrgIdForUser(emailLower)
      .then(
        ({ orgId: resolvedOrgId, rosterStudent, enrollFailed, unlicensed }) => {
          if (cancelled || auth.currentUser?.uid !== startUid) return;
          setUnlicensedUid(unlicensed ? startUid : null);
          if (unlicensed) {
            setOrgId(null);
            setRoleId(null);
            setBuildingIds([]);
            setMembershipResolved(true);
          } else if (rosterStudent) {
            setOrgId(null);
            setRoleId('student');
            setBuildingIds([]);
            setMembershipResolved(true);
          } else if (resolvedOrgId) {
            subscribeToMembership(
              resolvedOrgId,
              enrollFailed === true && isRosteredDistrict
            );
          } else {
            setOrgId(null);
            setRoleId(null);
            setBuildingIds([]);
            setMembershipResolved(true);
          }
        }
      )
      .catch((error) => {
        if (cancelled || auth.currentUser?.uid !== startUid) return;
        setUnlicensedUid(null);
        console.error(
          '[AuthContext] resolveOrgForUser failed; falling back to operator org:',
          error
        );
        subscribeToMembership(OPERATOR_ORG_ID, isRosteredDistrict);
      });

    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [user]);

  useEffect(() => {
    if (!hasLiveUser) return;

    const unsubscribe = onSnapshot(
      collection(db, 'feature_permissions_public'),
      (snapshot) => {
        const permissions: FeaturePermission[] = [];
        snapshot.forEach((doc) => {
          permissions.push(doc.data() as FeaturePermission);
        });
        setFeaturePermissions(permissions);
        setFeaturePermissionsLoaded(true);
      },
      (error) => {
        console.error('Error loading feature permissions:', error);
        setFeaturePermissionsLoaded(true);
      }
    );

    const globalUnsubscribe = onSnapshot(
      collection(db, 'global_permissions_public'),
      (snapshot) => {
        const permissions: GlobalFeaturePermission[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data() as GlobalFeaturePermission;
          if (!data.featureId) data.featureId = doc.id as GlobalFeature;
          permissions.push(data);
        });
        setGlobalPermissions(permissions);
        setGlobalPermissionsLoaded(true);
      },
      (error) => {
        setGlobalPermissionsLoaded(true);
        if (auth.currentUser) {
          logError('AuthContext.globalPermissions.onSnapshot', error, {
            code: error.code,
          });
        }
        reportGlobalPermissionsError();
      }
    );

    return () => {
      unsubscribe();
      globalUnsubscribe();
    };
    // `user` keeps the listener re-subscribing on a user-identity change;
    // `hasLiveUser` is the guard expression. `hasLiveUser` only flips when
    // `user`'s truthiness flips, so listing both adds no extra re-runs.
  }, [user, hasLiveUser]);

  useEffect(() => {
    if (!hasLiveUser || isAdmin !== true) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- drops admin-only data when the listeners are not needed
      setAdminFeaturePermissions(null);
      setAdminGlobalPermissions(null);
      return;
    }
    const u1 = onSnapshot(
      collection(db, 'feature_permissions'),
      (snap) =>
        setAdminFeaturePermissions(
          snap.docs.map((d) => d.data() as FeaturePermission)
        ),
      () => setAdminFeaturePermissions(null)
    );
    const u2 = onSnapshot(
      collection(db, 'global_permissions'),
      (snap) =>
        setAdminGlobalPermissions(
          snap.docs.map((d) => {
            const data = d.data() as GlobalFeaturePermission;
            if (!data.featureId) data.featureId = d.id as GlobalFeature;
            return data;
          })
        ),
      () => setAdminGlobalPermissions(null)
    );
    return () => {
      u1();
      u2();
    };
  }, [hasLiveUser, isAdmin]);

  const grantEmail = user?.email?.toLowerCase() ?? null;
  useEffect(() => {
    if (!hasLiveUser || !grantEmail) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no email means no grants to load
      setBetaGrants(null);
      return;
    }
    return onSnapshot(
      doc(db, 'beta_grants', grantEmail),
      (snap) => {
        const d = snap.data();
        const list = (v: unknown) =>
          Array.isArray(v)
            ? v.filter((x): x is string => typeof x === 'string')
            : [];
        setBetaGrants({
          email: grantEmail,
          features: list(d?.features),
          global: list(d?.global),
          excludedFeatures: list(d?.excludedFeatures),
          excludedGlobal: list(d?.excludedGlobal),
        });
      },
      () =>
        setBetaGrants({
          email: grantEmail,
          features: [],
          global: [],
          excludedFeatures: [],
          excludedGlobal: [],
        })
    );
  }, [hasLiveUser, grantEmail]);

  const featurePermissions = useMemo(() => {
    if (isAdmin === true && adminFeaturePermissions)
      return adminFeaturePermissions;
    if (!grantEmail || betaGrants?.email !== grantEmail)
      return publicFeaturePermissions;
    return publicFeaturePermissions.map((p) =>
      withOwnGrants(
        p,
        p.widgetType,
        betaGrants.features,
        betaGrants.excludedFeatures,
        grantEmail
      )
    );
  }, [
    isAdmin,
    adminFeaturePermissions,
    publicFeaturePermissions,
    betaGrants,
    grantEmail,
  ]);
  const globalPermissions = useMemo(() => {
    if (isAdmin === true && adminGlobalPermissions)
      return adminGlobalPermissions;
    if (!grantEmail || betaGrants?.email !== grantEmail)
      return publicGlobalPermissions;
    return publicGlobalPermissions.map((p) =>
      withOwnGrants(
        p,
        p.featureId,
        betaGrants.global,
        betaGrants.excludedGlobal,
        grantEmail
      )
    );
  }, [
    isAdmin,
    adminGlobalPermissions,
    publicGlobalPermissions,
    betaGrants,
    grantEmail,
  ]);
  const grantsSettled =
    !hasLiveUser || !grantEmail || betaGrants?.email === grantEmail;
  const featurePermissionsLoaded = featurePermissionsLoadedRaw && grantsSettled;
  const globalPermissionsLoaded = globalPermissionsLoadedRaw && grantsSettled;

  useEffect(() => {
    if (isAuthBypass) return;
    if (!user || !orgId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears buildings when there is no org to subscribe to
      setOrgBuildings([]);
      setOrgBuildingsLoaded(true);
      return;
    }

    setOrgBuildingsLoaded(false);

    const unsub = onSnapshot(
      collection(db, 'organizations', orgId, 'buildings'),
      (snapshot) => {
        const items: BuildingRecord[] = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as BuildingRecord
        );
        setOrgBuildings(items);
        setOrgBuildingsLoaded(true);
      },
      (err) => {
        console.error(
          `[AuthContext] org buildings snapshot error (${orgId}):`,
          err
        );
        setOrgBuildingsLoaded(true);
      }
    );
    return unsub;
  }, [user, orgId]);

  useEffect(() => {
    if (isAuthBypass) return;

    let isCancelled = false;

    const loadProfile = async () => {
      setProfileLoaded(false);
      setSetupCompletedState(false);
      setSavedWidgetConfigs({});
      setSavedWidgetPresets({});
      setCustomMaterials([]);
      setMaterialsPreferences({});
      setPenColors(null);
      setQuizMonitorColorsEnabledState(true);
      setQuizMonitorScoreDisplayState('percent');
      setQuizGraderModeState('question');
      setQuizGraderAutoAdvanceState(true);
      setRubricLevelOrderState('high-first');
      setRubricAutoAdvanceState(false);
      setRubricOpenNextState(true);
      setSpartyEnabledState(true);
      setAlignmentGuidesEnabledState(false);
      setDisableCloseConfirmationState(false);
      setRemoteControlEnabledState(true);
      setSpellCheckEnabledState(true);
      setTimeToolStartSecondsState(0);
      setDockPositionState('bottom');
      setSettingsDrawerWidthState(DEFAULT_SETTINGS_DRAWER_WIDTH);
      setLastActiveCollectionIdState(undefined);
      setLastBoardIdByCollectionState(undefined);
      setFavoriteBackgrounds([]);
      setRecentBackgrounds([]);
      setGradesTaughtState(null);
      setSubjectsTaughtState([]);

      if (!user) {
        driveProbedForUidRef.current = null;
        firestoreProbedForUidRef.current = null;
        setReturningCheckedUid(null);
        setSelectedBuildingsState([]);
        setProfileLoaded(true);
        return;
      }
      try {
        const profileDoc = await getDoc(
          doc(db, 'users', user.uid, 'userProfile', 'profile')
        );
        if (isCancelled) return;
        if (!profileDoc.exists()) {
          setSelectedBuildingsState([]);
          setProfileLoaded(true);
          return;
        }
        const rawData: unknown = profileDoc.data();
        if (typeof rawData === 'object' && rawData !== null) {
          const data = rawData as Record<string, unknown>;

          if ('selectedBuildings' in data) {
            const { selectedBuildings } = data as {
              selectedBuildings: unknown;
            };
            if (
              Array.isArray(selectedBuildings) &&
              selectedBuildings.every((id) => typeof id === 'string')
            ) {
              setSelectedBuildingsState(
                canonicalizeBuildingIds(selectedBuildings)
              );
            } else {
              setSelectedBuildingsState([]);
            }
          } else {
            setSelectedBuildingsState([]);
          }

          if (Array.isArray(data.gradesTaught)) {
            const grades = normalizeGrades(data.gradesTaught);
            setGradesTaughtState(grades.length > 0 ? grades : null);
          }
          if (Array.isArray(data.subjectsTaught)) {
            setSubjectsTaughtState(
              data.subjectsTaught.filter(
                (s): s is string => typeof s === 'string' && s.length > 0
              )
            );
          }

          if (
            'language' in data &&
            typeof data.language === 'string' &&
            data.language.length > 0
          ) {
            const savedLang = data.language;
            setLanguageState(savedLang);
            void i18n.changeLanguage(savedLang);
          }

          const isConfigMap = (key: string): boolean =>
            key in data &&
            typeof data[key] === 'object' &&
            data[key] !== null &&
            !Array.isArray(data[key]);
          const rawSavedConfigs = isConfigMap('savedWidgetConfigs')
            ? (data.savedWidgetConfigs as SavedWidgetConfigMap)
            : {};
          const rawPresets = isConfigMap('savedWidgetPresets')
            ? (data.savedWidgetPresets as SavedWidgetConfigMap)
            : {};
          const { needsMigration, cleaned, presets } =
            migrateSavedWidgetConfigs(rawSavedConfigs, rawPresets);
          setSavedWidgetConfigs(cleaned);
          setSavedWidgetPresets(presets);
          if (
            needsMigration &&
            migratedConfigsForUidRef.current !== user.uid &&
            !viewAsSuppressesBackgroundWrites()
          ) {
            migratedConfigsForUidRef.current = user.uid;
            updateDoc(doc(db, 'users', user.uid, 'userProfile', 'profile'), {
              savedWidgetConfigs: cleaned,
              savedWidgetPresets: presets,
              savedWidgetConfigsPreV2: rawSavedConfigs,
            }).catch((error: unknown) => {
              console.error('Error migrating saved widget configs:', error);
            });
          }

          if (
            'customMaterials' in data &&
            Array.isArray(data.customMaterials)
          ) {
            setCustomMaterials(data.customMaterials as MaterialDefinition[]);
          } else {
            setCustomMaterials([]);
          }
          setMaterialsPreferences(
            isConfigMap('materialsPreferences')
              ? (data.materialsPreferences as MaterialsPreferences)
              : {}
          );
          setPenColors(normalizePenColors(data.penColors));

          const rawSelected: unknown =
            'selectedBuildings' in data
              ? (data as { selectedBuildings: unknown }).selectedBuildings
              : null;
          const hasSelectedBuildings =
            Array.isArray(rawSelected) &&
            rawSelected.some(
              (id) => typeof id === 'string' && id.trim().length > 0
            );
          setSetupCompletedState(
            !('setupCompleted' in data) ||
              data.setupCompleted === true ||
              hasSelectedBuildings
          );

          if (
            'disableCloseConfirmation' in data &&
            typeof data.disableCloseConfirmation === 'boolean'
          ) {
            setDisableCloseConfirmationState(data.disableCloseConfirmation);
          } else {
            setDisableCloseConfirmationState(false);
          }
          if (
            'remoteControlEnabled' in data &&
            typeof data.remoteControlEnabled === 'boolean'
          ) {
            setRemoteControlEnabledState(data.remoteControlEnabled);
          } else {
            setRemoteControlEnabledState(true);
          }
          if (
            'dockPosition' in data &&
            (data.dockPosition === 'bottom' ||
              data.dockPosition === 'left' ||
              data.dockPosition === 'right')
          ) {
            setDockPositionState(data.dockPosition);
          } else {
            setDockPositionState('bottom');
          }
          if (
            'settingsDrawerWidth' in data &&
            typeof data.settingsDrawerWidth === 'number' &&
            Number.isFinite(data.settingsDrawerWidth)
          ) {
            setSettingsDrawerWidthState(
              clampSettingsDrawerWidth(data.settingsDrawerWidth)
            );
          } else {
            setSettingsDrawerWidthState(DEFAULT_SETTINGS_DRAWER_WIDTH);
          }
          if (
            'quizMonitorColorsEnabled' in data &&
            typeof data.quizMonitorColorsEnabled === 'boolean'
          ) {
            setQuizMonitorColorsEnabledState(data.quizMonitorColorsEnabled);
          } else {
            setQuizMonitorColorsEnabledState(true);
          }
          if (
            'quizMonitorScoreDisplay' in data &&
            (data.quizMonitorScoreDisplay === 'percent' ||
              data.quizMonitorScoreDisplay === 'count' ||
              data.quizMonitorScoreDisplay === 'hidden')
          ) {
            setQuizMonitorScoreDisplayState(data.quizMonitorScoreDisplay);
          } else {
            setQuizMonitorScoreDisplayState('percent');
          }
          if (
            'quizGraderMode' in data &&
            (data.quizGraderMode === 'question' ||
              data.quizGraderMode === 'student')
          ) {
            setQuizGraderModeState(data.quizGraderMode);
          } else {
            setQuizGraderModeState('question');
          }
          if (
            'quizGraderAutoAdvance' in data &&
            typeof data.quizGraderAutoAdvance === 'boolean'
          ) {
            setQuizGraderAutoAdvanceState(data.quizGraderAutoAdvance);
          } else {
            setQuizGraderAutoAdvanceState(true);
          }
          setRubricLevelOrderState(
            data.rubricLevelOrder === 'low-first' ? 'low-first' : 'high-first'
          );
          setRubricAutoAdvanceState(data.rubricAutoAdvance === true);
          setRubricOpenNextState(data.rubricOpenNext !== false);
          setSpartyEnabledState(
            typeof data.spartyEnabled === 'boolean' ? data.spartyEnabled : true
          );
          setAlignmentGuidesEnabledState(data.alignmentGuidesEnabled === true);
          setSpellCheckEnabledState(data.spellCheckEnabled !== false);
          setTimeToolStartSecondsState(
            normalizeTimerStartSeconds(data.timeToolStartSeconds)
          );

          if ('lastActiveCollectionId' in data) {
            const val = data.lastActiveCollectionId;
            setLastActiveCollectionIdState(
              typeof val === 'string' || val === null ? val : null
            );
          } else {
            setLastActiveCollectionIdState(null);
          }
          if (
            'lastBoardIdByCollection' in data &&
            typeof data.lastBoardIdByCollection === 'object' &&
            data.lastBoardIdByCollection !== null &&
            !Array.isArray(data.lastBoardIdByCollection)
          ) {
            setLastBoardIdByCollectionState(
              data.lastBoardIdByCollection as Record<string, string>
            );
          } else {
            setLastBoardIdByCollectionState({});
          }

          if (
            'favoriteBackgrounds' in data &&
            Array.isArray(data.favoriteBackgrounds) &&
            (data.favoriteBackgrounds as unknown[]).every(
              (x) => typeof x === 'string'
            )
          ) {
            setFavoriteBackgrounds(data.favoriteBackgrounds as string[]);
          } else {
            setFavoriteBackgrounds([]);
          }
          if (
            'recentBackgrounds' in data &&
            Array.isArray(data.recentBackgrounds) &&
            (data.recentBackgrounds as unknown[]).every(
              (x) => typeof x === 'string'
            )
          ) {
            setRecentBackgrounds(data.recentBackgrounds as string[]);
          } else {
            setRecentBackgrounds([]);
          }

          setProfileLoaded(true);
          return;
        }
        setSelectedBuildingsState([]);
        setSetupCompletedState(true);
        setProfileLoaded(true);
      } catch (error) {
        if (!isCancelled) {
          console.error('Error loading user profile:', error);
        }
        if (!isCancelled) setProfileLoaded(true);
      }
    };

    void loadProfile();
    return () => {
      isCancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (isAuthBypass) return;
    if (!user || !profileLoaded || setupCompleted) return;
    if (firestoreProbedForUidRef.current === user.uid) return;

    firestoreProbedForUidRef.current = user.uid;
    const probeUid = user.uid;

    void (async () => {
      try {
        const rootRef = doc(db, 'users', probeUid);
        const [rootSnap, dashboardsSnap] = await Promise.all([
          getDoc(rootRef),
          getDocs(
            query(collection(db, 'users', probeUid, 'dashboards'), limit(2))
          ),
        ]);
        if (firestoreProbedForUidRef.current !== probeUid) return;

        const rootData = rootSnap.exists()
          ? (rootSnap.data() as Record<string, unknown>)
          : null;
        const rootBuildingsRaw =
          rootData && Array.isArray(rootData.buildings)
            ? (rootData.buildings as unknown[]).filter(
                (b): b is string => typeof b === 'string'
              )
            : [];
        const hasRootBuildings = rootBuildingsRaw.length > 0;
        const hasDashboards = dashboardsSnap.docs.some(
          (board) => board.id !== firstBoardId(probeUid)
        );

        if (!hasRootBuildings && !hasDashboards) return;

        const canonical = hasRootBuildings
          ? canonicalizeBuildingIds(rootBuildingsRaw)
          : null;

        const profileUpdate: Record<string, unknown> = {
          setupCompleted: true,
        };
        if (canonical && canonical.length > 0) {
          profileUpdate.selectedBuildings = canonical;
        }

        setSetupCompletedState(true);
        if (canonical && canonical.length > 0) {
          setSelectedBuildingsState(canonical);
        }
        setReturningCheckedUid(probeUid);
        if (!viewAsSuppressesBackgroundWrites()) {
          await setDoc(
            doc(db, 'users', probeUid, 'userProfile', 'profile'),
            profileUpdate,
            { merge: true }
          );
        }
      } catch (e) {
        if (auth.currentUser) {
          logError('AuthContext.returningUserProbe', e, {
            uid: probeUid,
          });
        }
      } finally {
        if (firestoreProbedForUidRef.current === probeUid) {
          setReturningCheckedUid(probeUid);
        }
      }
    })();
  }, [user, profileLoaded, setupCompleted]);

  useEffect(() => {
    if (isAuthBypass) return;
    if (!user || !profileLoaded || setupCompleted) return;
    if (!googleAccessToken) return;
    if (driveProbedForUidRef.current === user.uid) return;

    driveProbedForUidRef.current = user.uid;
    let cancelled = false;

    void (async () => {
      try {
        const driveService = new GoogleDriveService(
          googleAccessToken,
          refreshGoogleToken
        );
        const isReturning = await driveService.hasExistingAppFolder();
        if (cancelled || !isReturning) return;

        if (!viewAsSuppressesBackgroundWrites()) {
          await setDoc(
            doc(db, 'users', user.uid, 'userProfile', 'profile'),
            { setupCompleted: true },
            { merge: true }
          );
        }
        if (cancelled) return;
        setSetupCompletedState(true);
      } catch (e) {
        console.warn('[AuthContext] Returning-user Drive probe failed:', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    user,
    googleAccessToken,
    profileLoaded,
    setupCompleted,
    refreshGoogleToken,
  ]);

  useEffect(() => {
    if (!user || isAuthBypass || !profileLoaded) return;
    if (viewAsSuppressesBackgroundWrites()) return;
    if (rootDocSyncedRef.current) return;
    rootDocSyncedRef.current = true;

    void setDoc(
      doc(db, 'users', user.uid),
      {
        email: user.email ?? '',
        lastLogin: Date.now(),
        buildings: selectedBuildings,
      },
      { merge: true }
    ).catch((err: unknown) => {
      console.error('Error syncing user root document:', err);
      rootDocSyncedRef.current = false;
    });
  }, [user, profileLoaded, selectedBuildings]);

  useEffect(() => {
    if (!user || isAuthBypass) return;
    if (!orgId || !user.email) return;
    if (viewAsSuppressesBackgroundWrites()) return;
    const syncKey = `${user.uid}:${orgId}`;
    if (memberLastActiveSyncedKeyRef.current === syncKey) return;
    if (!canWriteLastActive(user.uid, orgId)) {
      memberLastActiveSyncedKeyRef.current = syncKey;
      return;
    }
    memberLastActiveSyncedKeyRef.current = syncKey;

    const emailLower = user.email.toLowerCase();
    void setDoc(
      doc(db, 'organizations', orgId, 'members', emailLower),
      { lastActive: new Date().toISOString() },
      { merge: true }
    )
      .then(() => {
        stampLastActive(user.uid, orgId);
      })
      .catch((err: unknown) => {
        console.error('Error stamping member lastActive:', err);
        if (memberLastActiveSyncedKeyRef.current === syncKey) {
          memberLastActiveSyncedKeyRef.current = null;
        }
      });
  }, [user, orgId]);

  const setSelectedBuildings = useCallback(
    async (buildings: string[]) => {
      const canonical = canonicalizeBuildingIds(buildings);
      setSelectedBuildingsState(canonical);
      if (!user || isAuthBypass || viewAsBlocksWrite()) return;
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, ['selectedBuildings'], () =>
          setDoc(profileRef, { selectedBuildings: canonical }, { merge: true })
        );
        const rootRef = doc(db, 'users', user.uid);
        void viewAsDirectSave(rootRef, ['buildings'], () =>
          setDoc(rootRef, { buildings: canonical }, { merge: true })
        ).catch((err: unknown) =>
          console.error('Error updating root doc buildings:', err)
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving user profile:', error);
        }
      }
    },
    [user]
  );

  const setLanguage = useCallback(
    async (lang: string) => {
      void i18n.changeLanguage(lang);
      if (!user || isAuthBypass || viewAsBlocksWrite()) return;
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, ['language'], () =>
          setDoc(profileRef, { language: lang }, { merge: true })
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving language preference:', error);
        }
      }
    },
    [user]
  );

  const completeSetup = useCallback(async () => {
    setSetupCompletedState(true);
    if (!user || isAuthBypass || viewAsBlocksWrite()) return;
    try {
      const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
      await viewAsDirectSave(profileRef, ['setupCompleted'], () =>
        setDoc(profileRef, { setupCompleted: true }, { merge: true })
      );
    } catch (error) {
      console.error('Error saving setup completion:', error);
    }
  }, [user]);

  const updateUserPreference = useCallback(
    async (key: UserPreferenceKey, value: number) => {
      const persistedValue =
        key === 'settingsDrawerWidth'
          ? clampSettingsDrawerWidth(value)
          : normalizeTimerStartSeconds(value);
      if (key === 'settingsDrawerWidth') {
        setSettingsDrawerWidthState(persistedValue);
      } else {
        setTimeToolStartSecondsState(persistedValue);
      }
      if (!user || isAuthBypass || viewAsBlocksWrite()) return;
      if (key === 'settingsDrawerWidth' && viewAsSuppressesBackgroundWrites())
        return;
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, [key], () =>
          setDoc(profileRef, { [key]: persistedValue }, { merge: true })
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving user preference:', error);
        }
      }
    },
    [user]
  );

  const updateTeachingProfile = useCallback(
    async (updates: {
      gradesTaught?: string[] | null;
      subjectsTaught?: string[];
    }) => {
      const payload: Record<string, unknown> = {};
      if (updates.gradesTaught !== undefined) {
        const grades =
          updates.gradesTaught === null
            ? null
            : normalizeGrades(updates.gradesTaught);
        const next = grades && grades.length > 0 ? grades : null;
        setGradesTaughtState(next);
        payload.gradesTaught = next ?? [];
      }
      if (updates.subjectsTaught !== undefined) {
        const subjects = Array.from(
          new Set(updates.subjectsTaught.filter((s) => s.length > 0))
        );
        setSubjectsTaughtState(subjects);
        payload.subjectsTaught = subjects;
      }
      if (
        !user ||
        isAuthBypass ||
        Object.keys(payload).length === 0 ||
        viewAsBlocksWrite()
      )
        return;
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, Object.keys(payload), () =>
          setDoc(profileRef, payload, { merge: true })
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving teaching profile:', error);
        }
        throw error;
      }
    },
    [user]
  );

  const updateAccountPreferences = useCallback(
    async (updates: {
      disableCloseConfirmation?: boolean;
      remoteControlEnabled?: boolean;
      dockPosition?: DockPosition;
      quizMonitorColorsEnabled?: boolean;
      quizMonitorScoreDisplay?: 'percent' | 'count' | 'hidden';
      quizGraderMode?: 'question' | 'student';
      quizGraderAutoAdvance?: boolean;
      rubricLevelOrder?: RubricLevelOrder;
      rubricAutoAdvance?: boolean;
      rubricOpenNext?: boolean;
      spartyEnabled?: boolean;
      alignmentGuidesEnabled?: boolean;
      spellCheckEnabled?: boolean;
    }) => {
      if (updates.disableCloseConfirmation !== undefined) {
        setDisableCloseConfirmationState(updates.disableCloseConfirmation);
      }
      if (updates.remoteControlEnabled !== undefined) {
        setRemoteControlEnabledState(updates.remoteControlEnabled);
      }
      if (updates.dockPosition !== undefined) {
        setDockPositionState(updates.dockPosition);
      }
      if (updates.quizMonitorColorsEnabled !== undefined) {
        setQuizMonitorColorsEnabledState(updates.quizMonitorColorsEnabled);
      }
      if (updates.quizMonitorScoreDisplay !== undefined) {
        setQuizMonitorScoreDisplayState(updates.quizMonitorScoreDisplay);
      }
      if (updates.quizGraderMode !== undefined) {
        setQuizGraderModeState(updates.quizGraderMode);
      }
      if (updates.quizGraderAutoAdvance !== undefined) {
        setQuizGraderAutoAdvanceState(updates.quizGraderAutoAdvance);
      }
      if (updates.rubricLevelOrder !== undefined) {
        setRubricLevelOrderState(updates.rubricLevelOrder);
      }
      if (updates.rubricAutoAdvance !== undefined) {
        setRubricAutoAdvanceState(updates.rubricAutoAdvance);
      }
      if (updates.rubricOpenNext !== undefined) {
        setRubricOpenNextState(updates.rubricOpenNext);
      }
      if (updates.spartyEnabled !== undefined) {
        setSpartyEnabledState(updates.spartyEnabled);
      }
      if (updates.alignmentGuidesEnabled !== undefined) {
        setAlignmentGuidesEnabledState(updates.alignmentGuidesEnabled);
      }
      if (updates.spellCheckEnabled !== undefined) {
        setSpellCheckEnabledState(updates.spellCheckEnabled);
      }

      const sanitizedUpdates: {
        disableCloseConfirmation?: boolean;
        remoteControlEnabled?: boolean;
        dockPosition?: DockPosition;
        quizMonitorColorsEnabled?: boolean;
        quizMonitorScoreDisplay?: 'percent' | 'count' | 'hidden';
        quizGraderMode?: 'question' | 'student';
        quizGraderAutoAdvance?: boolean;
        rubricLevelOrder?: RubricLevelOrder;
        rubricAutoAdvance?: boolean;
        rubricOpenNext?: boolean;
        spartyEnabled?: boolean;
        alignmentGuidesEnabled?: boolean;
        spellCheckEnabled?: boolean;
      } = {};
      if (typeof updates.disableCloseConfirmation === 'boolean') {
        sanitizedUpdates.disableCloseConfirmation =
          updates.disableCloseConfirmation;
      }
      if (typeof updates.remoteControlEnabled === 'boolean') {
        sanitizedUpdates.remoteControlEnabled = updates.remoteControlEnabled;
      }
      if (
        updates.dockPosition === 'bottom' ||
        updates.dockPosition === 'left' ||
        updates.dockPosition === 'right'
      ) {
        sanitizedUpdates.dockPosition = updates.dockPosition;
      }
      if (typeof updates.quizMonitorColorsEnabled === 'boolean') {
        sanitizedUpdates.quizMonitorColorsEnabled =
          updates.quizMonitorColorsEnabled;
      }
      if (
        updates.quizMonitorScoreDisplay === 'percent' ||
        updates.quizMonitorScoreDisplay === 'count' ||
        updates.quizMonitorScoreDisplay === 'hidden'
      ) {
        sanitizedUpdates.quizMonitorScoreDisplay =
          updates.quizMonitorScoreDisplay;
      }
      if (
        updates.quizGraderMode === 'question' ||
        updates.quizGraderMode === 'student'
      ) {
        sanitizedUpdates.quizGraderMode = updates.quizGraderMode;
      }
      if (typeof updates.quizGraderAutoAdvance === 'boolean') {
        sanitizedUpdates.quizGraderAutoAdvance = updates.quizGraderAutoAdvance;
      }
      if (
        updates.rubricLevelOrder === 'high-first' ||
        updates.rubricLevelOrder === 'low-first'
      ) {
        sanitizedUpdates.rubricLevelOrder = updates.rubricLevelOrder;
      }
      if (typeof updates.rubricAutoAdvance === 'boolean') {
        sanitizedUpdates.rubricAutoAdvance = updates.rubricAutoAdvance;
      }
      if (typeof updates.rubricOpenNext === 'boolean') {
        sanitizedUpdates.rubricOpenNext = updates.rubricOpenNext;
      }
      if (typeof updates.spartyEnabled === 'boolean') {
        sanitizedUpdates.spartyEnabled = updates.spartyEnabled;
      }
      if (typeof updates.alignmentGuidesEnabled === 'boolean') {
        sanitizedUpdates.alignmentGuidesEnabled =
          updates.alignmentGuidesEnabled;
      }
      if (typeof updates.spellCheckEnabled === 'boolean') {
        sanitizedUpdates.spellCheckEnabled = updates.spellCheckEnabled;
      }

      if (
        !user ||
        isAuthBypass ||
        Object.keys(sanitizedUpdates).length === 0 ||
        viewAsBlocksWrite()
      ) {
        return;
      }
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, Object.keys(sanitizedUpdates), () =>
          setDoc(profileRef, sanitizedUpdates, { merge: true })
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving account preferences:', error);
        }
        throw error;
      }
    },
    [user]
  );

  const scheduleDebouncedWrite = useCallback(
    (key: string, run: () => Promise<void> | void) => {
      const pending = debouncedWritesRef.current;
      const prev = pending.get(key);
      if (prev) clearTimeout(prev.timer);
      const timer = setTimeout(() => {
        pending.delete(key);
        void run();
      }, 1000);
      pending.set(key, { timer, run });
    },
    []
  );

  const flushDebouncedWrites = useCallback(async () => {
    const pending = [...debouncedWritesRef.current.values()];
    debouncedWritesRef.current.clear();
    for (const p of pending) clearTimeout(p.timer);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled(pending.map(async (p) => p.run())),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 3000);
      }),
    ]);
    clearTimeout(timer);
  }, []);

  useEffect(() => {
    const flush = () => {
      if (debouncedWritesRef.current.size === 0) return;
      void flushDebouncedWrites();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushDebouncedWrites]);

  const saveWidgetConfig = useCallback(
    (type: WidgetType, config: Partial<WidgetConfig>) => {
      const filtered = pickAppearanceKeys(config);
      if (Object.keys(filtered).length === 0) return;

      const newConfigs = {
        ...savedWidgetConfigsRef.current,
        [type]: {
          ...(savedWidgetConfigsRef.current[type] ?? {}),
          ...filtered,
        },
      };
      savedWidgetConfigsRef.current = newConfigs;
      setSavedWidgetConfigs(newConfigs);
      pendingConfigTypesRef.current.add(type);

      scheduleDebouncedWrite('widgetConfigs', () => {
        const pending = [...pendingConfigTypesRef.current];
        pendingConfigTypesRef.current.clear();
        if (pending.length === 0) return;
        if (!user || isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
        const payload = Object.fromEntries(
          pending.map((t) => [t, savedWidgetConfigsRef.current[t]])
        );
        const myToken = ++writeTokenRef.current;
        return setDoc(
          doc(db, 'users', user.uid, 'userProfile', 'profile'),
          { savedWidgetConfigs: payload },
          { merge: true }
        ).catch((error) => {
          if (myToken === writeTokenRef.current) {
            console.error('Error saving widget configs:', error);
          }
        });
      });
    },
    [user, scheduleDebouncedWrite]
  );

  const saveWidgetDefault = useCallback(
    (type: WidgetType, config: Partial<WidgetConfig>) => {
      const filtered = pickAppearanceKeys(config);
      pendingConfigTypesRef.current.delete(type);
      const next = { ...savedWidgetConfigsRef.current };
      if (Object.keys(filtered).length > 0) next[type] = filtered;
      else delete next[type];
      savedWidgetConfigsRef.current = next;
      setSavedWidgetConfigs(next);
      if (!user || isAuthBypass || viewAsBlocksWrite()) return;
      const myToken = ++writeTokenRef.current;
      const path = new FieldPath('savedWidgetConfigs', type);
      const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
      viewAsDirectSave(profileRef, [`savedWidgetConfigs.${type}`], () =>
        setDoc(
          profileRef,
          { savedWidgetConfigs: { [type]: filtered } },
          { mergeFields: [path] }
        )
      ).catch((error) => {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving widget default:', error);
        }
      });
    },
    [user]
  );

  const saveWidgetPreset = useCallback(
    (type: WidgetType, preset: Partial<WidgetConfig>) => {
      setSavedWidgetPresets((prev) => {
        const newPresets = {
          ...prev,
          [type]: {
            ...(prev[type] ?? {}),
            ...preset,
          },
        };

        scheduleDebouncedWrite('widgetPresets', () => {
          if (!user || isAuthBypass || viewAsBlocksWrite()) return;
          const myToken = ++writeTokenRef.current;
          const profileRef = doc(
            db,
            'users',
            user.uid,
            'userProfile',
            'profile'
          );
          return viewAsDirectSave(profileRef, ['savedWidgetPresets'], () =>
            setDoc(
              profileRef,
              { savedWidgetPresets: newPresets },
              { merge: true }
            )
          ).catch((error) => {
            if (myToken === writeTokenRef.current) {
              console.error('Error saving widget presets:', error);
            }
          });
        });

        return newPresets;
      });
    },
    [user, scheduleDebouncedWrite]
  );

  const saveCustomMaterials = useCallback(
    async (materials: MaterialDefinition[]) => {
      setCustomMaterials(materials);
      if (!user || isAuthBypass || viewAsBlocksWrite()) return;
      const myToken = ++writeTokenRef.current;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, ['customMaterials'], () =>
          setDoc(profileRef, { customMaterials: materials }, { merge: true })
        );
      } catch (error) {
        if (myToken === writeTokenRef.current) {
          console.error('Error saving custom materials:', error);
        }
        throw error;
      }
    },
    [user]
  );

  const saveMaterialsPreferences = useCallback(
    (preferences: MaterialsPreferences) => {
      setMaterialsPreferences(preferences);
      scheduleDebouncedWrite('materialsPrefs', () => {
        if (!user || isAuthBypass || viewAsBlocksWrite()) return;
        const myToken = ++writeTokenRef.current;
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        return viewAsDirectSave(profileRef, ['materialsPreferences'], () =>
          setDoc(
            profileRef,
            { materialsPreferences: preferences },
            { merge: true }
          )
        ).catch((error) => {
          if (myToken === writeTokenRef.current) {
            console.error('Error saving materials preferences:', error);
          }
        });
      });
    },
    [user, scheduleDebouncedWrite]
  );

  const savePenColors = useCallback(
    (colors: string[] | null) => {
      const next = colors === null ? null : normalizePenColors(colors);
      if (colors !== null && next === null) return;
      setPenColors(next);
      scheduleDebouncedWrite('penColors', () => {
        if (!user || isAuthBypass || viewAsBlocksWrite()) return;
        const myToken = ++writeTokenRef.current;
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        return viewAsDirectSave(profileRef, ['penColors'], () =>
          setDoc(
            profileRef,
            { penColors: next ?? deleteField() },
            { merge: true }
          )
        ).catch((error) => {
          if (myToken === writeTokenRef.current) {
            console.error('Error saving pen colors:', error);
          }
        });
      });
    },
    [user, scheduleDebouncedWrite]
  );

  const RECENT_CAP = 12;

  const toggleFavoriteBackground = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps narrowed to user?.uid on purpose
    async (backgroundId: string) => {
      if (!user?.uid) return;
      const current = favoritesRef.current;
      const next = current.includes(backgroundId)
        ? current.filter((id) => id !== backgroundId)
        : [...current, backgroundId];
      favoritesRef.current = next;
      setFavoriteBackgrounds(next);
      if (viewAsBlocksWrite()) return;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        await viewAsDirectSave(profileRef, ['favoriteBackgrounds'], () =>
          setDoc(profileRef, { favoriteBackgrounds: next }, { merge: true })
        );
      } catch (err) {
        favoritesRef.current = current;
        setFavoriteBackgrounds(current);
        logError('AuthContext.toggleFavoriteBackground', err);
        throw err;
      }
    },
    [user?.uid]
  );

  const recordRecentBackground = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps narrowed to user?.uid on purpose
    async (backgroundId: string) => {
      if (!user?.uid) return;
      const current = recentsRef.current;
      const filtered = current.filter((id) => id !== backgroundId);
      const next = [backgroundId, ...filtered].slice(0, RECENT_CAP);
      if (
        next.length === current.length &&
        next.every((v, i) => v === current[i])
      )
        return;
      recentsRef.current = next;
      setRecentBackgrounds(next);
      if (viewAsSuppressesBackgroundWrites()) return;
      try {
        await setDoc(
          doc(db, 'users', user.uid, 'userProfile', 'profile'),
          { recentBackgrounds: next },
          { merge: true }
        );
      } catch (err) {
        logError('AuthContext.recordRecentBackground', err);
        // Non-fatal: recents will repopulate from Firestore listener on next change
      }
    },
    [user?.uid]
  );

  const buildingGrades = useMemo<string[]>(() => {
    const source =
      orgBuildings.length > 0
        ? orgBuildings.map(buildingRecordToBuilding)
        : undefined;
    return gradesFromBands(getBuildingGradeLevels(selectedBuildings, source));
  }, [selectedBuildings, orgBuildings]);

  const effectiveGrades = gradesTaught ?? buildingGrades;

  const userGradeLevels = useMemo<GradeLevel[]>(
    () => bandsFromGrades(effectiveGrades),
    [effectiveGrades]
  );

  useEffect(() => {
    if (isAuthBypass) return;

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setKeptListenersOwner(firebaseUser?.uid ?? null);
      if (firebaseUser) {
        const lastActivity = localStorage.getItem(LAST_ACTIVITY_KEY);
        const idleLimitMs = INACTIVITY_TIMEOUT_MS;
        if (lastActivity) {
          const lastActivityTime = parseInt(lastActivity, 10);
          const elapsed = Number.isFinite(lastActivityTime)
            ? Date.now() - lastActivityTime
            : idleLimitMs + 1;
          if (elapsed > idleLimitMs) {
            localStorage.removeItem(LAST_ACTIVITY_KEY);
            localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
            localStorage.removeItem(GOOGLE_TOKEN_EXPIRY_KEY);
            setUser(null);
            setGoogleAccessToken(null);
            rootDocSyncedRef.current = false;
            memberLastActiveSyncedKeyRef.current = null;
            setLoading(false);
            void firebaseSignOut(auth).catch((err: unknown) => {
              console.error(
                '[AuthContext] Error signing out stale session:',
                err
              );
            });
            return;
          }
        }
        localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());
      }

      setUser(firebaseUser);
      if (!firebaseUser) {
        setGoogleAccessToken(null);
        rootDocSyncedRef.current = false;
        memberLastActiveSyncedKeyRef.current = null;
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!hasLiveUser) return;

    const updateActivity = () => {
      localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());
    };

    updateActivity();

    const interval = setInterval(() => {
      if (!document.hidden) {
        updateActivity();
      }
    }, ACTIVITY_UPDATE_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        updateActivity();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
    // `user` re-arms the activity stamp on a user-identity change; `hasLiveUser`
    // is the guard and only flips with `user`'s truthiness, so no extra re-runs.
  }, [user, hasLiveUser]);

  useEffect(() => {
    if (!isAuthBypass) return;
    let cancelled = false;
    void (async () => {
      try {
        const existing = auth.currentUser;
        const anonUser = existing?.isAnonymous
          ? existing
          : (await signInAnonymously(auth)).user;
        if (cancelled) return;
        setUser(makeHybridBypassUser(anonUser));
      } catch (err) {
        console.error(
          '[AuthContext] Anonymous sign-in failed in bypass mode. ' +
            'Enable Anonymous provider in Firebase Console > Authentication.',
          err
        );
        if (!cancelled) setUser(MOCK_USER);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const isBetaUser = useCallback(
    (betaUsers: string[], email: string | null | undefined) =>
      isBetaUserShared(betaUsers, email, userRoles, roleId),
    [userRoles, roleId]
  );

  const userTier = useMemo<UserTier>(
    () => deriveUserTier(user?.email, orgId !== null),
    [user, orgId]
  );

  const hasOrg = orgId !== null;

  const isExternalUser =
    membershipResolved &&
    orgId === null &&
    userTier === 'free' &&
    !isStudentRole;

  const districtInput = {
    bypass: isAuthBypass,
    signedIn: !!user,
    isStudentRole,
    userTier,
    orgId,
    membershipResolved,
  };
  const districtPackage = useDistrictPackage(districtInput);
  const districtOffLists = useDistrictSettings(
    districtPackageOrg(districtInput)
  );

  const canAccessWidgetPermission = useCallback(
    (widgetType: WidgetType): boolean => {
      if (isAuthBypass) return true;

      if (!user) return false;
      if (!packageAllowsWidget(districtPackage, widgetType)) return false;

      return resolveWidgetAccess(
        widgetType,
        featurePermissions.find(
          (p: FeaturePermission) => p.widgetType === widgetType
        ),
        {
          isAdmin,
          email: user.email,
          isBetaUser,
          userTier,
          selectedBuildings,
        }
      );
    },
    [
      user,
      featurePermissions,
      isAdmin,
      isBetaUser,
      selectedBuildings,
      userTier,
      districtPackage,
    ]
  );

  const resolvePermissionAccess = useCallback(
    (
      permission: GlobalFeaturePermission,
      userEmail: string | null
    ): boolean => {
      if (!permission.enabled) return false;
      if (isExcludedUser(permission.excludedUsers, userEmail)) return false;
      if (
        isOpenToOptIn(permission, userEmail, selectedBuildings, (t) =>
          meetsMinTier(userTier, t)
        )
      )
        return isOnOwnSwitch(permission.betaUsers, userEmail);
      if (isAdmin) return true;
      switch (permission.accessLevel) {
        case 'admin':
          return false;
        case 'beta':
          if (!isBetaUser(permission.betaUsers, userEmail)) return false;
          break;
        case 'public':
          if (
            !isStudentRole &&
            !inRollout(
              permission.featureId,
              userEmail,
              permission.rolloutPercent
            ) &&
            !isBetaUser(permission.betaUsers, userEmail)
          )
            return false;
          break;
        default:
          return false;
      }
      if (!meetsMinTier(userTier, permission.minTier)) return false;
      if (permission.buildings && permission.buildings.length > 0) {
        const allowed = new Set(canonicalizeBuildingIds(permission.buildings));
        const hasMatch = selectedBuildings.some((b) => allowed.has(b));
        if (!hasMatch) return false;
      }
      return true;
    },
    [isAdmin, isBetaUser, isStudentRole, selectedBuildings, userTier]
  );

  const canAccessFeatureBase = useCallback(
    (featureId: GlobalFeature): boolean => {
      if (isAuthBypass) {
        const envOverrides = import.meta.env
          .VITE_AUTH_BYPASS_FEATURE_OVERRIDES as string | undefined;
        const override = resolveAuthBypassFeatureOverride(
          featureId,
          envOverrides,
          typeof window !== 'undefined' ? window.localStorage : undefined
        );
        return override ?? true;
      }
      if (!user) return false;
      if (!packageAllowsFeature(districtPackage, featureId)) return false;

      const permission = globalPermissions.find(
        (p) => p.featureId === featureId
      );

      if (!permission) {
        const def = FEATURE_DEFAULTS[featureId];
        if (!def.missingDocPublic)
          return isAdmin === true && isAdminPreviewFeature(featureId);
        if (isAdmin) return true;
        return meetsMinTier(userTier, def.defaultMinTier);
      }
      return resolvePermissionAccess(permission, user.email);
    },
    [
      user,
      globalPermissions,
      resolvePermissionAccess,
      isAdmin,
      userTier,
      districtPackage,
    ]
  );

  usePageSpellCheck(!spellCheckEnabled);

  const canAccessFeature = useCallback(
    (featureId: GlobalFeature): boolean =>
      districtAllowsFeature(districtOffLists, featureId) &&
      canAccessFeatureBase(featureId),
    [districtOffLists, canAccessFeatureBase]
  );

  const canAccessWidgetBase = useCallback(
    (widgetType: WidgetType): boolean =>
      (widgetType !== 'routineGuide' ||
        canAccessFeatureBase('routine-guide')) &&
      canAccessWidgetPermission(widgetType),
    [canAccessFeatureBase, canAccessWidgetPermission]
  );

  const canAccessWidget = useCallback(
    (widgetType: WidgetType): boolean =>
      districtAllowsWidget(districtOffLists, widgetType) &&
      (widgetType !== 'routineGuide' || canAccessFeature('routine-guide')) &&
      canAccessWidgetPermission(widgetType),
    [districtOffLists, canAccessFeature, canAccessWidgetPermission]
  );

  const districtOffers = useMemo(
    () => ({ widget: canAccessWidgetBase, feature: canAccessFeatureBase }),
    [canAccessWidgetBase, canAccessFeatureBase]
  );

  const getAssignmentMode = useCallback(
    (widget: AssignmentWidgetKey): AssignmentMode => {
      const permission = globalPermissions.find(
        (p) => p.featureId === 'assignment-modes'
      );
      return resolveAssignmentMode(permission?.config, widget);
    },
    [globalPermissions]
  );

  const canAccessQuizMediaResponseBound = useCallback((): boolean => {
    if (!packageAllowsFeature(districtPackage, QUIZ_MEDIA_FEATURE_ID))
      return false;
    return canAccessQuizMediaResponse({
      permission: globalPermissions.find(
        (p) => p.featureId === QUIZ_MEDIA_FEATURE_ID
      ),
      email: user?.email ?? null,
      resolveAccess: resolvePermissionAccess,
    });
  }, [globalPermissions, resolvePermissionAccess, user, districtPackage]);

  const signInWithGoogle = useCallback(async () => {
    if (isAuthBypass) {
      console.warn('Bypassing Google Sign In');
      try {
        const { user: anonUser } = await signInAnonymously(auth);
        setUser(makeHybridBypassUser(anonUser));
      } catch (err) {
        console.error('[AuthContext] Anonymous sign-in failed:', err);
        setUser(MOCK_USER);
      }
      setGoogleAccessToken(MOCK_ACCESS_TOKEN);
      localStorage.setItem(
        GOOGLE_TOKEN_EXPIRY_KEY,
        (Date.now() + GOOGLE_TOKEN_TTL_MS).toString()
      );
      setIsAdmin(true);
      setAccessDeactivated(false);
      return;
    }
    try {
      const result = await signInWithPopup(auth, googleProvider);
      setAccessDeactivated(false);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential) {
        const token = credential.accessToken ?? null;
        setGoogleAccessToken(token);
        if (token) {
          localStorage.setItem(
            GOOGLE_TOKEN_EXPIRY_KEY,
            (Date.now() + GOOGLE_TOKEN_TTL_MS).toString()
          );
        }
      }
    } catch (error) {
      console.error('Sign in error:', error);
      throw error;
    }
  }, []);

  const updateAppSettings = useCallback(
    async (updates: Partial<AppSettings>) => {
      if (!isAdmin || isAuthBypass || isViewAsTab) return;
      try {
        await setDoc(doc(db, 'admin_settings', 'app_settings'), updates, {
          merge: true,
        });
      } catch (error) {
        console.error('Error updating app settings:', error);
        throw error;
      }
    },
    [isAdmin]
  );

  const signOut = useCallback(async () => {
    if (isViewAsTab) {
      await endViewAsSession();
      return;
    }
    if (isAuthBypass) {
      console.warn('Bypassing Sign Out');
      setUser(null);
      setGoogleAccessToken(null);
      setIsAdmin(null);
      setFeaturePermissions([]);
      return;
    }
    try {
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      localStorage.removeItem(GOOGLE_ACCESS_TOKEN_KEY);
      localStorage.removeItem(GOOGLE_TOKEN_EXPIRY_KEY);
      backendConsentLatchRef.current = newBackendConsentLatch(null);
      await flushDebouncedWrites();
      endKeptListeners();
      await firebaseSignOut(auth);
      setGoogleAccessToken(null);
      onDemandScopesRef.current.clear();
    } catch (error) {
      console.error('Sign out error:', error);
      throw error;
    }
  }, [flushDebouncedWrites]);

  const offlineGrantFact = offlineGrantPresent
    ? true
    : offlineGrantAbsent || !probeCanRun
      ? false
      : undefined;
  const value = useMemo<AuthContextType>(
    () => ({
      user,
      googleAccessToken,
      loading,
      isAdmin,
      adminDoc,
      userRoles,
      appSettings,
      featurePermissions,
      featurePermissionsLoaded,
      globalPermissions,
      globalPermissionsLoaded,
      updateAppSettings,
      canAccessWidget,
      canAccessFeature,
      userTier,
      districtPackage,
      districtOffLists,
      districtOffers,
      hasOrg,
      isExternalUser,
      getAssignmentMode,
      canAccessQuizMediaResponse: canAccessQuizMediaResponseBound,
      signInWithGoogle,
      signOut,
      offlineGrantMissing,
      offlineGrantPresent: offlineGrantFact,
      captureOfflineGrant,
      selectedBuildings,
      userGradeLevels,
      setSelectedBuildings,
      gradesTaught,
      subjectsTaught,
      effectiveGrades,
      buildingGrades,
      updateTeachingProfile,
      language,
      setLanguage,
      refreshGoogleToken,
      connectGoogleDrive,
      ensureGoogleScope,
      disconnectGoogleDrive,
      savedWidgetConfigs,
      saveWidgetConfig,
      saveWidgetDefault,
      savedWidgetPresets,
      saveWidgetPreset,
      customMaterials,
      saveCustomMaterials,
      materialsPreferences,
      saveMaterialsPreferences,
      penColors,
      savePenColors,
      profileLoaded,
      setupCompleted,
      returningTeacherChecked,
      completeSetup,
      disableCloseConfirmation,
      remoteControlEnabled,
      dockPosition,
      settingsDrawerWidth,
      updateUserPreference,
      quizMonitorColorsEnabled,
      quizMonitorScoreDisplay,
      quizGraderMode,
      quizGraderAutoAdvance,
      rubricLevelOrder,
      rubricAutoAdvance,
      rubricOpenNext,
      spartyEnabled,
      alignmentGuidesEnabled,
      spellCheckEnabled,
      timeToolStartSeconds,
      updateAccountPreferences,
      lastActiveCollectionId,
      lastBoardIdByCollection,
      orgId,
      roleId,
      isStudentRole,
      accessDeactivated,
      roleUnconfirmed,
      signInUnlicensed,
      roleResolved,
      buildingIds,
      orgBuildings,
      orgBuildingsLoaded,
      favoriteBackgrounds,
      recentBackgrounds,
      toggleFavoriteBackground,
      recordRecentBackground,
    }),
    [
      user,
      googleAccessToken,
      loading,
      isAdmin,
      adminDoc,
      userRoles,
      appSettings,
      featurePermissions,
      featurePermissionsLoaded,
      globalPermissions,
      globalPermissionsLoaded,
      updateAppSettings,
      canAccessWidget,
      canAccessFeature,
      userTier,
      districtPackage,
      districtOffLists,
      districtOffers,
      hasOrg,
      isExternalUser,
      getAssignmentMode,
      canAccessQuizMediaResponseBound,
      signInWithGoogle,
      signOut,
      offlineGrantMissing,
      offlineGrantFact,
      captureOfflineGrant,
      selectedBuildings,
      userGradeLevels,
      setSelectedBuildings,
      gradesTaught,
      subjectsTaught,
      effectiveGrades,
      buildingGrades,
      updateTeachingProfile,
      language,
      setLanguage,
      refreshGoogleToken,
      connectGoogleDrive,
      ensureGoogleScope,
      disconnectGoogleDrive,
      savedWidgetConfigs,
      saveWidgetConfig,
      saveWidgetDefault,
      savedWidgetPresets,
      saveWidgetPreset,
      customMaterials,
      saveCustomMaterials,
      materialsPreferences,
      saveMaterialsPreferences,
      penColors,
      savePenColors,
      profileLoaded,
      setupCompleted,
      returningTeacherChecked,
      completeSetup,
      disableCloseConfirmation,
      remoteControlEnabled,
      dockPosition,
      settingsDrawerWidth,
      updateUserPreference,
      quizMonitorColorsEnabled,
      quizMonitorScoreDisplay,
      quizGraderMode,
      quizGraderAutoAdvance,
      rubricLevelOrder,
      rubricAutoAdvance,
      rubricOpenNext,
      spartyEnabled,
      alignmentGuidesEnabled,
      spellCheckEnabled,
      timeToolStartSeconds,
      updateAccountPreferences,
      lastActiveCollectionId,
      lastBoardIdByCollection,
      orgId,
      roleId,
      isStudentRole,
      accessDeactivated,
      roleUnconfirmed,
      signInUnlicensed,
      roleResolved,
      buildingIds,
      orgBuildings,
      orgBuildingsLoaded,
      favoriteBackgrounds,
      recentBackgrounds,
      toggleFavoriteBackground,
      recordRecentBackground,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      <AppPickersSwitch isStudentRole={isStudentRole} />
      {children}
    </AuthContext.Provider>
  );
};
