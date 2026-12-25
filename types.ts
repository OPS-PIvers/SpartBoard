import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import type {
  WritingResponseStatus,
  WritingTurnedInBy,
} from '@/utils/writingResponseState';
import type { FocusSite } from '@/utils/focus/contract';
import type {
  StudentVersionServed,
  SupportActors,
  SupportRunMark,
  SupportRunState,
} from '@/utils/supportStaff/contract';
import type { ImportAttribution } from '@/utils/import/contract';
import type { TourAnchorId } from '@/config/tourAnchors';
import type { TourConditionRef, TourDoneFact } from '@/config/tourConditions';

export type WidgetType =
  | 'clock'
  | 'traffic'
  | 'text'
  | 'checklist'
  | 'random'
  | 'dice'
  | 'sound'
  | 'drawing'
  | 'qr'
  | 'embed'
  | 'poll'
  | 'webcam'
  | 'scoreboard'
  | 'expectations'
  | 'weather'
  | 'schedule'
  | 'calendar'
  | 'lunchCount'
  | 'classes'
  | 'instructionalRoutines'
  | 'time-tool'
  | 'miniApp'
  | 'materials'
  | 'stickers'
  | 'sticker'
  | 'seating-chart'
  | 'catalyst'
  | 'catalyst-instruction'
  | 'catalyst-visual'
  | 'smartNotebook'
  | 'recessGear'
  | 'pdf'
  | 'quiz'
  | 'talking-tool'
  | 'breathing'
  | 'mathTools'
  | 'mathTool'
  | 'nextUp'
  | 'onboarding'
  | 'countdown'
  | 'car-rider-pro'
  | 'blending-board'
  | 'music'
  | 'specialist-schedule'
  | 'graphic-organizer'
  | 'concept-web'
  | 'reveal-grid'
  | 'numberLine'
  | 'syntax-framer'
  | 'hotspot-image'
  | 'starter-pack'
  | 'video-activity'
  | 'guided-learning'
  | 'custom-widget'
  | 'soundboard'
  | 'url'
  | 'activity-wall'
  | 'first-5'
  | 'work-symbols'
  | 'blooms-taxonomy'
  | 'blooms-detail'
  | 'need-do-put-then'
  | 'stations'
  | 'flashcards'
  | 'projects'
  | 'review'
  | 'routineGuide'
  | 'arts-letters-agenda'
  | 'focus'
  | 'writing'
  | 'agenda'
  | 'ai-responsible-use';

export interface ClassLinkClass {
  sourcedId: string;
  title: string;
  classCode?: string;
  subject?: string;
  periods?: string[];
}

export interface ClassLinkStudent {
  sourcedId: string;
  givenName: string;
  familyName: string;
  email: string;
}

export interface ClassLinkData {
  classes: ClassLinkClass[];
  studentsByClass: Record<string, ClassLinkStudent[]>;
}

export interface Student {
  id: string;
  firstName: string;
  lastName: string;
  pin: string;
  formerPins?: string[];
  formerPinsAt?: number;
  classLinkSourcedId?: string;
  email?: string;
  restrictedStudentIds?: string[];
}

export interface RosterSyncSummary {
  at: number;
  added: string[];
  removed: string[];
}

export interface RosterSyncCounts {
  at: number;
  addedCount: number;
  removedCount: number;
}

export interface ClassRosterMeta {
  id: string;
  name: string;
  driveFileId: string | null;
  studentCount: number;
  createdAt: number;
  absent?: { date: string; studentIds: string[] };
  origin?: 'classlink' | 'local';
  classlinkClassId?: string;
  testClassId?: string;
  classlinkClassCode?: string;
  classlinkSubject?: string;
  classlinkOrgId?: string;
  classlinkSyncedAt?: number;
  contentRev?: string;
  classlinkPeriods?: string[];
  classlinkSyncSummary?: RosterSyncCounts;
  classlinkSyncBlocked?: {
    reason: 'empty-upstream' | 'mass-removal';
    at: number;
  };
  googleClassroomCourseId?: string;
  ltiContextId?: string;
  bellPeriod?: RosterBellPeriod | null;
  retiredPinsAt?: Record<string, number>;
}

export interface RosterBellPeriod {
  buildingId: string;
  periodId: string;
}

export interface ClassRoster extends ClassRosterMeta {
  students: Student[];
  loadError?: string;
  groups?: RosterGroup[];
  defaultOverridesByStudentId?: Record<string, StudentOverride>;
}

export interface RosterGroup {
  id: string;
  name: string;
  studentIds: string[];
  inGroupMaker?: boolean;
  symbol?: RosterGroupSymbol;
  reminder?: RosterGroupReminder;
}

export interface RosterGroupSymbol {
  icon: string;
  color: string;
}

export type RosterGroupReminderSound =
  'off' | 'chime' | 'bell' | 'marimba' | 'harp';

export interface RosterGroupAlert {
  time: string;
  leadMinutes: number;
}

export interface RosterGroupReminder {
  enabled: boolean;
  days: number[];
  alerts: RosterGroupAlert[];
  repeat: 'weekly' | 'biweekly';
  startDate: string;
  sound: RosterGroupReminderSound;
  snoozeMinutes: number;
  showName: boolean;
  showTime: boolean;
  showMessage: boolean;
  message: string;
  emailAlert: boolean;
  emailMessage: string;
}

export type PlcRole = 'lead' | 'coLead' | 'member' | 'viewer';

export type PlcGroupType = 'plc' | 'department' | 'mentoring' | 'building';

export const PLC_GROUP_TYPES: readonly PlcGroupType[] = [
  'plc',
  'department',
  'mentoring',
  'building',
];

export const TEACHER_PLC_GROUP_TYPES: readonly PlcGroupType[] = [
  'plc',
  'department',
  'mentoring',
];

export interface PlcMember {
  uid: string;
  email: string;
  displayName: string;
  role: PlcRole;
  joinedAt: number;
  status: 'active' | 'removed';
  addedBy?: PlcMemberAddedBy;
  mentorRole?: PlcMentorRole;
}

export type PlcMentorRole = 'mentor' | 'mentee';

export type PlcMemberAddedBy = 'admin' | 'autoRoster' | 'invite';

export const PLC_MEMBER_ADDED_BY: readonly PlcMemberAddedBy[] = [
  'admin',
  'autoRoster',
  'invite',
];

export type PlcNormingLevel = 'high' | 'medium' | 'low' | 'review';

export type PlcNormingLevelLabels = Partial<
  Record<Exclude<PlcNormingLevel, 'review'>, string>
>;

export interface PlcNormingCopy {
  id: string;
  assessmentId: string;
  questionId: string;
  questionIndex: number;
  questionText: string;
  level: PlcNormingLevel;
  kind: 'text' | 'audio';
  answerText?: string;
  truncated?: boolean;
  audioPath?: string;
  mimeType?: string;
  durationMs?: number;
  flaggedByUid: string;
  flaggedByName: string;
  createdAt: number;
  updatedAt: number;
}

