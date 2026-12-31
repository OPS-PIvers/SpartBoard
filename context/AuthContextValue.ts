import { createContext } from 'react';
import { User } from 'firebase/auth';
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
import type { BuildingRecord } from '@/types/organization';
import type { AdminDocProvenance } from '@/utils/superAdmin';
import type { DistrictPackage } from '@/functions/src/shared/districtPackages';
import type { DistrictOffLists } from '@/config/districtSettings';
import type { GraderMode } from '@/utils/gradeTraversal';

export type UserPreferenceKey = 'settingsDrawerWidth' | 'timeToolStartSeconds';

export interface AccountPreferenceUpdates {
  disableCloseConfirmation?: boolean;
  remoteControlEnabled?: boolean;
  dockPosition?: DockPosition;
  quizMonitorColorsEnabled?: boolean;
  quizMonitorScoreDisplay?: 'percent' | 'count' | 'hidden';
  quizGraderMode?: GraderMode;
  quizGraderAutoAdvance?: boolean;
  rubricLevelOrder?: RubricLevelOrder;
  rubricAutoAdvance?: boolean;
  rubricOpenNext?: boolean;
  spartyEnabled?: boolean;
  alignmentGuidesEnabled?: boolean;
  spellCheckEnabled?: boolean;
}

export interface AuthContextType {
  user: User | null;
  googleAccessToken: string | null;
  loading: boolean;
  isAdmin: boolean | null;
  adminDoc?: AdminDocProvenance | null;
  userRoles: UserRolesConfig | null;
  appSettings: AppSettings | null;
  featurePermissions: FeaturePermission[];
  featurePermissionsLoaded: boolean;
  globalPermissions: GlobalFeaturePermission[];
  globalPermissionsLoaded: boolean;
  updateAppSettings: (updates: Partial<AppSettings>) => Promise<void>;
  canAccessWidget: (widgetType: WidgetType) => boolean;
  canAccessFeature: (featureId: GlobalFeature) => boolean;
  userTier: UserTier;
  districtPackage?: DistrictPackage | null;
  districtOffLists?: DistrictOffLists | null;
  districtOffers?: {
    widget: (widgetType: WidgetType) => boolean;
    feature: (featureId: GlobalFeature) => boolean;
  };
  hasOrg: boolean;
  isExternalUser: boolean;
  getAssignmentMode: (widget: AssignmentWidgetKey) => AssignmentMode;
  canAccessQuizMediaResponse: () => boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  selectedBuildings: string[];
  userGradeLevels: GradeLevel[];
  setSelectedBuildings: (buildings: string[]) => Promise<void>;
  gradesTaught: string[] | null;
  subjectsTaught: string[];
  effectiveGrades: string[];
  buildingGrades: string[];
  updateTeachingProfile: (updates: {
    gradesTaught?: string[] | null;
    subjectsTaught?: string[];
  }) => Promise<void>;
  language: string;
  setLanguage: (lang: string) => Promise<void>;
  refreshGoogleToken: (silent?: boolean) => Promise<string | null>;
  connectGoogleDrive: () => Promise<void>;
  offlineGrantMissing: boolean;
  offlineGrantPresent: boolean | undefined;
  captureOfflineGrant: () => Promise<boolean>;
  ensureGoogleScope: (
    scope: string,
    opts?: { interactive?: boolean }
  ) => Promise<string | null>;
  disconnectGoogleDrive: () => Promise<void>;
  savedWidgetConfigs: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  saveWidgetConfig: (type: WidgetType, config: Partial<WidgetConfig>) => void;
  saveWidgetDefault: (type: WidgetType, config: Partial<WidgetConfig>) => void;
  savedWidgetPresets: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  saveWidgetPreset: (type: WidgetType, preset: Partial<WidgetConfig>) => void;
  customMaterials: MaterialDefinition[];
  saveCustomMaterials: (materials: MaterialDefinition[]) => Promise<void>;
  materialsPreferences: MaterialsPreferences;
  saveMaterialsPreferences: (preferences: MaterialsPreferences) => void;
  penColors: string[] | null;
  savePenColors: (colors: string[] | null) => void;
  profileLoaded: boolean;
  setupCompleted: boolean;
  returningTeacherChecked: boolean;
  completeSetup: () => Promise<void>;
  disableCloseConfirmation: boolean;
  remoteControlEnabled: boolean;
  dockPosition: DockPosition;
  settingsDrawerWidth: number;
  updateUserPreference: (
    key: UserPreferenceKey,
    value: number
  ) => Promise<void>;
  quizMonitorColorsEnabled: boolean;
  quizMonitorScoreDisplay: 'percent' | 'count' | 'hidden';
  quizGraderMode: GraderMode;
  quizGraderAutoAdvance: boolean;
  rubricLevelOrder: RubricLevelOrder;
  rubricAutoAdvance: boolean;
  rubricOpenNext: boolean;
  spartyEnabled: boolean;
  alignmentGuidesEnabled: boolean;
  spellCheckEnabled: boolean;
  timeToolStartSeconds?: number;
  lastActiveCollectionId: string | null | undefined;
  lastBoardIdByCollection: Record<string, string> | undefined;
  updateAccountPreferences: (
    updates: AccountPreferenceUpdates
  ) => Promise<void>;
  orgId: string | null;
  roleId: string | null;
  isStudentRole: boolean;
  accessDeactivated: boolean;
  roleUnconfirmed: boolean;
  signInUnlicensed?: boolean;
  roleResolved: boolean;
  buildingIds: string[];
  orgBuildings: BuildingRecord[];
  orgBuildingsLoaded: boolean;
  favoriteBackgrounds: string[];
  recentBackgrounds: string[];
  toggleFavoriteBackground: (backgroundId: string) => Promise<void>;
  recordRecentBackground: (backgroundId: string) => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(
  undefined
);
