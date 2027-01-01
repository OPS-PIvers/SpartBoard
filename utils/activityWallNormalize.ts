import type {
  ActivityWallAppearance,
  ActivityWallIdentificationMode,
  ActivityWallLayout,
  ActivityWallLibraryEntry,
  ActivityWallMode,
  ActivityWallSession,
  ActivityWallSettings,
  ActivityWallSubmission,
} from '@/types';
import { ACTIVITY_WALL_DEFAULT_APPEARANCE } from '@/types';
import type { ActivityWallActivityDefaults } from '@/components/widgets/ActivityWall/buildingDefaults';

type ActivityWallAllowedTypes = {
  photo: boolean;
  link: boolean;
  file: boolean;
  video: boolean;
};

export type NormalizedActivityWallSession = ActivityWallSession &
  Required<Pick<ActivityWallSession, 'mode' | 'identificationMode'>>;

const DEFAULT_ALLOWED_TYPES: ActivityWallAllowedTypes = {
  photo: false,
  link: false,
  file: false,
  video: false,
};

const layoutFromLegacyMode = (mode: ActivityWallMode): ActivityWallLayout =>
  mode === 'photo' ? 'wall' : 'wordcloud';

const allowGuestsFromLegacyIdentificationMode = (
  _mode: ActivityWallIdentificationMode
): boolean => true;

const showNamesFromLegacyIdentificationMode = (
  mode: ActivityWallIdentificationMode
): boolean => mode === 'name' || mode === 'name-pin';

const modeFromLayout = (
  layout: ActivityWallLayout | undefined
): ActivityWallMode => (layout && layout !== 'wordcloud' ? 'photo' : 'text');

const identificationModeFromShowNames = (
  showNames: boolean | undefined
): ActivityWallIdentificationMode => (showNames ? 'name' : 'anonymous');

export const overridingWallModes = (
  wall: Pick<
    ActivityWallSettings,
    'mode' | 'identificationMode' | 'layout' | 'showNames'
  >
): Pick<ActivityWallSettings, 'mode' | 'identificationMode'> => ({
  ...(wall.mode && wall.mode !== modeFromLayout(wall.layout)
    ? { mode: wall.mode }
    : {}),
  ...(wall.identificationMode &&
  wall.identificationMode !== identificationModeFromShowNames(wall.showNames)
    ? { identificationMode: wall.identificationMode }
    : {}),
});

export const withoutWallModes = <T extends ActivityWallSettings>(
  wall: T
): Omit<T, 'mode' | 'identificationMode'> => {
  const {
    mode: _mode,
    identificationMode: _identificationMode,
    ...rest
  } = wall;
  return rest;
};

const allowedTypesFromLegacyMode = (
  mode: ActivityWallMode
): ActivityWallAllowedTypes => ({
  ...DEFAULT_ALLOWED_TYPES,
  photo: mode === 'photo',
});

export function normalizeActivityWallLibraryEntry(
  docId: string,
  data: Partial<ActivityWallLibraryEntry>
): ActivityWallLibraryEntry {
  const {
    id: storedId,
    title,
    prompt,
    mode,
    moderationEnabled,
    identificationMode,
    classId,
    createdAt,
    updatedAt,
    layout,
    allowedTypes,
    appearance,
    allowGuests,
    showNames,
    maxPostsPerStudent,
    allowStudentEdit,
    allowStudentDelete,
    acceptingResponses,
    ...restData
  } = data;

  const resolvedMode: ActivityWallMode = mode ?? modeFromLayout(layout);
  const resolvedIdentificationMode: ActivityWallIdentificationMode =
    identificationMode ?? identificationModeFromShowNames(showNames);

  const entry: ActivityWallLibraryEntry = {
    ...restData,
    id: storedId ?? docId,
    title: typeof title === 'string' ? title : '',
    prompt: typeof prompt === 'string' ? prompt : '',
    mode: resolvedMode,
    moderationEnabled: !!moderationEnabled,
    identificationMode: resolvedIdentificationMode,
    createdAt: typeof createdAt === 'number' ? createdAt : 0,
    updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
    layout: layout ?? layoutFromLegacyMode(resolvedMode),
    allowedTypes: allowedTypes ?? allowedTypesFromLegacyMode(mode ?? 'text'),
    appearance: appearance ?? ACTIVITY_WALL_DEFAULT_APPEARANCE,
    allowGuests:
      allowGuests ??
      allowGuestsFromLegacyIdentificationMode(resolvedIdentificationMode),
    showNames:
      showNames ??
      showNamesFromLegacyIdentificationMode(resolvedIdentificationMode),
    maxPostsPerStudent:
      typeof maxPostsPerStudent === 'number' ? maxPostsPerStudent : 0,
    allowStudentEdit: !!allowStudentEdit,
    allowStudentDelete: !!allowStudentDelete,
    acceptingResponses:
      typeof acceptingResponses === 'boolean' ? acceptingResponses : true,
  };

  if (typeof classId === 'string' && classId.length > 0) {
    entry.classId = classId;
  }

  return entry;
}