export interface Plc {
  id: string;
  name: string;
  orgId?: string | null;
  buildingId?: string | null;
  groupType?: PlcGroupType;
  autoRoster?: boolean;
  members: Record<string, PlcMember>;
  leadUid: string;
  memberUids: string[];
  memberEmails: Record<string, string>;
  sharedSheetUrl?: string | null;
  features?: Partial<PlcFeatureSettings>;
  digestOptIn?: boolean;
  meetingCadence?: PlcMeetingCadence;
  normingLevelLabels?: PlcNormingLevelLabels;
  layout?: PlcTeamLayout;
  meetingNoteTemplate?: string;
  calendarEmbedUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export type PlcMeetingFrequency = 'weekly' | 'biweekly' | 'monthlyNthWeekday';

export interface PlcMeetingCadence {
  frequency: PlcMeetingFrequency;
  weekday: number;
  nth?: number;
  time: string;
  anchorDate: string;
  defaultAgenda?: string;
  overrides?: Record<string, { movedTo?: string; skipped?: true }>;
}

export type TeamPageId =
  | 'dataOverview'
  | 'hub'
  | 'programHub'
  | 'assessments'
  | 'docs'
  | 'resources'
  | 'updates'
  | 'workspace';

export type TeamCardId =
  | 'hero'
  | 'goals'
  | 'nextMeeting'
  | 'openItems'
  | 'recentAssessments'
  | 'distribution'
  | 'trend'
  | 'participation'
  | 'masteryByTarget'
  | 'quickLinks'
  | 'latestUpdates'
  | 'resourcesByCategory'
  | 'calendar'
  | 'nextTask'
  | 'submissionStatus'
  | 'recentDocs'
  | 'newMaterials'
  | 'openDecisions';

export type TeamHeroRef =
  | { kind: 'assessment'; assessmentId: string }
  | { kind: 'target'; targetId: string }
  | { kind: 'goal'; goalId: string }
  | { kind: 'doc'; docId: string }
  | { kind: 'note'; noteId: string }
  | { kind: 'update'; updateId: string }
  | { kind: 'calendar' };

export type TeamHeroRule =
  | 'latestAssessment'
  | 'newestPinnedUpdate'
  | 'nextMeetingNote'
  | 'nextRequiredTask'
  | 'teamGoal'
  | 'lowestTarget'
  | 'newestDoc'
  | 'calendar';

export interface TeamHero {
  mode: 'default' | 'pinned';
  ref?: TeamHeroRef;
  pinnedBy?: { uid: string; name: string };
}

export interface TeamPageSetting {
  id: TeamPageId;
  enabled: boolean;
}

export interface PlcTeamLayout {
  pages: TeamPageSetting[];
  landing: TeamPageId;
  cards: TeamCardId[];
  hero: TeamHero;
}

export interface PlcUpdate {
  id: string;
  title: string;
  body: string;
  linkUrl?: string;
  attachment?: { name: string; url: string };
  requiresAck: boolean;
  inDigest: boolean;
  pinned: boolean;
  reactions: Record<string, true>;
  authorUid: string;
  authorName: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlcUpdateAck {
  uid: string;
  name: string;
  ackedAt: number;
}

export interface TeamTypePreset {
  pages: TeamPageSetting[];
  landing: TeamPageId;
  cards: TeamCardId[];
  heroRule: TeamHeroRule;
  meetingNoteTemplate?: string;
  resourceCategories?: string[];
}

export interface GoalCoachCriterion {
  id: string;
  label: string;
  description: string;
}

export interface TeamTypeDefaults {
  types: Partial<Record<PlcGroupType, TeamTypePreset>>;
  goalCoachRubric?: GoalCoachCriterion[];
}

export type MentoringSubmitter = 'mentee' | 'mentor' | 'both';

export interface MentoringDocLink {
  id: string;
  title: string;
  url: string;
  taskId?: string;
  addedBy: string;
  addedAt: number;
}

export interface MentoringTask {
  id: string;
  title: string;
  instructions: string;
  dueDate: string;
  submitter: MentoringSubmitter;
  templateDoc?: { title: string; url: string; fileId?: string } | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface MentoringTaskStatus {
  submittedAt: number;
  submittedBy: string;
}

export interface MentoringWorkspace {
  id: string;
  mentorUid: string;
  menteeUid: string;
  memberUids: string[];
  mentorName: string;
  menteeName: string;
  actionItems: PlcActionItem[];
  docs: MentoringDocLink[];
  taskStatus: Record<string, MentoringTaskStatus>;
  createdAt: number;
  updatedAt: number;
}

export interface MentoringCheckIn {
  id: string;
  title: string;
  body: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
}

export interface MentoringSubmission {
  id: string;
  taskId: string;
  submittedBy: string;
  submittedByName: string;
  submittedAt: number;
  docUrl?: string;
}

export interface PlcFeatureSettings {
  quizzes: boolean;
  videoActivities: boolean;
  notes: boolean;
  /** @deprecated legacy PLC To-Do list tab; action items now live on notes. */
  todos?: boolean;
  sharedBoards: boolean;
  printForTeammates: boolean;
  meeting?: boolean;
}

export const DEFAULT_PLC_FEATURE_SETTINGS: PlcFeatureSettings = {
  quizzes: true,
  videoActivities: true,
  notes: true,
  sharedBoards: true,
  printForTeammates: true,
};

export function getPlcGroupType(plc: Pick<Plc, 'groupType'>): PlcGroupType {
  return plc.groupType ?? 'plc';
}

export function getDefaultPlcFeatures(
  groupType: PlcGroupType
): PlcFeatureSettings {
  if (groupType === 'mentoring' || groupType === 'building') {
    return {
      ...DEFAULT_PLC_FEATURE_SETTINGS,
      quizzes: false,
      videoActivities: false,
      meeting: false,
    };
  }
  return { ...DEFAULT_PLC_FEATURE_SETTINGS, meeting: true };
}

export function getPlcFeatures(plc: Plc): PlcFeatureSettings {
  return {
    ...getDefaultPlcFeatures(getPlcGroupType(plc)),
    ...(plc.features ?? {}),
  };
}

export interface PlcContributionQuestion {
  id: string;
  text: string;
  points: number;
}

export interface PlcContributionResponse {
  studentDisplayName: string;
  pin: string | null;
  classPeriod: string;
  status: 'completed' | 'in-progress';
  scorePercent: number | null;
  pointsEarned: number;
  maxPoints: number;
  tabSwitchWarnings: number;
  submittedAt: number | null;
  pointsByQuestionId: Record<string, number>;
}

export interface PlcContribution {
  id: string;
  schemaVersion: 1;
  quizId: string;
  syncGroupId: string | null;
  teacherUid: string;
  teacherName: string;
  questionsSnapshot: PlcContributionQuestion[];
  responses: PlcContributionResponse[];
  updatedAt: number;
}

export interface PlcAssignmentIndexEntry {
  id: string;
  kind: 'quiz' | 'video-activity';
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  title: string;
  sheetUrl: string;
  status: QuizAssignmentStatus;
  createdAt: number;
}

export interface PlcAssignmentTemplate {
  id: string;
  quizTitle: string;
  quizId: string;
  syncGroupId: string;
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  attemptLimit: number | null;
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
}

export interface PlcQuizEntry {
  id: string;
  title: string;
  questionCount: number;
  syncGroupId: string;
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
  sessionMode?: QuizSessionMode;
  sessionOptions?: QuizSessionOptions;
  attemptLimit?: number | null;
  quizId?: string;
  deletedAt?: number | null;
  folderId?: string | null;
  archived?: boolean;
  order?: number;
}

export interface PlcVideoActivityEntry {
  id: string;
  title: string;
  youtubeUrl: string;
  questionCount: number;
  syncGroupId: string;
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface PlcActionItem {
  id: string;
  text: string;
  done: boolean;
  assigneeUid?: string | null;
  dueAt?: number | null;
  createdBy: string;
  createdAt: number;
  doneAt?: number | null;
  clearedAt?: number | null;
}

export interface PlcNote {
  id: string;
  title: string;
  body: string;
  kind?: 'freeform' | 'meeting';
  meetingId?: string | null;
  actionItems?: PlcActionItem[];
  blocks?: PlcNoteBlock[];
  meetingAt?: number | null;
  createdBy: string;
  createdAt: number;
  lastEditedBy: string;
  lastEditedAt: number;
  version?: number;
  deletedAt?: number | null;
}

interface PlcNoteBlockBase {
  id: string;
  section: string;
  createdBy: string;
  createdAt: number;
}

export interface PlcNoteDataBlock extends PlcNoteBlockBase {
  kind: 'data';
  assessmentId: string | null;
}

export type PlcNoteDecisionLink =
  | { kind: 'question'; assessmentId: string; questionId: string }
  | { kind: 'target'; targetId: string };

export interface PlcNoteDecisionBlock extends PlcNoteBlockBase {
  kind: 'decision';
  text: string;
  status: 'open' | 'decided';
  decidedAt?: number | null;
  revisitAt?: number | null;
  link?: PlcNoteDecisionLink | null;
}

export interface PlcNoteAgendaBlock extends PlcNoteBlockBase {
  kind: 'agenda';
  text: string;
}

export type PlcNoteBlock =
  PlcNoteDataBlock | PlcNoteDecisionBlock | PlcNoteAgendaBlock;

export type PlcRecordingStatus =
  | 'recording'
  | 'paused'
  | 'finalizing'
  | 'ready'
  | 'queued'
  | 'transcribing'
  | 'transcribed'
  | 'failed';

export type PlcRecordingAudioDeletedReason =
  'manual' | 'expired' | 'transcribed';

export interface PlcRecordingPart {
  segmentCount: number;
  durationMs: number;
}

export type PlcRecordingDraftSource = 'gemini' | 'claude';

export type PlcRecordingJob = 'transcribe' | 'summarize';

export interface PlcRecordingDraftActionItem {
  id: string;
  text: string;
  suggestedOwnerUid?: string | null;
}

export interface PlcRecordingDraft {
  markdown: string;
  actionItems: PlcRecordingDraftActionItem[];
  generatedAt: number;
  generatedBy: string;
  source?: PlcRecordingDraftSource;
}

export interface PlcRecording {
  id: string;
  noteId: string;
  recorderUid: string;
  recoveredFrom?: string | null;
  status: PlcRecordingStatus;
  parts: PlcRecordingPart[];
  durationMs: number;
  lastHeartbeatAt: number;
  interruptedAtMs?: number | null;
  finalizedAt?: number | null;
  audioDeletedAt?: number | null;
  audioDeletedReason?: PlcRecordingAudioDeletedReason | null;
  audioExpiresAt?: number | null;
  mergedSegments?: number | null;
  recoveredInto?: string | null;
  error?: string | null;
  requestedBy?: string | null;
  job?: PlcRecordingJob | null;
  hasTranscript?: boolean;
  jobUpdatedAt?: number | null;
  draft?: PlcRecordingDraft | null;
  draftResolvedAt?: number | null;
  createdAt: number;
}

export interface PlcTranscriptSegment {
  speaker: number;
  startMs: number;
  text: string;
}

export interface PlcRecordingTranscript {
  segments: PlcTranscriptSegment[];
  generatedAt?: number | null;
}

/**
 * @deprecated Legacy. One PLC to-do. Read-only going forward; imported into
 * note action items (Decision 7.4). No new to-dos are created.
 */
export interface PlcTodo {
  id: string;
  text: string;
  done: boolean;
  assigneeUid?: string | null;
  dueAt?: number | null;
  meetingId?: string | null;
  createdBy: string;
  createdAt: number;
  deletedAt?: number | null;
}

export interface PlcLink {
  id: string;
  title: string;
  url: string;
  note?: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlcDoc {
  id: string;
  title: string;
  url: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  actionItems?: PlcActionItem[];
}

export interface PlcPresence {
  uid: string;
  displayName: string;
  section: string;
  lastActiveAt: number;
}

export type PlcActivityType =
  | 'member_joined'
  | 'member_left'
  | 'role_changed'
  | 'assessment_created'
  | 'assessment_shared'
  | 'assessment_results_ready'
  | 'meeting_held'
  | 'note_created'
  | 'comment_added'
  | 'item_deleted'
  | 'item_restored'
  | 'paper_printed';

export interface PlcActivityEvent {
  id: string;
  type: PlcActivityType;
  actorUid: string;
  actorName: string;
  targetType?: string;
  targetId?: string;
  targetTitle?: string;
  createdAt: number;
}

export interface PlcComment {
  id: string;
  targetType: 'dataCard' | 'assessment' | 'note';
  targetId: string;
  authorUid: string;
  authorName: string;
  body: string;
  mentions: string[];
  createdAt: number;
  editedAt?: number | null;
  deletedAt?: number | null;
}

export interface PlcUnreadState {
  lastSeenAt: number;
}

export type PlcAssessmentKind = 'quiz' | 'video-activity' | 'flashcard-check';

export interface PlcCommonAssessment {
  id: string;
  title: string;
  kind: PlcAssessmentKind;
  syncGroupId: string;
  unitLabel?: string;
  opensAt?: number | null;
  dueAt?: number | null;
  status: 'planning' | 'active' | 'reviewing' | 'closed';
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  sourceQuizId?: string;
  dirtyAt?: number | null;
  folderId?: string | null;
  order?: number;
}

export interface PlcAggregateScoreBand {
  min: number;
  max: number;
  count: number;
}

export interface PlcAggregateChoiceRow {
  label: string;
  count: number;
  isCorrect: boolean;
}

export interface PlcAggregateTargetRow {
  targetId: string;
  kind: LearningTargetKind;
  code?: string;
  label: string;
  questionIds: string[];
  attempted: number;
  correctPercent: number;
  lowSample: boolean;
}

export interface PlcAssessmentAggregate {
  assessmentId: string;
  schemaVersion: number;
  title?: string;
  kind?: PlcAssessmentKind;
  teacherCount: number;
  studentCount: number;
  teamAveragePercent: number;
  scoredStudentCount?: number;
  scoreDistribution?: PlcAggregateScoreBand[];
  sessionCount?: number;
  linkedSessionCount?: number;
  publishedSessionCount?: number;
  computedFromSessionIds?: string[];
  alignment?: 'byId' | 'positional';
  alignmentWarning?: string;
  perQuestion: Array<{
    questionId: string;
    text: string;
    scoring?: 'points' | 'binary';
    correctPercent: number;
    points: number;
    incorrectPercent?: number | null;
    answered?: number;
    graded?: number;
    correct?: number;
    pointsEarned?: number;
    pointsPossible?: number;
    servedCount?: number;
    choiceDistribution?: PlcAggregateChoiceRow[];
  }>;
  perTarget?: PlcAggregateTargetRow[];
  perStandard?: PlcAggregateTargetRow[];
  perDok?: PlcAggregateTargetRow[];
  contributorUids: string[];
  ranAt: number;
}

export interface PlcGoalPractice {
  id: string;
  routineId?: string;
  text: string;
}

export interface PlcGoal {
  id: string;
  title: string;
  measure?: string;
  dueDate?: string;
  students?: string;
  outcome?: string;
  baseline?: number;
  current?: number;
  target?: number;
  practices: PlcGoalPractice[];
  order: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlcMeeting {
  id: string;
  heldAt: number;
  facilitatorUid: string;
  attendeeUids: string[];
  assessmentIds: string[];
  agenda?: string;
  decisions: Array<{
    id: string;
    text: string;
    linkedDataCard?: { assessmentId: string; questionId?: string };
  }>;
  actionItems: Array<{
    id: string;
    text: string;
    assigneeUid?: string;
    dueAt?: number | null;
    todoId?: string;
  }>;
  notesBody?: string;
  status: 'in-progress' | 'completed';
  createdBy: string;
  updatedAt: number;
  deletedAt?: number | null;
}

export type PlcResourceKind =
  'quiz' | 'video-activity' | 'assignment' | 'doc' | 'board';

export type PlcResourceScope = 'all' | 'selected';

export interface PlcResource {
  id: string;
  kind: PlcResourceKind;
  title: string;
  description: string;
  refId: string;
  scope: PlcResourceScope;
  plcIds: string[];
  createdByAdminUid: string;
  createdByAdminEmail: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlcInvitation {
  id: string;
  plcId: string;
  plcName: string;
  inviteeEmailLower: string;
  invitedByUid: string;
  invitedByName: string;
  invitedAt: number;
  status: 'pending' | 'accepted' | 'declined';
  respondedAt?: number;
  orgId?: string;
}

export interface LiveSession {
  id: string;
  isActive: boolean;
  activeWidgetId: string | null;
  activeWidgetType: WidgetType | null;
  activeWidgetConfig?: WidgetConfig;
  background?: string;
  code: string;
  frozen: boolean;
  createdAt: number;
  orgId?: string;
}

export interface LiveStudent {
  id: string;
  pin: string;
  status: 'active' | 'frozen' | 'disconnected';
  joinedAt: number;
  lastActive: number;
  code?: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface GridPosition {
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
}

export interface WidgetPlacement {
  xProp: number;
  yProp: number;
  wProp: number;
  hProp: number;
  aspectRatio: number;
}

export interface Path {
  points: Point[];
  color: string;
  width: number;
}

export type DrawableObjectKind =
  'path' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'image';

export interface BaseDrawableObject {
  id: string;
  kind: DrawableObjectKind;
  z: number;
  rotation?: number;
  authorUid?: string;
}

export interface PathObject extends BaseDrawableObject {
  kind: 'path';
  points: Point[];
  color: string;
  width: number;
  highlight?: boolean;
}

export interface RectObject extends BaseDrawableObject {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  stroke: string;
  strokeWidth: number;
  fill?: string;
  dashed?: boolean;
}

export interface EllipseObject extends BaseDrawableObject {
  kind: 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  stroke: string;
  strokeWidth: number;
  fill?: string;
  dashed?: boolean;
}

export interface LineObject extends BaseDrawableObject {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
}

export interface ArrowObject extends BaseDrawableObject {
  kind: 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
  dashed?: boolean;
  startHead?: boolean;
}

export interface TextObject extends BaseDrawableObject {
  kind: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  content: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  wrap?: boolean;
  sticky?: { fill: string };
}

export interface ImageObject extends BaseDrawableObject {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
  assetId?: string;
}

export type DrawableObject =
  | PathObject
  | RectObject
  | EllipseObject
  | LineObject
  | ArrowObject
  | TextObject
  | ImageObject;

export type LinkTarget =
  | { kind: 'url'; url: string }
  | {
      kind: 'widget';
      widgetType: WidgetType;
      itemId?: string;
      itemTitle?: string;
    };

export interface TaskLink {
  text: string;
  target: LinkTarget;
}

export interface ChecklistItem {
  id: string;
  text: string;
  completed: boolean;
  links?: TaskLink[];
}

export interface PollOption {
  id: string;
  label: string;
  votes: number;
  correct?: boolean;
}

export interface ScheduleItem {
  id?: string;
  /** @deprecated Use startTime instead. Falls back to startTime if not provided. */
  time?: string;
  task: string;
  done?: boolean;
  startTime?: string;
  endTime?: string;
  durationSeconds?: number;
  mode?: 'clock' | 'timer';
  linkedWidgets?: WidgetType[];
  spawnedWidgetIds?: string[];
  oneOffDate?: string;
  periodId?: string;
  isClassPeriod?: boolean;
  warning?: ScheduleItemWarning;
}

export interface ScheduleItemWarning {
  minutes: number;
  sound?: string;
}

export interface ScheduleWarningAlert {
  id: string;
  at: number;
  task: string;
  minutes: number;
  sound: string;
}

export interface DailySchedule {
  id: string;
  name: string;
  items: ScheduleItem[];
  days: number[];
}

export interface CalendarEvent {
  date: string;
  time?: string;
  title: string;
  endTime?: string;
  location?: string;
  description?: string;
  calendarName?: string;
}

export type RoutineStructure = 'linear' | 'cycle' | 'visual-cue' | 'components';
export type RoutineAudience = 'student' | 'teacher';

export interface RoutineStep {
  id: string;
  text: string;
  icon?: string;
  stickerUrl?: string;
  imageUrl?: string;
  color?: string;
  attachedWidget?: {
    type: WidgetType;
    label: string;
    config: WidgetConfig;
  };
  label?: string;
}

export interface BuildingUrlDefaults {
  buildingId: string;
  urls?: {
    id: string;
    url: string;
    title?: string;
    color?: string;
  }[];
}

export interface UrlGlobalConfig {
  buildingDefaults?: Record<string, BuildingUrlDefaults>;
  dockDefaults?: Record<string, boolean>;
}

export interface UrlWidgetConfig {
  urls: {
    id: string;
    url: string;
    title?: string;
    color?: string;
    icon?: string;
    shape?: 'rectangle' | 'circle';
    imageUrl?: string;
  }[];
}

export type ClockFace = 'digital' | 'analog' | 'both';

export interface ClockConfig {
  clockFace?: ClockFace;
  format24: boolean;
  showSeconds: boolean;
  showTime?: boolean;
  showDate?: boolean;
  themeColor?: string;
  fontFamily?: string;
  clockStyle?: string;
  glow?: boolean;
  dateColor?: string;
}

export interface TrafficConfig {
  active?: string;
}

export type TextSizePreset = 'small' | 'medium' | 'large' | 'x-large';

export interface TextConfig {
  content: string;
  bgColor: string;
  fontSize: number;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  verticalAlign?: 'top' | 'center' | 'bottom';
}

export interface ChecklistConfig {
  items: ChecklistItem[];
  scaleMultiplier?: number;
  mode: 'manual' | 'roster';
  rosterMode?: 'class' | 'custom';
  firstNames?: string;
  lastNames?: string;
  completedNames?: string[];
  rosterId?: string;
  rosterPoolGroupId?: string | null;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
  rowStyle?: 'cards' | 'lines';
  wrapRows?: boolean;
}

export type ArtsLettersAgendaPartId = string;

export type ArtsLettersAgendaVersion = 'simple' | 'detailed';

export interface FocusSavedSiteList {
  id: string;
  name: string;
  sites: FocusSite[];
  createdAt: number;
}

export interface FocusConfig {
  rosterId?: string;
  classId?: string;
  className?: string;
  sites?: FocusSite[];
  level?: FocusLevel;
  minutes?: number;
  savedSiteLists?: FocusSavedSiteList[];
  hideNames?: boolean;
}

export interface AgendaConfig {
  courseId?: string;
  rosterId?: string;
}

export type AiScalePresetId = 'ops-4' | 'oms-3';
export type AiLevelId = 'free' | 'assisted' | 'enhanced' | 'empowered';
export type AiResponsibleUseView = 'today' | 'scale' | 'terms' | 'questions';

export interface AiResponsibleUseConfig {
  view?: AiResponsibleUseView;
  activeLevel?: AiLevelId | null;
  activityLabel?: string;
  featuredQuestionId?: string | null;
  questionPhaseFilter?: string | null;
}

export interface AiLevelContent {
  id: AiLevelId;
  title: string;
  subtitle: string;
  headerColor: string;
  bodyColor: string;
  icon: string;
  valueStatement: string;
  studentValue?: string;
  expectation?: string;
  when?: string;
  iCan?: string[];
}

export interface AiScalePreset {
  id: AiScalePresetId;
  label: string;
  levels: AiLevelContent[];
}

export interface AiTask {
  id: string;
  label: string;
}

export interface AiTaskGroup {
  id: string;
  label: string;
  tasks: AiTask[];
}

export interface AiTerm {
  id: string;
  term: string;
  definition: string;
}

export interface AiQuestion {
  id: string;
  label?: string;
  text: string;
}

export interface AiQuestionPhase {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  questions: AiQuestion[];
}

export interface AiResponsibleUseBuildingConfig {
  preset?: AiScalePresetId;
  levelOverrides?: Partial<
    Record<AiLevelId, Partial<Omit<AiLevelContent, 'id'>>>
  >;
  showPolicyLine?: boolean;
  taskGroups?: AiTaskGroup[];
  terms?: AiTerm[];
  questionPhases?: AiQuestionPhase[];
}

export interface AiResponsibleUseGlobalConfig {
  buildingDefaults?: Record<string, AiResponsibleUseBuildingConfig>;
}

export interface ArtsLettersAgendaConfig {
  version?: ArtsLettersAgendaVersion;
  buildingId?: string;
  descriptions?: Record<ArtsLettersAgendaPartId, string>;
  completed?: Record<ArtsLettersAgendaPartId, boolean>;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface RandomGroup {
  id?: string;
  names: string[];
  studentIds?: string[];
}

export type RandomNameFormat =
  'first-last' | 'last-first' | 'first-initial' | 'last-initial' | 'first';

export interface RandomConfig {
  firstNames: string;
  lastNames: string;
  mode: string;
  groupSize?: number;
  groupingMode?: 'size' | 'count';
  numGroups?: number;
  lastResult?: string | string[] | RandomGroup[] | null;
  soundEnabled?: boolean;
  remainingStudents?: string[];
  rosterMode?: 'class' | 'custom';
  autoStartTimer?: boolean;
  visualStyle?: 'flash' | 'slots' | 'wheel';
  externalTrigger?: number;
  jigsawHomeGroups?: RandomGroup[] | null;
  jigsawExpertGroups?: RandomGroup[] | null;
  jigsawView?: 'home' | 'expert';
  numExpertGroups?: number;
  numHomeGroups?: number;
  lockedNames?: string[];
  unassignedNames?: string[];
  doneNames?: string[];
  rosterId?: string;
  rosterPoolGroupId?: string | null;
  lockedRosterGroupIds?: string[];
  rowStyle?: 'cards' | 'lines';
  cardColor?: string;
  cardOpacity?: number;
  fontColor?: string;
  avoidRecentPartners?: boolean;
  nameFormat?: RandomNameFormat;
  recentGroupings?: { scope: string; groups: { names: string[] }[] }[];
}

export type DiceMode = 'dice' | 'coin' | 'spinner' | 'number';
export type CoinSide = 'heads' | 'tails';

export interface DiceTally {
  key: string;
  counts: Record<string, number>;
}

export interface DiceConfig {
  count: number;
  diceColor?: string;
  dotColor?: string;
  lastRoll?: number[];
  mode?: DiceMode;
  sides?: number;
  coinCount?: number;
  lastFlip?: CoinSide[];
  spinnerSections?: number;
  lastSpin?: number;
  numberCount?: number;
  numberMin?: number;
  numberMax?: number;
  lastNumbers?: number[];
  showTally?: boolean;
  tally?: DiceTally;
}

export interface SoundboardSound {
  id: string;
  label: string;
  url: string;
  color?: string;
  synthesized?: boolean;
}

export interface SoundboardConfig {
  selectedSoundIds: string[];
  activeSoundIds?: string[];
}

export interface SoundboardBuildingConfig {
  availableSounds: SoundboardSound[];
  enabledLibrarySoundIds?: string[];
  enabledCustomSoundIds?: string[];
}

export interface SoundboardGlobalConfig {
  buildingDefaults?: Record<string, SoundboardBuildingConfig>;
  customLibrarySounds?: SoundboardSound[];
}

export interface SoundConfig {
  sensitivity: number;
  visual: 'thermometer' | 'speedometer' | 'line' | 'balls' | 'level';
  autoTrafficLight?: boolean;
  trafficLightThreshold?: number;
  syncExpectations?: boolean;
  targetLevel?: number | null;
  alertDelaySeconds?: number;
  alertSoundEnabled?: boolean;
  alertSound?: string;
  noiseFloor?: number | null;
  calibrateRequest?: number;
  calibratedAt?: number;
  quietGoalMinutes?: number;
  quietGoalResetOnAlert?: boolean;
  quietGoalTeamId?: string | null;
  quietGoalScoreboardId?: string | null;
}

export type ShapeTool =
  | 'pen'
  | 'eraser'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'select'
  /** `whiteboard-pro` only; without the flag the widget treats both as the pen. */
  | 'highlighter'
  | 'laser'
  | 'sticky';

export type EraserMode = 'stroke' | 'object' | 'lasso';

export type DrawingBackground = 'blank' | 'grid' | 'lines' | 'dots';

export interface DrawingPage {
  id: string;
  objects: DrawableObject[];
  background?: DrawingBackground;
  title?: string;
}

export interface DrawingConfig {
  /**
   * @deprecated Annotation mode is now an app-level overlay (not a widget).
   * Legacy widgets may have this set; it is otherwise unused and kept only
   * for backward compatibility.
   */
  mode?: 'window' | 'overlay';
  paths?: Path[];
  /**
   * @deprecated post-2.3 — migrated into `pages[0].objects` by
   * `migrateDrawingConfig`. Kept on the type so older clients reading new
   * data continue to compile, and so the migration can detect un-paged docs.
   */
  objects?: DrawableObject[];
  pages?: DrawingPage[];
  currentPage?: number;
  color?: string;
  width?: number;
  customColors?: string[];
  activeTool?: ShapeTool;
  eraserMode?: EraserMode;
  shapeFill?: boolean;
  highlighterColor?: string;
  highlighterWidth?: number;
  stickyColor?: string;
  shapeDashed?: boolean;
  arrowBothEnds?: boolean;
  background?: DrawingBackground;
  subcollectionMigrated?: boolean;
}

export interface QRConfig {
  url?: string;
  showUrl?: boolean;
  syncWithTextWidget?: boolean;
  qrColor?: string;
  qrBgColor?: string;
}

export interface EmbedConfig {
  url: string;
  mode?: string;
  html?: string;
  refreshInterval?: number;
  isEmbeddable?: boolean;
  blockedReason?: string;
  zoom?: number;
  autoplay?: boolean;
  startAtSeconds?: number;
  /** Drops `allow-popups` from the iframe sandbox so taps can't open new tabs. */
  blockNewTabs?: boolean;
}

export interface BuildingPollDefaults {
  buildingId: string;
  question?: string;
  options?: PollOption[];
}

export interface PollGlobalConfig {
  buildingDefaults: Record<string, BuildingPollDefaults>;
}

export type PollQuestionKind = 'choice' | 'scale' | 'words' | 'text';

export interface PollQuestion {
  id: string;
  question: string;
  options: PollOption[];
  kind?: PollQuestionKind;
  scaleLow?: string;
  scaleHigh?: string;
}

export interface PollConfig {
  questions?: PollQuestion[];
  currentQuestionIndex?: number;
  joinCode?: string | null;
  joinCodeOwnerUid?: string | null;
  activePollSessionId?: string | null;
  lastPollSessionId?: string | null;
  lastPollSessionOwnerUid?: string | null;
  activePollSessionOwnerUid?: string | null;
  question?: string;
  options?: PollOption[];
  hideResults?: boolean;
  revealedQuestionIds?: string[];
  lockedQuestionIds?: string[];
  answerShownQuestionIds?: string[];
  hiddenResponses?: string[];
  savedLibrary?: SavedPollPreset[];
}

export interface SavedPollPreset {
  id: string;
  name: string;
  questions: PollQuestion[];
  hideResults?: boolean;
  createdAt: number;
}

export interface PollVoteDoc {
  questionIndex: number;
  optionIndex: number;
  votedAt: number;
}

export interface PollSessionQuestion {
  id: string;
  question: string;
  options: { id: string; label: string }[];
  kind?: PollQuestionKind;
  scaleLow?: string;
  scaleHigh?: string;
}

export interface PollSessionDoc {
  id: string;
  teacherUid: string;
  code: string;
  questions: PollSessionQuestion[];
  optionCounts: number[];
  currentQuestionIndex: number;
  active: boolean;
  startedAt: number | null;
  updatedAt: number;
  hideResults?: boolean;
  revealedQuestions?: number[];
  lockedQuestions?: number[];
  textQuestions?: number[];
  shownAnswers?: string[];
  orgId?: string;
}

export type ActivityWallMode = 'text' | 'photo';
export type ActivityWallIdentificationMode =
  'anonymous' | 'name' | 'pin' | 'name-pin';

export type ActivityWallArchiveStatus =
  'firebase' | 'syncing' | 'archived' | 'failed' | 'lost';

export type ActivityWallLayout =
  'wall' | 'columns' | 'table' | 'timeline' | 'map' | 'wordcloud';

export type ActivityWallSubmissionType =
  'text' | 'word' | 'photo' | 'link' | 'file' | 'video';

export type ActivityWallAllowedTypes = Record<
  Exclude<ActivityWallSubmissionType, 'text' | 'word'>,
  boolean
> & { text?: boolean };

export interface ActivityWallAppearance {
  kind: 'color' | 'gradient' | 'image';
  value: string;
}

export const ACTIVITY_WALL_DEFAULT_APPEARANCE: ActivityWallAppearance = {
  kind: 'gradient',
  value: 'bg-gradient-to-br from-slate-900 to-slate-700',
};

export interface ActivityWallSection {
  id: string;
  label: string;
}

export interface ActivityWallPeriod {
  id: string;
  label: string;
  from: string;
  to: string;
}

export interface ActivityWallLinkPreview {
  title?: string;
  description?: string;
  image?: string;
  domain: string;
}

export interface ActivityWallSubmission {
  id: string;
  content: string;
  submittedAt: number;
  status: 'approved' | 'pending';
  participantLabel?: string;
  storagePath?: string;
  archiveStatus?: ActivityWallArchiveStatus;
  archiveStartedAt?: number;
  driveFileId?: string;
  archiveError?: string;
  archivedAt?: number;
  type?: ActivityWallSubmissionType;
  title?: string;
  authorUid?: string;
  isGuest?: boolean;
  editedAt?: number;
  sectionId?: string;
  cellKey?: string;
  order?: number;
  label?: string;
  lat?: number;
  lng?: number;
  pinned?: boolean;
  linkPreview?: ActivityWallLinkPreview;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  attemptCount?: number;
  driveUrl?: string;
  drivePermission?: 'private' | 'domain' | 'anyone';
  authorRole?: 'teacher';
}

export interface ActivityWallActivity {
  id: string;
  title: string;
  prompt: string;
  mode: ActivityWallMode;
  moderationEnabled: boolean;
  identificationMode: ActivityWallIdentificationMode;
  submissions: ActivityWallSubmission[];
  startedAt: number | null;
  classId?: string;
}

export interface ActivityWallLibraryEntry {
  id: string;
  title: string;
  claudeReviewPendingAt?: number | null;
  prompt: string;
  mode: ActivityWallMode;
  moderationEnabled: boolean;
  identificationMode: ActivityWallIdentificationMode;
  /**
   * @deprecated Phase 3D single-class targeting. Prefer `classIds` (Phase 5A).
   * Retained so legacy entries created before multi-class support continue to
   * gate student access correctly. New entries written by post-Phase-5A clients
   * set `classIds` and mirror `classIds[0]` here.
   */
  classId?: string;
  classIds?: string[];
  rosterIds?: string[];
  memberClassIds?: Record<string, string[]>;
  createdAt: number;
  updatedAt: number;
  layout?: ActivityWallLayout;
  sections?: ActivityWallSection[];
  tableRows?: ActivityWallSection[];
  tableCols?: ActivityWallSection[];
  timePeriods?: ActivityWallPeriod[];
  timelineGroups?: ActivityWallSection[];
  timelineDatesHidden?: boolean;
  mapCenter?: { lat: number; lng: number; zoom: number };
  allowedTypes?: ActivityWallAllowedTypes;
  appearance?: ActivityWallAppearance;
  allowGuests?: boolean;
  showNames?: boolean;
  maxPostsPerStudent?: number;
  allowStudentEdit?: boolean;
  allowStudentDelete?: boolean;
  acceptingResponses?: boolean;
  studentsCanSeePosts?: boolean;
  allowLikes?: boolean;
  allowComments?: boolean;
  allowCommentResponses?: boolean;
  folderId?: string | null;
  order?: number;
  sourceKey?: string;
}

export type ActivityWallAssignMode = 'shared' | 'per-class';

export interface ActivityWallAssignment {
  id: string;
  teacherUid: string;
  activityId: string;
  title: string;
  wallMode: ActivityWallAssignMode;
  sessionId: string;
  status: 'active' | 'inactive';
  createdAt: number;
  rosterIds: string[];
  classIds: string[];
  periodNames?: string[];
  className?: string;
  closedAt?: number | null;
  doneAt?: number | null;
  openedAt?: number | null;
}

export interface ActivityWallBuildingConfig {
  defaultMode?: ActivityWallMode;
  defaultIdentificationMode?: ActivityWallIdentificationMode;
  defaultModerationEnabled?: boolean;
  defaultLayout?: ActivityWallLayout;
  defaultAllowGuests?: boolean;
  defaultShowNames?: boolean;
  defaultMaxPostsPerStudent?: number;
}

export interface ActivityWallGlobalConfig {
  buildingDefaults?: Record<string, ActivityWallBuildingConfig>;
  dockDefaults?: Record<string, boolean>;
}

export interface BuildingActivityWallDefaults {
  buildingId: string;
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
  imageSize?: 'small' | 'medium' | 'large';
}

export interface ActivityWallConfig {
  subSharePosts?: ActivityWallSubmission[];
  /**
   * @deprecated Activities now live in the per-user library collection
   * `/users/{userId}/activity_wall_activities/{activityId}` (see
   * `useActivityWallLibrary`). This field is retained only so legacy
   * widgets created before the library can be migrated on mount; the
   * widget clears it to `[]` after migration. Do not write new values
   * here.
   */
  activities?: ActivityWallActivity[];
  activeActivityId?: string | null;
  activeActivityOwnerUid?: string | null;
  libraryOverWallId?: string | null;
  activeClassWallId?: string | null;
  libraryViewMode?: 'grid' | 'list';
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  draftActivity?: ActivityWallActivity;
  imageSize?: 'small' | 'medium' | 'large';
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  lastClassIdByActivityId?: Record<string, string>;
  /**
   * @deprecated Was a per-widget cache of the active wall's gallery share
   * code, but a widget is shared across walls so this leaked the previous
   * wall's code into "Open gallery" after switching. Superseded by
   * `ActivityWallSession.latestShareCode`, which `useActivityWallSession`
   * subscribes to per active wall. Do not write new values here.
   */
  latestShareCode?: string;
}

export interface ActivityWallSession extends SessionWorkKindFields {
  id: string;
  activityId: string;
  teacherUid: string;
  boardAccessAt?: number;
  title: string;
  prompt: string;
  mode: ActivityWallMode;
  moderationEnabled: boolean;
  identificationMode: ActivityWallIdentificationMode;
  updatedAt: number;
  classId?: string;
  publiclyShared?: boolean;
  latestShareCode?: string;
  latestShareId?: string;
  layout?: ActivityWallLayout;
  sections?: ActivityWallSection[];
  tableRows?: ActivityWallSection[];
  tableCols?: ActivityWallSection[];
  mapCenter?: { lat: number; lng: number; zoom: number };
  allowedTypes?: ActivityWallAllowedTypes;
  appearance?: ActivityWallAppearance;
  allowGuests?: boolean;
  showNames?: boolean;
  maxPostsPerStudent?: number;
  allowStudentEdit?: boolean;
  allowStudentDelete?: boolean;
  acceptingResponses?: boolean;
  classIds?: string[];
  memberClassIds?: Record<string, string[]>;
  rosterIds?: string[];
  driveVisibility?: 'domain' | 'anyone';
  studentsCanSeePosts?: boolean;
  allowLikes?: boolean;
  allowComments?: boolean;
  allowCommentResponses?: boolean;
  timelineDates?: boolean;
  timePeriods?: ActivityWallPeriod[];
  timelineGroups?: ActivityWallSection[];
  timelineDatesHidden?: boolean;
}

export interface SharedActivityWall {
  id: string;
  sessionId: string;
  originalAuthor: string;
  title: string;
  prompt: string;
  mode?: ActivityWallMode;
  identificationMode?: ActivityWallIdentificationMode;
  allowComments: boolean;
  allowCommentResponses: boolean;
  allowLikes: boolean;
  expiresAt: number | null;
  createdAt: number;
  revoked?: boolean;
}

export interface ActivityWallComment {
  id: string;
  submissionId: string;
  parentCommentId: string | null;
  content: string;
  participantLabel: string;
  authorUid: string;
  createdAt: number;
}

export interface ActivityWallLike {
  id: string;
  submissionId: string;
  authorUid: string;
  createdAt: number;
}

export interface WebcamConfig {
  deviceId?: string;
  zoomLevel?: number;
  rotation?: number;
  resolution?: 'auto' | '720p' | '1080p' | 'max';
  isMirrored?: boolean;
  autoSendToNotes?: boolean;
  isRemoteMode?: boolean;
  remoteCaptureDataUrl?: string;
  remoteCaptureTimestamp?: number;
}

export interface ScoreboardTeam {
  id: string;
  name: string;
  score: number;
  color?: string;
  linkedGroupId?: string;
  linkedRosterGroupId?: string;
  memberStudentIds?: string[];
}

export interface ScoreboardScoreChange {
  teamId: string;
  from: number;
  to: number;
}

export interface ScoreboardHistoryEntry {
  id: string;
  at: number;
  kind?: 'reset';
  changes: ScoreboardScoreChange[];
}

export interface ScoreboardQuickAmount {
  id: string;
  amount: number;
}

export interface ScoreboardConfig {
  /** @deprecated use teams array instead */
  scoreA?: number;
  /** @deprecated use teams array instead */
  scoreB?: number;
  /** @deprecated use teams array instead */
  teamA?: string;
  /** @deprecated use teams array instead */
  teamB?: string;
  teams?: ScoreboardTeam[];
  layout?: 'cards' | 'rows';
  liveQuizWidgetId?: string;
  pointValues?: number[];
  sortByScore?: boolean;
  quickAmounts?: ScoreboardQuickAmount[];
  history?: ScoreboardHistoryEntry[];
}

export interface ExpectationsConfig {
  voiceLevel: number | null;
  workMode: 'individual' | 'partner' | 'group' | null;
  interactionMode:
    'none' | 'respectful' | 'listening' | 'productive' | 'discussion' | null;
  instructionalRoutine?: string;
  activeRoutines?: string[];
  layout?: 'secondary' | 'elementary';
  syncSoundWidget?: boolean;
}

export interface ExpectationsOptionOverride {
  enabled: boolean;
  customLabel?: string;
  customSub?: string;
}

export interface ExpectationsBuildingConfig {
  volumeOverrides?: Record<number, ExpectationsOptionOverride>;
  groupOverrides?: Record<string, ExpectationsOptionOverride>;
  interactionOverrides?: Record<string, ExpectationsOptionOverride>;
  showVolume?: boolean;
  showGroup?: boolean;
  showInteraction?: boolean;
}

export interface ExpectationsGlobalConfig {
  buildings: Record<string, ExpectationsBuildingConfig>;
}

export interface WorkSymbolsConfig {
  selectedSymbolId: string | null;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  titlePosition?: 'bottom' | 'top';
}

export interface WorkSymbol {
  id: string;
  title: string;
  imageUrl: string;
  buildings: string[];
}

export interface BuildingWorkSymbolsDefaults {
  buildingId: string;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  titlePosition?: 'bottom' | 'top';
}

export interface WorkSymbolsGlobalConfig {
  symbols: WorkSymbol[];
  buildingDefaults?: Record<string, BuildingWorkSymbolsDefaults>;
}

export type BloomsLevelKey =
  'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create';

export type BloomsCategoryKey =
  | 'questionStems'
  | 'actionVerbs'
  | 'activityTypes'
  | 'assessmentIdeas'
  | 'iCanStatements'
  | 'dokAlignment';

export type BloomsContent = Partial<
  Record<BloomsLevelKey, Partial<Record<BloomsCategoryKey, string[]>>>
>;

export interface BloomsTaxonomyConfig {
  cardColor?: string;
  cardOpacity?: number;
  themeColor?: string;
}

export interface BloomsDetailConfig {
  parentWidgetId: string;
  level: BloomsLevelKey;
  category?: BloomsCategoryKey;
  buildingId?: string;
}

export interface BloomsTaxonomyGlobalConfig {
  buildingDefaults?: Record<string, BloomsTaxonomyBuildingConfig>;
}

export interface BloomsTaxonomyBuildingConfig {
  contentOverrides?: BloomsContent;
  availableCategories?: BloomsCategoryKey[];
  defaultEnabledCategories?: BloomsCategoryKey[];
}

export interface TalkingToolStem {
  id: string;
  text: string;
  imageUrl?: string;
}

export interface TalkingToolCategory {
  id: string;
  label: string;
  color: string;
  icon: string;
  stems: TalkingToolStem[];
}

export interface BuildingTalkingToolDefaults {
  buildingId: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface TalkingToolSignal {
  id: string;
  label: string;
  imageUrl?: string;
}

export interface BuildingTalkingToolContent {
  starters: TalkingToolStem[];
  signals: TalkingToolSignal[];
  categories?: TalkingToolCategory[];
}

export interface TalkingToolGlobalConfig {
  categories?: TalkingToolCategory[];
  buildingDefaults?: Record<string, BuildingTalkingToolDefaults>;
  buildingContent?: Record<string, BuildingTalkingToolContent>;
}

export interface WeatherConfig {
  temp: number;
  condition: string;
  isAuto?: boolean;
  locationName?: string;
  lastSync?: number | null;
  city?: string;
  source?: 'openweather' | 'earth_networks';
  feelsLike?: number;
  showFeelsLike?: boolean;
  hideClothing?: boolean;
  syncBackground?: boolean;
  fontFamily?: string;
  fontColor?: string;
  secondaryColor?: string;
  cardColor?: string;
  cardOpacity?: number;
  detailFields?: WeatherDetailField[];
  details?: WeatherDetails;
}

export const WEATHER_DETAIL_FIELDS = [
  'feelsLike',
  'highLow',
  'dewPoint',
  'humidity',
  'pressure',
  'windAvg',
  'windGust',
  'sunrise',
  'sunset',
  'moon',
  'uvIndex',
] as const;
export type WeatherDetailField = (typeof WEATHER_DETAIL_FIELDS)[number];

export interface WeatherDetails {
  high?: number | null;
  low?: number | null;
  dewPoint?: number | null;
  humidity?: number | null;
  pressure?: number | null;
  windSpeedAvg?: number | null;
  windDirectionAvg?: number | null;
  windGust?: number | null;
  sunrise?: number | null;
  sunset?: number | null;
  uvHours?: { date: string; values: (number | null)[] } | null;
}

export interface WeatherTemperatureRange {
  id: string;
  min: number;
  max: number;
  type?: 'range' | 'above' | 'below';
  message: string;
  imageUrl?: string;
}

export interface WeatherGlobalConfig {
  fetchingStrategy: 'client' | 'admin_proxy';
  updateFrequencyMinutes: number;
  temperatureRanges: WeatherTemperatureRange[];
  source?: 'openweather' | 'earth_networks';
  city?: string;
  showFeelsLike?: boolean;
  detailsBuildingIds?: string[];
}

export interface RecessGearTemperatureRange {
  id: string;
  min: number;
  max: number;
  type?: 'range' | 'above' | 'below';
  label: string;
  icon?: string;
  imageUrl?: string;
  category: 'clothing' | 'footwear' | 'accessory';
}

export interface RecessGearGlobalConfig {
  fetchingStrategy: 'client' | 'admin_proxy';
  updateFrequencyMinutes: number;
  temperatureRanges: RecessGearTemperatureRange[];
  source?: 'openweather' | 'earth_networks';
  city?: string;
  useFeelsLike?: boolean;
}

export interface GlobalWeatherData {
  temp: number;
  feelsLike?: number;
  condition: string;
  locationName: string;
  updatedAt: number;
  source?: string;
  details?: WeatherDetails;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface WebcamGlobalConfig {
  // Config properties will go here if added in the future
}

export interface BuildingScheduleDefaults {
  buildingId: string;
  items: ScheduleItem[];
  schedules?: DailySchedule[];
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
  autoProgress?: boolean;
  autoScroll?: boolean;
  dateOverrides?: Record<string, string>;
}

export interface ScheduleGlobalConfig {
  buildingDefaults: Record<string, BuildingScheduleDefaults>;
}

export interface BuildingEmbedDefaults {
  buildingId: string;
  hideUrlField?: boolean;
  whitelistUrls?: string[];
}

export interface EmbedGlobalConfig {
  buildingDefaults: Record<string, BuildingEmbedDefaults>;
}

export interface BuildingRevealGridDefaults {
  buildingId: string;
  columns?: 2 | 3 | 4 | 5;
  revealMode?: 'flip' | 'fade';
  isMemoryMode?: boolean;
  fontFamily?: GlobalFontFamily;
  defaultCardColor?: string;
  defaultCardBackColor?: string;
}

export interface RevealGridGlobalConfig {
  buildingDefaults: Record<string, BuildingRevealGridDefaults>;
}

export interface BuildingBreathingDefaults {
  buildingId: string;
  pattern?: '4-4-4-4' | '4-7-8' | '5-5';
  visual?: 'circle' | 'lotus' | 'wave';
  color?: string;
}

export interface BreathingGlobalConfig {
  buildingDefaults: Record<string, BuildingBreathingDefaults>;
}

export interface BuildingClockDefaults {
  buildingId: string;
  format24?: boolean;
  fontFamily?: string;
  themeColor?: string;
  clockStyle?: 'modern' | 'lcd' | 'minimal';
  glow?: boolean;
}

export interface ClockGlobalConfig {
  buildingDefaults: Record<string, BuildingClockDefaults>;
}

export interface BuildingTimeToolDefaults {
  buildingId: string;
  mode?: 'timer' | 'stopwatch';
  visualType?: 'digital' | 'visual';
  duration?: number;
  selectedSound?: 'Chime' | 'Blip' | 'Gong' | 'Alert';
  themeColor?: string;
  glow?: boolean;
  fontFamily?: string;
  clockStyle?: 'modern' | 'lcd' | 'minimal';
  timerEndTrafficColor?: 'red' | 'yellow' | 'green' | null;
  timerEndTriggerRandom?: boolean;
  timerEndTriggerNextUp?: boolean;
  timerEndTriggerStationsRotate?: boolean;
}

export interface TimeToolGlobalConfig {
  buildingDefaults: Record<string, BuildingTimeToolDefaults>;
}

export interface ChecklistDefaultItem {
  id: string;
  text: string;
}

export interface BuildingChecklistDefaults {
  buildingId: string;
  items?: ChecklistDefaultItem[];
  scaleMultiplier?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface ChecklistGlobalConfig {
  buildingDefaults: Record<string, BuildingChecklistDefaults>;
}

export interface ArtsLettersAgendaPart {
  id: string;
  label: string;
}

export interface BuildingArtsLettersAgendaDefaults {
  buildingId: string;
  simpleParts?: ArtsLettersAgendaPart[];
  detailedParts?: ArtsLettersAgendaPart[];
}

export interface ArtsLettersAgendaGlobalConfig {
  buildingDefaults: Record<string, BuildingArtsLettersAgendaDefaults>;
}

export interface BuildingStationsDefaults {
  buildingId: string;
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface StationsGlobalConfig {
  buildingDefaults: Record<string, BuildingStationsDefaults>;
}

export interface BuildingSoundDefaults {
  buildingId: string;
  visual?: 'thermometer' | 'speedometer' | 'line' | 'balls';
  sensitivity?: number;
}

export interface SoundGlobalConfig {
  buildingDefaults: Record<string, BuildingSoundDefaults>;
}

export interface BuildingNoteDefaults {
  buildingId: string;
  fontSize?: number;
  bgColor?: string;
  fontFamily?: string;
  fontColor?: string;
  verticalAlign?: 'top' | 'center' | 'bottom';
}

export interface NoteGlobalConfig {
  buildingDefaults: Record<string, BuildingNoteDefaults>;
}

export interface BuildingTrafficLightDefaults {
  buildingId: string;
  active?: 'red' | 'yellow' | 'green' | null;
}

export interface TrafficLightGlobalConfig {
  buildingDefaults: Record<string, BuildingTrafficLightDefaults>;
}

export interface BuildingRandomDefaults {
  buildingId: string;
  visualStyle?: 'flash' | 'slots' | 'wheel';
  soundEnabled?: boolean;
}

export interface RandomGlobalConfig {
  buildingDefaults: Record<string, BuildingRandomDefaults>;
}

export interface BuildingDiceDefaults {
  buildingId: string;
  count?: number;
}

export interface DiceGlobalConfig {
  buildingDefaults: Record<string, BuildingDiceDefaults>;
}

export interface ScoreboardDefaultTeam {
  id: string;
  name: string;
  color?: string;
}

export interface BuildingScoreboardDefaults {
  buildingId: string;
  teams?: ScoreboardDefaultTeam[];
}

export interface ScoreboardGlobalConfig {
  buildingDefaults: Record<string, BuildingScoreboardDefaults>;
}

export interface BuildingDrawingDefaults {
  buildingId: string;
  width?: number;
  customColors?: string[];
}

export interface DrawingGlobalConfig {
  buildingDefaults: Record<string, BuildingDrawingDefaults>;
}

export interface BuildingQRDefaults {
  buildingId: string;
  defaultUrl?: string;
  qrColor?: string;
  qrBgColor?: string;
}

export interface QRGlobalConfig {
  buildingDefaults: Record<string, BuildingQRDefaults>;
}

export interface BuildingMaterialsDefaults {
  buildingId: string;
  selectedItems?: string[];
}

export interface MaterialDefinition {
  id: string;
  label: string;
  icon: string;
  color: string;
  textColor?: string;
}

export interface MaterialsPreferences {
  selectedItems?: string[];
  customMaterialSnapshots?: MaterialDefinition[];
  title?: string;
  titleFont?: string;
  hiddenMaterialIds?: string[];
}

export interface MaterialsGlobalConfig {
  customMaterials?: MaterialDefinition[];
  buildingDefaults: Record<string, BuildingMaterialsDefaults>;
  allowTeacherMaterials?: boolean;
}

export interface CalendarGlobalEvent {
  id: string;
  date: string;
  title: string;
}

export interface BuildingCalendarDefaults {
  buildingId: string;
  events: CalendarEvent[];
  googleCalendarIds?: string[];
  cachedEvents?: CalendarEvent[];
  lastProxySync?: number;
  daysVisible?: number;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface CalendarGlobalConfig {
  blockedDates: string[];
  buildingDefaults: Record<string, BuildingCalendarDefaults>;
  updateFrequencyHours?: number;
  dockDefaults?: Record<string, boolean>;
}

export interface ScheduleConfig {
  /** @deprecated Use schedules instead. */
  items: ScheduleItem[];
  schedules?: DailySchedule[];
  localEvents?: CalendarEvent[];
  isBuildingSyncEnabled?: boolean;
  lastSyncedBuildingId?: string;
  warningsFired?: Record<string, string>;
  autoLaunched?: Record<string, string>;
  warningAlert?: ScheduleWarningAlert;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  autoProgress?: boolean;
  autoScroll?: boolean;
  expandActiveItem?: boolean;
  cardColor?: string;
  cardOpacity?: number;
  rowStyle?: 'cards' | 'lines';
  settingsSelectedScheduleId?: string | null;
}

export interface CalendarConfig {
  events: CalendarEvent[];
  isBuildingSyncEnabled?: boolean;
  lastSyncedBuildingId?: string;
  daysVisible?: number;
  personalCalendarIds?: string[];
  pastEvents?: 'hide' | 'scroll';
  headerColor?: string;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface LunchMenuItem {
  name: string;
  imageUrl?: string;
}

export interface LunchMenuDay {
  hotLunch: LunchMenuItem;
  hotLunchSides: LunchMenuItem[];
  bentoBox: LunchMenuItem;
  date: string;
}

export interface LunchCountConfig {
  schoolSite:
    | 'schumann-elementary'
    | 'orono-intermediate-school'
    | 'orono-middle-school'
    | 'orono-high-school';
  cachedMenu?: LunchMenuDay | null;
  lastSyncDate?: string | null;
  isManualMode: boolean;
  manualHotLunch: string;
  manualBentoBox: string;
  roster: string[];
  assignments: Record<string, 'hot' | 'bento' | 'home' | null>;
  recipient?: string;
  syncError?: string | null;
  rosterMode?: 'class' | 'custom';
  rosterId?: string;
  rosterPoolGroupId?: string | null;
  lunchTimeHour?: string;
  lunchTimeMinute?: string;
  gradeLevel?: string;
  lastSubmittedDate?: string;
  lastSubmittedWidgetId?: string;
  lastSubmittedClasses?: string[];
  lastSubmittedDetails?: Record<
    string,
    { notes: string; extraPizza: number; sentAt?: number }
  >;
  lastSubmittedPizza?: Record<string, number>;
  lastSubmittedSends?: Record<string, { sentAt: number; notesBlank: boolean }>;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
}

export interface BuildingClassesDefaults {
  buildingId: string;
  classLinkEnabled?: boolean;
}

export interface ClassesGlobalConfig {
  buildingDefaults: Record<string, BuildingClassesDefaults>;
}

export interface ClassesConfig {
  classLinkEnabled?: boolean;
}

export interface InstructionalRoutinesConfig {
  selectedRoutineId: string | null;
  customSteps: RoutineStep[];
  favorites: string[];
  scaleMultiplier: number;
  structure?: RoutineStructure;
  audience?: RoutineAudience;
}

export interface RoutineGuideStep {
  id: string;
  text: string;
  label?: string;
  icon?: string;
  color?: string;
  imageUrl?: string;
  attachedWidget?: {
    type: WidgetType;
    label: string;
    config?: Record<string, unknown>;
  };
}

export interface RoutineGuideInfo {
  what?: string;
  why?: string;
  coreComponents?: string;
}

export interface RoutineGuideRoutine {
  id: string;
  name: string;
  gradeLevels: GradeLevel[];
  categoryIds: string[];
  icon: string;
  color: string;
  steps: RoutineGuideStep[];
  info?: RoutineGuideInfo;
}

export interface RoutineGuideCategory {
  id: string;
  label: string;
}

export type RoutineGuideFilter = string;

export interface RoutineGuideConfig {
  selectedRoutineId: string | null;
  stepIndex: number;
  view: 'step' | 'all';
  mode?: 'browse' | 'display';
  favorites?: string[];
  libraryFilter?: RoutineGuideFilter;
}

export interface RoutineGuideGlobalConfig {
  routines?: RoutineGuideRoutine[];
  categories?: RoutineGuideCategory[];
}

export interface TimeToolConfig {
  mode: 'timer' | 'stopwatch';
  visualType: 'digital' | 'visual';
  duration: number;
  elapsedTime: number;
  isRunning: boolean;
  startTime?: number | null;
  selectedSound: 'Chime' | 'Blip' | 'Gong' | 'Alert';
  timerEndVoiceLevel?: number | null;
  timerEndTrafficColor?: 'red' | 'yellow' | 'green' | null;
  timerEndTriggerRandom?: boolean;
  timerEndTriggerNextUp?: boolean;
  timerEndTriggerStationsRotate?: boolean;
  themeColor?: string;
  glow?: boolean;
  fontFamily?: string;
  clockStyle?: 'modern' | 'lcd' | 'minimal';
  adjustStepSeconds?: number;
}

export interface MiniAppItem {
  id: string;
  title: string;
  claudeReviewPendingAt?: number | null;
  html: string;
  libraryOwnerUid?: string;
  htmlFile?: MiniAppHtmlFile;
  createdAt: number;
  order?: number;
  folderId?: string | null;
  collectsResults?: boolean;
  manifest?: MiniAppManifest;
  submitCheck?: { len: number; submits: boolean };
  targets?: QuestionTargetTag[];
}

export interface MiniAppHtmlFile {
  driveFileId: string;
  bytes: number;
}

export type MiniAppQuestionType =
  'mc' | 'multi' | 'tf' | 'numeric' | 'short' | 'order' | 'other';

export interface MiniAppManifestQuestion {
  id: string;
  type: MiniAppQuestionType;
  prompt: string;
  points?: number;
}

export interface MiniAppManifest {
  questions: MiniAppManifestQuestion[];
}

export interface MiniAppAnswerKeyEntry {
  correct?: unknown;
  tolerance?: number;
  accepted?: string[];
}

export interface MiniAppAnswerKey {
  questions: Record<string, MiniAppAnswerKeyEntry>;
}

export interface MiniAppResult {
  items?: { id: string; answer: unknown; correct?: boolean; points?: number }[];
  score?: number;
  maxScore?: number;
  data?: Record<string, unknown>;
}

export interface MiniAppBestAttempt {
  score: number;
  maxScore: number;
  attemptNo: number;
  gradedBy: 'server' | 'app';
  items?: { id: string; correct: boolean; by: 'server' | 'app' }[];
}

export interface GlobalMiniAppItem extends MiniAppItem {
  buildings: string[];
  gradeLevels?: GradeLevel[];
}

export interface MiniAppConfig {
  activeApp: MiniAppItem | null;
  activeAppUnsaved?: boolean;
  libraryViewMode?: 'grid' | 'list';
  /**
   * @deprecated Pre-unification memory, written as ClassLink class
   * `sourcedId`s. Read as a fallback (via `mapLegacyClassIdsToRosterIds`) to
   * seed the picker only when `lastRosterIdsByAppId` is absent; never written
   * by new code.
   */
  lastClassIdsByAppId?: Record<string, string[]>;
  lastRosterIdsByAppId?: Record<string, string[]>;
  /**
   * @deprecated The per-assignment Submissions toggle was removed when
   * `assignment-modes` shipped — Mini App's submission behavior is now
   * driven by the org-wide admin setting (see `getAssignmentMode`). New
   * code never writes this field; preserved on the type only for legacy
   * configs that may still carry it. Will be removed in a future major.
   */
  lastSubmissionsEnabledByAppId?: Record<string, boolean>;
}

export interface MiniAppSession
  extends
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string;
  appId: string;
  appTitle: string;
  appHtml: string;
  appHtmlFile?: MiniAppHtmlFile;
  appInContent?: boolean;
  teacherUid: string;
  assignmentName: string;
  status: 'active' | 'ended';
  createdAt: number;
  endedAt?: number;
  classIds?: string[];
  rosterIds?: string[];
  removedClasses?: { classIds: string[]; periodNames: string[] };
  submissionsEnabled?: boolean;
  mode?: AssignmentMode;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  individualTargeting?: boolean;
  assignmentId?: string;
  resultsVersion?: 2;
  studentResultsShown?: true;
  attemptLimit?: number | null;
  showCorrectAnswers?: boolean;
  summaryHidden?: true;
  manifest?: MiniAppManifest;
  scoreVisibility?: QuizScoreVisibility;
  scorePublishedAt?: number;
}

export interface PublishedMiniAppResult {
  studentUid: string;
  visibility: Exclude<QuizScoreVisibility, 'none'>;
  publishedAt: number;
  score?: number;
  maxScore?: number;
  gradedBy?: 'server' | 'app';
  correctCount?: number;
  gradedCount?: number;
  items?: {
    id: string;
    prompt: string;
    answer: unknown;
    correct: boolean | null;
    correctAnswer?: string;
  }[];
  details?: Record<string, unknown>;
}

export interface MiniAppSubmission extends StaffResponseFields {
  submittedAt: number;
  studentUid: string;
  payload: Record<string, unknown>;
  attemptCount?: number;
  best?: MiniAppBestAttempt | null;
  lastSubmittedAt?: number;
}

export interface PdfItem {
  id: string;
  name: string;
  storageUrl: string;
  storagePath: string;
  size: number;
  uploadedAt: number;
  order?: number;
  pageStrokes?: PdfPageStroke[];
  sourceKey?: string;
}

export interface GlobalPdfItem extends PdfItem {
  buildings?: string[];
  createdAt?: number;
}

export interface PdfGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

export interface BreathingConfig {
  pattern: '4-4-4-4' | '4-7-8' | '5-5';
  visual: 'circle' | 'lotus' | 'wave';
  color: string;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
}

export type MathToolType =
  | 'ruler-in'
  | 'ruler-cm'
  | 'protractor'
  | 'number-line'
  | 'base-10'
  | 'fraction-tiles'
  | 'geoboard'
  | 'pattern-blocks'
  | 'algebra-tiles'
  | 'coordinate-plane'
  | 'calculator';

export type MathToolGradeLevels = Record<MathToolType, GradeLevel[]>;

export interface MathToolsGlobalConfig {
  toolGradeLevels?: Partial<MathToolGradeLevels>;
  dpiCalibration?: number;
}

export interface MathToolsConfig {
  dpiCalibration?: number;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
}

export type NumberLineMode = 'integers' | 'decimals' | 'fractions';

export interface PlaceValueBlock {
  id: string;
  type: '1' | '10' | '100' | '1000';
  x: number;
  y: number;
}

export interface MathToolConfig {
  toolType: MathToolType;
  pixelsPerInch?: number;
  rulerUnits?: 'in' | 'cm' | 'both';
  numberLineMode?: NumberLineMode;
  numberLineMin?: number;
  numberLineMax?: number;
  rotation?: number;
  fractionDenominator?: number;
  calcDisplay?: string;
  calcExpression?: string;
  stickerMode?: boolean;
  stickerPiece?: string;
  placeValueBlocks?: PlaceValueBlock[];
  placeValueColumns?: string[];
}

export interface PdfPageStroke {
  page: number;
  color: string;
  width: number;
  points: Point[];
}

export interface PdfConfig {
  activePdfId: string | null;
  activePdfUrl: string | null;
  activePdfName: string | null;
  pageStrokes?: Record<string, PdfPageStroke[]>;
}

export interface MaterialsConfig {
  selectedItems: string[];
  activeItems: string[];
  title?: string;
  titleFont?: string;
  titleColor?: string;
  customMaterialSnapshots?: MaterialDefinition[];
}

export interface CatalystRoutine {
  id: string;
  title: string;
  icon?: string;
  buttonColor?: string;
  iconColor?: string;
  imageUrl?: string;
  description?: string;
  widgets: Omit<WidgetData, 'id'>[];
  createdAt: number;
}

export interface CatalystSet {
  id: string;
  title: string;
  imageUrl?: string;
  description?: string;
  routines: CatalystRoutine[];
  createdAt: number;
}

export type CatalystConfig = {
  initialSetId?: string;
};

export interface CatalystGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

export interface CatalystInstructionConfig {
  routineId: string;
  stepIndex: number;
  title?: string;
  instructions?: string;
}

export interface CatalystVisualConfig {
  routineId: string;
  stepIndex: number;
  title?: string;
  icon?: string;
  category?: string;
}

export interface StickerConfig {
  url?: string;
  icon?: string;
  color?: string;
  label?: string;
  rotation?: number;
  size?: number;
}

export interface StickerBookConfig {
  uploadedUrls?: string[];
  favorites?: string[];
  stickerOrder?: string[];
  // No appearance fields: the sticker face reads no Surface or Typography config.
}

export interface GlobalSticker {
  url: string;
  gradeLevels?: GradeLevel[];
}

export interface StickerGlobalConfig {
  globalStickers?: (string | GlobalSticker)[];
}

export interface FurnitureItem {
  id: string;
  type:
    | 'desk'
    | 'table-rect'
    | 'table-round'
    | 'table-kidney'
    | 'table-trapezoid'
    | 'couch'
    | 'beanbag'
    | 'computer'
    | 'teacher-desk'
    | 'rug'
    | 'bookshelf'
    | 'cubbies'
    | 'cabinet'
    | 'counter'
    | 'sink'
    | 'board'
    | 'door'
    | 'window';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  label?: string;
  seats?: number;
}

export type SeatingChartTemplate = 'freeform' | 'rows' | 'horseshoe' | 'pods';

export interface BuildingSeatingChartDefaults {
  buildingId: string;
  rosterMode?: 'class' | 'custom';
}

export interface SeatingChartGlobalConfig {
  buildingDefaults?: Record<string, BuildingSeatingChartDefaults>;
}

export interface SeatingChartConfig {
  furniture: FurnitureItem[];
  assignments: Record<string, string>;
  gridSize: number;
  rosterMode?: 'class' | 'custom';
  names?: string;
  rosterId?: string;
  rosterPoolGroupId?: string | null;
  template?: SeatingChartTemplate;
  templateColumns?: number;
  savedPlans?: SeatingPlan[];
  activePlanId?: string | null;
  seatingRules?: SeatingChartRules;
  room?: { w: number; h: number };
  frontSide?: RoomFrontSide;
  assignmentsByClass?: Record<string, Record<string, string>>;
  showPhotos?: boolean;
  savedRooms?: SavedSeatingRoom[];
}

export type RoomFrontSide = 'top' | 'right' | 'bottom' | 'left';

export interface SavedSeatingRoom {
  id: string;
  name: string;
  room: { w: number; h: number };
  frontSide?: RoomFrontSide;
  furniture: FurnitureItem[];
  savedAt: number;
}

export interface SeatingChartRules {
  keepApart?: { a: string; b: string }[];
  frontSeat?: string[];
}

export interface SeatingPlan {
  id: string;
  name: string;
  assignments: Record<string, string>;
  rosterId?: string;
}

export interface NotebookSection {
  title: string;
  startIndex: number;
  pageCount: number;
}

export interface NotebookItem {
  id: string;
  title: string;
  pageUrls: string[];
  pagePaths: string[];
  assetUrls?: string[];
  createdAt: number;
  sections?: NotebookSection[];
  objectLinks?: NotebookObjectLink[];
  hiddenPages?: number[];
}

export interface NotebookObjectLink {
  id: string;
  objectId: string;
  sourcePage: number;
  targetPage: number;
  xFrac: number;
  yFrac: number;
  wFrac: number;
  hFrac: number;
}

export interface PlacedNotebookAsset {
  id: string;
  notebookId: string;
  page: number;
  url: string;
  xFrac: number;
  yFrac: number;
  wFrac: number;
}

export interface SmartNotebookConfig {
  activeNotebookId: string | null;
  activeNotebookOwnerUid?: string | null;
  storageLimitMb?: number;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  libraryDisplayMode?: 'cards' | 'list';
  placedAssets?: PlacedNotebookAsset[];
}

export interface SharedNotebook {
  title: string;
  pageUrls: string[];
  assetUrls?: string[];
  sections?: NotebookSection[];
  objectLinks?: NotebookObjectLink[];
  hiddenPages?: number[];
  originalAuthor: string;
  sharedAt: number;
}

export interface BuildingSmartNotebookDefaults {
  buildingId: string;
  storageLimitMb?: number;
  // No appearance defaults (cardColor/cardOpacity/fontFamily/fontColor):
  // SmartNotebook renders image/SVG pages and does not theme any surface or
  // text, so per-building appearance defaults would set values the widget
  // never reads. Those fields stay user-level only — see SmartNotebookConfig.
}

export interface SmartNotebookGlobalConfig {
  buildingDefaults?: Record<string, BuildingSmartNotebookDefaults>;
}

export interface RecessGearConfig {
  linkedWeatherWidgetId?: string | null;
  useFeelsLike?: boolean;
}

export interface QuizAnswerImage {
  text: string;
  url: string;
}

export interface QuizImageOnlyAnswer {
  text: string;
  alt?: string;
}

export type QuizQuestionType =
  | 'MC'
  | 'FIB'
  | 'Matching'
  | 'Ordering'
  | 'MA'
  | 'Categorize'
  | 'free-response';

export function isFreeResponseType(type: QuizQuestionType): boolean {
  return type === 'free-response';
}

export type QuizStimulusType =
  | 'image'
  | 'pdf'
  | 'audio'
  | 'video'
  | 'youtube'
  | 'gdoc-embed'
  | 'text'
  | 'word-bank'
  | 'calculator';

export type QuizCalculatorKind = 'graphing' | 'scientific' | 'four-function';

export interface QuizStimulus {
  id: string;
  type: QuizStimulusType;
  url: string;
  driveFileId?: string;
  text?: string;
  label: string;
  playLimit?: number;
  readAloudText?: string;
  readAloudSource?: 'pdf-text' | 'ocr' | 'edited' | 'text';
  calculator?: QuizCalculatorKind;
  calculatorSwitch?: boolean;
  tabLabel?: string;
  alt?: string;
  wordBankColumns?: 1 | 2 | 3;
  placement?: QuizStimulusPlacement;
  paperPlacement?: QuizStimulusPaperPlacement;
  passage?: QuizPassage;
}

export type QuizPassageBlock =
  | { id: string; kind: 'heading'; text: string }
  | { id: string; kind: 'paragraph'; text: string }
  | {
      id: string;
      kind: 'image';
      url: string;
      driveFileId?: string;
      alt?: string;
    };

export interface QuizPassage {
  title?: string;
  byline?: string;
  numbered?: boolean;
  readAloud?: boolean;
  blocks: QuizPassageBlock[];
}

export interface QuizPassageRef {
  stimulusId: string;
  from: number;
  to: number;
}

export type QuizStimulusPaperPlacement = 'question' | 'resource';

export type QuizStimulusPlacement = 'panel' | 'inline';

export type FibBlankType = 'typed' | 'dropdown' | 'drag';

export interface QuestionAudio {
  driveFileId: string;
  durationSec: number;
  mimeType: string;
  playLimit?: number;
}

export interface CalcVariable {
  name: string;
  min: number;
  max: number;
  decimals: number;
}

export type CalcTolerance =
  { kind: 'relative'; percent: number } | { kind: 'absolute'; amount: number };

export interface CalcSpec {
  seed: string;
  variables: CalcVariable[];
  formula: string;
  tolerance: CalcTolerance;
  roundTo?: number;
  unit?: string;
  modifiedAnswer?: string;
  level2Answer?: string;
}

export interface QuizModifiedLevel2 {
  text?: string;
  stimulusIds?: string[];
  promptAudio?: QuestionAudio;
  answer?: string;
  rubricSnapshot?: Rubric;
  rubricId?: string;
}

export interface QuizQuestion {
  id: string;
  timeLimit: number;
  text: string;
  modifiedText?: string;
  modifiedStimulusIds?: string[];
  modifiedPromptAudio?: QuestionAudio;
  modifiedLevel2?: QuizModifiedLevel2;
  promptAudio?: QuestionAudio;
  type: QuizQuestionType;
  correctAnswer: string;
  incorrectAnswers: string[];
  alternateAnswers?: string[];
  blankAlternates?: { answers: string[] }[];
  explanation?: string;
  optionExplanations?: Record<string, string>;
  dok?: 1 | 2 | 3 | 4;
  blankType?: FibBlankType;
  blankChoices?: { choices: string[] }[];
  wordBank?: string[];
  wordBankReuse?: boolean;
  optionOrder?: number[];
  paperOwnTest?: boolean;
  keepOptionOrder?: boolean;
  needsKey?: boolean;
  points?: number;
  sourceLabel?: string;
  matchingDistractors?: string[];
  categories?: string[];
  orderingImages?: string[];
  answerImages?: QuizAnswerImage[];
  matchingTermImages?: QuizAnswerImage[];
  imageOnlyAnswers?: QuizImageOnlyAnswer[];
  allowPartialCredit?: boolean;
  extraPickScoring?: boolean;
  partGroup?: string;
  needsPartA?: boolean;
  orderingCredit?: 'position';
  selectCount?: number;
  passageRef?: QuizPassageRef;
  teacherScored?: boolean;
  placeholder?: string;
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  noSpellCheck?: boolean;
  answerKeyboard?: AnswerKeyboard;
  calc?: CalcSpec;
  calcValues?: Record<string, number>;
  partGateClosed?: boolean;
  paperBoxSize?: PaperBoxSize;
  paperBoxStyle?: PaperBoxStyle;
  paperBoxImage?: PaperSheetStimulus;
  rubricId?: string;
  rubricSnapshot?: Rubric;
  rubricVisibleToStudents?: boolean;
  modifiedRubricId?: string;
  modifiedRubricSnapshot?: Rubric;
  stimulusIds?: string[];
  districtItemId?: string;
  recording?: RecordingConfig;
  targets?: QuestionTargetTag[];
}

export type StandardSubject =
  | 'ela'
  | 'social-studies'
  | 'math'
  | 'science'
  | 'pe-health'
  | 'art'
  | 'music'
  | 'world-language';

export interface StandardBenchmark {
  id: string;
  set: string;
  subject: StandardSubject;
  code: string;
  grade: string;
  strand: string;
  standard: string;
  text: string;
  searchText: string;
  standardCode?: string;
  standardTitle?: string;
}

export type LearningTargetKind = 'standard' | 'plc' | 'personal';

export interface LearningTarget {
  id: string;
  code?: string;
  label: string;
  standardIds?: string[];
  grades?: string[];
  subject?: string;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const LEARNING_TARGET_LIST_CAP = 1000;

export interface LearningTargetList {
  targets: LearningTarget[];
  masteryCutoffs?: { proficient: number; approaching: number };
  updatedAt: number;
}

export interface QuestionTargetTag {
  id: string;
  kind: LearningTargetKind;
  ownerId?: string;
  code?: string;
  label: string;
  standardIds?: string[];
  parentId?: string;
  parentLabel?: string;
}

export const QUESTION_BANK_SIZE_WARN = 200;
export const QUIZ_ASSIGNMENT_POOL_CAP = 150;

export interface ImportSource {
  system: 'schoology';
  kind: 'testQuiz' | 'assessment' | 'questionBank';
  itemId: string;
  sectionId?: string;
  collectionId?: string;
  importedAt: number;
}

export interface QuestionBankData {
  id: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  targets?: QuestionTargetTag[];
  language?: string;
  source?: ImportSource;
  createdAt: number;
  updatedAt: number;
}

export interface QuestionBankSyncLinkage {
  groupId: string;
  plcIds: string[];
}

export interface QuestionBankMetadata {
  id: string;
  title: string;
  driveFileId: string;
  questionCount: number;
  folderId?: string | null;
  libraryFolderId?: string | null;
  order?: number;
  searchText?: string;
  targetIds: string[];
  targetCounts: Record<string, number>;
  sync?: QuestionBankSyncLinkage;
  sourceKey?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SyncedQuestionBank {
  id: string;
  ownerUid: string;
  plcIds: string[];
  version: number;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  targets?: QuestionTargetTag[];
  language?: string;
  questionCount: number;
  targetIds: string[];
  targetCounts: Record<string, number>;
  createdAt: number;
  updatedAt: number;
  districtItemId?: string;
}

export interface PlcQuestionBankEntry {
  id: string;
  title: string;
  questionCount: number;
  syncGroupId: string;
  targetIds: string[];
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface QuizBankSlot {
  id: string;
  bankId: string;
  syncGroupId?: string;
  syncOwnerUid?: string;
  bankTitle: string;
  mode: 'selected' | 'random';
  questionIds?: string[];
  count?: number;
  targetFilter?: string[];
  dokFilter?: number[];
  points?: number;
  stimulusIds?: string[];
  districtItemId?: string;
  dealing?: 'random' | 'balanced';
}

export interface QuizOrderEntry {
  kind: 'question' | 'slot' | 'section';
  id: string;
}

export interface QuizSection {
  id: string;
  title: string;
  directions?: string;
  chooseCount?: number;
  stopAfter?: boolean;
  keepOrder?: boolean;
  notScored?: boolean;
  awardPoints?: number;
}

export interface QuizPartsOpen {
  all?: number;
  periods?: Record<string, number>;
  students?: Record<string, number>;
}

export interface QuizSessionSection extends QuizSection {
  questionIds: string[];
  partGroups?: Record<string, string>;
}

export interface QuizCountedChoices {
  attempt: number;
  bySection: Record<string, string[]>;
  revived?: string[];
}

export interface QuizSessionBankSlot {
  id: string;
  count: number;
  points: number;
  poolQuestionIds: string[];
  position: number;
  dealing?: 'balanced';
}

export type RecordingPrepExpiry =
  'auto-start' | 'auto-advance' | 'armed' | 'unanswered';

export interface RecordingConfig {
  prepSeconds: number;
  limitSeconds: number;
  prepExpiry: RecordingPrepExpiry;
  takeLimit: number | null;
  priorTimeLimit?: number;
  mode?: RecordingResponseMode;
  explainAloud?: boolean;
  review?: boolean;
  startingPage?: WhiteboardStartingPage;
}

export type RecordingResponseMode = 'audio' | 'whiteboard';

export type WhiteboardShapeKind =
  'triangle' | 'rectangle' | 'circle' | 'polygon';

export type WhiteboardStartingPattern =
  | { kind: 'blank' }
  | { kind: 'grid' }
  | { kind: 'lines' }
  | { kind: 'dots' }
  | {
      kind: 'coordinate-plane';
      xMin: number;
      xMax: number;
      yMin: number;
      yMax: number;
    }
  | { kind: 'number-line'; min: number; max: number; step: number }
  | { kind: 'shape'; shape: WhiteboardShapeKind; sides?: number };

export interface WhiteboardStartingImage {
  driveFileId: string;
  url: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface WhiteboardPlacedImage extends WhiteboardStartingImage {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WhiteboardInkStroke {
  color: string;
  size: number;
  points: number[];
}

export interface WhiteboardStartingPage {
  pattern: WhiteboardStartingPattern;
  image?: WhiteboardStartingImage;
  images?: WhiteboardPlacedImage[];
  ink?: WhiteboardInkStroke[];
}

export type TakeMicState = 'on' | 'denied' | 'unavailable';

export interface GradeResult {
  isCorrect: boolean;
  pointsEarned: number;
  pointsMax: number;
  state: GradeState;
  excused?: boolean;
  autoPointsEarned?: number;
}

export type GradeState = 'scored' | 'awaiting-grade' | 'not-attempted';

export type PaperSheetTemplate =
  | {
      kind: 'coordinate-grid';
      quadrants: 1 | 4;
      min: number;
      max: number;
      step: number;
      showNumbers: boolean;
    }
  | { kind: 'number-line'; min: number; max: number; step: number }
  | { kind: 'graph-paper'; heightMm: number }
  | { kind: 'lined'; heightMm: number }
  | { kind: 'blank-box'; heightMm: number };

export interface PaperSheetStimulus {
  id: string;
  label: string;
  source: 'image' | 'template';
  driveFileId?: string;
  url?: string;
  widthPx?: number;
  heightPx?: number;
  template?: PaperSheetTemplate;
  caption?: string;
  page?: number;
}

export interface QuizData {
  id: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  source?: ImportSource;
  createdAt: number;
  updatedAt: number;
}

export interface QuizMetadataSyncLinkage {
  groupId: string;
  lastSyncedVersion: number;
}

export interface QuizMetadata {
  id: string;
  title: string;
  claudeReviewPendingAt?: number | null;
  driveFileId: string;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
  folderId?: string | null;
  sync?: QuizMetadataSyncLinkage;
  searchText?: string;
  needsKeyCount?: number;
  behavior?: QuizBehaviorSettings;
  order?: number;
  translations?: Record<string, QuizTranslationIndexEntry>;
  language?: string;
  sourceKey?: string;
  districtOrigin?: string[];
  districtLinkedItemId?: string;
}

export interface QuizTranslationIndexEntry {
  driveFileId: string;
  reviewedCount: number;
  staleCount: number;
  questionCount: number;
  sourceHashes: Record<string, string>;
  updatedAt: number;
}

export type QuizSessionStatus = 'waiting' | 'active' | 'paused' | 'ended';
export type QuizSessionMode = 'teacher' | 'auto' | 'student' | 'game';
export type QuizWidgetKind = 'quiz' | 'review';

export type FocusLevel = 'monitor' | 'redirect' | 'lock';

export interface BaseSessionOptions {
  tabWarningsEnabled?: boolean;
  tabAwayLimitSeconds?: number;
  tabAwayAutoSubmit?: boolean;
  blockCopyPaste?: boolean;
  blockPrint?: boolean;
  focusLevel?: FocusLevel;
  requireSchoolProfile?: boolean;
  showResultToStudent?: boolean;
  showCorrectAnswerToStudent?: boolean;
  showCorrectOnBoard?: boolean;
  showLearningTargets?: boolean;
  shuffleQuestions?: boolean;
  shuffleAnswerOptions?: boolean;
}

export interface QuizSessionOptions extends BaseSessionOptions {
  showExplanations?: boolean;
  speedBonusEnabled?: boolean;
  streakBonusEnabled?: boolean;
  showPodiumBetweenQuestions?: boolean;
  soundEffectsEnabled?: boolean;
  tabWarningThreshold?: number | 'off';
  readAloudAll?: boolean;
  handRaiseEnabled?: boolean;
  showScoreOnSubmit?: boolean;
  showRightWrongOnSubmit?: boolean;
  showPreviousAnswers?: boolean;
  showPreviousVerdicts?: boolean;
  allowPreviousAnswerCopy?: boolean;
  resultsProtection?: ResultsProtection | null;
  timeLimitMinutes?: number | null;
  boardRankLimit?: ReviewBoardRankLimit;
  allowStimulusQuotes?: boolean;
}

export type GameClockStamp = number | { toMillis: () => number };

export interface QuizGameState {
  points: number;
  streak: number;
  answered: number;
  correct: number;
  firstTry: Record<string, boolean>;
  lastCorrect: Record<string, boolean>;
  last: {
    questionId: string;
    answer: string;
    isCorrect: boolean;
    points: number;
    speedBonus: number;
    firstTry: boolean;
    at: number;
  } | null;
}

export type ReviewBoardRankLimit = 5 | 10 | 'all';

export interface ReviewLaunchSettings {
  sessionMode: 'teacher' | 'auto' | 'game';
  sessionOptions: QuizSessionOptions;
  gameMinutes?: number;
}

export type AccentSetId = 'es' | 'fr' | 'de' | 'it' | 'pt';

export type AnswerKeyboard = 'math' | AccentSetId;

export interface QuizBehaviorSettings {
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  attemptLimit: number | null;
  finalScore?: 'latest' | 'highest' | 'average';
}

export interface QuizPublicQuestion {
  id: string;
  type: QuizQuestion['type'];
  text: string;
  promptAudio?: QuestionAudio;
  modifiedText?: string;
  modifiedStimulusIds?: string[];
  modifiedPromptAudio?: QuestionAudio;
  modifiedLevel2?: Omit<QuizModifiedLevel2, 'answer' | 'rubricId'>;
  timeLimit: number;
  choices?: string[];
  keepOptionOrder?: boolean;
  blankCount?: number;
  blankType?: Exclude<FibBlankType, 'typed'>;
  blankChoices?: { choices: string[] }[];
  wordBank?: string[];
  wordBankReuse?: boolean;
  matchingLeft?: string[];
  matchingRight?: string[];
  orderingItems?: string[];
  categories?: string[];
  categoryCards?: string[];
  categoryCardImages?: string[];
  orderingImages?: string[];
  partGroup?: string;
  needsPartA?: boolean;
  selectCount?: number;
  passageRef?: QuizPassageRef;
  teacherScored?: boolean;
  choiceImages?: string[];
  matchingLeftImages?: string[];
  matchingRightImages?: string[];
  imageOnlyAnswers?: QuizImageOnlyAnswer[];
  placeholder?: string;
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  noSpellCheck?: boolean;
  answerKeyboard?: AnswerKeyboard;
  calcVariables?: CalcVariable[];
  calcSeed?: string;
  calcUnfilled?: QuizPublicQuestion;
  points?: number;
  rubricSnapshot?: Rubric;
  rubricHidden?: boolean;
  modifiedRubricSnapshot?: Rubric;
  stimulusIds?: string[];
  recording?: RecordingConfig;
  targets?: QuestionTargetTag[];
  localized?: Record<string, LocalizedQuestionStrings>;
}

export interface QuestionTranslation {
  text: string;
  answer?: string;
  choices?: string[];
  matchingLeft?: string[];
  matchingRight?: string[];
  matchingDistractors?: string[];
  orderingItems?: string[];
  categories?: string[];
  categoryCards?: string[];
  placeholder?: string;
  rubricSnapshot?: Rubric;
}

export interface QuizTranslation {
  locale: string;
  title: string;
  questions: Record<string, QuestionTranslation>;
  sourceHashes: Record<string, string>;
  reviewedQuestionIds: string[];
  model: string;
  generatedAt: number;
  updatedAt: number;
}

export interface LocalizedQuestionStrings {
  text: string;
  choices?: string[];
  matchingLeft?: string[];
  matchingRight?: string[];
  orderingItems?: string[];
  categories?: string[];
  categoryCards?: string[];
  placeholder?: string;
  rubricSnapshot?: Rubric;
}

export interface QuizLeaderboardEntry {
  pin?: string;
  studentUid?: string;
  name?: string;
  score: number;
  rank: number;
}

export type AssignmentAudience = 'students' | 'staff';

export interface AudienceSessionFields {
  audience?: AssignmentAudience;
  plModuleId?: string;
  plPartId?: string;
}

export interface StaffResponseFields {
  staffEmail?: string;
  staffName?: string;
}

export interface SubLaunchedSessionFields {
  launchedBy?: { uid: string; email: string; shareId: string };
  subMonitorUids?: string[];
  subMonitorUntil?: number;
}

export type AssignmentKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing'
  | 'activity-wall';

export type PeriodAccessState = 'closed' | 'open' | 'paused';

export interface PeriodAccess {
  state: PeriodAccessState;
  openAt: number | null;
  closeAt: number | null;
  bellPeriodId: string | null;
  verified: boolean;
  label: string;
  rosterId?: string;
  pausedAt?: number;
  closedAt?: number | null;
  openedAt?: number | null;
  pauseSpans?: PauseSpan[];
}

export type AccessMode = 'assessment' | 'assignment';

export interface SessionWorkKindFields {
  workKind?: WorkKind;
}

export interface PeriodAccessSessionFields {
  accessMode?: AccessMode;
  periodAccess?: Record<string, PeriodAccess>;
  studentAccess?: Record<string, number>;
  studentAccessFrom?: Record<string, number>;
  studentLetIn?: Record<string, { at: number; until: number }>;
  pausedAt?: number;
  dueLocks?: boolean;
  reopenedFor?: string[];
  passHold?: PassHold | null;
  studentTimes?: boolean;
  absentUntil?: Record<string, number>;
  pausedStudents?: Record<string, number>;
}

export interface PassHold {
  until: number;
  students: Record<string, HeldPass>;
}

export interface HeldPass {
  from: number | null;
  until: number;
}

export interface PauseSpan {
  from: number;
  to: number;
}

export interface QuizSession
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string;
  passwordAll?: boolean;
  passwordStudents?: Record<string, true>;
  passwordPassed?: Record<string, true>;
  manualDue?: boolean;
  assignmentId: string;
  quizId: string;
  hasStudentVersions?: boolean;
  quizTitle: string;
  teacherUid: string;
  plcId?: string;
  syncGroupId?: string;
  plcLinkedAt?: number;
  status: QuizSessionStatus;
  pauseSpans?: PauseSpan[];
  sessionMode: QuizSessionMode;
  widgetKind?: QuizWidgetKind;
  currentQuestionIndex: number;
  startedAt: number | null;
  endedAt: number | null;
  autoProgressAt?: number | null;
  code: string;
  allowAnonymousJoin?: boolean;
  totalQuestions: number;
  publicQuestions: QuizPublicQuestion[];
  questionsInContent?: boolean;
  quizTitleLocalized?: Record<string, string>;
  completenessModel?: number;
  mediaResponseEnabled?: boolean;
  whiteboardResponseEnabled?: boolean;
  stimuli?: QuizStimulus[];
  readAloudAll?: boolean;
  handRaiseEnabled?: boolean;
  language?: string;

  readAloudTextByStimulusId?: Record<string, string>;
  readAloud?: QuizReadAloudManifest;
  bankSlots?: QuizSessionBankSlot[];
  sections?: QuizSessionSection[];
  partsOpen?: QuizPartsOpen;

  ltiNrps?: boolean;

  tabWarningsEnabled?: boolean;
  tabWarningThreshold?: number | 'off';
  tabAwayLimitSeconds?: number;
  tabAwayAutoSubmit?: boolean;
  blockCopyPaste?: boolean;
  blockPrint?: boolean;
  focusLevel?: FocusLevel;
  requireSchoolProfile?: boolean;
  allowStimulusQuotes?: boolean;
  allowStimulusHighlights?: boolean;
  allowLineReader?: boolean;
  allowCrossOut?: boolean;
  recapAllOptions?: boolean;
  inputSignals?: boolean;
  orderingList?: boolean;
  stimulusTabs?: boolean;
  reviewStep?: boolean;
  showResultToStudent?: boolean;
  showCorrectAnswerToStudent?: boolean;
  showCorrectOnBoard?: boolean;
  showLearningTargets?: boolean;
  showExplanations?: boolean;
  showScoreOnSubmit?: boolean;
  showRightWrongOnSubmit?: boolean;
  showPreviousAnswers?: boolean;
  showPreviousVerdicts?: boolean;
  allowPreviousAnswerCopy?: boolean;
  answerPoints?: boolean;
  extraPickScoring?: boolean;
  timeLimitMinutes?: number | null;
  revealedAnswers?: Record<string, string>;

  speedBonusEnabled?: boolean;
  streakBonusEnabled?: boolean;
  showPodiumBetweenQuestions?: boolean;
  boardRankLimit?: ReviewBoardRankLimit;
  soundEffectsEnabled?: boolean;
  shuffleQuestions?: boolean;
  shuffleAnswerOptions?: boolean;
  questionPhase?: 'answering' | 'reviewing';
  pauseMessage?: string;
  liveLeaderboard?: QuizLeaderboardEntry[];

  gameDurationMs?: number;
  gameEndsAt?: GameClockStamp;
  gamePausedAt?: GameClockStamp | null;
  gameAddedMs?: number;

  periodNames?: string[];

  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  classIds?: string[];
  rosterIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  removedClasses?: { classIds: string[]; periodNames: string[] };

  attemptLimit?: number | null;

  mode?: AssignmentMode;
  scoreVisibility?: QuizScoreVisibility;
  writtenReturnMode?: WrittenReturnMode;
  paperWrittenQuestionIds?: string[];
  protection?: ResultsProtection;
  scorePublishedAt?: number;
  classroomAttachment?: ClassroomAttachmentLink;
  classroomAttachments?: ClassroomAttachmentLink[];
  ltiAttachment?: LtiAttachmentLink;
  ltiToolColumn?: boolean;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  individualTargeting?: boolean;
}

export interface ClassroomAttachmentLink {
  attachmentId: string;
  courseId: string;
  itemId: string;
  maxPoints: number;
  attachedAt?: number;
  ownsCourseWork?: boolean;
}

export interface LtiAttachmentLink {
  resourceLinkId: string;
  contextId?: string;
}

export type UnrespondedReason =
  | 'passed'
  | 'expired'
  | 'abandoned'
  | 'capture-unavailable'
  /** A paper bubble row the reader could not trust and the teacher left unresolved. */
  | 'paper-unclear'
  /** A whiteboard question stayed behind the portrait-orientation gate. */
  | 'device-gated';

export type ArtifactSlot = 'primary' | 'addendum';
export type ArtifactKind =
  | 'text'
  | 'audio'
  | 'video'
  | 'whiteboard'
  /** A cropped paper answer box, uploaded by the teacher at import. */
  | 'handwriting'
  /** A whole scanned sheet page, straightened, kept at import (`paper-kept-pages`); id `pg_{scanId}_{page}`. */
  | 'paper-page';
export type ArtifactUploadState = 'pending' | 'uploaded' | 'failed';

export interface ResponseArtifact {
  id: string;
  slot: ArtifactSlot;
  kind: ArtifactKind;
  text?: string;
  storagePath?: string;
  mimeType?: string;
  bytes?: number;
  durationMs?: number;
  uploadState: ArtifactUploadState;
  part?: WhiteboardArtifactPart;
  teacherUpload?: true;
}

export type WhiteboardArtifactPart = 'picture' | 'log';

export interface QuizResponseAnswer {
  questionId: string;
  answer: string;
  answeredAt: number;
  isCorrect?: boolean;
  earnedPoints?: number;
  possiblePoints?: number;
  rightPicks?: string[];
  speedBonus?: number;
  status?: 'draft' | 'submitted';
  unresponded?: UnrespondedReason;
  takeIndex?: number;
  artifacts?: ResponseArtifact[];
  noticeAckedAt?: number;
  timedOutUnderMinimum?: true;
  timedOut?: true;
  locale?: string;
  micState?: TakeMicState;
  paperScanId?: string;
  paperTranscript?: PaperTranscriptState;
}

export type PaperBoxSize = 'S' | 'M' | 'L' | 'full' | PaperBoxPages | number;

export type PaperBoxPages = 'pages-2' | 'pages-3' | 'pages-4';

export type PaperBoxStyle =
  'lines' | 'blank' | 'graph' | 'coordinate' | 'image';

export type PaperTranscriptState = 'pending' | 'done' | 'blank' | 'image';

export type PaperPrivateStatus =
  'pending' | 'done' | 'failed' | 'blank' | 'over-quota' | 'image';

export interface PaperPrivateAnswer {
  scanId: string;
  status: PaperPrivateStatus;
  rawTranscript?: string;
  uncertainSpans?: { start: number; end: number }[];
  illegibleCount?: number;
  attempts: number;
  lastError?: string;
  charged: boolean;
  editedBy?: string;
  editedAt?: number;
  newerScan?: { scanId: string; page: number; state: 'ink' | 'blank' };
  noTranscript?: true;
  updatedAt: number;
}

export type WrittenReturnMode = 'handwriting' | 'typed' | 'both';

export type PaperTranscriptionJobStatus =
  'queued' | 'running' | 'done' | 'failed' | 'over-quota' | 'superseded';

export interface PaperTranscriptionJob {
  sessionId: string;
  responseKey: string;
  scanId: string;
  page: number;
  boxes: { questionId: string; storagePath: string }[];
  status: PaperTranscriptionJobStatus;
  attempt: number;
  leaseUntil?: number;
  charged: boolean;
  createdAt: number;
  updatedAt: number;
}

export function isAnswerSubmitted(a: QuizResponseAnswer): boolean {
  return a.status !== 'draft';
}

export type QuizResponseStatus = 'joined' | 'in-progress' | 'completed';

export type ArtifactArchiveStatus =
  | 'syncing'
  | 'archived'
  | 'failed'
  /** Terminal: archival gave up, so the sweep stops retrying and stops mailing. */
  | 'lost'
  | 'deleting'
  | 'deleted'
  | 'delete-failed'
  /** A paper answer crop held in Storage until the teacher connects Drive. */
  | 'awaiting-drive';

export interface ArtifactArchiveEntry {
  driveFileId?: string;
  archiveStatus: ArtifactArchiveStatus;
  archiveStartedAt?: number;
  lastAttemptAt?: number;
  attemptCount?: number;
  archivedAt?: number;
  archiveError?: string;
  storageCleanupPending?: boolean;
  deletedAt?: number;
  deletedBy?: string;
  deleteAttemptedAt?: number;
  orphanedDriveFileId?: string;
  awaitingDriveSince?: number;
}

export interface QuizResponseBackTranslation {
  text: string;
  locale: string;
  model: string;
  at: number;
}

export type TabExitOutcome =
  'returned' | 'over-limit' | 'auto-submitted' | 'session-ended';

export interface TabExit {
  leftAt: number;
  returnedAt?: number;
  durationMs?: number;
  questionIndex?: number;
  videoTime?: number;
  attempt: number;
  outcome?: TabExitOutcome;
}

export const TAB_EXITS_MAX = 50;

export interface InputSignalCounts {
  clicks?: number;
  jumpClicks?: number;
  lineClicks?: number;
  keys?: number;
  instantKeys?: number;
  ikN?: number;
  ikSum?: number;
  ikSq?: number;
  chars?: number;
  unkeyedChars?: number;
  pastes?: number;
  pastedChars?: number;
  dictatedChars?: number;
  scripted?: number;
  dels?: number;
  delChars?: number;
  midInserts?: number;
  ms?: number;
  panelOpens?: number;
  extraScreen?: number;
  log?: string;
  browser?: string;
  profile?: string;
}

export type InputSignals = Record<string, Record<string, InputSignalCounts>>;

export interface TurnInStamp {
  at: number;
  claimed: number | null;
}

export type QuizNudgeNoteId = 'see-me' | 'own-work' | 'keep-going';

export interface QuizLiveViewStamp {
  until: number;
  notify: boolean;
  nudge?: { at: number; noteId?: QuizNudgeNoteId };
}

export interface QuizLiveState {
  questionId: string;
  at: number;
  activeAt?: number;
  warning?: boolean;
  shuffle?: boolean;
}

export interface QuizLiveLogEntry {
  id: string;
  kind: 'screenshot' | 'nudge' | 'banner';
  responseKey: string;
  at: number;
  questionNumber?: number;
  questionId?: string;
  noteId?: QuizNudgeNoteId;
  driveFileId?: string;
}

export interface QuizScorePoints {
  earned: number;
  possible: number;
  attempt: number;
}

export const NOT_CHOSEN: unique symbol = Symbol('notChosen');

export const SECTION_SCORING: unique symbol = Symbol('sectionScoring');

export interface SectionScoring {
  notScored: string[];
  award: number;
}

export interface QuizResponse extends StaffResponseFields {
  _responseKey?: string;
  [NOT_CHOSEN]?: string[];
  [SECTION_SCORING]?: SectionScoring;
  studentUid: string;
  pin?: string;
  joinedAt: number;
  lastWriteAt?: import('firebase/firestore').Timestamp;
  attemptStartedAt?: import('firebase/firestore').Timestamp;
  timeUp?: boolean;
  recordingNoticeAckedAt?: number;
  autoSubmitted?: boolean;
  status: QuizResponseStatus;
  answers: QuizResponseAnswer[];
  servedQuestionIds?: string[];
  countedChoices?: QuizCountedChoices;
  dealtQuestionIds?: string[];
  game?: QuizGameState;
  score: number | null;
  scorePoints?: QuizScorePoints;
  scoreClearedBy?: 'newScan' | null;
  submittedAt: number | null;
  turnIn?: TurnInStamp;
  modificationLevel?: 0 | 1 | 2;
  tabSwitchWarnings?: number;
  liveView?: QuizLiveViewStamp | null;
  tabExits?: TabExit[];
  inputSignals?: InputSignals;
  dictated?: string[];
  resultsTabWarnings?: number;
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
  classPeriod?: string;
  classId?: string;
  completedAttempts?: number;
  discardedAttempts?: number;
  preSyncVersion?: number;
  stimulusPlays?: Record<string, number>;
  stimulusErrors?: Record<string, number>;
  unlocked?: boolean;
  unlockedAt?: number;
  unlockKind?: 'reopen';
  supportRun?: SupportRunState;
  supportAction?: SupportRunMark;
  paperBatchId?: string;
  paperSeat?: number;
  paperWrittenBatchId?: string;
  paperWrittenSeat?: number;
  partsDone?: number;
  partHeld?: boolean | null;
  grading?: { [gradingKey: string]: WrittenAnswerGrade };
  backTranslations?: Record<string, QuizResponseBackTranslation>;
  artifactArchive?: Record<string, ArtifactArchiveEntry>;
  paperPages?: ResponseArtifact[];
  hasStuckArchive?: boolean;
  handRaisedAt?: import('firebase/firestore').Timestamp | null;
  profileBlocked?: boolean | null;
  allowAnyBrowser?: boolean;
  revealedAnswers?: Record<string, string>;
  revealedRubricExamples?: RevealedRubricExamples;
  revealedRubrics?: RevealedRubrics;
  revealedExplanations?: RevealedExplanations;
  resultsOverride?: QuizResultsOverride;
}

export type QuizResultsOverride =
  | {
      mode: 'shown';
      visibility: Exclude<QuizScoreVisibility, 'none'>;
      publishedAt: number;
      expiresAt?: number | null;
      revealedAnswers?: Record<string, string>;
      revealedRubricExamples?: RevealedRubricExamples;
      revealedRubrics?: RevealedRubrics;
      revealedExplanations?: RevealedExplanations;
      protection?: ResultsProtection;
    }
  | {
      mode: 'hidden';
      publishedAt: number;
      expiresAt?: number | null;
    };

export interface PaperSeatAssignment {
  rosterId: string;
  studentId: string;
}

export type PaperColumns = 1 | 2;

export type PaperGrid = PaperColumns | 'questions';

export interface PaperPointMm {
  x: number;
  y: number;
}

export interface PaperRectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PaperPageItem =
  | {
      kind: 'mc';
      questionId: string;
      sheetRow: number;
      label: string;
      originMm: PaperPointMm;
      choices?: number;
      group?: PaperRowGroup;
      part?: number;
      across?: true;
      wrap?: number;
      headTopMm?: number;
      stemMm?: number;
      sectionTopMm?: number;
    }
  | {
      kind: 'written';
      questionId: string;
      label: string;
      headerMm: PaperRectMm;
      boxMm: PaperRectMm;
      lines: number;
      style?: PaperBoxStyle;
      blanks?: number;
      continued?: true;
      sectionTopMm?: number;
      score?: PaperScoreRow;
    }
  | {
      kind: 'rubric';
      questionId: string;
      label: string;
      tableMm: PaperRectMm;
      headerMm: number;
      criteriaColMm: number;
      textPt: number;
      criteria: PaperRubricCriterionItem[];
      continued?: true;
    };

export interface PaperRubricCriterionItem {
  criterionId: string;
  rowMm: PaperRectMm;
  levels: PaperRubricLevelBubble[];
}

export interface PaperRubricLevelBubble {
  levelId: string;
  points: number;
  cellMm?: PaperRectMm;
  centerMm: PaperPointMm;
}

export interface PaperScoreRow {
  originMm: PaperPointMm;
  tens: number;
  ones: number;
  wrap?: number;
  points?: number;
}

export type PaperRowGroup = 'all' | 'match' | 'order' | 'blank';

export interface PaperPageMap {
  page: number;
  grid: PaperGrid;
  items: PaperPageItem[];
  prompt?: string;
  orientation?: 'landscape';
}

export interface PaperBatchVersion {
  label: string;
  servedQuestionIds: string[];
  swaps: Record<string, string>;
}

export interface PaperPrintedGroupRecord {
  number: number;
  answerChoices: 'all' | 'drop-one' | 'two';
  modifiedQuestions?: boolean;
  modificationLevel?: 1 | 2;
  supports?: QuizSupport[];
  language?: string;
  single?: true;
  blank?: true;
  copies?: true;
  hiddenChoices?: Record<string, string[]>;
  questionIds?: string[];
}

export interface PaperCopyGroupPlan extends PaperPrintedGroupRecord {
  students: { rosterId: string; studentId: string }[];
}

export interface PaperBatch {
  id: string;
  quizId: string;
  rosterIds: string[];
  questionCount: number;
  choiceCount: number;
  seats: Record<number, PaperSeatAssignment>;
  spareSeats: number[];
  keySheetSeat?: number;
  keySheetSeats?: number[];
  choiceOrder?: Record<string, string[]>;
  pagesPerSheet: number;
  columnsPerPage?: PaperColumns;
  sheetLayout?: 'questions';
  answersOnly?: true;
  editorLetters?: true;
  blankChoices?: true;
  layoutVersion?: 2;
  scoreBubbles?: true;
  stimulusMm?: Record<string, number>;
  rubricPages?: true;
  pageMaps?: PaperPageMap[];
  versions?: PaperBatchVersion[];
  seatVersions?: Record<number, number>;
  printedGroup?: PaperPrintedGroupRecord;
  createdAt: number;
  pendingReview?: PaperPendingReview;
  printedByUid?: string;
  printedByName?: string;
  printedAt?: number;
  pendingQuizCopy?: PaperBatchPendingQuizCopy;
}

export interface PaperBatchPendingQuizCopy {
  groupId: string;
  plcId: string;
  plcQuizId: string;
  title: string;
  requestedByName: string;
  requestedAt: number;
}

export interface PaperPendingAnswer {
  question: number;
  choice: number | null;
  marked?: number[];
  doubt?: 'multiple' | 'unclear';
  reviewed?: boolean;
  reason?: 'multiple' | 'unclear' | 'blank';
}

export interface PaperPendingSheet {
  seat: number;
  kind: 'student' | 'spare' | 'key';
  student: PaperSeatAssignment | null;
  answers: PaperPendingAnswer[];
  pagesSeen: number[];
  missingPages: number[];
  isBlank: boolean;
  flags: Array<'missing-page' | 'doubtful-rows' | 'duplicate-conflict'>;
}

export interface PaperPendingReview {
  savedAt: number;
  assignmentId: string;
  sheets: PaperPendingSheet[];
  keySheet: PaperPendingSheet | null;
  unreadablePages: number[];
  foreignPages: number[];
  unknownPages: number[];
  key: Record<string, number | null>;
  keyConfirmed: boolean;
  spareAssignments: Record<number, PaperSeatAssignment>;
  targets: Record<string, QuestionTargetTag[]>;
  written?: PaperPendingWritten;
}

export interface PaperPendingWrittenBox {
  seat: number;
  questionId: string;
  page: number;
  state: 'ink' | 'blank';
  uploaded: boolean;
  mimeType?: 'image/webp' | 'image/png';
  scoreRow?: true;
  score?: number;
  scoreDoubt?: 'multiple' | 'unclear' | 'over-max';
  scoreReviewed?: true;
}

export interface PaperPendingRubricPick {
  criterionId: string;
  levelId: string | null;
  doubt?: 'multiple' | 'unclear';
  reviewed?: true;
}

export interface PaperPendingRubric {
  seat: number;
  questionId: string;
  page: number;
  picks: PaperPendingRubricPick[];
}

export interface PaperPendingWritten {
  scanId: string;
  boxes: PaperPendingWrittenBox[];
  rubrics?: PaperPendingRubric[];
}

export interface WrittenAnswerGrade {
  pointsAwarded: number;
  paperScore?: { scanId: string; score: number };
  paperRubric?: PaperRubricScore;
  overallComment?: string;
  gradingSnapshot?: string;
  annotations?: WrittenAnswerAnnotation[];
  annotationUnit?: 'chars' | 'ms';
  rubricScores?: WrittenAnswerRubricScore[];
  gradedTakeIndex?: number;
  excused?: boolean;
  override?: true;
  gradedBy: string;
  gradedAt: number;
  answeredAt?: number;
  imageMarkup?: PaperImageMarkup;
}

export const PAPER_MARKUP_MAX_ITEMS = 40;
export const PAPER_MARKUP_MAX_COMMENT_CHARS = 500;
export const QUIZ_MARKUP_COMMENTS_MAX = 30;

export type PaperMarkupKind =
  'highlight' | 'rect' | 'ellipse' | 'stamp' | 'pin';
export type PaperMarkupStamp = 'check' | 'x' | 'question' | 'star';
export type PaperMarkupColor = 'yellow' | 'green' | 'pink' | 'blue' | 'red';

interface PaperMarkupItemBase {
  id: string;
  color?: PaperMarkupColor;
  comment?: string;
}

export type PaperMarkupItem =
  | (PaperMarkupItemBase & {
      kind: 'highlight' | 'rect' | 'ellipse';
      rectMm: PaperRectMm;
    })
  | (PaperMarkupItemBase & {
      kind: 'stamp';
      atMm: PaperPointMm;
      symbol: PaperMarkupStamp;
    })
  | (PaperMarkupItemBase & {
      kind: 'pin';
      atMm: PaperPointMm;
      comment: string;
    });

export interface PaperImageMarkup {
  scanId: string;
  page: number;
  reviewedForScanId?: string;
  items: PaperMarkupItem[];
}

export interface WrittenAnswerAnnotation {
  id: string;
  from: number;
  to: number;
  highlightColor?: 'yellow' | 'green' | 'pink' | 'blue';
  comment?: string;
  rubricCriteria?: { criterionId: string; name: string }[];
  bankComments?: CommentBankTag[];
  authorUid: string;
  createdAt: number;
}

export interface CommentBankTag {
  itemId: string;
  name: string;
}

export const COMMENT_BANK_MAX_ITEMS = 200;
export const COMMENT_BANK_MAX_GROUPS = 20;
export const COMMENT_BANK_NAME_MAX = 40;
export const COMMENT_BANK_TEXT_MAX = 500;

export interface CommentBankItem {
  id: string;
  name: string;
  text?: string;
  color?: 'yellow' | 'green' | 'pink' | 'blue';
  groupId?: string;
  uses?: number;
}

export interface CommentBankGroup {
  id: string;
  name: string;
}

export interface CommentBank {
  groups: CommentBankGroup[];
  items: CommentBankItem[];
}

export interface PaperRubricScore {
  scanId: string;
  levels: { criterionId: string; levelId: string }[];
}

export interface WrittenAnswerRubricScore {
  criterionId: string;
  levelId: string;
  points: number;
  note?: string;
}

export interface RubricLevel {
  id: string;
  label: string;
  points: number;
  description?: string;
}

export type RubricLevelOrder = 'high-first' | 'low-first';

export interface RubricCriterion {
  id: string;
  name: string;
  description?: string;
  levels: RubricLevel[];
  guide?: RubricGuideRow;
}

export type RevealedRubricExamples = Record<string, Record<string, string[]>>;

export type RevealedRubrics = Record<string, { rubric: Rubric }>;

export type RevealedExplanations = Record<
  string,
  { explanation?: string; options?: Record<string, string> }
>;

export interface RubricGuideRow {
  examples?: string[];
}

export interface Rubric {
  id: string;
  title: string;
  description?: string;
  criteria: RubricCriterion[];
  totalPoints?: number;
  scale?: number[];
  createdAt: number;
  updatedAt: number;
}

export interface SharedRubric extends Rubric {
  originalAuthor: string;
  sharedAt: number;
}

export interface PlcRubricEntry extends Rubric {
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  deletedAt?: number | null;
}

export interface RosterPinIndexEntry {
  pseudonym: string;
  classId: string;
  orgId: string;
  period: string;
  updatedAt: number;
}

export interface QuizAttemptLedger {
  quizId: string;
  studentUid: string;
  teacherUid: string;
  completedAttempts: number;
  lastAttemptAt: number;
  lastSessionId?: string;
}

export interface QuizGlobalConfig {
  dockDefaults?: Record<string, boolean>;
  buildingDefaults?: Record<string, QuizBuildingConfig>;
}

export type ReviewConfig = QuizConfig & {
  lastLaunch?: ReviewLaunchSettings;
};

export interface QuizConfig {
  view: 'manager' | 'import' | 'preview' | 'results' | 'monitor';
  managerTab?: 'library' | 'banks' | 'active' | 'archive';
  selectedQuizId: string | null;
  selectedQuizTitle: string | null;
  selectedQuizOwnerUid?: string | null;
  pendingPreviewQuizId?: string | null;
  activeAssignmentId: string | null;
  activeLiveSessionCode: string | null;
  resultsSessionId: string | null;
  plcMode?: boolean;
  plcSheetUrl?: string;
  teacherName?: string;
  /** @deprecated Use periodNames instead. */
  periodName?: string;
  periodNames?: string[];
  liveScoreboardEnabled?: boolean;
  liveScoreboardWidgetId?: string;
  liveScoreboardMode?: 'pin' | 'name';
  liveScoreboardScoring?: 'completion' | 'per-question';
  libraryViewMode?: 'grid' | 'list';
  /**
   * @deprecated Pre-Phase-5A single-class memory. Read-only fallback now.
   */
  lastClassIdByQuizId?: Record<string, string>;
  /**
   * @deprecated Phase 5A ClassLink-sourcedId map. Read-only fallback for
   * pre-unification configs; new code writes `lastRosterIdsByQuizId`.
   */
  lastClassIdsByQuizId?: Record<string, string[]>;
  lastRosterIdsByQuizId?: Record<string, string[]>;
  monitorBoardView?: boolean;
  monitorShowScores?: boolean;
  monitorShowTabWarnings?: boolean;
  monitorShowProficiency?: boolean;
  monitorSortBy?: 'first' | 'last' | 'status' | 'score';
  monitorFilterBy?: 'all' | 'hi' | 'mid' | 'low' | 'tabs';
  markupComments?: string[];
}

export type QuizAssignmentStatus = 'active' | 'paused' | 'inactive';

export type QuizScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

export interface ResultsProtection {
  watermarkEnabled: boolean;
  tabWarningEnabled: boolean;
  tabWarningThreshold: number;
  /** Results open only in fullscreen; written only with the results-fullscreen flag. */
  fullscreenRequired?: boolean;
}

export const RESULTS_PROTECTION_DEFAULTS: ResultsProtection = {
  watermarkEnabled: true,
  tabWarningEnabled: false,
  tabWarningThreshold: 3,
};

export const RESULTS_TAB_WARNING_THRESHOLD_MIN = 1;
export const RESULTS_TAB_WARNING_THRESHOLD_MAX = 10;

export interface PlcLinkage {
  id: string;
  name: string;
  sheetUrl?: string;
  memberEmails: string[];
  autoGenerated?: boolean;
}

export type StudentTargetRef =
  { kind: 'classlink'; sourcedId: string } | { kind: 'test'; email: string };

export type RubricSnapshot = Rubric;

export interface StudentOverride {
  timeMultiplier?: 1.5 | 2 | 'unlimited';
  questionIds?: string[];
  hiddenOptionIdsByQuestion?: Record<string, string[]>;
  rubricOverrideByQuestion?: Record<string, RubricSnapshot | 'points'>;
  tabWarningThreshold?: number | 'off';
  tabAwayLimit?: number | 'off';
  answerChoices?: 2 | 3;
  readAloud?: boolean;
  blockCopyPaste?: boolean;
  skipSchoolProfile?: boolean;
  spellingHelp?: boolean;
  speechToText?: boolean;
  openAt?: number;
  closeAt?: number;
  language?: string;
  modifiedQuestions?: boolean;
  modificationLevel?: 1 | 2;
  supports?: QuizSupport[];
  onPaper?: boolean;
  studentVersions?: StudentVersionServed;
}

export type QuizSupport =
  | { kind: 'text'; title: string; text: string }
  | { kind: 'link'; title: string; url: string }
  | { kind: 'drive'; title: string; fileId: string };

export interface StudentAssignmentPointer {
  kind:
    | 'quiz'
    | 'video-activity'
    | 'guided-learning'
    | 'mini-app'
    | 'flashcards'
    | 'writing';
  sessionId: string;
  teacherUid: string;
  classId: string;
  openAt?: number;
  closeAt?: number;
  dueAt?: number;
  override?: StudentOverride;
  excluded?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface QuizAssignmentSettings {
  className?: string;
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  plc?: PlcLinkage;
  teacherName?: string;
  /** @deprecated Use periodNames instead. Kept for backwards compat. */
  periodName?: string;
  periodNames?: string[];
  rosterIds?: string[];
  classIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  attemptLimit?: number | null;
  dueAt?: number | null;
  dueAtHasTime?: boolean;
  dueAtByRosterId?: Record<string, number>;
  resolvedDriveFileId?: string;
  frozenDriveFileId?: string;
}

export interface QuizAssignment
  extends
    QuizAssignmentSettings,
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  id: string;
  widgetKind?: QuizWidgetKind;
  answerPoints?: boolean;
  extraPickScoring?: boolean;
  localizedFibAnswers?: Record<string, Record<string, string[]>>;
  lenientFibLocales?: string[];
  quizId: string;
  quizTitle: string;
  quizDriveFileId: string;
  questionSnapshot?: Array<{
    id: string;
    targets?: QuestionTargetTag[];
  }>;
  teacherUid: string;
  code: string;
  status: QuizAssignmentStatus;
  paper?: true;
  paperBatchId?: string;
  hasPaperResponses?: boolean;
  hasPaperWritten?: boolean;
  writtenOnPaper?: true;
  paperWrittenQuestionIds?: string[];
  paperWrittenSeats?: number;
  paperWrittenScanned?: number;
  paperCopyBatchIds?: string[];
  paperCopyGroups?: PaperCopyGroupPlan[];
  writtenReturnMode?: WrittenReturnMode;
  createdAt: number;
  updatedAt: number;
  exportUrl?: string;
  exportedResponseIds?: string[];
  exportedAttempts?: Record<string, number>;
  sync?: QuizAssignmentSyncLinkage;
  mode?: AssignmentMode;
  mediaResponseEnabled?: boolean;
  scoreVisibility?: QuizScoreVisibility;
  protection?: ResultsProtection;
  scorePublishedAt?: number;
  classroomAttachment?: ClassroomAttachmentLink;
  classroomAttachments?: ClassroomAttachmentLink[];
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  studentTargetClassIds?: string[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  supportActors?: SupportActors;
  servedLanguageByStudentUid?: Record<string, string>;
  openAt?: number | null;
  closeAt?: number | null;
  closedAt?: number | null;
  doneAt?: number | null;
  openedAt?: number | null;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
}

export interface QuizAssignmentSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

export interface SyncedQuizGroup {
  id: string;
  version: number;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
  participants: Record<string, { joinedAt: number }>;
  plcId?: string;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  districtItemId?: string;
}

export interface SharedQuizAssignment {
  id: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  language?: string;
  paperSheetStimuli?: PaperSheetStimulus[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  bankSlots?: QuizBankSlot[];
  banks?: (Pick<
    QuestionBankData,
    'id' | 'title' | 'questions' | 'stimuli' | 'targets'
  > & { key: string })[];
  createdAt: number;
  updatedAt: number;
  assignmentSettings: QuizAssignmentSettings;
  originalAuthor: string;
  sharedAt: number;
  syncGroupId?: string;
}

export interface SyncedVideoActivityGroup {
  id: string;
  version: number;
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  participants: Record<string, { joinedAt: number }>;
  plcId?: string;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
}

export interface PlcQuizVersionContent {
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  behavior?: QuizBehaviorSettings;
}

export interface PlcVideoActivityVersionContent {
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
}

export interface PlcVersionSnapshot<
  TContent = PlcQuizVersionContent | PlcVideoActivityVersionContent,
> {
  version: number;
  content: TContent;
  savedBy: string;
  savedAt: number;
}

export type SyncedQuizVersionSnapshot =
  PlcVersionSnapshot<PlcQuizVersionContent>;
export type SyncedVideoActivityVersionSnapshot =
  PlcVersionSnapshot<PlcVideoActivityVersionContent>;
export type SyncedVersionSnapshot =
  SyncedQuizVersionSnapshot | SyncedVideoActivityVersionSnapshot;

export interface SharedVideoActivityAssignment {
  id: string;
  title: string;
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  questions: VideoActivityQuestion[];
  createdAt: number;
  updatedAt: number;
  assignmentSettings: VideoActivityAssignmentSettings;
  originalAuthor: string;
  sharedAt: number;
  syncGroupId?: string;
}

export type VideoActivityQuestionType = 'MC' | 'FIB' | 'MA' | 'SA';

export type VideoActivityQuestion = Omit<
  QuizQuestion,
  | 'type'
  | 'matchingDistractors'
  | 'stimulusIds'
  | 'placeholder'
  | 'maxWords'
  | 'minWords'
  | 'enforceWordLimit'
  | 'noSpellCheck'
  | 'answerKeyboard'
  | 'paperBoxSize'
  | 'paperBoxStyle'
  | 'paperBoxImage'
> & {
  type: VideoActivityQuestionType;
  timestamp: number;
  acceptableVariants?: string[];
  imageDriveFileId?: string;
};

export interface VideoActivityPublicQuestion {
  id: string;
  timestamp: number;
  text: string;
  type: VideoActivityQuestionType;
  options?: string[];
  imageDriveFileId?: string;
}

export interface VideoActivityCheckResult {
  isCorrect: boolean | null;
  correctAnswer: string;
}

export interface VideoActivityClip {
  start?: number;
  end?: number;
}

export interface VideoActivityNote {
  id: string;
  timestamp: number;
  text: string;
  imageDriveFileId?: string;
}

export interface VideoActivityData {
  id: string;
  title: string;
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  importedFrom?: ImportAttribution;
  videoDuration?: number;
  questions: VideoActivityQuestion[];
  createdAt: number;
  updatedAt: number;
}

export interface VideoActivityMetadataSyncLinkage {
  groupId: string;
  lastSyncedVersion: number;
}

export interface VideoActivityMetadata {
  id: string;
  title: string;
  claudeReviewPendingAt?: number | null;
  youtubeUrl: string;
  driveFileId: string;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
  order?: number;
  folderId?: string | null;
  sync?: VideoActivityMetadataSyncLinkage;
  behavior?: VideoActivityBehaviorSettings;
}

export type VideoActivityView = 'manager' | 'create' | 'results' | 'monitor';

export interface VideoActivityConfig {
  view: VideoActivityView;
  selectedActivityId: string | null;
  selectedActivityTitle: string | null;
  selectedActivityOwnerUid?: string | null;
  resultsSessionId: string | null;
  autoPlay?: boolean;
  requireCorrectAnswer?: boolean;
  allowSkipping?: boolean;
  libraryViewMode?: 'grid' | 'list';
  /**
   * @deprecated Pre-Phase-5A single-class memory. Read-only fallback now.
   */
  lastClassIdByActivityId?: Record<string, string>;
  /**
   * @deprecated Phase 5A ClassLink-sourcedId map. Read-only fallback for
   * pre-unification configs; new code writes `lastRosterIdsByActivityId`.
   */
  lastClassIdsByActivityId?: Record<string, string[]>;
  lastRosterIdsByActivityId?: Record<string, string[]>;
}

export interface VideoActivitySessionSettings {
  autoPlay: boolean;
  requireCorrectAnswer: boolean;
  allowSkipping: boolean;
}

export type VideoActivityScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

export interface VideoActivitySessionOptions extends BaseSessionOptions {
  attemptLimit?: number | null;
  tabWarningThreshold?: number | 'off';
  rewindOnIncorrectSeconds?: number;
  pointPenaltyOnIncorrect?: number;
  scoreVisibility?: VideoActivityScoreVisibility;
  dueAt?: number | null;
  dueAtHasTime?: boolean;
  answerRulesSet?: boolean;
  studentTabRules?: boolean;
}

export interface VideoActivityBehaviorSettings {
  sessionMode: Exclude<QuizSessionMode, 'game'>;
  sessionOptions: Omit<
    VideoActivitySessionOptions,
    'attemptLimit' | 'dueAt' | 'dueAtHasTime' | 'answerRulesSet'
  >;
  attemptLimit: number | null;
}

export interface GlobalVideoActivity extends VideoActivityMetadata {
  buildings?: string[];
}

export interface VideoActivityGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

export type VideoActivitySessionStatus = 'waiting' | 'active' | 'ended';

export type VideoActivitySessionMode = 'student' | 'teacher';

export interface VideoActivityLiveState {
  currentQuestionId: string | null;
  questionPhase: 'open' | 'closed';
  resultsShown: boolean;
  answerRevealed: boolean;
  revealedAnswer?: string | null;
  askedQuestionIds: string[];
  skippedQuestionIds: string[];
  playheadSeconds: number;
  updatedAt: number;
}

export interface VideoActivitySession
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string;
  activityId: string;
  activityTitle: string;
  assignmentName: string;
  teacherUid: string;
  plcId?: string;
  syncGroupId?: string;
  plcLinkedAt?: number;
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  questions: VideoActivityQuestion[];
  publicQuestions?: VideoActivityPublicQuestion[];
  questionsInContent?: boolean;
  settings?: VideoActivitySessionSettings;
  sessionOptions?: VideoActivitySessionOptions;
  status: VideoActivitySessionStatus;
  sessionMode?: VideoActivitySessionMode;
  live?: VideoActivityLiveState;
  allowedPins: string[];
  allowAnonymousJoin?: boolean;
  createdAt: number;
  endedAt?: number;
  expiresAt?: number;
  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  classIds?: string[];
  periodNames?: string[];
  rosterIds?: string[];
  removedClasses?: { classIds: string[]; periodNames: string[] };
  classPeriodByClassId?: Record<string, string>;
  mode?: AssignmentMode;
  revealedAnswers?: Record<string, string>;
  protection?: ResultsProtection;
  sync?: VideoActivitySessionSyncLinkage;
  scoreVisibility?: VideoActivityScoreVisibility;
  scorePublishedAt?: number;
  classroomAttachment?: ClassroomAttachmentLink;
  classroomAttachments?: ClassroomAttachmentLink[];
  ltiNrps?: boolean;
  ltiAttachment?: LtiAttachmentLink;
  ltiToolColumn?: boolean;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  individualTargeting?: boolean;
}

export interface VideoActivitySessionSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

export interface VideoActivityAnswer {
  questionId: string;
  answer: string;
  isCorrect?: boolean;
  answeredAt: number;
}

export interface VideoActivityResponse extends StaffResponseFields {
  _responseKey?: string;
  pin?: string;
  name?: string;
  studentUid: string;
  joinedAt: number;
  answers: VideoActivityAnswer[];
  checkedAnswers?: Record<string, { answer?: string; attempt?: number }>;
  completedAt: number | null;
  turnIn?: TurnInStamp;
  score: number | null;
  classPeriod?: string;
  classId?: string;
  tabSwitchWarnings?: number;
  tabExits?: TabExit[];
  completedAttempts?: number;
  isCorrect?: boolean;
  scoreVisibility?: VideoActivityScoreVisibility;
  unlocked?: boolean;
  unlockedAt?: number;
  resultsOverride?: QuizResultsOverride;
  resultsTabWarnings?: number;
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
  grading?: Record<string, WrittenAnswerGrade>;
  verdictsWithheld?: boolean;
}

export interface VideoActivityAttemptLedger {
  activityId: string;
  studentUid: string;
  teacherUid: string;
  completedAttempts: number;
  lastAttemptAt: number;
  lastSessionId?: string;
}

export type TalkingToolView = 'both' | 'starters' | 'signals';

export interface TalkingToolConfig {
  discourseView?: TalkingToolView;
  cardColor?: string;
  cardOpacity?: number;
  // No fontFamily/fontColor: Widget.tsx reads only the surface keys.
}

export interface NextUpQueueItem {
  id: string;
  name: string;
  status: 'waiting' | 'active' | 'done';
  joinedAt: number;
}

export interface NextUpConfig {
  activeDriveFileId: string | null;
  sessionName: string | null;
  isActive: boolean;
  createdAt: number;
  lastUpdated: number;
  displayCount: number;
  autoStartTimer?: boolean;
  externalTrigger?: number;
  styling: {
    fontFamily: string;
    themeColor: string;
    animation: 'slide' | 'fade' | 'none';
  };
  subShareQueue?: NextUpQueueItem[];
}

export interface NextUpGlobalConfig {
  buildingDefaults: Record<
    string,
    {
      displayCount: number;
      fontFamily: string;
      themeColor: string;
    }
  >;
}

export interface StarterPack {
  id: string;
  name: string;
  description?: string;
  icon: string;
  color: string;
  gradeLevels: string[];
  isLocked: boolean;
  widgets: Omit<WidgetData, 'id'>[];
}

export type BuildingStarterPack = StarterPack;
export type UserStarterPack = StarterPack;

export interface StarterPackGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Required: Record<string, never> breaks WidgetConfig union spreads in DashboardContext
export interface StarterPackConfig {}

export interface CountdownConfig {
  title: string;
  startDate: string;
  eventDate: string;
  includeWeekends: boolean;
  countToday: boolean;
  viewMode: 'number' | 'grid';
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  eventColor?: string;
}

export interface BuildingCountdownDefaults {
  buildingId: string;
  title?: string;
  startDate?: string;
  eventDate?: string;
  includeWeekends?: boolean;
  countToday?: boolean;
  viewMode?: 'number' | 'grid';
}

export interface CountdownGlobalConfig {
  buildingDefaults?: Record<string, BuildingCountdownDefaults>;
  dockDefaults?: Record<string, boolean>;
}

export interface OnboardingConfig {
  completedTasks: string[];
}

export interface SpecialistScheduleItem {
  id: string;
  startTime: string;
  endTime?: string;
  task: string;
  linkedWidgets?: WidgetType[];
  warning?: ScheduleItemWarning;
}

export interface SpecialistScheduleRecurringItem extends SpecialistScheduleItem {
  type: 'daily' | 'weekly';
  dayOfWeek?: number;
}

export interface SpecialistScheduleCycleDay {
  dayNumber: number;
  items: SpecialistScheduleItem[];
}

export interface NumberLineMarker {
  id: string;
  value: number;
  label?: string;
  color: string;
}

export interface NumberLineJump {
  id: string;
  startValue: number;
  endValue: number;
  label?: string;
}

export interface NumberLineConfig {
  min: number;
  max: number;
  step: number;
  displayMode: NumberLineMode;
  markers: NumberLineMarker[];
  jumps: NumberLineJump[];
  showArrows: boolean;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
}

export type BuildingNumberLineDefaults = Pick<
  NumberLineConfig,
  | 'min'
  | 'max'
  | 'step'
  | 'displayMode'
  | 'showArrows'
  | 'cardColor'
  | 'cardOpacity'
  | 'fontFamily'
  | 'fontColor'
> & {
  markers?: NumberLineMarker[];
  jumps?: NumberLineJump[];
};

export interface NumberLineGlobalConfig {
  buildingDefaults?: Record<string, BuildingNumberLineDefaults>;
}

export type SpecialistScheduleRotationMode = 'calendar' | 'blocks';

export interface SpecialistScheduleBuildingConfig {
  cycleLength: number;
  rotationMode?: SpecialistScheduleRotationMode;
  startDate?: string;
  schoolDays: string[];
  dayLabel?: string;
  customDayNames?: Record<number, string>;
  blocks?: { dayNumber: number; startDate: string; endDate: string }[];
  specialistOptions?: string[];
}

export interface SpecialistScheduleGlobalConfig {
  buildingDefaults: Record<string, SpecialistScheduleBuildingConfig>;
  dockDefaults?: Record<string, boolean>;
}

export interface SpecialistScheduleConfig {
  specialistClass?: string;
  cycleDays: SpecialistScheduleCycleDay[];
  recurringItems?: SpecialistScheduleRecurringItem[];
  warningsFired?: Record<string, string>;
  warningAlert?: ScheduleWarningAlert;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface NextUpSession {
  id: string;
  teacherUid: string;
  sessionName: string;
  activeDriveFileId: string;
  isActive: boolean;
  createdAt: number;
  lastUpdated: number;
  buildingId?: string;
  drainLease?: NextUpDrainLease;
  boardId?: string;
  orgId?: string;
}

export interface NextUpDrainLease {
  clientId: string;
  seq: number;
}

export type MusicLayout = 'default' | 'minimal' | 'small';

export const MUSIC_GENRES = [
  'Lo-fi / Chill',
  'Classical / Instrumental',
  'Nature / Ambient',
  'Pop / Top 40',
  'Jazz',
  'Rock',
  'Focus / Study',
  'Holiday',
  'Other',
] as const;

export type MusicGenre = (typeof MUSIC_GENRES)[number];

export interface MusicStation {
  id: string;
  title: string;
  channel: string;
  url: string;
  thumbnail: string;
  color: string;
  isActive: boolean;
  order: number;
  genre?: MusicGenre;
  buildingIds?: string[];
}

export type MusicSource = 'curated' | 'personal';

export interface MySong {
  id: string;
  title: string;
  channel: string;
  url: string;
  thumbnail: string;
  createdAt: number;
}

export interface MusicConfig {
  stationId: string;
  syncWithTimeTool?: boolean;
  linkedTimerId?: string;
  bgColor?: string;
  textColor?: string;
  layout?: MusicLayout;
  source?: MusicSource;
  personalSpotifyUrl?: string;
  personalSpotifyLabel?: string;
  personalSpotifyThumbnail?: string;
  mySong?: Omit<MySong, 'createdAt'> | null;
}

export interface OrganizerNode {
  id: string;
  text: string;
}

export const GRAPHIC_ORGANIZER_LAYOUT_TYPES = [
  'frayer',
  't-chart',
  'venn',
  'kwl',
  'cause-effect',
] as const;

export type GraphicOrganizerLayoutType =
  (typeof GRAPHIC_ORGANIZER_LAYOUT_TYPES)[number];

export interface GraphicOrganizerTemplate {
  id: string;
  name: string;
  layout: GraphicOrganizerLayoutType;
  defaultNodes: Record<string, string>;
  fontFamily?: GlobalFontFamily;
}

export interface GraphicOrganizerBuildingConfig {
  templates: GraphicOrganizerTemplate[];
}

export interface BuildingGraphicOrganizerDefaults {
  buildingId: string;
  templateType?: GraphicOrganizerLayoutType;
  fontFamily?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface GraphicOrganizerGlobalConfig {
  buildings: Record<string, GraphicOrganizerBuildingConfig>;
  dockDefaults?: Record<string, boolean>;
  buildingDefaults?: Record<string, BuildingGraphicOrganizerDefaults>;
}

export type GraphicOrganizerTemplateId = `template-${string}`;

export interface GraphicOrganizerConfig {
  templateType: GraphicOrganizerLayoutType | GraphicOrganizerTemplateId;
  nodes: Record<string, OrganizerNode>;
  fontFamily?: GlobalFontFamily;
  cardColor?: string;
  cardOpacity?: number;
  fontColor?: string;
}
export interface CarRiderProConfig {
  iframeUrl?: string;
  // NOTE: The Car Rider Pro widget is an iframe wrapper for an external
  // district portal; the iframe fills the entire widget surface, so
  // surface-color appearance controls (cardColor/cardOpacity) have no
  // visible effect. If header/frame appearance customization is ever
  // added, declare the supporting fields here at that time rather than
  // leaving dead config fields that imply unsupported customization.
}

export type BlendingBoardConfig = Record<string, never>;

export interface RevealCard {
  id: string;
  frontContent: string;
  backContent: string;
  isRevealed: boolean;
  bgColor?: string;
}

export interface MemoryCard {
  id: string;
  originalId: string;
  content: string;
  type: 'term' | 'definition';
  isRevealed: boolean;
  isMatched: boolean;
  bgColor?: string;
}

export interface RevealGridConfig {
  columns: 2 | 3 | 4 | 5;
  cards: RevealCard[];
  revealMode: 'flip' | 'fade';
  isMemoryMode?: boolean;
  memoryCards?: MemoryCard[];
  fontFamily?: string;
  defaultCardColor?: string;
  defaultCardBackColor?: string;
  activeDriveFileId?: string | null;
  setName?: string;
}

export interface ConceptNode {
  id: string;
  text: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  bgColor?: string;
}

export interface ConceptEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string;
  lineStyle: 'solid' | 'dashed';
}

export interface ConceptWebConfig {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  fontFamily?: GlobalFontFamily;
  defaultNodeWidth?: number;
  defaultNodeHeight?: number;
  cardColor?: string;
  cardOpacity?: number;
  fontColor?: string;
}

export interface BuildingConceptWebDefaults {
  buildingId: string;
  defaultNodeWidth?: number;
  defaultNodeHeight?: number;
  fontFamily?: GlobalFontFamily;
  cardColor?: string;
  cardOpacity?: number;
}

export interface ConceptWebGlobalConfig {
  buildingDefaults: Record<string, BuildingConceptWebDefaults>;
}

export interface SyntaxToken {
  id: string;
  value: string;
  color?: string;
  isMasked: boolean;
}

export interface SyntaxFramerConfig {
  mode: 'text' | 'math';
  tokens: SyntaxToken[];
  alignment: 'left' | 'center';
}

export interface BuildingSyntaxFramerDefaults {
  buildingId: string;
  mode?: 'text' | 'math';
  alignment?: 'left' | 'center';
}

export interface SyntaxFramerGlobalConfig {
  buildingDefaults: Record<string, BuildingSyntaxFramerDefaults>;
}

export interface ImageHotspot {
  id: string;
  xPct: number;
  yPct: number;
  title: string;
  detailText: string;
  icon: 'search' | 'info' | 'question' | 'star';
  isViewed: boolean;
}

export interface HotspotSavedItem {
  id: string;
  name: string;
  baseImageUrl: string;
  hotspots: ImageHotspot[];
  popoverTheme?: 'light' | 'dark' | 'glass';
  createdAt: number;
}

export interface BuildingHotspotImageDefaults {
  buildingId: string;
  popoverTheme?: 'light' | 'dark' | 'glass';
}

export interface HotspotImageGlobalConfig {
  buildingDefaults: Record<string, BuildingHotspotImageDefaults>;
}

export interface HotspotImageConfig {
  baseImageUrl: string;
  hotspots: ImageHotspot[];
  popoverTheme?: 'light' | 'dark' | 'glass';
  savedLibrary?: HotspotSavedItem[];
}

export type GuidedLearningMode = 'structured' | 'guided' | 'explore' | 'tour';
export type GuidedLearningInteractionType =
  | 'text-popover'
  | 'tooltip'
  | 'audio'
  | 'video'
  | 'pan-zoom'
  | 'pan-zoom-spotlight'
  | 'spotlight'
  | 'question';
export type GuidedLearningOverlayType =
  'none' | 'popover' | 'tooltip' | 'banner';
export type GuidedLearningQuestionType =
  'multiple-choice' | 'matching' | 'sorting';

export type GuidedLearningScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

export interface GuidedLearningQuestion {
  type: GuidedLearningQuestionType;
  text: string;
  choices?: string[];
  correctAnswer?: string;
  matchingPairs?: { left: string; right: string }[];
  sortingItems?: string[];
}

export interface GuidedLearningStep {
  id: string;
  xPct: number;
  yPct: number;
  imageIndex: number;
  label?: string;
  interactionType: GuidedLearningInteractionType;
  /**
   * @deprecated Read-only legacy field kept for back-compat. New writes use
   * `hotspotAlwaysHidden`. Reads still honor this when the new field is
   * absent so existing sets keep working without migration.
   */
  hideStepNumber?: boolean;
  hotspotAlwaysHidden?: boolean;
  showOverlay?: GuidedLearningOverlayType;
  tooltipPosition?: 'above' | 'below' | 'left' | 'right' | 'auto';
  tooltipOffset?: number;
  text?: string;
  audioUrl?: string;
  audioStoragePath?: string;
  videoUrl?: string;
  videoStoragePath?: string;
  panZoomScale?: number;
  spotlightRadius?: number;
  bannerTone?: 'blue' | 'red' | 'neutral';
  question?: GuidedLearningQuestion;
  targets?: QuestionTargetTag[];
  autoAdvanceDuration?: number;
  region?: GuidedLearningRegion;
  calloutPin?: GuidedLearningCalloutPin;
  calloutWidthPct?: number;
  calloutScale?: number;
  calloutTone?: GuidedLearningCalloutTone;
  calloutAlign?: GuidedLearningCalloutAlign;
  calloutBox?: GuidedLearningCalloutBox;
  cursor?: GuidedLearningStepCursor;
  narration?: GuidedLearningNarration;
  tour?: GuidedLearningTourBinding;
  web?: WebTourBinding;
  message?: true;
  aiDraft?: boolean;
}

export interface GuidedLearningRegion {
  shape: 'rect' | 'ellipse' | 'polygon';
  wPct: number;
  hPct: number;
  cornerPct?: number;
  points?: { x: number; y: number }[];
}

export interface GuidedLearningCalloutPin {
  xPct: number;
  yPct: number;
}

export interface GuidedLearningCalloutBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export type GuidedLearningCalloutTone = 'dark' | 'light' | 'accent';

export type GuidedLearningCalloutAlign = 'left' | 'center' | 'right';

export interface GuidedLearningStepCursor {
  hide?: boolean;
}

export interface GuidedLearningNarration {
  source: 'generated' | 'recorded';
  url: string;
  storagePath: string;
  durationMs: number;
  voice?: string;
  textHash?: string;
}

export type GuidedLearningPublicNarration = Pick<
  GuidedLearningNarration,
  'url' | 'voice' | 'durationMs'
>;

export type GuidedLearningTourAction =
  'click' | 'observe' | 'toggle' | 'select' | 'type' | 'drag' | 'resize';

export type GuidedLearningTourSurface = 'spartboard' | 'web';

export type WebTourMessageStep = GuidedLearningStep & {
  message: true;
  web?: undefined;
};

export type WebTourAction = 'observe' | 'click' | 'type' | 'select';

export interface WebTourFrame {
  urlPattern: string;
  index: number;
}

export interface WebTourLocator {
  role?: string;
  name?: string;
  text?: string;
  css?: string;
  frames?: WebTourFrame[];
  box?: { x: number; y: number; w: number; h: number };
  heading?: string;
  pageTitle?: string;
  attrs?: WebTourStableAttrs;
}

export interface WebTourStableAttrs {
  testId?: string;
  ariaLabel?: string;
  name?: string;
  href?: string;
}

export const WEB_TOUR_ATTR_KEYS = [
  'testId',
  'ariaLabel',
  'name',
  'href',
] as const;

export interface WebTourPicture {
  path: string;
  w: number;
  h: number;
  target?: { x: number; y: number; w: number; h: number };
  cssW?: number;
  original?: WebTourOriginalPicture;
  markup?: TourMarkupShape[];
  handBlurred?: boolean;
}

export interface WebTourOriginalPicture {
  path: string;
  w: number;
  h: number;
  crop: { x: number; y: number; w: number; h: number };
}

export type TourMarkupShape =
  | {
      id: string;
      kind: 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | { id: string; kind: 'box'; x: number; y: number; w: number; h: number }
  | { id: string; kind: 'number'; x: number; y: number; n: number };

export type WebTourCondition =
  { kind: 'target' } | { kind: 'url'; pattern: string };

export interface WebTourBinding {
  urlPattern: string;
  locator: WebTourLocator;
  action: WebTourAction;
  picture?: WebTourPicture;
  note?: string;
  claudeQuestion?: string;
  showWhen?: WebTourCondition;
  doneWhen?: WebTourCondition;
  openUrl?: string;
  pickAny?: true;
  noPress?: boolean;
  checkValue?: string;
  written?: true;
}

export interface WebTourStudentDataCheck {
  by: string;
  at: number;
  sig: string;
}

export type WebTourCheckResult = 'found' | 'weak' | 'ambiguous' | 'none';

export interface WebTourCheckRun {
  by: string;
  at: number;
  sig: string;
  results: Record<string, WebTourCheckResult>;
  accepted?: Record<string, string>;
}

export interface WebTourSuggestion {
  locator: WebTourLocator;
  source: 'admin' | 'check' | 'teacher';
  count: number;
  at: number;
  base: string;
  picture?: WebTourPicture;
}

export interface GuidedLearningTourBinding {
  anchor: string;
  fallback?: { role: string; name: string };
  action: GuidedLearningTourAction;
  value?: boolean | string;
  teacherMustClick?: boolean;
  slot?: number;
  spawns?: TourWidgetLayout;
  layoutKeyframes?: TourLayoutKeyframe[];
  unmapped?: string;
  thumbnail?: GuidedLearningTourThumbnail;
  start?: TourStepStart;
  showWhen?: TourConditionRef[];
  doneWhen?: TourDoneFact;
}

export interface TourStepStart {
  layouts: TourWidgetLayout[];
  open?: TourOpenMaterial;
}

export interface TourOpenMaterial {
  materialId: string;
  slot: number;
  content?: TourMaterialContent;
}

export type TourMaterialKind =
  'quiz' | 'video-activity' | 'guided-learning' | 'mini-app' | 'activity-wall';

export interface TourMaterialContent {
  meta: Record<string, unknown>;
  data: Record<string, unknown>;
}

export type TourMaterialSource = 'sample' | 'teacher' | 'created';

export interface TourMaterial {
  id: string;
  kind: TourMaterialKind;
  source: TourMaterialSource;
  label: string;
  sample?: TourMaterialContent & { fromId: string; title: string };
}

export interface GuidedLearningTourThumbnail {
  url: string;
  anchor: string;
  w: number;
  h: number;
  target?: { x: number; y: number; w: number; h: number };
}

export interface TourWidgetLayout {
  slot: number;
  type: WidgetType;
  xProp: number;
  yProp: number;
  wProp: number;
  hProp: number;
  aspectRatio?: number;
  appearance?: Record<string, unknown>;
}

export type TourLayoutKeyframe = Pick<
  TourWidgetLayout,
  'slot' | 'xProp' | 'yProp' | 'wProp' | 'hProp'
>;

export type GuidedLearningWatchPace = 'calm' | 'standard';

export interface GuidedLearningVideoTrim {
  start: number;
  end: number;
}

export interface GuidedLearningSet {
  id: string;
  schemaVersion?: number;
  title: string;
  description?: string;
  imageUrls: string[];
  imagePaths?: string[];
  driveFileIds?: string[];
  slideThumbnails?: Record<string, string>;
  imageKinds?: ('image' | 'video')[];
  videoTrims?: (GuidedLearningVideoTrim | null)[];
  steps: GuidedLearningStep[];
  mode: GuidedLearningMode;
  createdAt: number;
  updatedAt: number;
  isBuilding?: boolean;
  helpCenter?: boolean;
  authorUid?: string;
  authorName?: string;
  updatedByUid?: string;
  updatedByName?: string;
  updatedByAt?: number;
  hotspotPulse?: 'consistent' | 'reminder' | 'off';
  imageTransition?: 'none' | 'slide' | 'fade';
  welcomeEnabled?: boolean;
  welcomeMessage?: string;
  welcomeImageUrl?: string;
  welcomeImageAlt?: string;
  watchPace?: GuidedLearningWatchPace;
  tourSetup?: {
    widgets: WidgetType[];
    layouts?: TourWidgetLayout[];
    useTeacherBoard?: true;
    autopilot?: true;
    materials?: TourMaterial[];
    showWhen?: TourConditionRef[];
  };
  hasLiveTour?: boolean;
  surface?: GuidedLearningTourSurface;
  webPicturesChecked?: WebTourStudentDataCheck;
  webGoal?: string;
  webStartUrl?: string;
  webTourChecked?: WebTourCheckRun;
  webSuggestions?: Record<string, WebTourSuggestion>;
  webFixDismissed?: Record<string, string>;
  webRevisionPictures?: WebTourRevisionPicture[];
}

export interface WebTourRevisionPicture {
  path: string;
  until: number;
}

export interface TourReview {
  tourNote?: TourReviewNote;
  stepNotes?: Record<string, TourReviewNote>;
  playtest?: TourPlaytest;
}

export interface TourReviewNote {
  text: string;
  by: string;
  at: number;
}

export type TourPlaytestResult = 'found' | 'missing' | 'left' | 'not-reached';

export interface TourPlaytest {
  at: number;
  by: string;
  fingerprint: string;
  steps: { stepId: string; result: TourPlaytestResult }[];
}

export interface GuidedLearningSetMetadata {
  id: string;
  title: string;
  description?: string;
  stepCount: number;
  mode: GuidedLearningMode;
  imageUrl: string;
  driveFileId: string;
  createdAt: number;
  updatedAt: number;
  imagePaths?: string[];
  driveFileIds?: string[];
  order?: number;
  folderId?: string | null;
  claudeEditedAt?: number;
  claudeReviewPendingAt?: number;
  movedToHelpCenterAt?: number;
}

export interface GuidedLearningBuildingSetIndex {
  id: string;
  title: string;
  description: string | null;
  stepCount: number;
  mode: GuidedLearningMode;
  thumbnail: string;
  createdAt: number;
  updatedAt: number;
  hasLiveTour: boolean;
  isHelpCenter: boolean;
  folderId: string | null;
  order: number | null;
  orgId?: string;
}

export interface GuidedLearningPublicStep {
  id: string;
  xPct: number;
  yPct: number;
  imageIndex: number;
  label?: string;
  interactionType: GuidedLearningInteractionType;
  /** @deprecated Legacy back-compat read; new writes use `hotspotAlwaysHidden`. */
  hideStepNumber?: boolean;
  hotspotAlwaysHidden?: boolean;
  showOverlay?: GuidedLearningOverlayType;
  tooltipPosition?: 'above' | 'below' | 'left' | 'right' | 'auto';
  tooltipOffset?: number;
  text?: string;
  audioUrl?: string;
  videoUrl?: string;
  panZoomScale?: number;
  spotlightRadius?: number;
  bannerTone?: 'blue' | 'red' | 'neutral';
  question?: {
    type: GuidedLearningQuestionType;
    text: string;
    choices?: string[];
    matchingLeft?: string[];
    matchingRight?: string[];
    sortingItems?: string[];
  };
  autoAdvanceDuration?: number;
  region?: GuidedLearningRegion;
  calloutPin?: GuidedLearningCalloutPin;
  calloutWidthPct?: number;
  calloutScale?: number;
  calloutTone?: GuidedLearningCalloutTone;
  calloutAlign?: GuidedLearningCalloutAlign;
  calloutBox?: GuidedLearningCalloutBox;
  cursor?: GuidedLearningStepCursor;
  narration?: GuidedLearningPublicNarration;
}

export interface GuidedLearningSession
  extends
    SubLaunchedSessionFields,
    AudienceSessionFields,
    PeriodAccessSessionFields,
    SessionWorkKindFields {
  id: string;
  title: string;
  mode: GuidedLearningMode;
  imageUrls: string[];
  imageKinds?: ('image' | 'video')[];
  videoTrims?: (GuidedLearningVideoTrim | null)[];
  publicSteps: GuidedLearningPublicStep[];
  stepsInContent?: boolean;
  teacherUid: string;
  createdAt: number;
  expiresAt?: number;
  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  classIds?: string[];
  periodNames?: string[];
  rosterIds?: string[];
  removedClasses?: { classIds: string[]; periodNames: string[] };
  assignmentMode?: AssignmentMode;
  schemaVersion?: number;
  hotspotPulse?: 'consistent' | 'reminder' | 'off';
  imageTransition?: 'none' | 'slide' | 'fade';
  welcomeEnabled?: boolean;
  welcomeMessage?: string;
  welcomeImageUrl?: string;
  welcomeImageAlt?: string;
  watchPace?: GuidedLearningWatchPace;
  playerV2?: boolean;
  scoreVisibility?: GuidedLearningScoreVisibility;
  revealedAnswers?: Record<string, string>;
  protection?: ResultsProtection;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  individualTargeting?: boolean;
}

export interface GuidedLearningResponse extends StaffResponseFields {
  sessionId: string;
  studentAnonymousId: string;
  pin?: string;
  answers: {
    stepId: string;
    answer: string | string[];
    isCorrect: boolean | null;
  }[];
  completedAt: number | null;
  startedAt: number;
  score: number | null;
  classPeriod?: string;
  classId?: string;
  resultsOverride?: QuizResultsOverride;
  resultsTabWarnings?: number;
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
}

export type TourAutopilotPolicy = 'tour-safe' | 'destructive-only' | 'confirm';

export interface GuidedLearningGlobalConfig {
  dockDefaults?: Record<string, boolean>;
  tourAutopilotPolicy?: TourAutopilotPolicy;
}

export interface GuidedLearningConfig {
  view: 'library' | 'editor' | 'player' | 'results';
  playerSetId?: string | null;
  playerSetOwnerUid?: string | null;
  resultsSessionId?: string | null;
  libraryViewMode?: 'grid' | 'list';
  /**
   * @deprecated Pre-Phase-5A single-class memory. Read-only fallback now.
   */
  lastClassIdBySetId?: Record<string, string>;
  /**
   * @deprecated Phase 5A ClassLink-sourcedId map. Read-only fallback for
   * pre-unification configs; new code writes `lastRosterIdsBySetId`.
   */
  lastClassIdsBySetId?: Record<string, string[]>;
  lastRosterIdsBySetId?: Record<string, string[]>;
}

export interface NeedDoPutThenTile {
  id: string;
  label: string;
  icon: string;
  color: string;
  checked?: boolean;
}

export interface NeedDoPutThenConfig {
  needItems?: NeedDoPutThenTile[];
  doItems?: string[];
  putItems?: NeedDoPutThenTile[];
  thenItems?: NeedDoPutThenTile[];
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
  drawerSize?: {
    need?: number;
    then?: number;
    put?: number;
  };
  visibleSections?: NeedDoPutThenSectionId[];
  columnUnit?: { px: number; w: number };
  columnWeights?: Partial<Record<NeedDoPutThenSectionId, number>>;
  sections?: Partial<Record<NeedDoPutThenSectionId, NeedDoPutThenSectionStyle>>;
  materialsSynced?: boolean;
}

export type NeedDoPutThenSectionId = 'need' | 'do' | 'put' | 'then';

export interface NeedDoPutThenSectionStyle {
  title?: string;
  showTitle?: boolean;
  color?: string;
}

export interface BuildingNeedDoPutThenDefaults {
  buildingId: string;
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
  textSizePreset?: TextSizePreset;
}

export interface NeedDoPutThenGlobalConfig {
  buildingDefaults: Record<string, BuildingNeedDoPutThenDefaults>;
}

export interface Station {
  id: string;
  title: string;
  description?: string;
  maxStudents?: number;
  iconName?: string;
  imageUrl?: string;
  color: string;
  order: number;
}

export interface SavedStationsPreset {
  id: string;
  name: string;
  stations: Station[];
  createdAt: number;
}

export interface StationsConfig {
  stations: Station[];
  assignments: Record<string, string | null>;
  rosterMode?: 'class' | 'custom';
  customRoster?: string[];
  rosterId?: string;
  rosterPoolGroupId?: string | null;
  lockedRosterGroupIds?: string[];
  rotationTrigger?: number;
  savedLibrary?: SavedStationsPreset[];
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface FlashcardCard {
  id: string;
  term: string;
  definition: string;
  termImageUrl?: string;
  definitionImageUrl?: string;
  speak?: FlashcardCardSpeak;
}

export interface FlashcardSet {
  id: string;
  title: string;
  claudeReviewPendingAt?: number | null;
  description?: string;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  folderId?: string | null;
  publicShareId?: string | null;
  speak?: FlashcardSpeakSettings;
  importedFrom?: ImportAttribution;
  plcOrigin?: { plcId: string; setId: string };
  targets?: QuestionTargetTag[];
  sourceKey?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PublicFlashcardSet {
  teacherUid: string;
  setId: string;
  title: string;
  description?: string;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  speak?: FlashcardSpeakStudentSettings;
  updatedAt: number;
}

export type FlashcardMode = 'flashcards' | 'write' | 'test' | 'speak';

export type SpeakLanguage = 'es' | 'de' | 'en';
export type SpeakDialect = 'es-419' | 'es-ES' | 'de-DE' | 'en-US';
export type SpeakGroupSetting = 'follow' | 'forgive' | 'require';
export type SpeakPreset = 'beginner' | 'intermediate' | 'advanced' | 'custom';
export type SpeakVerdict = 'exact' | 'accepted' | 'wrong' | 'unclear';

export interface FlashcardSpeakSettings {
  dialects: SpeakDialect[];
  preset: SpeakPreset;
  strict: boolean;
  groups: Partial<Record<string, SpeakGroupSetting>>;
  attempts: number;
  example: boolean;
}

export type FlashcardSpeakChoice = Pick<
  FlashcardSpeakSettings,
  'preset' | 'strict' | 'groups' | 'attempts' | 'example'
>;

export type FlashcardSpeakStudentSettings = FlashcardSpeakSettings & {
  unclearConfidence?: number;
};

export interface FlashcardSpeakReference {
  dialect: SpeakDialect;
  tokens: string[];
  stress: number[];
  letterSpans?: number[];
  source?: 'espeak' | 'voice';
  text?: string;
  wordEnds?: number[];
}

export type FlashcardSpeakStatus = 'ready' | 'needs-review' | 'unavailable';
export type FlashcardSpeakReason =
  | 'multi-word'
  | 'unrenderable'
  | 'untokenizable'
  | 'g2p-disagree'
  | 'stress-disagree'
  | 'language-switch'
  | 'lookup-failed'
  | 'set-too-large';

export interface FlashcardCardSpeak {
  term: string;
  refs: FlashcardSpeakReference[];
  g2pVersion: string;
  status: FlashcardSpeakStatus;
  reasons?: FlashcardSpeakReason[];
  dialects?: SpeakDialect[];
  confirmedAt?: number;
  ipaOverride?: Partial<Record<SpeakDialect, string>>;
}

export interface FlashcardSpeakProgress extends FlashcardCardProgress {
  best: number;
  last: number;
  tries: number;
}

export interface FlashcardsSpeakAdminConfig {
  languages: Partial<
    Record<
      SpeakLanguage,
      {
        preset: Exclude<SpeakPreset, 'custom'>;
        groups: Partial<Record<string, SpeakGroupSetting>>;
      }
    >
  >;
  attempts: number;
  unclearConfidence: number;
}
export type FlashcardSide = 'term' | 'definition';
export type FlashcardTestType = 'mc' | 'fib';

export interface FlashcardModeSettings {
  showFirst: FlashcardSide;
  shuffle: boolean;
  favoritesOnly: boolean;
  hideMastered: boolean;
  strict: boolean;
  testTypes: FlashcardTestType[];
  testCount: number | 'all';
}

export interface FlashcardCardProgress {
  s: 0 | 1 | 2 | 3 | 4;
  due: number;
  c: number;
  w: number;
}

export interface FlashcardStudyState {
  cards: Record<string, FlashcardCardProgress>;
  starred: string[];
  round: number;
  speak?: Record<string, FlashcardSpeakProgress>;
  speakRound?: number;
  speakSounds?: Record<string, { n: number; m: number; f: number }>;
}

export type FlashcardAssignmentKind = 'check' | 'study';

export interface FlashcardStudySettings {
  showFirst: FlashcardSide;
  shuffle: boolean;
  strict: boolean;
  testTypes: FlashcardTestType[];
  locked: boolean;
}
export type FlashcardCardSelection =
  | { mode: 'all' }
  | { mode: 'random'; count: number }
  | { mode: 'pick'; cardIds: string[] };
export type FlashcardMasteryThreshold = 2 | 3 | 4;
export type FlashcardScoreVisibility = 'none' | 'score' | 'score-and-answers';

export type FlashcardPublishedVisibility =
  FlashcardScoreVisibility | QuizScoreVisibility;

export type FlashcardCheckSessionOptions = Pick<
  QuizSessionOptions,
  | 'timeLimitMinutes'
  | 'shuffleQuestions'
  | 'tabWarningsEnabled'
  | 'tabWarningThreshold'
  | 'tabAwayLimitSeconds'
  | 'tabAwayAutoSubmit'
  | 'focusLevel'
  | 'blockCopyPaste'
  | 'blockPrint'
  | 'requireSchoolProfile'
  | 'showScoreOnSubmit'
  | 'showResultToStudent'
  | 'showCorrectAnswerToStudent'
  | 'handRaiseEnabled'
>;

export interface FlashcardCheckRules {
  attemptLimit: number | null;
  sessionOptions: FlashcardCheckSessionOptions;
}

export interface FlashcardAnswerLogEntry {
  cardId: string;
  response: string;
  type?: FlashcardTestType | 'speak';
  attempts?: number;
  passed?: boolean;
  correct?: boolean;
}

export interface FlashcardFlag {
  cardId: string;
  response: string;
  accepted?: boolean;
}

export interface FlashcardCheckWriteEntry {
  response: string;
  attempts: number;
  done: boolean;
  flagged?: boolean;
  passed?: boolean;
}

export interface FlashcardSession
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string;
  teacherUid: string;
  setId: string;
  title: string;
  kind: FlashcardAssignmentKind;
  checkMode?: FlashcardMode;
  rescorePending?: string | boolean;
  lockedSettings?: FlashcardModeSettings;
  speak?: FlashcardSpeakStudentSettings & { locked: boolean };
  speakOff?: true;
  missedCards?: true;
  speakChoice?: FlashcardSpeakChoice;
  studySettings?: FlashcardStudySettings;
  cardSelection?: FlashcardCardSelection;
  rules?: FlashcardCheckRules;
  plcId?: string;
  syncGroupId?: string;
  masteryThreshold?: FlashcardMasteryThreshold;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  cardsInContent?: boolean;
  classIds: string[];
  classId?: string;
  periodNames?: string[];
  rosterIds?: string[];
  status: 'active' | 'ended';
  openAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  closeAt?: number | null;
  scoreVisibility?: FlashcardPublishedVisibility;
  scorePublishedAt?: number;
  protection?: ResultsProtection;
  individualTargeting?: boolean;
  createdAt: number;
  endedAt?: number;
}

export interface FlashcardAssignment
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  id: string;
  sessionId: string;
  setId: string;
  setTitle: string;
  teacherUid: string;
  kind: FlashcardAssignmentKind;
  checkMode?: FlashcardMode;
  status: 'active' | 'ended';
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
  archivedAt?: number | null;
  rosterIds?: string[];
  classIds?: string[];
  periodNames?: string[];
  scoreVisibility?: FlashcardPublishedVisibility;
  protection?: ResultsProtection;
  cardSelection?: FlashcardCardSelection;
  rules?: FlashcardCheckRules;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByRosterId?: Record<string, number>;
  plcShare?: { plcId: string; sharedAt: number } | null;
  closedAt?: number | null;
  doneAt?: number | null;
}

export interface FlashcardProgress
  extends FlashcardStudyState, StaffResponseFields {
  classId: string;
  studyMs: number;
  modesUsed: FlashcardMode[];
  tests: Array<{
    at: number;
    types: FlashcardTestType[];
    count: number;
    score: number;
  }>;
  lastActiveAt: number;
  checkLog?: Record<string, FlashcardCheckWriteEntry>;
  submittedAt?: number;
  score?: number;
  total?: number;
  answerLog?: FlashcardAnswerLogEntry[];
  flags?: FlashcardFlag[];
  resultsOverride?: QuizResultsOverride;
  resultsTabWarnings?: number;
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
  completedAttempts?: number;
  forcedSubmit?: 'time' | 'tab';
  attemptStartedAt?: number | import('firebase/firestore').Timestamp;
  handRaisedAt?: number | null;
  tabSwitchWarnings?: number;
  tabExits?: TabExit[];
  cardSubset?: string[] | null;
}

export interface PlcFlashcardSetEntry extends Omit<
  FlashcardSet,
  'folderId' | 'publicShareId' | 'claudeReviewPendingAt'
> {
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  deletedAt?: number | null;
}

export interface PlcFlashcardCardTally {
  term: string;
  definition: string;
  correct: number;
  answered: number;
}

export interface PlcFlashcardResultEntry {
  id: string;
  setId: string;
  setTitle: string;
  kind: FlashcardAssignmentKind;
  classLabel: string;
  students: number;
  completed: number;
  averagePercent: number;
  cards: PlcFlashcardCardTally[];
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
}

export interface FlashcardsConfig {
  view: 'library' | 'present' | 'results';
  libraryTab?: 'library' | 'active' | 'archive';
  activeAssignmentId?: string;
  resultsScreen?: 'monitor' | 'results';
  presentSetId?: string;
  presentSetOwnerUid?: string | null;
  presentShowFirst: FlashcardSide;
  presentShuffle: boolean;
  presentTextZoom?: number;
  lastRosterIdsBySetId?: Record<string, string[]>;
  pasteDraftId?: string;
  monitorShowScores?: boolean;
  monitorShowTabWarnings?: boolean;
  monitorShowProficiency?: boolean;
  monitorSortBy?: 'first' | 'last' | 'status' | 'score';
  monitorFilterBy?: 'all' | 'hi' | 'mid' | 'low' | 'tabs';
}

export type ProjectStepState =
  'notStarted' | 'inProgress' | 'readyForReview' | 'done';

export interface ProjectStep {
  id: string;
  title: string;
  description?: string;
  dueAt?: number;
  requiresApproval?: boolean;
}

export interface ProjectDefinition {
  id: string;
  title: string;
  description?: string;
  steps: ProjectStep[];
  rubric?: Rubric;
  rubricMaxPoints?: number;
  dueAt?: number;
  targets?: QuestionTargetTag[];
  folderId?: string | null;
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

export interface ProjectRun extends SessionWorkKindFields {
  id: string;
  projectId: string;
  teacherUid: string;
  title: string;
  steps: ProjectStep[];
  rubric?: Rubric;
  rubricMaxPoints?: number;
  dueAt?: number;
  classIds: string[];
  classNames?: Record<string, string>;
  approvalStepIds: string[];
  showStatusToStudents?: boolean;
  acceptingUpdates: boolean;
  studentSubmit?: boolean;
  createdAt?: number;
  updatedAt: number;
}

export interface ProjectGroup {
  id: string;
  name: string;
  classId: string;
  memberUids: string[];
  order: number;
  color?: string;
  stepStates: Record<string, ProjectStepState>;
  workLinks?: ProjectWorkLink[];
  driveFolderId?: string;
  lastStepChange?: { stepId: string; at: number };
  submittedAt?: number;
  submittedByUid?: string;
  submittedLate?: boolean;
  updatedAt: number;
}

export interface ProjectGroupWork {
  workLinks: ProjectWorkLink[];
  updatedAt: number;
}

export interface ProjectWorkLink {
  id: string;
  url: string;
  label?: string;
  stepId?: string;
  addedByUid: string;
  addedAt: number;
}

export interface ProjectUpload {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  stepId?: string;
  uploadedByUid: string;
  uploadedAt: number;
  storagePath?: string;
  archiveStatus: ActivityWallArchiveStatus;
  archiveStartedAt?: number;
  archivedAt?: number;
  archiveError?: string;
  driveFileId?: string;
  driveUrl?: string;
  storageCleanupPending?: boolean;
}

export interface ProjectGroupEvent {
  id: string;
  at: number;
  actorUid: string;
  actorRole: 'student' | 'teacher';
  kind: 'stepState' | 'workLink' | 'upload' | 'membership' | 'submission';
  stepId?: string;
  from?: ProjectStepState;
  to?: ProjectStepState;
  detail?: string;
}

export interface ProjectGroupGrade {
  groupId: string;
  rubricScores: WrittenAnswerRubricScore[];
  points: number;
  maxPoints: number;
  comment?: string;
  released: boolean;
  gradedAt: number;
  overridesByUid?: Record<string, { points: number; note?: string }>;
}

export interface ProjectGroupImportEntry {
  id: string;
  name: string;
  classId: string;
  order: number;
  color?: string;
  classLinkSourcedIds: string[];
  testEmails?: string[];
  keepMemberUids?: string[];
}

export interface ProjectsPendingImport {
  rosterId: string;
  at: number;
  groups: { name: string; studentIds: string[]; color?: string }[];
}

export interface ProjectsGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

export interface ProjectsConfig {
  view?: 'manager' | 'board';
  managerTab?: 'library' | 'active' | 'archive';
  projectId?: string;
  projectOwnerUid?: string | null;
  showStatus?: boolean;
  boardCollapsed?: boolean;
  boardClassId?: string;
  pendingImport?: ProjectsPendingImport | null;
  libraryViewMode?: 'grid' | 'list';
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  fontFamily?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export type WritingGrading =
  | { mode: 'ungraded' }
  | { mode: 'points'; points: number }
  | { mode: 'rubric'; rubricId: string; rubricSnapshot: Rubric };

export interface WritingAssignmentDefinition {
  id: string;
  title: string;
  prompt: string;
  stimuli?: QuizStimulus[];
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  grading: WritingGrading;
  targets?: QuestionTargetTag[];
  folderId?: string | null;
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

export interface WritingConfig {
  view?: 'manager' | 'monitor' | 'results';
  monitorSessionId?: string;
  resultsSessionId?: string;
  managerTab?: 'library' | 'active' | 'archive';
  libraryViewMode?: 'grid' | 'list';
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  monitorShowWordCounts?: boolean;
}

export type { WritingResponseStatus, WritingTurnedInBy };

export interface WritingAssignmentSession
  extends PeriodAccessSessionFields, SessionWorkKindFields {
  id: string;
  teacherUid: string;
  itemId: string;
  title: string;
  prompt: string;
  stimuli?: QuizStimulus[];
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  grading: WritingGrading;
  allowPaste: boolean;
  recordingNotice: boolean;
  studentCanViewRecord: boolean;
  spellCheck: boolean;
  timeLimitMinutes?: number;
  tabWarningsEnabled?: boolean;
  tabAwayLimitSeconds?: number;
  blockPrint?: boolean;
  focusLevel?: FocusLevel;
  requireSchoolProfile?: boolean;
  readAloudAll?: boolean;
  language?: string;
  classIds: string[];
  classId?: string;
  periodNames?: string[];
  rosterIds?: string[];
  studentTargetClassIds?: string[];
  individualTargeting?: boolean;
  status: 'active' | 'ended';
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  scorePublishedAt?: number;
  peerReview?: WritingPeerReview | null;
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
}

export interface WritingAssignmentRecord {
  id: string;
  sessionId: string;
  itemId: string;
  title: string;
  teacherUid: string;
  status: 'active' | 'ended';
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
  rosterIds?: string[];
  classIds?: string[];
  periodNames?: string[];
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  timeLimitMinutes?: number;
  accessMode?: AccessMode;
  periodAccess?: Record<string, PeriodAccess>;
  passHold?: PassHold | null;
  dueLocks?: boolean;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  studentTargetClassIds?: string[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  supportActors?: SupportActors;
  overridesByStudentUid?: Record<string, StudentOverride>;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
  closedAt?: number | null;
  doneAt?: number | null;
  peerGroups?: { members: string[] }[];
  rubricExamples?: Record<string, string[]>;
}

export interface WritingResponseSummary {
  wordCount: number;
  savedAt: number;
  writingMs: number;
  sessions: number;
  pasteCount: number;
  pastedChars: number;
  untypedCount: number;
  untypedChars: number;
  dictatedCount?: number;
  dictatedChars?: number;
  awayMs: number;
  awayCount: number;
  logStoppedAt?: number;
}

export interface WritingFeedback {
  pointsAwarded?: number;
  overallComment?: string;
  annotations?: WrittenAnswerAnnotation[];
  rubricScores?: WrittenAnswerRubricScore[];
  excused?: boolean;
  gradedBy: string;
  gradedAt: number;
}

export type WritingResultsOverride = QuizResultsOverride & {
  grade?: WritingGrade;
};

export interface WritingGrade {
  draftId: string;
  draftNumber: number;
  pointsAwarded?: number;
  maxPoints?: number;
  rubricScores?: WrittenAnswerRubricScore[];
  excused?: boolean;
  gradedAt: number;
}

export interface WritingResponse {
  studentUid: string;
  classId: string;
  html: string;
  summary: WritingResponseSummary;
  status: WritingResponseStatus;
  saveCount: number;
  saveKey?: string;
  tabId: string;
  tabAt?: { toMillis: () => number } | null;
  logChunk: number;
  startedAt: number;
  timerStartedAt?: number;
  deadlineAt?: number;
  draftCount: number;
  draftSeq?: number;
  latestDraftId?: string;
  turnedInAt?: number;
  turnedInBy?: WritingTurnedInBy;
  returnedAt?: number;
  grade?: WritingGrade;
  resultsOverride?: WritingResultsOverride;
  logPurgedAt?: number;
  liveView?: QuizLiveViewStamp | null;
  supportAction?: SupportRunMark;
  updatedAt: number;
}

export interface WritingLogChunk {
  log: string;
  closed: boolean;
  updatedAt: number;
}

export interface WritingDraft {
  number: number;
  seq?: number;
  prevDraftId?: string;
  html: string;
  summary: WritingResponseSummary;
  turnedInAt: number;
  turnedInBy: WritingTurnedInBy;
  logMark: { chunk: number; length: number };
  feedback?: WritingFeedback;
  feedbackAt?: number;
  grade?: WritingGrade;
  returnedAt?: number;
  returnKind?: 'return' | 'revision';
}

export type WritingPeerAccess = 'view' | 'comment' | 'edit';

export interface WritingPeerReview {
  access: WritingPeerAccess;
  startedAt: number;
  endedAt?: number | null;
}

export interface WritingPeerMark {
  id: string;
  by: string;
  kind: 'comment' | 'edit';
  start: number;
  end: number;
  quote: string;
  insert?: string;
  body?: string;
  status: 'open' | 'accepted' | 'rejected' | 'resolved';
  createdAt: number;
  resolvedAt?: number;
}

export type WidgetConfig =
  | RoutineGuideConfig
  | UrlWidgetConfig
  | ClockConfig
  | TrafficConfig
  | TextConfig
  | ChecklistConfig
  | RandomConfig
  | DiceConfig
  | SoundConfig
  | DrawingConfig
  | QRConfig
  | EmbedConfig
  | PollConfig
  | WebcamConfig
  | ScoreboardConfig
  | ExpectationsConfig
  | WeatherConfig
  | ScheduleConfig
  | CalendarConfig
  | LunchCountConfig
  | ClassesConfig
  | InstructionalRoutinesConfig
  | TimeToolConfig
  | MiniAppConfig
  | MaterialsConfig
  | StickerBookConfig
  | StickerConfig
  | SeatingChartConfig
  | CatalystConfig
  | CatalystInstructionConfig
  | CatalystVisualConfig
  | SmartNotebookConfig
  | RecessGearConfig
  | PdfConfig
  | QuizConfig
  | TalkingToolConfig
  | BreathingConfig
  | MathToolsConfig
  | MathToolConfig
  | NextUpConfig
  | OnboardingConfig
  | CountdownConfig
  | CarRiderProConfig
  | BlendingBoardConfig
  | MusicConfig
  | SpecialistScheduleConfig
  | GraphicOrganizerConfig
  | RevealGridConfig
  | NumberLineConfig
  | ConceptWebConfig
  | SyntaxFramerConfig
  | HotspotImageConfig
  | StarterPackConfig
  | VideoActivityConfig
  | GuidedLearningConfig
  | CustomWidgetConfig
  | SoundboardConfig
  | ActivityWallConfig
  | WorkSymbolsConfig
  | BloomsTaxonomyConfig
  | BloomsDetailConfig
  | NeedDoPutThenConfig
  | First5Config
  | StationsConfig
  | FlashcardsConfig
  | ProjectsConfig
  | ArtsLettersAgendaConfig
  | FocusConfig
  | WritingConfig
  | AgendaConfig
  | AiResponsibleUseConfig;

export type ConfigForWidget<T extends WidgetType> = T extends 'url'
  ? UrlWidgetConfig
  : T extends 'soundboard'
    ? SoundboardConfig
    : T extends 'clock'
      ? ClockConfig
      : T extends 'traffic'
        ? TrafficConfig
        : T extends 'text'
          ? TextConfig
          : T extends 'checklist'
            ? ChecklistConfig
            : T extends 'random'
              ? RandomConfig
              : T extends 'dice'
                ? DiceConfig
                : T extends 'sound'
                  ? SoundConfig
                  : T extends 'drawing'
                    ? DrawingConfig
                    : T extends 'qr'
                      ? QRConfig
                      : T extends 'embed'
                        ? EmbedConfig
                        : T extends 'poll'
                          ? PollConfig
                          : T extends 'webcam'
                            ? WebcamConfig
                            : T extends 'scoreboard'
                              ? ScoreboardConfig
                              : T extends 'expectations'
                                ? ExpectationsConfig
                                : T extends 'weather'
                                  ? WeatherConfig
                                  : T extends 'schedule'
                                    ? ScheduleConfig
                                    : T extends 'calendar'
                                      ? CalendarConfig
                                      : T extends 'lunchCount'
                                        ? LunchCountConfig
                                        : T extends 'classes'
                                          ? ClassesConfig
                                          : T extends 'instructionalRoutines'
                                            ? InstructionalRoutinesConfig
                                            : T extends 'time-tool'
                                              ? TimeToolConfig
                                              : T extends 'miniApp'
                                                ? MiniAppConfig
                                                : T extends 'materials'
                                                  ? MaterialsConfig
                                                  : T extends 'stickers'
                                                    ? StickerBookConfig
                                                    : T extends 'sticker'
                                                      ? StickerConfig
                                                      : T extends 'seating-chart'
                                                        ? SeatingChartConfig
                                                        : T extends 'catalyst'
                                                          ? CatalystConfig
                                                          : T extends 'catalyst-instruction'
                                                            ? CatalystInstructionConfig
                                                            : T extends 'catalyst-visual'
                                                              ? CatalystVisualConfig
                                                              : T extends 'smartNotebook'
                                                                ? SmartNotebookConfig
                                                                : T extends 'recessGear'
                                                                  ? RecessGearConfig
                                                                  : T extends 'pdf'
                                                                    ? PdfConfig
                                                                    : T extends 'quiz'
                                                                      ? QuizConfig
                                                                      : T extends 'talking-tool'
                                                                        ? TalkingToolConfig
                                                                        : T extends 'breathing'
                                                                          ? BreathingConfig
                                                                          : T extends 'mathTools'
                                                                            ? MathToolsConfig
                                                                            : T extends 'mathTool'
                                                                              ? MathToolConfig
                                                                              : T extends 'nextUp'
                                                                                ? NextUpConfig
                                                                                : T extends 'onboarding'
                                                                                  ? OnboardingConfig
                                                                                  : T extends 'countdown'
                                                                                    ? CountdownConfig
                                                                                    : T extends 'car-rider-pro'
                                                                                      ? CarRiderProConfig
                                                                                      : T extends 'blending-board'
                                                                                        ? BlendingBoardConfig
                                                                                        : T extends 'music'
                                                                                          ? MusicConfig
                                                                                          : T extends 'specialist-schedule'
                                                                                            ? SpecialistScheduleConfig
                                                                                            : T extends 'graphic-organizer'
                                                                                              ? GraphicOrganizerConfig
                                                                                              : T extends 'concept-web'
                                                                                                ? ConceptWebConfig
                                                                                                : T extends 'reveal-grid'
                                                                                                  ? RevealGridConfig
                                                                                                  : T extends 'numberLine'
                                                                                                    ? NumberLineConfig
                                                                                                    : T extends 'syntax-framer'
                                                                                                      ? SyntaxFramerConfig
                                                                                                      : T extends 'hotspot-image'
                                                                                                        ? HotspotImageConfig
                                                                                                        : T extends 'starter-pack'
                                                                                                          ? StarterPackConfig
                                                                                                          : T extends 'video-activity'
                                                                                                            ? VideoActivityConfig
                                                                                                            : T extends 'guided-learning'
                                                                                                              ? GuidedLearningConfig
                                                                                                              : T extends 'custom-widget'
                                                                                                                ? CustomWidgetConfig
                                                                                                                : T extends 'activity-wall'
                                                                                                                  ? ActivityWallConfig
                                                                                                                  : T extends 'work-symbols'
                                                                                                                    ? WorkSymbolsConfig
                                                                                                                    : T extends 'blooms-taxonomy'
                                                                                                                      ? BloomsTaxonomyConfig
                                                                                                                      : T extends 'blooms-detail'
                                                                                                                        ? BloomsDetailConfig
                                                                                                                        : T extends 'need-do-put-then'
                                                                                                                          ? NeedDoPutThenConfig
                                                                                                                          : T extends 'first-5'
                                                                                                                            ? First5Config
                                                                                                                            : T extends 'stations'
                                                                                                                              ? StationsConfig
                                                                                                                              : T extends 'flashcards'
                                                                                                                                ? FlashcardsConfig
                                                                                                                                : T extends 'projects'
                                                                                                                                  ? ProjectsConfig
                                                                                                                                  : T extends 'review'
                                                                                                                                    ? ReviewConfig
                                                                                                                                    : T extends 'routineGuide'
                                                                                                                                      ? RoutineGuideConfig
                                                                                                                                      : T extends 'arts-letters-agenda'
                                                                                                                                        ? ArtsLettersAgendaConfig
                                                                                                                                        : T extends 'focus'
                                                                                                                                          ? FocusConfig
                                                                                                                                          : T extends 'writing'
                                                                                                                                            ? WritingConfig
                                                                                                                                            : T extends 'agenda'
                                                                                                                                              ? AgendaConfig
                                                                                                                                              : T extends 'ai-responsible-use'
                                                                                                                                                ? AiResponsibleUseConfig
                                                                                                                                                : never;

export interface WidgetComponentProps {
  widget: WidgetData;
  isStudentView?: boolean;
  scale?: number;
  studentPin?: string | null;
  isSpotlighted?: boolean;
  updateDashboardSettings?: (updates: Partial<DashboardSettings>) => void;
  isActive?: boolean;
}

export interface WidgetLayout {
  header?: React.ReactNode;

  content: React.ReactNode;

  footer?: React.ReactNode;

  contentClassName?: string;

  padding?: string;
}

export type WidgetOutput = WidgetLayout | React.ReactNode;

export interface WidgetData {
  id: string;
  type: WidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  xProp?: number;
  yProp?: number;
  wProp?: number;
  hProp?: number;
  aspectRatio?: number;
  z: number;
  flipped: boolean;
  version?: number;
  minimized?: boolean;
  maximized?: boolean;
  customTitle?: string | null;
  isLive?: boolean;
  isLocked?: boolean;
  isPinned?: boolean;
  transparency?: number;
  configVersion?: number;
  annotation?: DrawingConfig;
  buildingId?: string;
  groupId?: string;
  transient?: boolean;
  lastUse?: { uid: string; at: number };
  config: WidgetConfig;

  backgroundColor?: string;
  fontFamily?: GlobalFontFamily;
  baseTextSize?: 'sm' | 'base' | 'lg' | 'xl' | '2xl';
}

type DistributedPartial<T> = T extends unknown ? Partial<T> : never;
export type AddWidgetOverrides = Omit<Partial<WidgetData>, 'config'> & {
  config?: DistributedPartial<WidgetConfig>;
};

export interface DockFolder {
  id: string;
  name: string;
  items: (WidgetType | InternalToolType)[];
}

export type InternalToolType = 'record' | 'magic' | 'remote';

export type DockItem =
  | { type: 'tool'; toolType: WidgetType | InternalToolType }
  | { type: 'folder'; folder: DockFolder };

export interface DashboardSettings {
  quickAccessWidgets?: (WidgetType | InternalToolType)[];
  disableCloseConfirmation?: boolean;
  spotlightWidgetId?: string | null;
  remoteControlEnabled?: boolean;
  backgroundFromApp?: boolean;
}

export interface UserRolesConfig {
  students: string[];
  teachers: string[];
  betaTeachers: string[];
  admins: string[];
}

export interface UserProfile {
  selectedBuildings: string[];
  gradesTaught?: string[];
  subjectsTaught?: string[];
  language?: string;
  savedWidgetConfigs?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  savedWidgetPresets?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  boardScreen?: { w: number; h: number; at: number };
  savedWidgetConfigsPreV2?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  penColors?: string[];
  setupCompleted?: boolean;
  lastActiveCollectionId?: string | null;
  lastBoardIdByCollection?: Record<string, string>;
  disableCloseConfirmation?: boolean;
  remoteControlEnabled?: boolean;
  dockPosition?: DockPosition;
  settingsDrawerWidth?: number;
  quizMonitorColorsEnabled?: boolean;
  quizMonitorScoreDisplay?: 'percent' | 'count' | 'hidden';
  spartyEnabled?: boolean;
  alignmentGuidesEnabled?: boolean;
  spellCheckEnabled?: boolean;
  timeToolStartSeconds?: number;
  dockItems?: DockItem[];
  libraryOrder?: (WidgetType | InternalToolType)[];
  dockInitialized?: boolean;
  hiddenTools?: (WidgetType | InternalToolType)[];
  favoriteBackgrounds?: string[];
  recentBackgrounds?: string[];
}

export const ROOT_COLLECTION_KEY = '_root_' as const;

export interface SharedGroup {
  id: string;
  name: string;
  color?: string;
  rosterGroupId?: string;
}

export interface SpartStickerDropPayload {
  icon: string;
  color: string;
  label?: string;
  url?: string;
}

export type DashboardShareRole = 'owner' | 'collaborator' | 'viewer';

export interface ConnectionAction {
  widgetId: string;
  action: string;
  params?: Record<string, unknown>;
}

export interface ConnectionStep {
  id: string;
  actions: ConnectionAction[];
  waitSeconds?: number;
  advance?: 'now' | 'next';
}

export interface ConnectionRun {
  deviceId: string;
  stepIndex: number;
  stepStartedAt: number;
  loops: number;
  block?: ConnectionBlock;
}

export interface ConnectionBlock {
  endsAt: number;
  task: string;
  minutes: number;
  sound: string;
}

export interface SequenceConnection {
  id: string;
  kind: 'sequence';
  steps: ConnectionStep[];
  repeat: 'until-done' | 'once' | 'count';
  repeatCount?: number;
  run?: ConnectionRun | null;
}

export interface FollowConnection {
  id: string;
  kind: 'follow';
  leaderId: string;
  followerId: string;
}

export type WidgetConnection = SequenceConnection | FollowConnection;

export interface Dashboard {
  id: string;
  name: string;
  driveFileId?: string;
  background: string;
  thumbnailUrl?: string;
  widgets: WidgetData[];
  globalStyle?: GlobalStyle;
  sharedGroups?: SharedGroup[];
  createdAt: number;
  isDefault?: boolean;
  order?: number;
  collectionId?: string | null;
  isPinned?: boolean;
  settings?: DashboardSettings;
  libraryOrder?: (WidgetType | InternalToolType)[];
  defaultRosterId?: string;
  updatedAt?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  linkedShareId?: string;
  linkedShareRole?: DashboardShareRole;
  linkedShareHostName?: string;
  linkedShareHostUid?: string;
  linkedShareHostDashboardId?: string;
  linkedShareEnded?: boolean;
  annotationOverlay?: {
    objects: DrawableObject[];
    updatedAt?: number;
    canvasWidth?: number;
    canvasHeight?: number;
  };
  claudeEditedAt?: number;
  claudeAction?: 'created' | 'edited';
  claudeUnseen?: boolean;
  triggerClaims?: Record<string, number>;
  connections?: WidgetConnection[];
}

export type SharedBoardIntendedMode =
  'copy' | 'synced' | 'view-only' | 'substitute';

export interface SubstituteShareDriveGrant {
  email: string;
  fileId: string;
  permissionId: string;
}

export interface SubstituteShareRoster {
  id: string;
  name: string;
  driveFileId: string;
}

export interface SubstituteShareFields {
  expiresAt: number;
  buildingId: string;
  initialState: WidgetData[];
  subEmails?: string[];
  driveGrants?: SubstituteShareDriveGrant[];
  sharedRosters?: SubstituteShareRoster[];
  namesFileId?: string;
}

export interface SharedBoardParticipant {
  role: 'collaborator' | 'viewer';
  joinedAt: number;
  displayName?: string;
}

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning' | 'loading';
  action?: {
    label: string;
    onClick: () => void;
    secondary?: { label: string; onClick: () => void };
    tourId?: TourAnchorId;
    persist?: boolean;
  };
  leaving?: boolean;
  replaceKey?: string;
}

export type WidgetCategory =
  'time' | 'management' | 'instruction' | 'interaction' | 'media' | 'fun';

export interface ToolMetadata {
  type: WidgetType | InternalToolType;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  color: string;
  category?: WidgetCategory;
  keywords?: string[];
  defaultWidth?: number;
  defaultHeight?: number;
  minWidth?: number;
  minHeight?: number;
  customWidgetId?: string;
  customWidgetIcon?: string;
}

export type AccessLevel = 'admin' | 'beta' | 'public';

export type UserTier = 'internal' | 'org' | 'free';

export type GlobalFeature =
  | 'live-session'
  | 'gemini-functions'
  | 'dashboard-sharing'
  | 'dashboard-import'
  | 'substitute-sharing'
  | 'sharp-video-backgrounds'
  | 'magic-layout'
  | 'smart-paste'
  | 'smart-poll'
  | 'screen-recording'
  | 'remote-control'
  | 'video-activity-audio-transcription'
  | 'ai-file-context'
  | 'org-admin-writes'
  | 'assignment-modes'
  | 'share-link-tracking'
  | 'personal-spotify'
  | 'google-classroom'
  | 'anonymous-join'
  /** Fail-closed: read it through `canAccessQuizMediaResponse`, never `canAccessFeature`. */
  | 'quiz-media-response'
  /** Fail-closed; read it through `canAccessQuizWhiteboardResponse`, which also needs `quiz-media-response`. */
  | 'quiz-whiteboard-response'
  | 'quiz-read-aloud'
  | 'speech-to-text'
  | 'speech-to-text-ai-transcription'
  | 'speech-to-text-tidy-up'
  /** Teacher-authored AI quiz translations for multilingual learners. */
  | 'quiz-translation'
  /** "Draft with AI" inside the question-bank editor; AND-ed with `gemini-functions`. */
  | 'question-bank-ai'
  /** Import Schoology Tests/Quizzes, Assessments and question banks (docs/plans/shipped/SCHOOLOGY_QUIZ_IMPORT.md Q14). */
  | 'schoology-quiz-import'
  /** Paper answer sheets; only meaningful while the district switch is on. */
  | 'paper-answer-sheets'
  /** Saved class groups inside board widgets; AND-ed with the district switch. */
  | 'roster-groups'
  /** Importing a quiz from a test document; AND-ed with the district switch. */
  | 'quiz-document-import'
  /** The AI reader for that import; AND-ed with `quiz-document-import` and `gemini-functions`. */
  | 'quiz-document-ai-reader'
  /** Splits a typed PDF with version headings without AI. */
  | 'quiz-import-versions-plain'
  /** Live tours on other websites, played by the Chrome extension (docs/plans/CHROME_EXTENSION.md T12). */
  | 'web-tours'
  | 'image-upload-compression'
  /** Library Mini Apps are written to a board as id, title and date, without the html. */
  | 'mini-app-slim-copies'
  | 'freshservice-sync'
  | 'live-tour-freshservice'
  /** Tab-away clock, auto-submit when away too long, and the teacher's exit log. */
  | 'tab-away-timer'
  /** Clock widget analog and combined faces. */
  | 'clock-analog-face'
  /** Talking Tool shows a building's own starters and signal pictures. */
  | 'student-discourse'
  /** Students add selected passage or PDF text to a written answer as a tracked quote. */
  | 'quiz-stimulus-quotes'
  /** Students highlight and annotate passages, and read with a guide bar. */
  | 'quiz-passage-tools'
  /** Desmos calculator stimulus on quiz questions. */
  | 'quiz-calculator-stimulus'
  | 'quiz-word-bank'
  /** Live tour editing v2: pick and pause clear the stage, checkpoints, sandboxed replays, tour materials. */
  | 'live-tour-editing-v2'
  /** Handwritten free-response boxes on paper answer sheets, transcribed for grading. */
  | 'paper-handwritten-responses'
  /** Device quiz whose written questions students answer on a printed sheet that is scanned back in. */
  | 'paper-written-hybrid'
  | 'paper-reword-sync'
  /** AI transcription of scanned handwritten answers; off means teachers grade the crop. */
  | 'paper-handwriting-ai'
  /** Each student's scanned pages kept at import and printed with marks (docs/plans/shipped/QUIZ_PAPER_KEPT_PAGES.md). */
  | 'paper-kept-pages'
  | 'paper-pages-student-view'
  /** Highlights, shapes, stamps and pinned comments on handwritten answers, printed on the work. */
  | 'paper-image-markup'
  /** Score bubbles under written boxes on printed sheets, read on scan import as the grade. */
  | 'paper-score-bubbles'
  | 'paper-rubric-pages'
  /** Lunch Count reports sent by the server instead of the browser. */
  | 'lunch-count-server-send'
  /** Total points on a rubric and a Scale on a scoring guide (docs/plans/shipped/QUIZ_RUBRIC_SCORE_SCALING.md). */
  | 'rubric-score-scaling'
  /** Read a rubric from a PDF, Word file, picture or page with AI (Library page Rubrics, Import, rubric builder). */
  | 'rubric-ai-import'
  /** Claude connector: teachers connect Claude to their library (docs/plans/shipped/CLAUDE_CONNECTOR.md). */
  | 'claude-connector'
  /** Teacher-paced (live) Video Activity sessions, chosen at assign time (docs/plans/shipped/VA_TEACHER_PACED.md). */
  | 'video-activity-live'
  /** Quiz Student view: teachers take a quiz as students see it, with focus-mode toggles; nothing is saved. */
  | 'quiz-student-view'
  /** Quiz Monitor Live view: a teacher watches one student's in-progress attempt, redrawn from saved data. */
  | 'quiz-live-view'
  /** Live view's Nudge button. */
  | 'quiz-live-view-nudge'
  /** The note a teacher can add to a Live view Nudge. */
  | 'quiz-live-view-nudge-note'
  /** Live view's Screenshot button. */
  | 'quiz-live-view-screenshot'
  /** Quiz setting that shows students their score as soon as they submit. */
  | 'quiz-score-on-submit'
  /** Teacher gradebook route (docs/plans/shipped/GRADEBOOK.md). */
  | 'gradebook'
  /** Teacher Analysis page, apart from the gradebook (docs/plans/shipped/ANALYSIS.md). */
  | 'analysis'
  /** Student Grades tab in My Assignments (docs/plans/shipped/GRADEBOOK.md D35). */
  | 'student-gradebook'
  /** Quiz assign/edit: an overall time limit per attempt with a student countdown. */
  | 'quiz-time-limit'
  /** Routine Guide widget, the instructional routines redesign. */
  | 'routine-guide'
  /** Class groups with a weekly schedule that pop a reminder on the open board. */
  | 'group-reminders'
  /** Group reminders: the Symbol step of the class group editor. */
  | 'group-symbols'
  /** Group reminders: the Schedule step and the reminders it pops on the board. */
  | 'group-schedules'
  /** Group reminders: the Additional settings step of the class group editor. */
  | 'group-settings'
  /** Sub shares bundle only the calendars the host ticks; board-share item picks are never seeded from share widgets. */
  | 'share-content-safeguards'
  /** My Classes "View Student Page": a class's student page, read from the teacher's own sessions. */
  | 'class-student-page'
  /** Course and Agenda: link classes into a Course and set its daily Agenda in My Classes (docs/plans/COURSE_AND_AGENDA.md). */
  | 'course-agenda'
  /** Per-widget AI switches; ids match the server's `global_permissions` quota docs. */
  | 'quiz'
  | 'video-activity-ai'
  | 'guided-learning-ai'
  | 'mini-app-ai'
  | 'drawing-ai'
  | 'webcam-ai'
  | 'flashcards-ai'
  | 'dashboard-layout'
  | 'instructional-routine'
  | 'ocr'
  /** Transcript and drafted notes from a meeting recording; AND-ed with `gemini-functions`. */
  | 'plc-meeting-ai-notes'
  /** Group Notes & Docs: embedded Google Docs keep Google's menus and toolbar. */
  | 'plc-docs-toolbar'
  /** Team action items sync to the assignee's Google Tasks (docs/plans/shipped/GOOGLE_TASKS_ACTION_ITEMS.md). */
  | 'google-tasks-sync'
  /** AI coach that checks a draft team goal against the district rubric (docs/plans/shipped/TEAMS_REDESIGN.md T22). */
  | 'plc-goal-coach'
  | 'plc-video-results'
  /** Generate with AI on a Help Center tour: fills its title, description, category, audience and widgets. */
  | 'help-center-ai'
  /** Embed: a Reload button on the floating toolbar that reloads just the embedded page. */
  | 'embed-reload'
  /** Mini Apps: AI builds graded apps, with questions and an answer key, for teachers with Mini App submissions. */
  | 'mini-app-ai-graded'
  /** Fill in the blank: Dropdown and Drag blank types beside Typed (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M6). */
  | 'quiz-blank-types'
  /** Need Do Put Then redesign: toggled columns, inline editing, Materials sync. */
  | 'need-do-put-then-redesign'
  /** Weather: a details panel (dew point, humidity, wind and more) in buildings the admin allows. */
  | 'weather-details'
  /** Sound widget target level, Too loud alert, calibration, quiet time goal and summary (pro-grade-2/NOISE_METER_PLAN.md). */
  | 'noise-meter-pro'
  /** Camera as a document camera: zoom, pan, rotate, freeze, draw, compare, resolution. */
  | 'document-camera-pro'
  /** Drawing zoom and pan, highlighter, laser pointer, sticky notes, shape polish and copy/paste (pro-grade-2/WHITEBOARD_PLAN.md). */
  | 'whiteboard-pro'
  /** Flashcards Speak study mode (docs/multilingual-pronunciation-engine.md F15). Fail-closed for admins too. */
  | 'flashcards-speak'
  /** Teachers add their own YouTube songs to the Music widget's station list. */
  | 'music-my-songs'
  /** Copy, paste and print blocking and fullscreen on quiz and video activity pages (CHROME_EXTENSION.md F14). */
  | 'focus-sessions'
  | 'input-signals'
  /** Shows a sign on quiz attempts that ran outside a school-managed Chrome profile; needs the extension pushed to students. */
  | 'managed-profile-check'
  /** Focus mode assignments open only in a school-account Chrome profile with the SpartBoard extension. */
  | 'require-school-profile'
  /** "Require fullscreen" on published results. */
  | 'results-fullscreen'
  /** Assign to Staff: district Google sign-in links with named results (any assignment type). */
  | 'staff-audience'
  /** Professional Learning: staff PD modules, records and certificates (docs/plans/PROFESSIONAL_LEARNING.md L31). */
  | 'professional-learning'
  /** Professional Learning emails: assigned, due soon, Monday digest and Email a reminder (L29). */
  | 'pl-reminder-emails'
  /** District library: admin-published quizzes and banks teachers add as linked copies (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M26-M31). */
  | 'district-library'
  /** One Import from any file, URL, page Send or paste into SpartBoard (docs/plans/IMPORT.md D29). */
  | 'universal-import'
  /** Per-type Import rollout, each ANDed with universal-import (docs/plans/IMPORT.md). */
  | 'import-extension-send'
  | 'import-board-drop'
  | 'import-flashcards'
  | 'import-google-forms'
  | 'import-activity-wall'
  | 'import-new-board'
  | 'import-guided-learning'
  | 'import-notebook'
  | 'import-video-activity'
  | 'import-mini-app'
  | 'import-pdf'
  | 'import-sticker'
  | 'import-embed'
  | 'import-link'
  | 'import-schoology-course'
  | 'import-straight-to-board'
  /** AI questions on a YouTube import (docs/plans/IMPORT.md D35). */
  | 'video-import-ai'
  /** Library and Assigned tabs with a status per class (docs/plans/shipped/ASSIGNED_TAB.md D19). */
  | 'assigned-tab'
  /** One dated Assigned list and one page per assignment (docs/plans/ASSIGNED_LIST_AND_PAGE.md F1). */
  | 'assignment-page'
  /** Writing peer review: teachers pair students to read, comment on or suggest edits to each other's writing. */
  | 'writing-peer-review'
  /** The sidebar Assignments hub; on for everyone until an admin narrows it. */
  | 'assignments-hub'
  /** Teachers record their voice for a quiz question prompt. */
  | 'quiz-question-audio'
  | 'quiz-random-numbers'
  | 'quiz-keep-option-order'
  | 'quiz-multi-part-items'
  | 'quiz-categorize'
  | 'quiz-structured-passages'
  | 'quiz-section-scoring'
  | 'quiz-teacher-scored-items'
  | 'quiz-import-structure'
  | 'student-live-tours'
  /** Student Overview shows published results, and Up next rows say View results. */
  | 'student-results-overview'
  /** Support staff attached to chosen students, and their Caseload page (docs/plans/shipped/SUPPORT_STAFF.md). */
  | 'support-staff'
  /** Support notes between Support staff and a student's teachers; also needs `support-staff` (docs/plans/shipped/CASELOAD_REDESIGN.md C24). */
  | 'support-notes'
  /** Support staff run an assignment for one of their students (docs/plans/shipped/CASELOAD_REDESIGN.md C7). */
  | 'support-staff-run'
  /** Sidebar Library page; Rubrics first, then Assigned and every library. */
  | 'library-page'
  /** Another district's admins get their own District settings and Substitute Portal. */
  | 'district-admins'
  /** Writing results: show or hide one student's score and feedback apart from Return. */
  | 'writing-student-results'
  /** Dice widget: coin flip, spinner, random number, tally and add/remove on the face. */
  | 'dice-modes'
  /** Scoreboard: click a team name on the widget to rename it. */
  | 'widget-face-edit'
  /** Quiz passwords: one for the class and one for any student, checked on the server before the quiz opens. */
  | 'assignment-passwords'
  /** Quiz monitor: one Let in now that also reopens or unlocks, past any close. */
  | 'student-let-in'
  /** To-Dos and Text: link words to a web address, a widget or a library item. */
  | 'widget-links'
  | 'page-frame'
  | 'prompt-live-italic'
  | 'excluded-student-count'
  | 'schoology-unopened-scores'
  | 'quiz-skip-students'
  | 'starter-board';

export interface SpeechToTextSettings {
  engine: 'browser' | 'hybrid';
  tidyUp: boolean;
}

export interface SpeechToTextUsage {
  seconds?: number;
  clips?: number;
  tidyCalls?: number;
}

export interface QuizTranslationSettings {
  enabledLanguages: string[];
  monthlyCapUnits: number;
  monthlyCapOutputTokens: number;
  updatedAt: number;
  updatedBy: string;
}

export type QuizReadAloudPart =
  | { kind: 'question' }
  | { kind: 'choice'; index: number }
  | {
      kind:
        | 'matchingLeft'
        | 'matchingRight'
        | 'orderingItem'
        | 'categoryName'
        | 'categoryCard';
      index: number;
    }
  | { kind: 'stimulus'; stimulusId: string }
  | { kind: 'whole' };

export interface QuizReadAloudTiming {
  kind: string;
  index?: number;
  startMs: number;
}

export interface QuizReadAloudManifest {
  status: 'preparing' | 'ready' | 'partial' | 'failed';
  voice: string;
  preparedAt?: number;
  startedAt?: number;
  files: Record<string, string>;
  timings?: Record<string, QuizReadAloudTiming[]>;
  stimulusChunks?: Record<string, string[]>;
  failedKeys?: string[];
  localized?: Record<string, QuizReadAloudLocaleManifest>;
  failedReason?: string;
}

export interface QuizReadAloudLocaleManifest {
  voice: string;
  files: Record<string, string>;
  timings?: Record<string, QuizReadAloudTiming[]>;
  failedKeys?: string[];
}

export interface QuizReadAloudAdminSettings {
  voicesByLanguage: Record<string, string>;
  standardVoicesByLanguage: Record<string, string>;
  defaultLanguage: string;
  neural2MonthlyCapChars: number;
  speakingRateDefault: number;
}

export interface GlobalFeaturePermission {
  featureId: GlobalFeature;
  accessLevel: AccessLevel;
  betaUsers: string[];
  excludedUsers?: string[];
  enabled: boolean;
  buildings?: string[];
  minTier?: UserTier;
  config?: Record<string, unknown>;
  graduated?: boolean;
  userOptIn?: boolean;
  rolloutPercent?: number;
}

export type AssignmentMode = 'submissions' | 'view-only';

export type AssignmentWidgetKey =
  'quiz' | 'videoActivity' | 'miniApp' | 'guidedLearning';

export type AssignmentModesConfig = Partial<
  Record<AssignmentWidgetKey, AssignmentMode>
>;

export interface AppSettings {
  geminiDailyLimit: number;
  logoUrl?: string;
  lastResultsProtection?: ResultsProtection;
}

export type GradeLevel = 'k-2' | '3-5' | '6-8' | '9-12';

export type DockPosition = 'bottom' | 'left' | 'right';

export type GradeFilter = GradeLevel | 'all';

export interface FeaturePermission {
  widgetType: WidgetType | InternalToolType;
  accessLevel: AccessLevel;
  betaUsers: string[];
  excludedUsers?: string[];
  enabled: boolean;
  buildings?: string[];
  gradeLevels?: GradeLevel[];
  displayName?: string;
  minTier?: UserTier;
  config?: Record<string, unknown>;
}

export interface QuizBuildingConfig {
  handRaiseMode?: 'teacher-choice' | 'force-on' | 'force-off';
  liveViewAlwaysNotify?: boolean;
}

export interface CarRiderProGlobalConfig {
  url?: string;
}

export interface BlendingBoardGlobalConfig {
  url?: string;
}

export interface First5GlobalConfig {
  activeDayNumber?: number;
  referenceDate?: string;
  dockDefaults?: Record<string, boolean>;
}

export interface First5Config {
  readonly __brand?: 'first-5';
}

export interface LunchCountGlobalConfig {
  schumannSheetId?: string;
  intermediateSheetId?: string;
  submissionUrl?: string;
}

export interface BackgroundPreset {
  id: string;
  url: string;
  label: string;
  thumbnailUrl?: string;
  active: boolean;
  accessLevel: AccessLevel;
  betaUsers: string[];
  createdAt: number;
  category?: string;
  tags?: string[];
  buildingIds?: string[];
  featured?: boolean;
}

export type GlobalFontFamily =
  | 'sans'
  | 'serif'
  | 'mono'
  | 'handwritten'
  | 'rounded'
  | 'fun'
  | 'comic'
  | 'slab'
  | 'retro'
  | 'marker'
  | 'cursive';

export interface GlobalStyle {
  fontFamily: GlobalFontFamily;
  windowTransparency: number;
  windowBorderRadius: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  dockTransparency: number;
  dockBorderRadius: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | 'full';
  dockTextColor: string;
  dockTextShadow: boolean;
  primaryColor?: string;
  accentColor?: string;
  windowTitleColor?: string;
}

export interface ScalingConfig {
  baseWidth: number;
  baseHeight: number;
  canSpread?: boolean;
  skipScaling?: boolean;
  padding?: number;
}

export type AnnouncementActivationType = 'manual' | 'scheduled';
export type AnnouncementDismissalType =
  'user' | 'scheduled' | 'duration' | 'admin';

export interface Announcement {
  id: string;
  name: string;
  widgetType: WidgetType;
  widgetConfig: Record<string, unknown>;
  widgetSize: { w: number; h: number };
  maximized: boolean;
  activationType: AnnouncementActivationType;
  scheduledActivationTime?: string;
  scheduledActivationDate?: string;
  scheduledEndDate?: string;
  scheduledEndTime?: string;
  isActive: boolean;
  activatedAt: number | null;
  dismissalType: AnnouncementDismissalType;
  scheduledDismissalTime?: string;
  dismissalDurationSeconds?: number;
  targetBuildings: string[];
  targetUsers?: string[];
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  orgId?: string;
}

export const DEFAULT_GLOBAL_STYLE: GlobalStyle = {
  fontFamily: 'sans',
  windowTransparency: 0.8,
  windowBorderRadius: '2xl',
  dockTransparency: 0.4,
  dockBorderRadius: '2xl',
  dockTextColor: '#334155', // Slate 700 (dark grey)
  dockTextShadow: false,
  primaryColor: '#2d3f89', // brand-blue-primary
  accentColor: '#ad2122', // brand-red-primary
  windowTitleColor: '#ffffff',
};

export interface DashboardTemplate {
  id: string;
  name: string;
  description: string;
  type?: 'board';
  widgets: WidgetData[];
  globalStyle?: Partial<GlobalStyle>;
  background?: string;
  connections?: WidgetConnection[];
  tags: string[];
  targetGradeLevels: GradeLevel[];
  targetBuildings: string[];
  enabled: boolean;
  accessLevel: 'admin' | 'beta' | 'public';
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export interface BoardTemplateSnapshot {
  id: string;
  name: string;
  background: string;
  widgets: WidgetData[];
  globalStyle?: Partial<GlobalStyle>;
  settings?: DashboardSettings;
  libraryOrder?: (WidgetType | InternalToolType)[];
  viewportWidth?: number;
  viewportHeight?: number;
  connections?: WidgetConnection[];
  createdAt: number;
}

export interface CollectionTemplateSnapshot {
  name: string;
  color?: string;
  icon?: string;
  defaultBoardSnapshotId?: string;
}

export interface CollectionTemplate {
  id: string;
  type: 'collection';
  name: string;
  description: string;
  collectionSnapshot: CollectionTemplateSnapshot;
  boardSnapshots: BoardTemplateSnapshot[];
  tags: string[];
  targetGradeLevels: GradeLevel[];
  targetBuildings: string[];
  enabled: boolean;
  accessLevel: 'admin' | 'beta' | 'public';
  createdAt: number;
  updatedAt: number;
  createdBy: string;
}

export type AnyTemplate = DashboardTemplate | CollectionTemplate;

export const isCollectionTemplate = (t: AnyTemplate): t is CollectionTemplate =>
  t.type === 'collection';

export const isBoardTemplate = (t: AnyTemplate): t is DashboardTemplate =>
  t.type === 'board' || t.type === undefined;

export type CustomBlockType =
  | 'text'
  | 'heading'
  | 'image'
  | 'reveal'
  | 'flip-card'
  | 'conditional-label'
  | 'badge'
  | 'traffic-light'
  | 'divider'
  | 'spacer'
  // Input & Control blocks
  | 'cb-button'
  | 'counter'
  | 'toggle'
  | 'stars'
  | 'text-input'
  | 'poll'
  // Game & Assessment blocks
  | 'multiple-choice'
  | 'match-pair'
  | 'hotspot'
  | 'sort-bin'
  // Progress & Measurement blocks
  | 'progress'
  | 'timer'
  | 'score'
  | 'checklist';

export type BlockEvent =
  | 'on-click'
  | `on-spot-clicked-${number}`
  | 'on-correct'
  | 'on-incorrect'
  | 'on-all-matched'
  | 'on-item-sorted'
  | 'on-all-sorted'
  | 'on-timer-end'
  | 'on-timer-start'
  | 'on-timer-stop'
  | `on-counter-reach-${number}`
  | `on-score-reach-${number}`
  | `on-value-reach-${number}`
  | 'on-toggle-on'
  | 'on-toggle-off'
  | `on-vote-option-${number}`
  | `on-star-rated-${number}`
  | 'on-item-checked'
  | 'on-all-checked'
  | 'on-input-submit';

export type BlockAction =
  | 'show'
  | 'hide'
  | 'reveal'
  | 'flip'
  | 'flip-back'
  | 'set-text'
  | 'set-image'
  | 'increment'
  | 'decrement'
  | 'set-value'
  | 'reset'
  | 'reset-all'
  | 'start-timer'
  | 'stop-timer'
  | 'set-traffic'
  | 'play-sound'
  | 'show-toast'
  | 'check-item'
  | 'add-score'
  | 'toggle-on'
  | 'toggle-off'
  | 'select-option'
  | 'complete-pair'
  | 'sort-item'
  | 'vote-option';

export interface BlockConnection {
  id: string;
  sourceBlockId: string;
  event: string;
  targetBlockId: string;
  action: BlockAction;
  actionPayload?: string;
  actionValue?: number;
  condition?: {
    watchBlockId: string;
    operator: 'gte' | 'lte' | 'eq' | 'neq';
    value: number | boolean;
  };
}

export interface BlockStyle {
  backgroundColor?: string;
  textColor?: string;
  borderRadius?: string;
  padding?: string;
  fontSize?: string;
}

export interface TextBlockConfig {
  text: string;
}
export interface HeadingBlockConfig {
  text: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}
export interface ImageBlockConfig {
  url: string;
  alt?: string;
  objectFit?: 'cover' | 'contain';
}
export interface RevealBlockConfig {
  contentType: 'text' | 'image';
  content: string;
  animation?: 'fade' | 'scale' | 'slide';
}
export interface FlipCardBlockConfig {
  frontType: 'text' | 'image';
  frontContent: string;
  backType: 'text' | 'image';
  backContent: string;
}
export interface ConditionalLabelBlockConfig {
  initialText: string;
}
export interface BadgeBlockConfig {
  icon: string;
  label?: string;
}
export interface TrafficLightBlockConfig {
  initialColor: 'red' | 'yellow' | 'green';
  label?: string;
}
export interface ButtonBlockConfig {
  label: string;
  icon?: string;
  style?: 'primary' | 'secondary' | 'danger';
  initialHidden?: boolean;
}
export interface CounterBlockConfig {
  label?: string;
  startValue: number;
  min?: number;
  max?: number;
  step?: number;
  eventThreshold?: number;
}
export interface ToggleBlockConfig {
  label?: string;
  initialOn?: boolean;
}
export interface StarsBlockConfig {
  maxStars?: number;
  initialValue?: number;
}
export interface TextInputBlockConfig {
  label?: string;
  placeholder?: string;
  submitLabel?: string;
}
export interface PollBlockConfig {
  question?: string;
  options: string[];
  showResults?: boolean;
}
export interface MultipleChoiceBlockConfig {
  question?: string;
  options: string[];
  correctIndex: number;
}
export interface MatchPairBlockConfig {
  leftItems: string[];
  rightItems: string[];
  correctPairs: number[];
}
export interface HotspotBlockConfig {
  imageUrl: string;
  spots: Array<{ label: string; x: number; y: number }>;
}
export interface SortBinBlockConfig {
  bins: string[];
  items: Array<{ label: string; correctBin: number }>;
}
export interface ProgressBlockConfig {
  min?: number;
  max?: number;
  startValue?: number;
  label?: string;
}
export interface TimerBlockConfig {
  durationSeconds: number;
  autoStart?: boolean;
  showControls?: boolean;
}
export interface ScoreBlockConfig {
  label?: string;
  startValue?: number;
  eventThreshold?: number;
}
export interface ChecklistBlockConfig {
  items: string[];
}

export type BlockConfig =
  | TextBlockConfig
  | HeadingBlockConfig
  | ImageBlockConfig
  | RevealBlockConfig
  | FlipCardBlockConfig
  | ConditionalLabelBlockConfig
  | BadgeBlockConfig
  | TrafficLightBlockConfig
  | ButtonBlockConfig
  | CounterBlockConfig
  | ToggleBlockConfig
  | StarsBlockConfig
  | TextInputBlockConfig
  | PollBlockConfig
  | MultipleChoiceBlockConfig
  | MatchPairBlockConfig
  | HotspotBlockConfig
  | SortBinBlockConfig
  | ProgressBlockConfig
  | TimerBlockConfig
  | ScoreBlockConfig
  | ChecklistBlockConfig;

export interface CustomBlockDefinition {
  id: string;
  type: CustomBlockType;
  config: BlockConfig;
  style: BlockStyle;
  name?: string;
}

export interface CustomGridCell {
  id: string;
  colStart: number;
  rowStart: number;
  colSpan: number;
  rowSpan: number;
  block: CustomBlockDefinition | null;
}

export interface CustomGridDefinition {
  columns: number;
  rows: number;
  cells: CustomGridCell[];
  connections: BlockConnection[];
}

export interface CustomWidgetSettingDef {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'select';
  defaultValue: string | number | boolean;
  options?: string[];
}

export interface CustomWidgetDoc {
  id: string;
  slug: string;
  title: string;
  description?: string;
  icon: string;
  color: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  mode: 'block' | 'code';
  published: boolean;
  buildings: string[];
  gridDefinition?: CustomGridDefinition;
  codeContent?: string;
  defaultWidth: number;
  defaultHeight: number;
  settings: CustomWidgetSettingDef[];
  accessLevel: 'admin' | 'beta' | 'public';
  betaUsers: string[];
  enabled: boolean;
}

export interface CustomWidgetConfig {
  customWidgetId: string;
  adminSettings?: Record<string, string | number | boolean>;
}

export type SavedWidgetType = 'miniApp';

export interface SavedWidget {
  id: string;
  widgetType: SavedWidgetType;
  title: string;
  icon: string;
  color: string;
  config: Partial<MiniAppConfig>;
  pinnedToDock: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RemoteGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

export type VideoActivityAssignmentStatus = 'active' | 'paused' | 'inactive';

export interface VideoActivityAssignmentSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

export interface VideoActivityAssignmentSettings {
  className?: string;
  sessionSettings: VideoActivitySessionSettings;
  sessionOptions?: VideoActivitySessionOptions;
  scoreVisibility?: VideoActivityScoreVisibility;
  scorePublishedAt?: number;
  periodNames?: string[];
  periodName?: string;
  teacherName?: string;
  plc?: PlcLinkage;
  sync?: VideoActivityAssignmentSyncLinkage;
}

export interface VideoActivityAssignment
  extends
    VideoActivityAssignmentSettings,
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  id: string;
  activityId: string;
  activityTitle: string;
  activityDriveFileId: string;
  teacherUid: string;
  status: VideoActivityAssignmentStatus;
  sessionMode?: VideoActivitySessionMode;
  createdAt: number;
  updatedAt: number;
  rosterIds?: string[];
  classIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  mode?: AssignmentMode;
  classroomAttachment?: ClassroomAttachmentLink;
  classroomAttachments?: ClassroomAttachmentLink[];
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  servedLanguageByStudentUid?: Record<string, string>;
  targetSkippedCount?: number;
  dueAt?: number | null;
  dueAtByRosterId?: Record<string, number>;
  openAt?: number | null;
  closeAt?: number | null;
  removedStudentRefs?: StudentTargetRef[];
}

export interface MiniAppAssignment
  extends PeriodAccessSessionFields, AudienceSessionFields {
  id: string;
  sessionId: string;
  appId: string;
  appTitle: string;
  assignmentName: string;
  teacherUid: string;
  status: 'active' | 'inactive';
  createdAt: number;
  updatedAt: number;
  rosterIds?: string[];
  submissionsEnabled?: boolean;
  mode?: AssignmentMode;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  servedLanguageByStudentUid?: Record<string, string>;
  dueAt?: number | null;
  openAt?: number | null;
  closeAt?: number | null;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
  resultsVersion?: 2;
  scoreVisibility?: QuizScoreVisibility;
  scorePublishedAt?: number;
}

export type GuidedLearningAssignmentStatus = 'active' | 'archived';

export interface GuidedLearningAssignment
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  id: string;
  setId: string;
  setTitle: string;
  sessionId: string;
  teacherUid: string;
  status: GuidedLearningAssignmentStatus;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
  source?: 'personal' | 'building';
  rosterIds?: string[];
  assignmentMode?: AssignmentMode;
  scoreVisibility?: GuidedLearningScoreVisibility;
  scorePublishedAt?: number;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  servedLanguageByStudentUid?: Record<string, string>;
  dueAt?: number | null;
  openAt?: number | null;
  closeAt?: number | null;
  closeAtBeforeEnd?: number | null;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
  answerKeys?: Record<string, GuidedLearningAnswerKey>;
  stepTargets?: Record<string, QuestionTargetTag[]>;
}

export type GuidedLearningAnswerKey = Pick<
  GuidedLearningQuestion,
  'type' | 'choices' | 'correctAnswer' | 'matchingPairs' | 'sortingItems'
>;

export type LibraryFolderWidget =
  | 'quiz'
  | 'question_bank'
  | 'video_activity'
  | 'guided_learning'
  | 'miniapp'
  | 'flashcards'
  | 'projects'
  | 'writing'
  | 'activity_wall';

export interface LibraryFolder {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
  createdAt: number;
  updatedAt?: number;
  color?: LibraryFolderColor;
  plcSync?: LibraryFolderPlcSync[];
}

export interface LibraryFolderPlcSync {
  plcId: string;
  since: number;
}

export type LibraryFolderColor =
  'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'pink' | 'gray';

export interface Collection {
  id: string;
  name: string;
  parentCollectionId: string | null;
  order: number;
  color?: string;
  icon?: string;
  defaultBoardId?: string;
  createdAt: number;
  updatedAt?: number;
  linkedCollectionId?: string;
  linkedCollectionRole?: DashboardShareRole;
  linkedCollectionEnded?: boolean;
  linkedSectionId?: string;
}

export type LinkedCollectionMode = 'synced' | 'view-only';

export interface LinkedCollectionBoard {
  shareId: string;
  name: string;
  order: number;
  sectionId?: string;
}

export interface LinkedCollectionSection {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
  color?: string;
}

export interface LinkedCollectionParticipant {
  role: Exclude<DashboardShareRole, 'owner'>;
  name?: string;
  joinedAt: number;
}

export interface LinkedCollection {
  linkId: string;
  hostUid: string;
  hostName: string | null;
  mode: LinkedCollectionMode;
  name: string;
  color?: string;
  icon?: string;
  boards: LinkedCollectionBoard[];
  sections?: LinkedCollectionSection[];
  deletedSections?: string[];
  participants: Record<string, LinkedCollectionParticipant>;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  ended?: boolean;
}

export type SharedCollectionImportMode = 'copy' | 'substitute';

export type SharedCollectionKind = 'board' | 'collection';

export interface SharedCollectionSection {
  id: string;
  name: string;
  color?: string;
  parentId?: string;
}

export interface SharedCollectionBoardEntry {
  id: string;
  name: string;
  sectionId: string;
  order: number;
}

export interface SharedCollection {
  shareId: string;
  hostUid: string;
  hostDisplayName: string | null;
  intendedMode: SharedCollectionImportMode;
  collection: {
    name: string;
    color?: string;
    icon?: string;
  };
  boardIds: string[];
  createdAt: number;
  expiresAt?: number;
  availableFrom?: number;
  availableThrough?: number;
  buildingId?: string;
  subEmails?: string[];
  driveGrants?: SubstituteShareDriveGrant[];
  sharedRosters?: SubstituteShareRoster[];
  namesFileId?: string;
  calendarIds?: string[];
  kind?: SharedCollectionKind;
  sourceId?: string;
  sections?: SharedCollectionSection[];
  boards?: SharedCollectionBoardEntry[];
  defaultBoardId?: string;
  contentVersion?: number;
  updatedAt?: number;
}

export interface SharedCollectionBoardDoc {
  boardId: string;
  dashboard: Dashboard;
}

export type SubShareContentKind =
  | 'drawing'
  | 'quiz'
  | 'videoActivity'
  | 'guidedLearning'
  | 'notebook'
  | 'flashcards'
  | 'project'
  | 'calendar'
  | 'customWidget'
  | 'activityWall';

export type SubShareQuizView = Pick<
  QuizData,
  | 'id'
  | 'title'
  | 'questions'
  | 'stimuli'
  | 'language'
  | 'createdAt'
  | 'updatedAt'
> & {
  sessionSections?: QuizSessionSection[];
  sessionBankSlots?: QuizSessionBankSlot[];
  resolvedDriveFileId?: string;
  translations?: Record<string, SubShareQuizTranslation>;
};

export interface SubShareQuizTranslation {
  title?: string;
  questions: Record<string, Omit<QuestionTranslation, 'rubricSnapshot'>>;
}

export interface SubShareQuizPayload {
  quiz: SubShareQuizView;
}

export type SubShareVideoActivityView = Pick<
  VideoActivityData,
  | 'id'
  | 'title'
  | 'youtubeUrl'
  | 'clip'
  | 'notes'
  | 'videoDuration'
  | 'questions'
  | 'createdAt'
  | 'updatedAt'
>;

export interface SubShareVideoActivityPayload {
  activity: SubShareVideoActivityView;
}

export type SubShareGuidedLearningStep = Omit<
  GuidedLearningStep,
  'tour' | 'web' | 'audioStoragePath' | 'videoStoragePath' | 'narration'
> & { narration?: GuidedLearningPublicNarration };

export type SubShareGuidedLearningView = Omit<
  GuidedLearningSet,
  'steps' | 'authorUid' | 'imagePaths' | 'driveFileIds' | 'tourSetup'
> & {
  steps: SubShareGuidedLearningStep[];
};

export interface SubShareGuidedLearningPayload {
  set: SubShareGuidedLearningView;
  building?: boolean;
}

export interface SubShareContentDoc<T = unknown> {
  kind: SubShareContentKind;
  itemId: string;
  bundledAt: number;
  payload: T;
}

export interface SubShareDrawingPayload {
  pages: { pageId: string; objects: DrawableObject[] }[];
}

export interface SubShareNotebookPayload {
  notebook: NotebookItem;
}

export type SubShareCustomWidgetView = Pick<
  CustomWidgetDoc,
  'id' | 'title' | 'mode' | 'updatedAt' | 'gridDefinition' | 'codeContent'
>;

export interface SubShareCustomWidgetPayload {
  doc: SubShareCustomWidgetView;
}

export type SubShareProjectRunView = Pick<
  ProjectRun,
  'id' | 'projectId' | 'title' | 'steps' | 'classNames'
>;

export type SubShareProjectGroupView = Pick<
  ProjectGroup,
  'id' | 'name' | 'classId' | 'order' | 'stepStates' | 'color'
>;

export interface SubShareProjectPayload {
  run: SubShareProjectRunView;
  groups: SubShareProjectGroupView[];
}

export type SubShareActivityWallView = Pick<
  ActivityWallLibraryEntry,
  | 'id'
  | 'title'
  | 'prompt'
  | 'mode'
  | 'moderationEnabled'
  | 'identificationMode'
  | 'createdAt'
  | 'updatedAt'
  | 'layout'
  | 'sections'
  | 'tableRows'
  | 'tableCols'
  | 'mapCenter'
  | 'allowedTypes'
  | 'appearance'
  | 'allowGuests'
  | 'showNames'
  | 'maxPostsPerStudent'
  | 'allowStudentEdit'
  | 'allowStudentDelete'
  | 'acceptingResponses'
  | 'studentsCanSeePosts'
  | 'allowLikes'
  | 'allowComments'
  | 'allowCommentResponses'
>;

export interface SubShareActivityWallPayload {
  entry: SubShareActivityWallView;
  hostUid: string;
}

export interface SubShareCalendarPayload {
  events: CalendarEvent[];
}

export type SubShareFlashcardSetView = Pick<
  FlashcardSet,
  | 'id'
  | 'title'
  | 'description'
  | 'termLanguage'
  | 'definitionLanguage'
  | 'cards'
>;

export interface SubShareFlashcardPayload {
  set: SubShareFlashcardSetView;
}

export interface CollectionSubstituteShareInput {
  collectionId: string;
  expiresAt: number;
  availableFrom?: number;
  availableThrough?: number;
  buildingId: string;
  subEmails?: string[];
  sharedRosters?: SubstituteShareRoster[];
}

export interface ShortLink {
  code: string;
  destination: string;
  createdBy: string;
  createdByEmail: string;
  createdAt: number;
  updatedAt: number;
  clicks: number;
  lastClickedAt: number | null;
  label?: string;
}

export type {
  ClassPageCopy,
  Course,
  CourseAgenda,
  CourseDeckCheck,
  CourseDeckSharing,
  CourseFamilyLink,
  CourseInput,
  CoursePageLink,
  CoursePinnedLink,
  FamilyPage,
  SaveCourseReply,
  SaveCourseRequest,
} from './utils/course/contract';