export function normalizeActivityWallSubmission(
  docId: string,
  data: Partial<ActivityWallSubmission>,
  isModePhoto = false
): ActivityWallSubmission {
  const { id: _storedId, content, submittedAt, status, type, ...rest } = data;
  const resolvedContent = typeof content === 'string' ? content : '';
  const resolvedType =
    type ??
    (isModePhoto && resolvedContent.startsWith('http') ? 'photo' : 'text');

  return {
    ...rest,
    id: docId,
    content: resolvedContent,
    submittedAt: typeof submittedAt === 'number' ? submittedAt : 0,
    status: status === 'pending' ? 'pending' : 'approved',
    type: resolvedType,
  };
}

export function normalizeActivityWallSession(
  docId: string,
  data: Partial<ActivityWallSession>
): NormalizedActivityWallSession {
  const {
    id: storedId,
    activityId,
    teacherUid,
    title,
    prompt,
    mode,
    moderationEnabled,
    identificationMode,
    updatedAt,
    layout,
    allowedTypes,
    appearance,
    allowGuests,
    showNames,
    maxPostsPerStudent,
    allowStudentEdit,
    allowStudentDelete,
    acceptingResponses,
    driveVisibility,
    ...rest
  } = data;

  const resolvedMode: ActivityWallMode = mode ?? modeFromLayout(layout);
  const resolvedIdentificationMode: ActivityWallIdentificationMode =
    identificationMode ?? identificationModeFromShowNames(showNames);
  const resolvedAllowGuests =
    allowGuests ??
    allowGuestsFromLegacyIdentificationMode(resolvedIdentificationMode);

  return {
    ...rest,
    id: storedId ?? docId,
    activityId: activityId ?? '',
    teacherUid: teacherUid ?? '',
    title: typeof title === 'string' ? title : '',
    prompt: typeof prompt === 'string' ? prompt : '',
    mode: resolvedMode,
    moderationEnabled: !!moderationEnabled,
    identificationMode: resolvedIdentificationMode,
    updatedAt: typeof updatedAt === 'number' ? updatedAt : 0,
    layout: layout ?? layoutFromLegacyMode(resolvedMode),
    allowedTypes: allowedTypes ?? allowedTypesFromLegacyMode(mode ?? 'text'),
    appearance: appearance ?? ACTIVITY_WALL_DEFAULT_APPEARANCE,
    allowGuests: resolvedAllowGuests,
    showNames:
      showNames ??
      showNamesFromLegacyIdentificationMode(resolvedIdentificationMode),
    maxPostsPerStudent:
      typeof maxPostsPerStudent === 'number' ? maxPostsPerStudent : 0,
    allowStudentEdit: !!allowStudentEdit,
    allowStudentDelete: !!allowStudentDelete,
    acceptingResponses:
      typeof acceptingResponses === 'boolean' ? acceptingResponses : true,
    driveVisibility:
      driveVisibility ?? (resolvedAllowGuests ? 'anyone' : 'domain'),
  };
}

export function buildDefaultWall(
  defaults: ActivityWallActivityDefaults = {}
): ActivityWallLibraryEntry {
  const mode: ActivityWallMode = defaults.mode ?? 'text';
  const identificationMode: ActivityWallIdentificationMode =
    defaults.identificationMode ?? 'anonymous';
  const now = Date.now();

  return {
    id: crypto.randomUUID(),
    title: '',
    prompt: '',
    moderationEnabled: defaults.moderationEnabled ?? false,
    createdAt: now,
    updatedAt: now,
    layout: 'wall',
    allowedTypes: allowedTypesFromLegacyMode(mode),
    appearance: ACTIVITY_WALL_DEFAULT_APPEARANCE,
    allowGuests: allowGuestsFromLegacyIdentificationMode(identificationMode),
    showNames: showNamesFromLegacyIdentificationMode(identificationMode),
    maxPostsPerStudent: 0,
    allowStudentEdit: false,
    allowStudentDelete: false,
    acceptingResponses: true,
    studentsCanSeePosts: true,
    allowLikes: false,
    allowComments: false,
    allowCommentResponses: false,
  };
}

export function effectiveWallClassIds(
  entry: Pick<
    ActivityWallLibraryEntry,
    'classId' | 'classIds' | 'memberClassIds'
  >
): string[] {
  const own = entry.classIds?.length
    ? entry.classIds
    : entry.classId
      ? [entry.classId]
      : [];
  if (own.length === 0) return [];
  return [
    ...new Set([...own, ...Object.values(entry.memberClassIds ?? {}).flat()]),
  ];
}

export function mirrorSessionFromEntry(
  entry: ActivityWallLibraryEntry,
  uid: string,
  options: { timelineDates?: boolean } = {}
): ActivityWallSession {
  const allowGuests =
    entry.allowGuests ??
    allowGuestsFromLegacyIdentificationMode(
      entry.identificationMode ?? 'anonymous'
    );
  const layout: ActivityWallLayout =
    entry.layout ?? layoutFromLegacyMode(entry.mode ?? 'text');
  const appearance: ActivityWallAppearance =
    entry.appearance ?? ACTIVITY_WALL_DEFAULT_APPEARANCE;
  const showNames =
    entry.showNames ??
    showNamesFromLegacyIdentificationMode(
      entry.identificationMode ?? 'anonymous'
    );

  const session: ActivityWallSession = {
    id: `${uid}_${entry.id}`,
    activityId: entry.id,
    teacherUid: uid,
    title: entry.title,
    prompt: entry.prompt,
    moderationEnabled: entry.moderationEnabled,
    ...overridingWallModes({ ...entry, layout, showNames }),
    updatedAt: Date.now(),
    layout,
    allowedTypes:
      entry.allowedTypes ?? allowedTypesFromLegacyMode(entry.mode ?? 'text'),
    appearance,
    allowGuests,
    showNames,
    maxPostsPerStudent: entry.maxPostsPerStudent ?? 0,
    allowStudentEdit: entry.allowStudentEdit ?? false,
    allowStudentDelete: entry.allowStudentDelete ?? false,
    acceptingResponses: entry.acceptingResponses ?? true,
    driveVisibility: allowGuests ? 'anyone' : 'domain',
    studentsCanSeePosts: entry.studentsCanSeePosts ?? true,
    allowLikes: entry.allowLikes ?? false,
    allowComments: entry.allowComments ?? false,
    allowCommentResponses: entry.allowCommentResponses ?? false,
  };

  if (options.timelineDates !== undefined)
    session.timelineDates = options.timelineDates && layout === 'timeline';
  if (entry.classId) session.classId = entry.classId;
  const classIds = effectiveWallClassIds(entry);
  if (entry.classIds || classIds.length > 0)
    session.classIds = classIds.length > 0 ? classIds : entry.classIds;
  if (entry.memberClassIds) session.memberClassIds = entry.memberClassIds;
  if (entry.rosterIds) session.rosterIds = entry.rosterIds;
  if (entry.sections) session.sections = entry.sections;
  if (entry.tableRows) session.tableRows = entry.tableRows;
  if (entry.tableCols) session.tableCols = entry.tableCols;
  if (entry.mapCenter) session.mapCenter = entry.mapCenter;
  if (entry.timePeriods) session.timePeriods = entry.timePeriods;
  if (entry.timelineGroups) session.timelineGroups = entry.timelineGroups;
  if (entry.timelineDatesHidden !== undefined)
    session.timelineDatesHidden = entry.timelineDatesHidden;

  return session;
}
