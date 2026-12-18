import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import type {
  WritingResponseStatus,
  WritingTurnedInBy,
} from '@/utils/writingResponseState';
import type { FocusSite } from '@/utils/focus/contract';
import type {
  StudentVersionServed,
  SupportRunMark,
  SupportRunState,
} from '@/utils/supportStaff/contract';
import type { ImportAttribution } from '@/utils/import/contract';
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

// --- ROSTER SYSTEM TYPES ---

export interface ClassLinkClass {
  sourcedId: string;
  title: string;
  classCode?: string;
  subject?: string;
  /** OneRoster class periods, e.g. ["5"]. */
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
  /** Teacher-distributed join code used for live sessions and quizzes (zero-padded, e.g. "01") */
  pin: string;
  /** PINs this student used to have, kept so older responses still show their name. Never signs anyone in. */
  formerPins?: string[];
  /** When `formerPins` last grew (ms); a former PIN names the student only on responses joined before it. */
  formerPinsAt?: number;
  /**
   * Stable ClassLink link, stamped when the student is imported or merged from
   * ClassLink. Enables re-sync without duplicating rows even if the student's
   * name changes upstream. Undefined for manually created students.
   */
  classLinkSourcedId?: string;
  /**
   * Student email. Captured from ClassLink imports and from test-class member
   * lists. Lives only in the Drive student-list JSON alongside name/PIN — per
   * the existing PII architecture (see `useRosters.ts` PII migration), this
   * field is NOT written to any Firestore document. Surfaced as an optional
   * column in `RosterEditorModal` so teachers can verify imports.
   */
  email?: string;
  /**
   * Stable IDs of classmates this student must never be grouped with in the
   * Randomizer's group-maker mode. Maintained bidirectionally: if B is in A's
   * list, A is in B's list.
   */
  restrictedStudentIds?: string[];
}

/**
 * What the nightly ClassLink sync changed, as stored in the roster's Drive
 * file. Holds student names, so it must never be copied onto the Firestore
 * roster doc — see `RosterSyncCounts` for the Firestore-safe half.
 */
export interface RosterSyncSummary {
  at: number;
  added: string[];
  removed: string[];
}

/** The PII-free half of a sync summary, safe for the Firestore roster doc. */
export interface RosterSyncCounts {
  at: number;
  addedCount: number;
  removedCount: number;
}

/**
 * Shape of the Firestore roster document — contains NO student PII.
 * Student names/PII live exclusively in a Google Drive file (driveFileId).
 */
export interface ClassRosterMeta {
  id: string;
  name: string;
  /** Drive file ID for the JSON file containing Student[] */
  driveFileId: string | null;
  /** Denormalised count for UI display without loading Drive */
  studentCount: number;
  createdAt: number;
  /**
   * Daily absent list. The Randomizer excludes these students from picks,
   * shuffles, and groups on the matching date. Treated as empty when `date`
   * does not equal today in the teacher's local timezone — so stale entries
   * from prior days are auto-ignored without needing cleanup.
   */
  absent?: { date: string; studentIds: string[] };
  /** Where the roster originated. Absent on legacy docs → treat as 'local'. */
  origin?: 'classlink' | 'local';
  /**
   * ClassLink class `sourcedId`. Present iff the roster was imported or merged
   * from a ClassLink class. Drives session `classIds[]` derivation so the
   * student-side ClassLink SSO gate (firestore.rules `passesStudentClassGateList`)
   * resolves without the assignment layer having to know about ClassLink.
   */
  classlinkClassId?: string;
  /**
   * Test-class slug (the `testClasses/{id}` doc id, without the `test:` prefix).
   * Present iff the roster was imported from an admin-managed test class. Drives
   * session `classIds[]` derivation so the test-bypass SSO student's custom-token
   * claim (`classIds: [<slug>]`, minted by `studentLoginV1`) matches the
   * assignment session — without claiming `origin: 'classlink'`, which would
   * falsely tag this as a real ClassLink roster in the picker badge and merge
   * logic.
   */
  testClassId?: string;
  /** ClassLink class code (e.g. "MATH-7-P3"); rendered in the picker badge tooltip. */
  classlinkClassCode?: string;
  /** ClassLink subject label; used for reconciliation and teacher-visible filters. */
  classlinkSubject?: string;
  /** ClassLink tenant/organization ID; required to scope re-sync API calls. */
  classlinkOrgId?: string;
  /** Epoch ms of the last ClassLink import or merge for this roster. */
  classlinkSyncedAt?: number;
  /** OneRoster class periods from the last import or ClassLink dialog load. */
  classlinkPeriods?: string[];
  /** Counts from the last nightly sync. Names stay in Drive (`lastSync`). */
  classlinkSyncSummary?: RosterSyncCounts;
  /** Set by the nightly sync when it refused to change this roster; cleared on the next good sync. */
  classlinkSyncBlocked?: {
    reason: 'empty-upstream' | 'mass-removal';
    at: number;
  };
  /**
   * Google Classroom `courseId` this ClassLink roster is linked to, set via the
   * "Link to Google Classroom" action. Mirrors the canonical mapping stored at
   * `/classroom_course_links/{courseId}`; kept here so the roster UI can show
   * the linked state. Enables the Classroom Add-on to resolve a launching
   * student to this class's OneRoster `sourcedId` (PII-free name resolution).
   */
  googleClassroomCourseId?: string;
  /**
   * Schoology section LTI `context_id` this ClassLink roster is linked to, set
   * via the "Link to Schoology" action. Mirrors the canonical mapping stored at
   * `/lti_course_links/{contextId}`; kept here so the roster UI can show the
   * linked state. The Schoology side can only be linked after SpartBoard has
   * SEEN the section via a launch (no "list my courses" API), so this is set
   * from the post-launch / SidebarClasses linking flow, not at assign time.
   */
  ltiContextId?: string;
  /** The building bell period this class meets in, for per-period assignment windows; null once cleared. */
  bellPeriod?: RosterBellPeriod | null;
  /** Server-stamped first time each former PIN was retired (ms), keyed by `quizPinKeySegment`. */
  retiredPinsAt?: Record<string, number>;
}

export interface RosterBellPeriod {
  buildingId: string;
  periodId: string;
}

/**
 * In-memory roster shape (used by hooks and components).
 * Extends the Firestore metadata with the students array loaded from Drive.
 */
export interface ClassRoster extends ClassRosterMeta {
  students: Student[];
  /**
   * Present when the Drive student-list load failed for this roster.
   * Distinguishes "genuinely empty roster" from "load failed, students
   * unknown" so the UI can show a retry banner instead of "0 students".
   */
  loadError?: string;
  /** Saved per-roster student groups (M17 A4). Lives in the Drive file, not Firestore. */
  groups?: RosterGroup[];
  /** Standing per-student accommodation defaults, keyed by `Student.id` (M17 A4). */
  defaultOverridesByStudentId?: Record<string, StudentOverride>;
}

/** A saved subset of a roster's students, editable from `RosterEditorModal` (M17 A4). */
export interface RosterGroup {
  id: string;
  name: string;
  studentIds: string[];
  /** Offered in Group Maker and widget group pickers; absent means yes (pre-reminder groups). */
  inGroupMaker?: boolean;
  /** How the group appears on a projected reminder. */
  symbol?: RosterGroupSymbol;
  /** Weekly time that pops a reminder on the open board. */
  reminder?: RosterGroupReminder;
}

export interface RosterGroupSymbol {
  /** Id from the kid-friendly icon set in components/groupReminders/groupIcons. */
  icon: string;
  /** Hex colour of the icon. */
  color: string;
}

export type RosterGroupReminderSound =
  'off' | 'chime' | 'bell' | 'marimba' | 'harp';

export interface RosterGroupAlert {
  /** 24-hour "HH:mm" in the teacher's local time. */
  time: string;
  /** Minutes before `time` that the card appears. */
  leadMinutes: number;
}

export interface RosterGroupReminder {
  enabled: boolean;
  /** ISO weekdays, 1 = Monday ... 5 = Friday. */
  days: number[];
  /** One or more alerts on each chosen day. */
  alerts: RosterGroupAlert[];
  repeat: 'weekly' | 'biweekly';
  /** "YYYY-MM-DD"; the week it falls in is an on-week for `biweekly`. */
  startDate: string;
  sound: RosterGroupReminderSound;
  snoozeMinutes: number;
  /** Card extras; all off by default so the projected card is icon-only. */
  showName: boolean;
  showTime: boolean;
  showMessage: boolean;
  message: string;
  /** Emails the teacher at each alert, for when no board is open. */
  emailAlert: boolean;
  emailMessage: string;
}

// `StudentOverride` (M17 spec §2a) is defined below alongside `RubricSnapshot`
// — this file's placeholder was reconciled away when A1 landed the real type.

// --- PLC (PROFESSIONAL LEARNING COMMUNITY) TYPES ---

/**
 * A Professional Learning Community: a small group of teachers who
 * collaborate on the same assignments and share aggregated student results.
 *
 * Stored at the top level (`/plcs/{plcId}`) rather than under a single user
 * because reads must work for every member, not just the lead.
 */
/**
 * A PLC member's role. Drives edit/admin permissions:
 * - `lead`: sole owner; exactly one per PLC. Can rename, invite, remove
 *   members, change roles, transfer leadership, and delete the PLC.
 * - `coLead`: shares lead/co-lead management powers (role changes, transfers)
 *   but is not the canonical owner.
 * - `member`: can author/edit PLC content but cannot manage membership.
 * - `viewer`: read-only; cannot edit any PLC content.
 */
export type PlcRole = 'lead' | 'coLead' | 'member' | 'viewer';

/** What kind of team a group is. Absent on a PLC doc means 'plc'. */
export type PlcGroupType = 'plc' | 'department' | 'mentoring' | 'building';

export const PLC_GROUP_TYPES: readonly PlcGroupType[] = [
  'plc',
  'department',
  'mentoring',
  'building',
];

/** Types a teacher can pick; building groups are created by admins. */
export const TEACHER_PLC_GROUP_TYPES: readonly PlcGroupType[] = [
  'plc',
  'department',
  'mentoring',
];

/**
 * One entry in the canonical `Plc.members` map (keyed by uid). Replaces the
 * parallel `memberUids` / `memberEmails` arrays as the source of truth for
 * membership, while those legacy fields are retained as denormalized indexes
 * during rollout. `status: 'removed'` marks a member who has left/been removed
 * but whose record is kept for attribution; only `status === 'active'` members
 * count as current.
 */
export interface PlcMember {
  uid: string;
  /** Lowercased email. */
  email: string;
  displayName: string;
  role: PlcRole;
  /** ms since epoch, resolved from a Firestore `serverTimestamp()` on read. */
  joinedAt: number;
  status: 'active' | 'removed';
  /** How the member joined; auto-roster removes only its own 'autoRoster' adds. */
  addedBy?: PlcMemberAddedBy;
  /** Mentoring programs only: set by facilitators on members, never viewers (T29). */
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

/** Anonymized copy of a flagged answer, written only by `setPlcNormingFlagV1`. */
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
  /**
   * Optional org tenancy (Decision 1.1). Inferred from member email domains
   * (matched against `/organizations/{orgId}/domains`). `null`/absent means
   * the PLC is tenancy-free (e.g. cross-district PLCs).
   */
  orgId?: string | null;
  /** Optional building tenancy (Decision 1.1). `null`/absent when unscoped. */
  buildingId?: string | null;
  /** Group type (My Groups). Read via `getPlcGroupType`; absent means 'plc'. */
  groupType?: PlcGroupType;
  /** Building groups only: staff join from their selected building. Server-managed. */
  autoRoster?: boolean;
  /**
   * Canonical membership map (Decision 1.2): uid → member record. New PLCs
   * always write this. Legacy PLCs may lack it — read membership via the
   * `getPlcMembers` helper, which synthesizes from `memberUids` /
   * `memberEmails` / `leadUid` when `members` is absent.
   */
  members: Record<string, PlcMember>;
  /**
   * Denormalized convenience mirror of the member whose role is `lead`.
   * Kept because Firestore can't query inside a map and several read paths
   * still reference it directly during rollout. Derived from `members` on
   * every membership write.
   */
  leadUid: string;
  /**
   * Denormalized index of all current member uids, kept because Firestore
   * can't `array-contains`-query a map and `usePlcs` lists PLCs via
   * `where('memberUids','array-contains',uid)`. Maintained on every
   * membership write alongside `members`.
   */
  memberUids: string[];
  /**
   * uid → lowercased email for each current member. Retained as legacy /
   * back-compat (the `members` map now carries email canonically). Read via
   * the `getPlcMemberEmails` / `getPlcTeammateEmails` helpers, which prefer
   * the map and fall back to this array.
   */
  memberEmails: Record<string, string>;
  /**
   * URL of the single Google Sheet that aggregates this PLC's assignment
   * results. Auto-created the first time any member assigns a quiz with
   * Share-with-PLC enabled. Subsequent PLC assignments reuse this URL
   * instead of prompting the teacher to paste one. `null` (or absent) means
   * "not yet created — the next Share-with-PLC assignment should create it."
   * Cleared back to `null` if the sheet is later deleted in Drive so the
   * next assignment regenerates transparently.
   */
  sharedSheetUrl?: string | null;
  /**
   * PLC dashboard section toggles. Any member can flip these — they govern
   * which optional sections render in the PLC Dashboard view. Absent or
   * partial maps are merged against `DEFAULT_PLC_FEATURE_SETTINGS` so legacy
   * PLCs (and any newly added flags) default to enabled. Always read via
   * `getPlcFeatures(plc)` rather than `plc.features` directly.
   */
  features?: Partial<PlcFeatureSettings>;
  /**
   * Opt-in weekly email digest flag (Decision 2.3, §5). Default `false` —
   * absent/false means no digest is sent. Any PLC member may toggle it via the
   * `isUpdatingPlcDigestOptIn()` rules branch. The scheduled `plcWeeklyDigest`
   * Cloud Function composes ONE shared summary per opted-in PLC (no per-member
   * fan-out) only when this is `true` AND the global `plc-digest.enabled` kill
   * switch is on.
   */
  digestOptIn?: boolean;
  /** PLC Home v2 recurring meeting schedule; leads and co-leads edit it. */
  meetingCadence?: PlcMeetingCadence;
  /** Lead-set names for the High/Medium/Low norming levels; Review is fixed. */
  normingLevelLabels?: PlcNormingLevelLabels;
  /** Team layout set by the lead and co-leads; absent reads as the type default (TEAMS_REDESIGN T2). */
  layout?: PlcTeamLayout;
  /** Lead or co-lead override of the type's meeting-note template; absent uses the type default (T12). */
  meetingNoteTemplate?: string;
  /** Google Calendar embed URL the lead attaches (TEAMS_REDESIGN T28). */
  calendarEmbedUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export type PlcMeetingFrequency = 'weekly' | 'biweekly' | 'monthlyNthWeekday';

/** Recurring PLC meeting, on a Chicago wall clock; the next date is computed client-side. */
export interface PlcMeetingCadence {
  frequency: PlcMeetingFrequency;
  /** 0 = Sunday. */
  weekday: number;
  /** monthlyNthWeekday: 1-4, or -1 for the last. */
  nth?: number;
  /** 'HH:mm'. */
  time: string;
  /** 'YYYY-MM-DD' of the first occurrence; sets biweekly parity. */
  anchorDate: string;
  defaultAgenda?: string;
  /** Keyed by an occurrence's original 'YYYY-MM-DD'. */
  overrides?: Record<string, { movedTo?: string; skipped?: true }>;
}

/** A rail page of a team (TEAMS_REDESIGN T1); dataOverview, hub and programHub are landing pages. */
export type TeamPageId =
  | 'dataOverview'
  | 'hub'
  | 'programHub'
  | 'assessments'
  | 'docs'
  | 'resources'
  | 'updates'
  | 'workspace';

/** A card on a team's landing page, from the fixed catalog (T2); goals is a card, never a page (T21). */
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

/** The item a lead pins as the team hero (T5). */
export type TeamHeroRef =
  | { kind: 'assessment'; assessmentId: string }
  | { kind: 'target'; targetId: string }
  | { kind: 'goal'; goalId: string }
  | { kind: 'doc'; docId: string }
  | { kind: 'note'; noteId: string }
  | { kind: 'update'; updateId: string }
  | { kind: 'calendar' };

/** What fills an unpinned hero, per team type (T6). */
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

/** `plcs/{id}.layout`: one layout every member sees (T2). */
export interface PlcTeamLayout {
  /** Rail order; disabled pages stay listed so the editor can turn them back on. */
  pages: TeamPageSetting[];
  landing: TeamPageId;
  cards: TeamCardId[];
  hero: TeamHero;
}

/** `plcs/{id}/updates/{updateId}`: a post from a lead or co-lead (TEAMS_REDESIGN T27). */
export interface PlcUpdate {
  id: string;
  title: string;
  body: string;
  linkUrl?: string;
  attachment?: { name: string; url: string };
  requiresAck: boolean;
  /** Included in the weekly email digest. */
  inDigest: boolean;
  pinned: boolean;
  /** uid → true for each member who reacted. */
  reactions: Record<string, true>;
  authorUid: string;
  authorName: string;
  createdAt: number;
  updatedAt: number;
}

/** `plcs/{id}/updates/{updateId}/acks/{uid}`: a member's acknowledgement. */
export interface PlcUpdateAck {
  uid: string;
  name: string;
  ackedAt: number;
}

/** One group type's district default in `admin_settings/team_type_defaults` (T3). */
export interface TeamTypePreset {
  pages: TeamPageSetting[];
  landing: TeamPageId;
  cards: TeamCardId[];
  heroRule: TeamHeroRule;
  /** Markdown body for a new meeting note (T12). */
  meetingNoteTemplate?: string;
  /** Default Resources categories (T9). */
  resourceCategories?: string[];
}

/** One criterion of the PLC goal-coach rubric (T22). */
export interface GoalCoachCriterion {
  id: string;
  label: string;
  description: string;
}

/** `admin_settings/team_type_defaults`; applies to teams created afterward (T3). */
export interface TeamTypeDefaults {
  types: Partial<Record<PlcGroupType, TeamTypePreset>>;
  goalCoachRubric?: GoalCoachCriterion[];
}

/** Who submits a mentoring task (T32). */
export type MentoringSubmitter = 'mentee' | 'mentor' | 'both';

/** A Google Doc link held by a mentoring workspace or a task. */
export interface MentoringDocLink {
  id: string;
  title: string;
  url: string;
  /** Set on a task template's copy. */
  taskId?: string;
  addedBy: string;
  addedAt: number;
}

/** `plcs/{id}/tasks/{taskId}`: a required task posted by facilitators (T32). */
export interface MentoringTask {
  id: string;
  title: string;
  instructions: string;
  /** Local calendar date, 'YYYY-MM-DD'. */
  dueDate: string;
  submitter: MentoringSubmitter;
  templateDoc?: { title: string; url: string; fileId?: string } | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

/** A pair's submission state for one task, mirrored on the workspace. */
export interface MentoringTaskStatus {
  submittedAt: number;
  submittedBy: string;
}

/** `plcs/{id}/workspaces/{workspaceId}`: one mentor and mentee pair (T31). */
export interface MentoringWorkspace {
  id: string;
  mentorUid: string;
  menteeUid: string;
  /** [mentorUid, menteeUid], for the pair's array-contains query. */
  memberUids: string[];
  mentorName: string;
  menteeName: string;
  actionItems: PlcActionItem[];
  docs: MentoringDocLink[];
  taskStatus: Record<string, MentoringTaskStatus>;
  createdAt: number;
  updatedAt: number;
}

/** `workspaces/{id}/checkins/{checkinId}`: a check-in note from the mentoring template. */
export interface MentoringCheckIn {
  id: string;
  title: string;
  body: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
}

/** `workspaces/{id}/submissions/{taskId}`: what a pair handed in for a task. */
export interface MentoringSubmission {
  id: string;
  taskId: string;
  submittedBy: string;
  submittedByName: string;
  submittedAt: number;
  docUrl?: string;
}

/**
 * Per-PLC dashboard section toggles. Any member can flip these. Use
 * `getPlcFeatures(plc)` when reading so legacy PLCs (no `features` field)
 * and partial maps merge against `DEFAULT_PLC_FEATURE_SETTINGS`.
 *
 * `completedAssignments` is intentionally NOT a flag — the index of finished
 * PLC assignments is always visible since it's the read-only history view
 * that anchors the dashboard.
 */
export interface PlcFeatureSettings {
  /** PLC Quiz Library tab (Phase 2). */
  quizzes: boolean;
  /** PLC Video Activities tab (Phase 4). */
  videoActivities: boolean;
  /** PLC Notes tab (Phase 5). */
  notes: boolean;
  /** @deprecated legacy PLC To-Do list tab; action items now live on notes. */
  todos?: boolean;
  /** PLC Shared Boards tab (Phase 6). */
  sharedBoards: boolean;
  /**
   * Let a member print paper answer sheets for a teammate who is out
   * (PLC_DELEGATED_PAPER_PRINTING.md D8). On by default. Any member can flip
   * it, including the one who wants to print — it is an off-switch for a PLC
   * that does not want the feature, not an individual teacher's consent.
   */
  printForTeammates: boolean;
  /** Meeting Mode section. Absent means on, except for mentoring and building groups. */
  meeting?: boolean;
}

export const DEFAULT_PLC_FEATURE_SETTINGS: PlcFeatureSettings = {
  quizzes: true,
  videoActivities: true,
  notes: true,
  sharedBoards: true,
  printForTeammates: true,
};

/** The group's type; legacy PLCs have none and read as 'plc'. */
export function getPlcGroupType(plc: Pick<Plc, 'groupType'>): PlcGroupType {
  return plc.groupType ?? 'plc';
}

/** Mentoring and building groups start without Assessments, Targets or Meeting Mode. */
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

/**
 * Merge a (possibly absent or partial) `Plc.features` map against the
 * defaults for the group's type. Use this everywhere the dashboard reads
 * feature flags so legacy PLCs and newly added flags default to enabled.
 */
export function getPlcFeatures(plc: Plc): PlcFeatureSettings {
  return {
    ...getDefaultPlcFeatures(getPlcGroupType(plc)),
    ...(plc.features ?? {}),
  };
}

/**
 * One row in `plcs/{plcId}/assignment_index/{assignmentId}`. Written by the
 * assignment author at create time when their assignment opts into PLC
 * mode (i.e. `QuizAssignmentSettings.plc` is set). Lets every PLC member
 * read a unified list of "PLC assignments my teammates have run" without
 * cross-user collection-group queries on each teacher's `quiz_assignments`.
 *
 * Snapshot fields (title, ownerName, sheetUrl) are taken at create time;
 * Phase 1 does not mirror later edits. The doc id matches the source
 * assignment's id for easy join-back.
 */
/**
 * One question's identity at the moment a teacher published her PLC
 * contribution. Stored on each `PlcContribution` so the cross-teacher
 * aggregate view can detect schema drift (one teammate ahead of another
 * on a synced quiz, or copy-mode divergence) and render the warning
 * instead of silently misaligning columns.
 */
export interface PlcContributionQuestion {
  id: string;
  text: string;
  points: number;
}

/**
 * One student's response within a teacher's PLC contribution. This is the
 * Firestore-native replacement for a row of the shared Google Sheet —
 * carries everything the PlcTab needs to render aggregates without
 * re-running the grader at view time. `pointsByQuestionId` is keyed by
 * question id (not array index) so a missing entry means "unanswered"
 * unambiguously and survives reordering.
 */
export interface PlcContributionResponse {
  studentDisplayName: string;
  pin: string | null;
  classPeriod: string;
  status: 'completed' | 'in-progress';
  /** Whole-number percent (0-100). `null` when status !== 'completed'. */
  scorePercent: number | null;
  pointsEarned: number;
  maxPoints: number;
  tabSwitchWarnings: number;
  /** ms timestamp; `null` when status !== 'completed'. */
  submittedAt: number | null;
  /**
   * Per-question points earned, keyed by question id. Absent keys = not
   * answered. Value `0` = answered incorrectly. Value `> 0` = correct or
   * partial credit (matches `gradeAnswer().pointsEarned` semantics).
   */
  pointsByQuestionId: Record<string, number>;
}

/**
 * One teacher's contribution to a PLC's cross-teacher results aggregate.
 * Replaces the Google-Sheet-based aggregation that lived in
 * `quizDriveService.readPlcSheet`. Each (quiz, teacher) pair has exactly
 * one contribution doc at `/plcs/{plcId}/contributions/{quizId}_{teacherUid}`.
 *
 * The viewing teacher's PlcTab subscribes to the parent collection and
 * groups contributions by `syncGroupId` (when set) or `quizId` (legacy
 * unsynced quizzes) — that's how it identifies "the same logical quiz"
 * across teachers who each have their own local quiz doc.
 *
 * Auto-published from QuizResults.tsx when the owning teacher views her
 * results — no manual export needed for the PLC tab to see her data.
 */
export interface PlcContribution {
  id: string;
  schemaVersion: 1;
  /** The publishing teacher's *local* quizId — different across members for synced quizzes. */
  quizId: string;
  /**
   * Cross-teacher identifier for synced quizzes — read from `quiz.sync.groupId`.
   * `null` for unsynced quizzes (legacy). Stored as a forward-compatibility
   * hook: today's PlcTab groups contributions by exact question-id sequence
   * rather than syncGroupId, because in practice `pullSyncedQuiz` keeps
   * synced teammates' question ids identical anyway. If we ever let local
   * question ids drift while staying logically synced, swap the grouping
   * key in PlcTab to use this field.
   */
  syncGroupId: string | null;
  /** Publishing teacher's UID. Must equal `request.auth.uid` on write. */
  teacherUid: string;
  /** Display name snapshot — survives later display-name changes. */
  teacherName: string;
  /** Question identities at publish time — used by PlcTab to detect schema drift. */
  questionsSnapshot: PlcContributionQuestion[];
  /** One entry per student response captured at publish time. */
  responses: PlcContributionResponse[];
  /** ms timestamp; the only mutable identity field on update. */
  updatedAt: number;
}

export interface PlcAssignmentIndexEntry {
  id: string;
  /**
   * Discriminator for the source assignment widget. PR3a widens this to
   * accept `'video-activity'` (rules updated alongside); PR3b will start
   * writing VA index entries via `useVideoActivityAssignments`.
   */
  kind: 'quiz' | 'video-activity';
  /** UID of the teacher who created the assignment. Always a PLC member. */
  ownerUid: string;
  /** Display name snapshot — avoids a `/users` lookup per row. */
  ownerName: string;
  /** Lowercased email snapshot — used for member matching in the UI. */
  ownerEmail: string;
  /** Quiz title at create time. */
  title: string;
  /** Shared PLC Google Sheet URL (mirrored from `Plc.sharedSheetUrl`). */
  sheetUrl: string;
  /**
   * Live status of the source assignment. Mirrored fire-and-forget from
   * `useQuizAssignments` whenever the canonical assignment changes status
   * (`active` → `paused`, `paused` → `active`, `active|paused` →
   * `inactive`). Drives the In-progress vs Completed split in the PLC
   * Assignments tab — `active|paused` shows under In-progress, `inactive`
   * shows under Completed. Legacy entries written before Phase 3 lack the
   * field; the parser defaults missing/invalid values to `'active'` so
   * legacy entries surface in In-progress until their owner deactivates
   * them.
   */
  status: QuizAssignmentStatus;
  createdAt: number;
}

/**
 * One PLC-authored assignment template, stored at
 * `plcs/{plcId}/assignments/{plcAssignmentId}`.
 *
 * Templates are authored by any PLC member (either via the explicit
 * Library "share" flow or as a fire-and-forget side effect of toggling
 * "PLC mode" on a personal assignment) and represent an assignment any
 * teammate can pick up onto their own board. Templates do NOT carry
 * `classIds`/`rosterIds` — those are filled in by each importer.
 *
 * The doc points at a canonical `synced_quizzes/{syncGroupId}` doc, so
 * importers can pull content even though the source quiz lives only in
 * the author's Drive. Same orphan-tolerant posture as `PlcQuizEntry`:
 * deleting a template does NOT cascade to teammates' already-imported
 * personal assignments.
 */
export interface PlcAssignmentTemplate {
  /** Doc id; matches the document key under `plcs/{plcId}/assignments/`. */
  id: string;
  /** Quiz title at share time; mirrored on later peer publishes. */
  quizTitle: string;
  /** Source quiz id — informational only (importers don't need access). */
  quizId: string;
  /** Pointer to the canonical `/synced_quizzes/{groupId}` doc. */
  syncGroupId: string;
  /** Default session mode the importer's assignment will inherit. */
  sessionMode: QuizSessionMode;
  /** Default session options the importer's assignment will inherit. */
  sessionOptions: QuizSessionOptions;
  /**
   * Default attempt limit. `null` (or absent) = unlimited; legacy templates
   * predating attempt limits parse to `null`.
   */
  attemptLimit: number | null;
  /** UID of the teacher who shared this template. Immutable. */
  sharedBy: string;
  /** Lowercased email snapshot for display. Immutable. */
  sharedByEmail: string;
  /** Display name snapshot for attribution. Immutable. */
  sharedByName: string;
  /** ms timestamp at first share. Immutable. */
  sharedAt: number;
  /** ms timestamp; bumped on title/setting mirror updates. */
  updatedAt: number;
}

/**
 * One quiz shared with a PLC, stored at `plcs/{plcId}/quizzes/{plcQuizId}`.
 *
 * The doc is a lightweight header that points at the canonical
 * `synced_quizzes/{syncGroupId}` doc — questions live there, not here, so
 * list rendering avoids an N+1 read against the sync collection. `title`
 * and `questionCount` are best-effort mirrors of the canonical doc; they
 * get bumped fire-and-forget after a successful publish, but the source
 * of truth for content is always the synced group.
 *
 * Any PLC member can share, edit (via the synced group), or unshare a
 * quiz — same posture as Phase 5 notes/todos. The `sharedBy` snapshot is
 * for attribution only; deleting your personal copy does NOT cascade-
 * delete the PLC entry (orphan-tolerant per Phase 2 spec).
 */
export interface PlcQuizEntry {
  /** Doc id; matches the document key under `plcs/{plcId}/quizzes/`. */
  id: string;
  /** Mirrored from the synced group; used for list rendering. */
  title: string;
  /** Mirrored from the synced group's questions array length. */
  questionCount: number;
  /** Pointer to the canonical `/synced_quizzes/{groupId}` doc. */
  syncGroupId: string;
  /** UID of the original sharer. Immutable. */
  sharedBy: string;
  /** Lowercased email snapshot for display. Immutable. */
  sharedByEmail: string;
  /** Display name snapshot for attribution. Immutable. */
  sharedByName: string;
  /** ms timestamp at first share. Immutable. */
  sharedAt: number;
  /** ms timestamp; bumped on title/questionCount mirror updates. */
  updatedAt: number;
  /**
   * Optional default session mode a teacher can pick up when assigning this
   * shared quiz. Absent on legacy entries shared before run-settings moved
   * onto the quiz library.
   */
  sessionMode?: QuizSessionMode;
  /**
   * Optional default session options a teacher can pick up when assigning
   * this shared quiz. Absent on legacy entries.
   */
  sessionOptions?: QuizSessionOptions;
  /**
   * Optional default attempt limit (`null` = unlimited). Absent on legacy
   * entries; a teacher can pick this up when assigning.
   */
  attemptLimit?: number | null;
  /**
   * Optional source quiz id — informational only, the personal quiz this was
   * shared from. Absent on legacy entries.
   */
  quizId?: string;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the shared quiz into Trash (restorable until the Wave-4
   * GC hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
  /** Folder in `plcs/{plcId}/folders`; null/absent = root. */
  folderId?: string | null;
  /** Set by Archive on the Assessments list. */
  archived?: boolean;
  /** Manual position on the Assessments list; absent sorts by status. */
  order?: number;
}

/**
 * One video activity shared with a PLC, stored at
 * `plcs/{plcId}/video_activities/{plcVideoActivityId}`.
 *
 * Mirrors `PlcQuizEntry` in shape and lifecycle:
 *   - lightweight header pointing at `synced_video_activities/{syncGroupId}`
 *     (questions + per-question scoring live there, not here)
 *   - any current PLC member can share / edit-mirror / unshare
 *   - identity + attribution fields are immutable post-create
 *
 * Differences from quizzes:
 *   - carries `youtubeUrl` so the tile + tab can render a thumbnail without
 *     loading the full content blob
 *   - sync collection is `synced_video_activities/`, not `synced_quizzes/`
 */
export interface PlcVideoActivityEntry {
  /** Doc id; matches the document key under `plcs/{plcId}/video_activities/`. */
  id: string;
  /** Mirrored from the synced group; used for list rendering. */
  title: string;
  /**
   * Mirrored from the source activity. Empty string if the source lacked a
   * URL at share time. Tile rendering may use this to fetch the YouTube
   * thumbnail; downstream consumers should always defend against `''`.
   */
  youtubeUrl: string;
  /** Mirrored from the synced group's questions array length. */
  questionCount: number;
  /** Pointer to the canonical `/synced_video_activities/{groupId}` doc. */
  syncGroupId: string;
  /** UID of the original sharer. Immutable. */
  sharedBy: string;
  /** Lowercased email snapshot for display. Immutable. */
  sharedByEmail: string;
  /** Display name snapshot for attribution. Immutable. */
  sharedByName: string;
  /** ms timestamp at first share. Immutable. */
  sharedAt: number;
  /** ms timestamp; bumped on title/questionCount mirror updates. */
  updatedAt: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the shared video activity into Trash (restorable until
   * the Wave-4 GC hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
}

/**
 * One action item on a meeting note (Decision 3.5/7.4). Replaces the legacy
 * `PlcTodo` subcollection as the source of truth going forward.
 */
export interface PlcActionItem {
  id: string;
  text: string;
  done: boolean;
  /** uid of the member assigned. `null`/absent means unassigned. */
  assigneeUid?: string | null;
  /** Optional due date (ms since epoch). `null`/absent means no due date. */
  dueAt?: number | null;
  createdBy: string;
  createdAt: number;
  doneAt?: number | null;
  /** When Remove completed moved this done item into Recently completed. */
  clearedAt?: number | null;
}

/**
 * One shared note in a PLC notebook. Members CRUD freely; LWW on edits,
 * upgraded with an optimistic-concurrency `version` precondition (Decision 2.4)
 * to surface edit conflicts instead of silently last-write-wins.
 */
export interface PlcNote {
  id: string;
  title: string;
  body: string;
  /**
   * Note flavor (Decision 2.5b). `'freeform'` (default / legacy) is a plain
   * shared note; `'meeting'` notes carry the agenda → decisions → action-items
   * template and link to a `PlcMeeting` via `meetingId`. Absent on legacy notes
   * — read as `'freeform'`.
   */
  kind?: 'freeform' | 'meeting';
  /**
   * Link to the `PlcMeeting` record this note documents (Decision 2.5b). Set
   * only on `kind === 'meeting'` notes; `null`/absent otherwise.
   */
  meetingId?: string | null;
  /** Action items captured on this note (Decision 3.5/7.4). */
  actionItems?: PlcActionItem[];
  /** Data, Decision and agenda blocks, each under a body heading (TEAMS_REDESIGN T13, T14). */
  blocks?: PlcNoteBlock[];
  /** When the meeting is scheduled (ms); set on meeting notes created ahead of time (T24). */
  meetingAt?: number | null;
  createdBy: string;
  createdAt: number;
  lastEditedBy: string;
  lastEditedAt: number;
  /**
   * Monotonic edit counter for optimistic concurrency (Decision 2.4). Each
   * successful update bumps it by exactly 1; a stale writer's precondition
   * fails and the client raises the conflict toast (reuse the
   * `SyncedQuizVersionConflictError` pattern). Absent on legacy notes — both
   * sides treat "absent" as a valid no-version state during rollout.
   */
  version?: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the note into Trash (restorable until the Wave-4 GC
   * hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
}

interface PlcNoteBlockBase {
  id: string;
  /** Text of the `## ` body heading the block sits under; '' places it before the first heading. */
  section: string;
  createdBy: string;
  createdAt: number;
}

/** Live team results for one common assessment (T13). */
export interface PlcNoteDataBlock extends PlcNoteBlockBase {
  kind: 'data';
  assessmentId: string | null;
}

/** What a Decision block responds to (T14). */
export type PlcNoteDecisionLink =
  | { kind: 'question'; assessmentId: string; questionId: string }
  | { kind: 'target'; targetId: string };

/** A structured team decision (T14). */
export interface PlcNoteDecisionBlock extends PlcNoteBlockBase {
  kind: 'decision';
  text: string;
  status: 'open' | 'decided';
  decidedAt?: number | null;
  revisitAt?: number | null;
  link?: PlcNoteDecisionLink | null;
}

/** One agenda item added ahead of a meeting (T24). */
export interface PlcNoteAgendaBlock extends PlcNoteBlockBase {
  kind: 'agenda';
  text: string;
}

export type PlcNoteBlock =
  PlcNoteDataBlock | PlcNoteDecisionBlock | PlcNoteAgendaBlock;

/** Lifecycle of a note's meeting recording (docs/plans/shipped/PLC_MEETING_RECORDING.md). */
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

/** One MediaRecorder run; its segments concatenate into one WebM file (MR-D7). */
export interface PlcRecordingPart {
  segmentCount: number;
  durationMs: number;
}

export type PlcRecordingDraftSource = 'gemini' | 'claude';

/** The step a queued or transcribing run is on. */
export type PlcRecordingJob = 'transcribe' | 'summarize';

/** An action item drafted from a recording; the owner is only a suggestion (MR-D18). */
export interface PlcRecordingDraftActionItem {
  id: string;
  text: string;
  suggestedOwnerUid?: string | null;
}

/** Notes drafted from a recording, waiting for an editor to review (MR-D19). */
export interface PlcRecordingDraft {
  markdown: string;
  actionItems: PlcRecordingDraftActionItem[];
  generatedAt: number;
  generatedBy: string;
  /** Who drafted it: Gemini from the audio, or Claude through the connector (MR-D21). */
  source?: PlcRecordingDraftSource;
}

/** `plcs/{plcId}/recordings/{recordingId}`: one recording attached to a note. */
export interface PlcRecording {
  id: string;
  noteId: string;
  recorderUid: string;
  /** Set on a "Recovered audio" recording: the recording its late segments came from (MR-D8). */
  recoveredFrom?: string | null;
  status: PlcRecordingStatus;
  parts: PlcRecordingPart[];
  durationMs: number;
  lastHeartbeatAt: number;
  /** Recorded time at which the server finalized a stale recording (MR-D8). */
  interruptedAtMs?: number | null;
  finalizedAt?: number | null;
  audioDeletedAt?: number | null;
  audioDeletedReason?: PlcRecordingAudioDeletedReason | null;
  /** Removed once the audio is deleted. */
  audioExpiresAt?: number | null;
  /** Late segments merged back in after finalizing (MR-D8). */
  mergedSegments?: number | null;
  /** On the original: the Recovered audio recording its late segments went to (MR-D8). */
  recoveredInto?: string | null;
  error?: string | null;
  requestedBy?: string | null;
  job?: PlcRecordingJob | null;
  /** True once `transcript/main` exists; picks Retry versus Regenerate without reading it. */
  hasTranscript?: boolean;
  /** Last time a notes run was queued or claimed; a stale one can be retried. */
  jobUpdatedAt?: number | null;
  draft?: PlcRecordingDraft | null;
  draftResolvedAt?: number | null;
  createdAt: number;
}

/** One speaker turn; speakers are numbered, never named (MR-D17). */
export interface PlcTranscriptSegment {
  speaker: number;
  startMs: number;
  text: string;
}

/** `plcs/{plcId}/recordings/{recordingId}/transcript/main`, written only by the server. */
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
  /**
   * uid of the member this to-do is assigned to (Decision 3.9 / meeting action
   * items). `null`/absent means unassigned. Must be a current PLC member uid.
   */
  assigneeUid?: string | null;
  /**
   * Optional due date (ms since epoch). `null`/absent means no due date.
   */
  dueAt?: number | null;
  /**
   * Provenance link to the `PlcMeeting` whose action item spawned this to-do
   * (Decision 3.9). `null`/absent for to-dos created directly in the list.
   */
  meetingId?: string | null;
  createdBy: string;
  createdAt: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the to-do into Trash (restorable until the Wave-4 GC
   * hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
}

// --- My Groups resource links (plcs/{id}/links) ---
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

// --- PLC shared Google Docs ---
export interface PlcDoc {
  id: string;
  /** Human label for the doc tab/list row. */
  title: string;
  /** Raw Google Docs/Drive URL as pasted by a member. Rendered via convertToEmbedUrl(). */
  url: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  updatedAt: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the doc into Trash (restorable until the Wave-4 GC
   * hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
  /** The doc's own action items, kept in SpartBoard beside the link. */
  actionItems?: PlcActionItem[];
}

/**
 * Coarse per-section presence (Decision 2.1), stored at
 * `plcs/{plcId}/presence/{uid}` (doc id == the member's uid). The client writes
 * its own doc on mount and on a ~45s heartbeat while the dashboard is open, and
 * best-effort deletes it on unmount / `pagehide`. "Who's here" = presence docs
 * whose `lastActiveAt` falls within ~90s, filtered client-side. The Wave-4
 * `gcPlcOrphans` function prunes stale docs so abandoned tabs don't linger.
 *
 * `section` widens to `string` here (rather than importing the component-layer
 * `PlcSectionId`, which would create a `types.ts` → `components/` cycle). The
 * canonical narrowed alias lives in `context/usePlcContext.ts` as
 * `PlcPresenceEntry`, which re-types `section` as `PlcSectionId | 'meeting'`
 * and is the shape the store slot and selectors carry.
 */
export interface PlcPresence {
  uid: string;
  displayName: string;
  /** Active PLC section id (or `'meeting'`); a `PlcSectionId | 'meeting'`. */
  section: string;
  /** serverTimestamp resolved to ms on read; heartbeat ~45s. */
  lastActiveAt: number;
}

/**
 * The closed set of activity event types written to the append-only PLC
 * activity log (Decision 2.2). Each maps to one user-facing summary string
 * under `plcDashboard.activity.event.*`.
 */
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

/**
 * One entry in the append-only PLC activity log (Decision 2.2), stored at
 * `plcs/{plcId}/activity/{eventId}`. Written fire-and-forget from the mutation
 * paths (never blocking the canonical write — mirrors
 * `writePlcAssignmentIndexEntry`). The listener loads the latest N (e.g.
 * `limit(50)`); the Wave-4 `gcPlcOrphans` function trims events older than
 * ~90 days. Clients may create but never update/delete (GC is server-side).
 *
 * "Since you were here" = events whose `createdAt > PlcUnreadState.lastSeenAt`.
 */
export interface PlcActivityEvent {
  id: string;
  type: PlcActivityType;
  /** uid of the member who triggered the event. Must equal `request.auth.uid`. */
  actorUid: string;
  /** Display-name snapshot — survives later display-name changes. */
  actorName: string;
  /**
   * The kind of object the event is about (e.g. `'assessment' | 'note' |
   * 'comment' | 'dataCard' | 'meeting' | 'todo' | 'member'`). Free-form string
   * so new target kinds don't require a rules/type change; absent for events
   * with no specific target. */
  targetType?: string;
  /** Id of the target object (e.g. assessmentId or `assessmentId:questionId`). */
  targetId?: string;
  /** Display-title snapshot of the target, for rendering without a join. */
  targetTitle?: string;
  /** serverTimestamp resolved to ms on read. */
  createdAt: number;
}

/**
 * One scoped comment with @mentions (Decision 2.6), stored at
 * `plcs/{plcId}/comments/{commentId}`. Comments start on Shared Data result
 * cards (`targetType: 'dataCard'`) and extend to assessments/notes. Each
 * mention raises an activity event + unread for the mentioned member.
 *
 * Edit/soft-delete posture: the author may edit `body`/`editedAt` or soft-
 * delete via `deletedAt`; any member may soft-delete (tidy-up). Identity fields
 * (`id`, `targetType`, `targetId`, `authorUid`, `authorName`, `createdAt`,
 * `mentions`) are immutable on update.
 */
export interface PlcComment {
  id: string;
  /** Comment target kind. Starts with `'dataCard'`. */
  targetType: 'dataCard' | 'assessment' | 'note';
  /** Target id — e.g. `assessmentId` or `assessmentId:questionId`. */
  targetId: string;
  /** Author uid. Must equal `request.auth.uid` on create. Immutable. */
  authorUid: string;
  /** Display-name snapshot — survives later display-name changes. Immutable. */
  authorName: string;
  body: string;
  /** Mentioned member uids; each → an activity event + unread for that user. */
  mentions: string[];
  /** serverTimestamp resolved to ms on read. Immutable. */
  createdAt: number;
  /** ms timestamp of the last body edit; `null`/absent if never edited. */
  editedAt?: number | null;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp hides the comment (restorable until the Wave-4 GC hard-deletes
   * it). Unlike most content, ANY member may soft-delete a comment.
   */
  deletedAt?: number | null;
}

/**
 * Per-user, per-PLC private unread cursor (Decision 2.2), stored at
 * `/users/{uid}/plc_state/{plcId}` (owner-only). "Since you were here" is the
 * set of activity events with `createdAt > lastSeenAt`; the sidebar badge
 * counts them. Advanced when the member opens the PLC / Home.
 */
export interface PlcUnreadState {
  /** serverTimestamp resolved to ms on read; the last time the member visited. */
  lastSeenAt: number;
}

/**
 * The team's designated common assessment (Decision 4.0c), stored at
 * `plcs/{plcId}/assessments/{assessmentId}`. PLC-owned (automatically gated by
 * the parent membership check). This is the first-class object that replaces
 * heuristic title-matching: results aggregate to one canonical id
 * (`PlcAssessmentAggregate.assessmentId`) and the team can track "who's run it."
 *
 * `syncGroupId` pins the canonical content (a `synced_quizzes` /
 * `synced_video_activities` group); it is immutable on update. `createdBy` and
 * `id` are likewise identity fields. Soft-deletable via `deletedAt`.
 */
export type PlcAssessmentKind = 'quiz' | 'video-activity' | 'flashcard-check';

export interface PlcCommonAssessment {
  id: string;
  /** Team-facing assessment title (e.g. "Unit 4 CFA"). */
  title: string;
  /** Which authoring surface backs this assessment; the server creates `flashcard-check` ones. */
  kind: PlcAssessmentKind;
  /**
   * Canonical content group id — the `synced_quizzes` /
   * `synced_video_activities` group whose results roll up to this assessment.
   * Immutable on update (pinned in rules).
   */
  syncGroupId: string;
  /** Optional unit/standard label for grouping (e.g. "Unit 4", "RL.6.2"). */
  unitLabel?: string;
  /** Optional open date (ms since epoch). `null`/absent means no open gate. */
  opensAt?: number | null;
  /** Optional due date (ms since epoch). `null`/absent means no due date. */
  dueAt?: number | null;
  /**
   * Lifecycle status:
   * - `planning`: designated but not yet open for teachers to run.
   * - `active`: teachers are running it with their classes.
   * - `reviewing`: data is being reviewed (typically in Meeting Mode).
   * - `closed`: review complete; archived.
   */
  status: 'planning' | 'active' | 'reviewing' | 'closed';
  /** uid of the member who designated the assessment. Immutable. */
  createdBy: string;
  /** serverTimestamp resolved to ms on read. Immutable. */
  createdAt: number;
  /** serverTimestamp resolved to ms on read; bumped on every update. */
  updatedAt: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the assessment into Trash (restorable until the Wave-4
   * GC hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
  /** Local quiz id of the first assignment that created this record. */
  sourceQuizId?: string;
  /** ms set by `markPlcAssessmentDirty`, cleared by the recompute. Server-owned. */
  dirtyAt?: number | null;
  /** Folder in `plcs/{plcId}/folders`; null/absent = root, derived from the library entry via syncGroupId when absent. */
  folderId?: string | null;
  /** Manual position on the Assessments list; falls back to the library entry's. */
  order?: number;
}

/** One answer-choice row of a pooled MC distribution. Labels are option text, never student text. */
/** One pooled score band of a PLC aggregate: a count, never student rows. */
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

/** An anonymized target/standard rollup in a PLC assessment aggregate. */
export interface PlcAggregateTargetRow {
  targetId: string;
  kind: LearningTargetKind;
  code?: string;
  label: string;
  questionIds: string[];
  /** Published, graded answers across the questions carrying this tag. */
  attempted: number;
  correctPercent: number;
  /** True until at least five graded answers contribute to the row. */
  lowSample: boolean;
}

/**
 * The anonymized, member-readable rollup for one common assessment, stored at
 * `plcs/{plcId}/aggregates/{assessmentId}` and written **server-side only** by
 * `recomputePlcAssessments` from the linked `quiz_sessions` (clients may read
 * but never write). `schemaVersion` 1 docs came from the retired contribution
 * pipeline and lack the optional fields below.
 *
 * Team aggregate only: no student names, no per-student rows and no per-teacher
 * scores — the FERPA boundary is enforced here and in rules.
 */
export interface PlcAssessmentAggregate {
  /** Matches the `PlcCommonAssessment.id` this aggregate rolls up (== doc id). */
  assessmentId: string;
  /** Aggregate schema version, for forward-compatible recomputes. */
  schemaVersion: number;
  /** Assessment title snapshot (schema 2+). */
  title?: string;
  kind?: PlcAssessmentKind;
  /** Number of teachers who have contributed results. */
  teacherCount: number;
  /** Total students across all contributing teachers' classes. */
  studentCount: number;
  /** Team-wide average score (0-100) across all teachers' students. */
  teamAveragePercent: number;
  /** Completed responses that carried a numeric score (schema 2+). */
  scoredStudentCount?: number;
  /** Scored students pooled into percent bands; counts only (schema 6+). */
  scoreDistribution?: PlcAggregateScoreBand[];
  /** Linked sessions with at least one completed response (schema 2+). */
  sessionCount?: number;
  /** Every linked session, including ones with no completed responses (schema 2+). */
  linkedSessionCount?: number;
  /** Linked sessions whose scores are published (schema 2+). */
  publishedSessionCount?: number;
  computedFromSessionIds?: string[];
  /** How session questions were matched to the pooled question list (schema 2+). */
  alignment?: 'byId' | 'positional';
  /** Set when a positionally aligned session had a different question count. */
  alignmentWarning?: string;
  /** Per-question correctness rollup, sorted/owned by the function. */
  perQuestion: Array<{
    questionId: string;
    /** Question prompt snapshot, for rendering without a content join. */
    text: string;
    /** `points`: `correctPercent` is the average % of points, not a right/wrong split (schema 5+). */
    scoring?: 'points' | 'binary';
    /** Percent correct (0-100) across all teachers' students. */
    correctPercent: number;
    /** Point value of the question. */
    points: number;
    /** Percent incorrect (0-100) among graded answers; null until scores publish (schema 2+). */
    incorrectPercent?: number | null;
    /** Completed responses that answered this question (schema 2+). */
    answered?: number;
    /** Answers carrying a published `isCorrect` flag (schema 2+). */
    graded?: number;
    correct?: number;
    /** Points summed over graded answers (schema 5+). */
    pointsEarned?: number;
    pointsPossible?: number;
    /** Completed attempts in which this question was served (schema 3+). */
    servedCount?: number;
    /** MC only; empty for other types (schema 2+). */
    choiceDistribution?: PlcAggregateChoiceRow[];
  }>;
  /** Direct question tags, including standards (schema 3+). */
  perTarget?: PlcAggregateTargetRow[];
  /** Standards directly tagged or inherited from child targets (schema 3+). */
  perStandard?: PlcAggregateTargetRow[];
  /** Mastery by DOK level, rows keyed `dok:N`; absent when no question carries a level. */
  perDok?: PlcAggregateTargetRow[];
  /** Uids of teachers who contributed results; the PLC page shows no per-teacher scores. */
  contributorUids: string[];
  /** serverTimestamp resolved to ms on read; when the function last recomputed. */
  ranAt: number;
}

/**
 * An archived, exportable record of one live PLC meeting (Decisions 4.0, 4.0b),
 * stored at `plcs/{plcId}/meetings/{meetingId}`. PLC-owned. Captures the guided
 * Meeting-Mode flow: which common assessments were reviewed, the decisions made
 * (optionally linked to a weak-question data card), and action items (which can
 * spawn `plcs/{plcId}/todos` via `actionItems[].todoId`).
 *
 * `attendeeUids` is seeded from presence at meeting time, editable before save.
 * Identity fields (`id`, `createdBy`) are immutable on update. Soft-deletable.
 */
/** One practice under a group goal: a Routine Guide routine, or free text. */
export interface PlcGoalPractice {
  id: string;
  routineId?: string;
  text: string;
}

/** A My Groups goal at plcs/{plcId}/goals/{goalId}. */
export interface PlcGoal {
  id: string;
  title: string;
  measure?: string;
  /** SMART frame pieces; title is the sentence built from them. YYYY-MM-DD. */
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
  /** serverTimestamp resolved to ms on read; when the meeting was held. */
  heldAt: number;
  /** uid of the member facilitating the meeting. */
  facilitatorUid: string;
  /** uids of members present (seeded from presence, editable before save). */
  attendeeUids: string[];
  /** `PlcCommonAssessment` ids reviewed during the meeting. */
  assessmentIds: string[];
  /** Optional free-text agenda. */
  agenda?: string;
  /** Decisions captured during the meeting, each optionally linked to a data card. */
  decisions: Array<{
    id: string;
    text: string;
    /** Optional link to a weak-question / data card the decision responds to. */
    linkedDataCard?: { assessmentId: string; questionId?: string };
  }>;
  /** Action items captured during the meeting; each can spawn a PLC to-do. */
  actionItems: Array<{
    id: string;
    text: string;
    /** uid of the assignee. `null`/absent means unassigned. */
    assigneeUid?: string;
    /** Optional due date (ms since epoch). `null`/absent means no due date. */
    dueAt?: number | null;
    /** Id of the action item written to the meeting note when promoted. */
    todoId?: string;
  }>;
  /** Optional free-text notes body (links to a `PlcNote` via `PlcNote.meetingId`). */
  notesBody?: string;
  /**
   * Lifecycle status: `in-progress` while the meeting is live in Meeting Mode,
   * `completed` once saved as a record.
   */
  status: 'in-progress' | 'completed';
  /** uid of the member who created the record. Immutable. */
  createdBy: string;
  /** serverTimestamp resolved to ms on read; bumped on every update. */
  updatedAt: number;
  /**
   * Soft-delete tombstone (Decision 3.1). `null`/absent means live; a non-null
   * ms timestamp moves the meeting into Trash (restorable until the Wave-4 GC
   * hard-deletes it after 30 days).
   */
  deletedAt?: number | null;
}

// --- Admin-curated resources pushed to PLCs ---
export type PlcResourceKind =
  'quiz' | 'video-activity' | 'assignment' | 'doc' | 'board';

export type PlcResourceScope = 'all' | 'selected';

export interface PlcResource {
  id: string;
  kind: PlcResourceKind;
  /** Display title shown in the admin list + the PLC inbox. */
  title: string;
  /** Optional admin note describing the resource / how to use it. */
  description: string;
  /**
   * Pointer to the canonical source. For quiz/video-activity/assignment this is
   * the `/synced_*` group id; for 'doc' this is the Google Docs URL; for 'board'
   * the `/shared_boards` shareId. Importers resolve per-kind.
   */
  refId: string;
  scope: PlcResourceScope;
  /** Target PLC ids when scope==='selected'. Empty when scope==='all'. */
  plcIds: string[];
  createdByAdminUid: string;
  createdByAdminEmail: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * An outstanding invitation for a teacher to join a PLC. Top-level so the
 * invitee can read pending invites by email without being a member of the
 * target PLC yet. The doc id is *deterministic* — `<plcId>_<emailLower>`
 * (see `plcInvitationDocId` in `usePlcInvitations` and `plcInviteDocId` in
 * `firestore.rules`) — which lets the accept-flow rule verify an outstanding
 * pending invite via an O(1) `get()` without enumerating the collection.
 * Re-sending an invite to the same email overwrites the prior record,
 * re-arming a declined invite.
 *
 * State machine: `pending` → `accepted` (joins PLC) | `declined` (no-op).
 * Terminal states are kept for audit; the invitee panel filters to `pending`.
 */
export interface PlcInvitation {
  id: string;
  plcId: string;
  /** Denormalized so the invite UI can render the PLC name without reading `/plcs/{plcId}` (which the invitee can't read until accepted). */
  plcName: string;
  /** Lowercased to match `request.auth.token.email.lower()` in Firestore rules. */
  inviteeEmailLower: string;
  invitedByUid: string;
  /** Denormalized inviter display name for the invitee panel. */
  invitedByName: string;
  invitedAt: number;
  status: 'pending' | 'accepted' | 'declined';
  respondedAt?: number;
  /**
   * Same-org tenancy stamp (Decision 1.1). Present when the inviting PLC's
   * root carried an `orgId` at send time, so the invite is scoped to the same
   * organization. Absent for legacy PLCs that have no `orgId` yet.
   */
  orgId?: string;
}

// --- LIVE SESSION TYPES ---

export interface LiveSession {
  id: string; // Usually the Teacher's User ID
  isActive: boolean;
  activeWidgetId: string | null;
  activeWidgetType: WidgetType | null;
  activeWidgetConfig?: WidgetConfig; // Config for the active widget
  background?: string; // Teacher's current dashboard background
  code: string; // A short 4-6 digit join code
  frozen: boolean; // Global freeze state
  createdAt: number;
  /** Set outside Orono only. */
  orgId?: string;
}

export interface LiveStudent {
  id: string; // Unique ID for this session
  /** Student's roster PIN — replaces name to keep PII out of Firestore */
  pin: string;
  status: 'active' | 'frozen' | 'disconnected';
  joinedAt: number;
  lastActive: number;
  /** The join code the student typed; rules let only a holder of the live code read the session. */
  code?: string;
}

// Supporting types for widget configs
export interface Point {
  x: number;
  y: number;
}

/**
 * Represents a position and span on a 12x12 spatial grid.
 */
export interface GridPosition {
  /** 0-11 (X-axis starting point) */
  col: number;
  /** 0-11 (Y-axis starting point) */
  row: number;
  /** 1-12 (Width in columns) */
  colSpan: number;
  /** 1-12 (Height in rows) */
  rowSpan: number;
}

/** A board-template zone placement, in the same proportional units widgets store. */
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

// --- Whiteboard object model (Phase 2a) ---
// DrawableObject is a polymorphic union that replaces the pen-only `Path[]`
// model used in Phase 1. All objects share an id + z + optional rotation;
// each kind adds its own geometry/style fields. Rendering dispatches on
// `kind` (see components/widgets/DrawingWidget/useDrawingCanvas.ts).

export type DrawableObjectKind =
  'path' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'image';

export interface BaseDrawableObject {
  id: string;
  kind: DrawableObjectKind;
  z: number;
  rotation?: number;
  /** UID of the user who drew this object — used to scope per-author Undo in synced annotation. */
  authorUid?: string;
}

export interface PathObject extends BaseDrawableObject {
  kind: 'path';
  points: Point[];
  color: string;
  width: number;
  /** Highlighter stroke. `color` already carries its transparency, so older clients still draw it see-through. */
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
  /** Dashed outline. Older clients draw it solid. */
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
  /** Dashed outline. Older clients draw it solid. */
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
  /** Dashed stroke. Older clients draw it solid. */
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
  /** Dashed stroke. Older clients draw it solid. */
  dashed?: boolean;
  /** A second head at (x1, y1). Older clients draw the end head only. */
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
  /** True once a resize handle fixed the width; lines wrap to `w`. */
  wrap?: boolean;
  /** Sticky note: a filled square whose text shrinks to fit. Older clients draw just the wrapped text. */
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

/** Where a link in a task or note goes: a web address, or a widget on the board with an optional library item. */
export type LinkTarget =
  | { kind: 'url'; url: string }
  | {
      kind: 'widget';
      widgetType: WidgetType;
      itemId?: string;
      itemTitle?: string;
    };

/** Words in a task that open a link; matched to the first time they appear in the task text. */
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
  /** The teacher marked this a correct answer; shown only after Show answer. */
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
  /**
   * Duration in seconds for timer-mode items. When set (and mode === 'timer'),
   * the item chains off the previous item's effective end time rather than
   * running off a fixed wall-clock window.
   */
  durationSeconds?: number;
  mode?: 'clock' | 'timer';
  linkedWidgets?: WidgetType[];
  spawnedWidgetIds?: string[];
  oneOffDate?: string; // YYYY-MM-DD: if set, item only shows on this specific date
  /** Admin-assigned bell period id (e.g. "P3"), shared across a building's schedules and never regenerated. */
  periodId?: string;
  /** Marks the item as a class period that rosters and per-period windows can use. */
  isClassPeriod?: boolean;
  /** Warn this many minutes before the block ends; fires a Connection that starts with "Block ending". */
  warning?: ScheduleItemWarning;
}

export interface ScheduleItemWarning {
  minutes: number;
  /** A Timer sound: Chime, Blip, Gong or Alert. */
  sound?: string;
}

/** The latest block warning, written for the board to play and show. */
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
  /** Days of the week this schedule is active (0 = Sunday, 1 = Monday, etc.) */
  days: number[];
}

export interface CalendarEvent {
  date: string;
  time?: string;
  title: string;
  endTime?: string;
  location?: string;
  description?: string;
  /** Name of the calendar the event came from. */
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

// Widget-specific config types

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
  /** Absent means digital; only honored while the clock-analog-face flag is on. */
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
  completedNames?: string[]; // Tracks IDs or Names checked in roster mode
  /** This widget's own class. */
  rosterId?: string;
  /** Pool: the saved class group to draw from. Unset or null = whole class. */
  rosterPoolGroupId?: string | null;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
  rowStyle?: 'cards' | 'lines';
  /** Rows grow to show every line of a long task. */
  wrapRows?: boolean;
}

export type ArtsLettersAgendaPartId = string;

export type ArtsLettersAgendaVersion = 'simple' | 'detailed';

/** A named list of focus sites; lives only in the profile's `savedWidgetPresets.focus`, never on a widget. */
export interface FocusSavedSiteList {
  id: string;
  name: string;
  sites: FocusSite[];
  createdAt: number;
}

/** Focus widget (CHROME_EXTENSION.md F12); the session itself lives in `focus_sessions`. */
export interface FocusConfig {
  /** The teacher's roster for the class; must carry a ClassLink or mock class id. */
  rosterId?: string;
  /** That roster's class id, kept so a sub on a shared copy of the board can find the running session. */
  classId?: string;
  className?: string;
  sites?: FocusSite[];
  level?: FocusLevel;
  minutes?: number;
  savedSiteLists?: FocusSavedSiteList[];
  /** Counts only on the face, for projecting. */
  hideNames?: boolean;
}

/** The Agenda widget (docs/plans/COURSE_AND_AGENDA.md D16): which Course's deck it shows. */
export interface AgendaConfig {
  /** The picked Course; absent while the picked class is in no saved Course yet. */
  courseId?: string;
  /** A class in that Course, so the pick survives the Course being merged or re-made. */
  rosterId?: string;
}

export type AiScalePresetId = 'ops-4' | 'oms-3';
export type AiLevelId = 'free' | 'assisted' | 'enhanced' | 'empowered';
export type AiResponsibleUseView = 'today' | 'scale' | 'terms' | 'questions';

/** AI Responsible Use widget (docs/plans/AI_RESPONSIBLE_USE_WIDGET.md); every key is per-board content. */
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
  /** Header and body colors from the district poster. */
  headerColor: string;
  bodyColor: string;
  /** Lucide icon name (stand-in for the poster icon). */
  icon: string;
  /** `**bold**` spans are kept from the district text. */
  valueStatement: string;
  studentValue?: string;
  /** Paragraphs split on a blank line. */
  expectation?: string;
  /** OMS preset only: when AI may be used. */
  when?: string;
  /** OMS preset only: "I can" statements. */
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
  /** Each list replaces the district default when present. */
  taskGroups?: AiTaskGroup[];
  terms?: AiTerm[];
  questionPhases?: AiQuestionPhase[];
}

export interface AiResponsibleUseGlobalConfig {
  buildingDefaults?: Record<string, AiResponsibleUseBuildingConfig>;
}

export interface ArtsLettersAgendaConfig {
  version?: ArtsLettersAgendaVersion;
  /** Building whose admin lists this widget uses; set on first edit so other viewers see the same boxes. */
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
  /** Parallel to `names`, populated only in class mode so save-back is id-exact. */
  studentIds?: string[];
}

export type RandomNameFormat =
  'first-last' | 'last-first' | 'first-initial' | 'last-initial' | 'first';

export interface RandomConfig {
  firstNames: string;
  lastNames: string;
  mode: string;
  groupSize?: number;
  /** Groups mode: whether the sizing control means members per group ('size',
   *  the historical default) or a target number of groups ('count'). */
  groupingMode?: 'size' | 'count';
  /** Groups mode: target number of groups when `groupingMode` is 'count'.
   *  The remainder spreads across groups, so sizes differ by at most one. */
  numGroups?: number;
  lastResult?: string | string[] | RandomGroup[] | null;
  soundEnabled?: boolean;
  remainingStudents?: string[];
  rosterMode?: 'class' | 'custom';
  autoStartTimer?: boolean;
  visualStyle?: 'flash' | 'slots' | 'wheel';
  externalTrigger?: number;
  /** Jigsaw mode: original home groups (each student's "home base"). */
  jigsawHomeGroups?: RandomGroup[] | null;
  /** Jigsaw mode: expert groups derived from home groups via round-robin
   *  assignment with rotating offset across `numExpertGroups` buckets. */
  jigsawExpertGroups?: RandomGroup[] | null;
  /** Jigsaw mode: which view is currently shown on the front face. */
  jigsawView?: 'home' | 'expert';
  /** Jigsaw mode: explicit number of expert groups. When unset, defaults to
   *  max(2, ceil(numHomeGroups / 2)) — i.e. "2 home groups per expert group",
   *  clamped to a minimum of 2 to match the settings/stepper slider range. */
  numExpertGroups?: number;
  /** Jigsaw mode: explicit number of home groups (parallel to
   *  `numExpertGroups`). When unset, defaults to ceil(students / groupSize)
   *  for backward compatibility with widgets that pre-date this field —
   *  earlier builds derived home-group COUNT indirectly from `groupSize`
   *  (members per group), which felt unintuitive when the sibling EXPERT
   *  stepper meant a count. Stored as a target count; at pick time
   *  students get distributed into exactly this many buckets via
   *  `makeNameGroupsByCount` (round-robin) for custom-names mode, or
   *  `makeRestrictedGroupsByCount` (greedy smallest-safe-bucket) for
   *  class mode where restriction-aware placement matters. */
  numHomeGroups?: number;
  /** Manual editing: names pinned to their current group/index. Locked names
   *  stay put when Randomize is hit again; other students reshuffle around
   *  them. Can still be moved manually by drag. */
  lockedNames?: string[];
  /** Manual editing: names removed from the result and parked in the
   *  Unassigned tray. Excluded from re-randomize until dragged back into a
   *  group/list. */
  unassignedNames?: string[];
  /** Shuffle mode: names marked as "done" by tapping the check button on
   *  the chip — used for presentation order, lunch line, etc. The chip
   *  renders the name struck through. Marks are tied to the student name
   *  so they survive re-randomize (a fresh order doesn't erase what's
   *  already been completed). */
  doneNames?: string[];
  /** This widget's own class; unset follows the board's active class (older widgets). */
  rosterId?: string;
  /** Pool: the saved class group to draw from. Unset or null = whole class. */
  rosterPoolGroupId?: string | null;
  /** Lock: saved class groups kept together when building groups. */
  lockedRosterGroupIds?: string[];
  /** Shuffle mode: names as cards (default) or rows split by hairlines. */
  rowStyle?: 'cards' | 'lines';
  /** Shuffle mode: name card colour; unset keeps the white chip. */
  cardColor?: string;
  cardOpacity?: number;
  /** Shuffle mode: name text colour; unset keeps the default slate. */
  fontColor?: string;
  /** Groups mode: prefer groupings that split up recent partners. */
  avoidRecentPartners?: boolean;
  /** How student names show on the front; unset is First Last. */
  nameFormat?: RandomNameFormat;
  /** Groups mode: the last few rounds per class, newest last; names, so Drive-only PII. */
  recentGroupings?: { scope: string; groups: { names: string[] }[] }[];
}

export type DiceMode = 'dice' | 'coin' | 'spinner' | 'number';
export type CoinSide = 'heads' | 'tails';

/** Outcome counts for one setup; `key` changes when the setup changes. */
export interface DiceTally {
  key: string;
  counts: Record<string, number>;
}

export interface DiceConfig {
  count: number;
  diceColor?: string;
  dotColor?: string;
  /** Last roll result persisted so remote rolls are reflected on the board. */
  lastRoll?: number[];
  mode?: DiceMode;
  /** Sides per die: 4, 6, 8, 10, 12 or 20. */
  sides?: number;
  coinCount?: number;
  lastFlip?: CoinSide[];
  spinnerSections?: number;
  /** 1-based section the spinner last landed on. */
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
  url: string; // The sound URL (may be empty for synthesized sounds)
  color?: string; // Optional custom color for the button
  synthesized?: boolean; // If true, use Web Audio API synthesis instead of URL
}

export interface SoundboardConfig {
  selectedSoundIds: string[]; // IDs of sounds available in the pool (from settings)
  activeSoundIds?: string[]; // IDs currently shown as big buttons; defaults to selectedSoundIds
}

export interface SoundboardBuildingConfig {
  availableSounds: SoundboardSound[]; // Legacy: sounds configured directly on a building
  enabledLibrarySoundIds?: string[]; // IDs from the standard library
  enabledCustomSoundIds?: string[]; // IDs from the shared custom library
}

export interface SoundboardGlobalConfig {
  buildingDefaults?: Record<string, SoundboardBuildingConfig>;
  customLibrarySounds?: SoundboardSound[]; // Shared custom sounds managed once by admins
}

export interface SoundConfig {
  sensitivity: number;
  /** `level` (big level name) is offered only with noise-meter-pro. */
  visual: 'thermometer' | 'speedometer' | 'line' | 'balls' | 'level';
  autoTrafficLight?: boolean;
  trafficLightThreshold?: number;
  syncExpectations?: boolean;
  /** Highest voice level (0-3) the class should stay at; unset means no target. */
  targetLevel?: number | null;
  /** Seconds the room must stay over target before the alert shows. */
  alertDelaySeconds?: number;
  alertSoundEnabled?: boolean;
  alertSound?: string;
  /** Average analyser reading of the quiet room, subtracted before sensitivity. */
  noiseFloor?: number | null;
  /** Set by the Calibrate button; the widget listens while it is newer than `calibratedAt`. */
  calibrateRequest?: number;
  calibratedAt?: number;
  /** Minutes the class must stay at or under target; 0 or unset means no goal. */
  quietGoalMinutes?: number;
  /** Start the goal over when Too loud shows, instead of pausing it. */
  quietGoalResetOnAlert?: boolean;
  /** Scoreboard team that gets a point each time the quiet time goal is reached. */
  quietGoalTeamId?: string | null;
  /** The Scoreboard that holds `quietGoalTeamId`; team ids repeat across Scoreboards. */
  quietGoalScoreboardId?: string | null;
}

/** Active drawing tool. Replaces the legacy `config.color === 'eraser'` overload. */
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

/**
 * Eraser sub-tool. The DrawingWidget eraser surfaces three modes:
 *   - `stroke`  — pixel-based erase along the cursor path (legacy behavior,
 *                 `globalCompositeOperation = 'destination-out'`).
 *   - `object`  — click-and-drag deletes any object touched by the cursor in
 *                 one undo group. Width defines hit radius.
 *   - `lasso`   — draw a closed region; on pointer-up any object whose bbox
 *                 is fully enclosed (all four corners inside the polygon)
 *                 is removed in a single bulk command.
 */
export type EraserMode = 'stroke' | 'object' | 'lasso';

/**
 * Reserved background-template field for a Drawing page. Phase 2 PR 2.3
 * defines the field on the type so multi-page data can carry it forward; the
 * UI for selecting backgrounds and the CSS rendering layer land in PR 2.5.
 */
export type DrawingBackground = 'blank' | 'grid' | 'lines' | 'dots';

/**
 * One page of a multi-page DrawingWidget. Each page owns its own object list
 * (which keeps undo/redo, selection, and rendering trivially page-scoped) plus
 * an optional per-page background (populated by Phase 2 PR 2.5). The `id` is
 * stable across reorders so per-page state (e.g. the command stack keyed by
 * page id) survives Move Left / Move Right operations.
 */
export interface DrawingPage {
  id: string;
  objects: DrawableObject[];
  /** Per-page background template (falls back to widget-level background). Populated by Wave 7. */
  background?: DrawingBackground;
  /**
   * User-provided title. When absent or empty after trim, the UI falls back
   * to a 1-indexed default of `"Page N"`. Kept optional so existing pages
   * (migration round 2.3+) need no upgrade pass to gain the field.
   */
  title?: string;
}

export interface DrawingConfig {
  /**
   * @deprecated Annotation mode is now an app-level overlay (not a widget).
   * Legacy widgets may have this set; it is otherwise unused and kept only
   * for backward compatibility.
   */
  mode?: 'window' | 'overlay';
  /**
   * Pen-only stroke list. **Active** for the per-widget annotation feature
   * (`WidgetData.annotation.paths` on DraggableWindow). **Deprecated** for the
   * DrawingWidget — `migrateDrawingConfig` strips this field and any data is
   * rewritten into `pages[0].objects` as `PathObject[]`.
   */
  paths?: Path[];
  /**
   * @deprecated post-2.3 — migrated into `pages[0].objects` by
   * `migrateDrawingConfig`. Kept on the type so older clients reading new
   * data continue to compile, and so the migration can detect un-paged docs.
   */
  objects?: DrawableObject[];
  /**
   * Pages of drawable objects. When absent on read, `migrateDrawingConfig`
   * wraps any legacy `objects[]` into `pages: [{ id, objects }]`. After
   * Phase 2 PR 2.3 this is always present post-migration.
   */
  pages?: DrawingPage[];
  /** Active page index. Defaults to 0. Clamped to `[0, pages.length - 1]`. */
  currentPage?: number;
  /**
   * Active drawing color. Always a real color string after Phase 2 PR 2.1b —
   * the legacy `'eraser'` overload is migrated away by `migrateDrawingConfig`.
   */
  color?: string;
  width?: number;
  customColors?: string[];
  /** Active tool. When absent, defaults to `'pen'`. */
  activeTool?: ShapeTool;
  /** Active eraser sub-tool. Defaults to `'stroke'` (legacy pixel eraser). */
  eraserMode?: EraserMode;
  /** If true, rect/ellipse render filled with the current color (stroke unchanged). Default false. */
  shapeFill?: boolean;
  /** Highlighter color (opaque hex) and width, kept apart from the pen's. */
  highlighterColor?: string;
  highlighterWidth?: number;
  /** Fill for new sticky notes. */
  stickyColor?: string;
  /** New shapes get a dashed stroke. */
  shapeDashed?: boolean;
  /** New arrows get a head on both ends. */
  arrowBothEnds?: boolean;
  /**
   * Widget-level default background template applied to a page when the
   * page's own `background` field is unset. Populated by Phase 2 PR 2.5.
   * Defaults to `'blank'` when absent.
   */
  background?: DrawingBackground;
  /**
   * Phase 2 PR 2.6 — set once the widget's `pages[].objects[]` have been
   * relocated to the Firestore subcollection (see
   * `utils/migrateDrawingToSubcollection.ts`). After migration, the
   * dashboard doc keeps `pages[]` as a denormalized cache (id + background
   * only — `objects[]` is dropped). One-way flag: never unset.
   */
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
  /** Start playback at this offset (seconds). YouTube only — Drive's /preview iframe ignores it. */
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

/** `scale` keeps numbered options ("1".."N"); `words` and `text` take typed answers and have no options. */
export type PollQuestionKind = 'choice' | 'scale' | 'words' | 'text';

/** One question in a multi-question poll. */
export interface PollQuestion {
  id: string;
  question: string;
  options: PollOption[];
  kind?: PollQuestionKind;
  /** Rating scale end labels, under the lowest and highest numbers. */
  scaleLow?: string;
  scaleHigh?: string;
}

export interface PollConfig {
  /** Canonical question list. Read via `getPollQuestions`, never directly. */
  questions?: PollQuestion[];
  /** Presentation cursor — the question the board and every phone are on. */
  currentQuestionIndex?: number;
  /** Sticky participant join code; rotates only on a "Start fresh" session. */
  joinCode?: string | null;
  /** Uid of the teacher whose client minted `joinCode`, so a copied board mints its own. */
  joinCodeOwnerUid?: string | null;
  /**
   * Public device-voting session id. When non-null, a public poll session
   * is LIVE: the board shows aggregated tallies from
   * `poll_sessions/{teacherUid}_{activePollSessionId}/votes` and manual ±
   * voting is disabled. Equal to `joinCode` for code-minted sessions.
   */
  activePollSessionId?: string | null;
  /**
   * Most recent session id. Kept after a session stops so "Resume" can
   * reopen the same `poll_sessions` doc (and its prior votes); "Restart"
   * mints a fresh id instead.
   */
  lastPollSessionId?: string | null;
  /** Who ran the session in `lastPollSessionId` on a shared board, so results read the right one. */
  lastPollSessionOwnerUid?: string | null;
  /** Who started the live session, so other members of a shared board read its votes. */
  activePollSessionOwnerUid?: string | null;
  /** Legacy single-question shape — read through `getPollQuestions` only. */
  question?: string;
  /** Legacy single-question shape — read through `getPollQuestions` only. */
  options?: PollOption[];
  /** Results stay hidden on the board and phones until the teacher reveals each question. */
  hideResults?: boolean;
  /** Question ids whose results the teacher has revealed (only read when `hideResults`). */
  revealedQuestionIds?: string[];
  /** Question ids whose voting the teacher has locked during a live session. */
  lockedQuestionIds?: string[];
  /** Question ids whose correct answer the teacher has shown. */
  answerShownQuestionIds?: string[];
  /** Typed answers the teacher hid from the board, as `{questionId}:{voteId}`; hidden word cloud words live owner-only in the session's `hidden_words`. */
  hiddenResponses?: string[];
  /** Saved polls; lives only in the profile's `savedWidgetPresets.poll`, never on a widget. */
  savedLibrary?: SavedPollPreset[];
}

/** A saved poll: its questions with votes zeroed, reloadable on any board. */
export interface SavedPollPreset {
  id: string;
  name: string;
  questions: PollQuestion[];
  hideResults?: boolean;
  createdAt: number;
}

/**
 * A single public-poll vote document
 * (`poll_sessions/{teacherUid}_{code}/votes/{questionIndex}_{participantUid}`).
 * The composite key keeps one vote per device per question while letting a
 * single listener cover every question; the rules enforce the exact shape.
 */
export interface PollVoteDoc {
  questionIndex: number;
  optionIndex: number;
  votedAt: number;
}

/** Question shape stored on the session doc — labels only, no vote counts. */
export interface PollSessionQuestion {
  id: string;
  question: string;
  options: { id: string; label: string }[];
  kind?: PollQuestionKind;
  scaleLow?: string;
  scaleHigh?: string;
}

/** The `poll_sessions/{teacherUid}_{code}` document. */
export interface PollSessionDoc {
  id: string;
  teacherUid: string;
  code: string;
  questions: PollSessionQuestion[];
  optionCounts: number[];
  currentQuestionIndex: number;
  active: boolean;
  /** Null until the teacher first opens voting — drives the waiting screen. */
  startedAt: number | null;
  updatedAt: number;
  /** Mirrors `PollConfig.hideResults` so phones hold tallies back. */
  hideResults?: boolean;
  /** Question indexes whose results are revealed. */
  revealedQuestions?: number[];
  /** Question indexes the rules refuse votes for. */
  lockedQuestions?: number[];
  /** Word cloud and open response question indexes, which take text answers. */
  textQuestions?: number[];
  /** `{questionId}:{optionId}` for each correct option, only for questions whose answer is shown (an array so a merge replaces it). */
  shownAnswers?: string[];
  /** Set outside Orono only. */
  orgId?: string;
}

export type ActivityWallMode = 'text' | 'photo';
export type ActivityWallIdentificationMode =
  'anonymous' | 'name' | 'pin' | 'name-pin';

export type ActivityWallArchiveStatus =
  'firebase' | 'syncing' | 'archived' | 'failed' | 'lost';

/** Padlet-lite redesign (P1-1): board layout a wall renders as. */
export type ActivityWallLayout =
  'wall' | 'columns' | 'table' | 'timeline' | 'map' | 'wordcloud';

/** Per-wall toggleable submission kinds; `text` is always on. */
export type ActivityWallSubmissionType =
  'text' | 'word' | 'photo' | 'link' | 'file' | 'video';

/** Per-wall submission toggles; a wall saved before the Text toggle has no `text` key and keeps text on. */
export type ActivityWallAllowedTypes = Record<
  Exclude<ActivityWallSubmissionType, 'text' | 'word'>,
  boolean
> & { text?: boolean };

/** Wall background: a Tailwind class string (color/gradient) or a preset image URL. */
export interface ActivityWallAppearance {
  kind: 'color' | 'gradient' | 'image';
  value: string;
}

/** Default appearance for a newly-created wall (see docs/plans/shipped/ACTIVITY_WALL_REDESIGN.md). */
export const ACTIVITY_WALL_DEFAULT_APPEARANCE: ActivityWallAppearance = {
  kind: 'gradient',
  value: 'bg-gradient-to-br from-slate-900 to-slate-700',
};

export interface ActivityWallSection {
  id: string;
  label: string;
}

/** A named stretch of time a teacher shades on a dated timeline; `from`/`to` are date labels. */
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
  /** Padlet-lite redesign (P1-1) — all optional so legacy docs still parse. */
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
  /** Drive sharing applied at archive time; `private` means only the teacher can open the file. */
  drivePermission?: 'private' | 'domain' | 'anyone';
  /** Set only on posts the teacher wrote from the widget face. */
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
  /**
   * Optional ClassLink class `sourcedId` this activity is targeted at
   * (Phase 3D). When present, the value is mirrored onto the
   * `activity_wall_sessions/{sessionId}` document so that students who
   * signed in via ClassLink see the activity on their `/my-assignments`
   * page. Firestore rules gate on the session's `classIds` list
   * (`passesStudentClassGateList`), not this single id.
   * Empty/undefined means no class gate.
   */
  classId?: string;
}

/**
 * Per-user Activity Wall library entry stored at
 * `/users/{userId}/activity_wall_activities/{activityId}`. Holds the
 * reusable activity definition only — submissions live in
 * `activity_wall_sessions/{teacherUid}_{activityId}/submissions/*` and
 * `startedAt` is per-session runtime state, so neither is persisted here.
 */
export interface ActivityWallLibraryEntry {
  id: string;
  title: string;
  /** Set by the Claude connector until the teacher opens the editor (utils/claudeReview.ts). */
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
  /**
   * Phase 5A multi-class ClassLink targeting. When non-empty, mirrors the
   * session doc's `classIds` so students see this activity on their
   * `/my-assignments` page if enrolled in any of the listed classes.
   * Empty / absent means no class gate.
   */
  classIds?: string[];
  /**
   * Roster IDs backing the multi-class targeting. Derived from ClassLink
   * roster metadata; stored for reverse lookup and future migration.
   */
  rosterIds?: string[];
  /** Shared-board colleagues' own classes by uid; they count only while the owner targets classes. */
  memberClassIds?: Record<string, string[]>;
  createdAt: number;
  updatedAt: number;
  /** Padlet-lite redesign (P1-1) — all optional so legacy docs still parse. */
  layout?: ActivityWallLayout;
  sections?: ActivityWallSection[];
  tableRows?: ActivityWallSection[];
  tableCols?: ActivityWallSection[];
  /** Dated timeline only: teacher-named time periods shaded on the axis. */
  timePeriods?: ActivityWallPeriod[];
  /** Dated timeline only: one lane per group; posts pick one by `sectionId`. */
  timelineGroups?: ActivityWallSection[];
  /** Dated timeline only: the teacher hid every date so students judge order first. */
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
  /** Merged student page: students see approved posts on the student link (default true). */
  studentsCanSeePosts?: boolean;
  allowLikes?: boolean;
  allowComments?: boolean;
  allowCommentResponses?: boolean;
  /** Library folder; absent or null at the top level. */
  folderId?: string | null;
  /** Manual library order. */
  order?: number;
}

/** Wall layout an assignment uses: one wall for every class, or a wall per class. */
export type ActivityWallAssignMode = 'shared' | 'per-class';

/** `users/{uid}/activity_wall_assignments/{id}`: one wall assigned to classes. */
export interface ActivityWallAssignment {
  id: string;
  teacherUid: string;
  activityId: string;
  title: string;
  wallMode: ActivityWallAssignMode;
  /** The wall's own session for a shared wall; a per-class wall's own session otherwise. */
  sessionId: string;
  status: 'active' | 'inactive';
  createdAt: number;
  rosterIds: string[];
  classIds: string[];
  /** Class names at assign time, for the Assigned list. */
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
  /** Padlet-lite redesign (P2-2); the legacy fields above stay mapped. */
  defaultLayout?: ActivityWallLayout;
  defaultAllowGuests?: boolean;
  defaultShowNames?: boolean;
  defaultMaxPostsPerStudent?: number;
}

export interface ActivityWallGlobalConfig {
  buildingDefaults?: Record<string, ActivityWallBuildingConfig>;
  dockDefaults?: Record<string, boolean>;
}

/** Widget-instance appearance defaults for a new ActivityWall — distinct from the activity-library ActivityWallBuildingConfig above. */
export interface BuildingActivityWallDefaults {
  buildingId: string;
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
  imageSize?: 'small' | 'medium' | 'large';
}

export interface ActivityWallConfig {
  /** Set only inside a substitute share, from the share's names file. */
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
  /** Whose library the active wall is in, so other members of a shared board can find it. */
  activeActivityOwnerUid?: string | null;
  /** The wall the library was opened over; the library shows while that wall stays open. */
  libraryOverWallId?: string | null;
  /** The per-class assignment whose own wall is on show; null shows the wall itself. */
  activeClassWallId?: string | null;
  libraryViewMode?: 'grid' | 'list';
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  draftActivity?: ActivityWallActivity;
  /** Photo size on the widget face. */
  imageSize?: 'small' | 'medium' | 'large';
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  /**
   * Per-activity memory of the teacher's last-selected ClassLink target
   * class (Phase 3D). Keyed by `ActivityWallActivity.id`. Used to
   * pre-populate the target-class selector when the teacher re-opens the
   * editor for an existing activity. Entries are cleared when the teacher
   * picks "No class" so the map stays small.
   */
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

/**
 * Firestore document shape for `activity_wall_sessions/{sessionId}`.
 *
 * The teacher's Activity Wall widget writes this doc when an activity
 * becomes active so the student app (and the `/my-assignments` listing)
 * can discover the session's configuration without relying on a
 * base64-encoded URL payload. `classId`, when present, gates
 * ClassLink-authenticated student access via Firestore rules.
 */
export interface ActivityWallSession extends SessionWorkKindFields {
  id: string;
  activityId: string;
  teacherUid: string;
  /** Bumped when the owner changes which board shares may read the wall (ids live in `boardAccess/boards`). */
  boardAccessAt?: number;
  title: string;
  prompt: string;
  mode: ActivityWallMode;
  moderationEnabled: boolean;
  identificationMode: ActivityWallIdentificationMode;
  updatedAt: number;
  /** See `ActivityWallActivity.classId` — omitted for code/PIN-only launches. */
  classId?: string;
  /**
   * When `true`, a `shared_activity_walls/{shareId}` doc references this
   * session as a view-only gallery. The Firestore rules use this flag to
   * unlock anonymous read access on submissions so gallery viewers can see
   * the work without joining the live session.
   */
  publiclyShared?: boolean;
  /** Short-link code for the latest gallery share; read by `/my-assignments`. */
  latestShareCode?: string;
  /** Share id of the latest gallery share, for the long-URL fallback when short-link minting fails. */
  latestShareId?: string;
  /** Padlet-lite redesign (P1-1) — mirrors the library entry; all optional. */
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
  /** Colleagues' classes by uid (see ActivityWallLibraryEntry); `classIds` already includes them. */
  memberClassIds?: Record<string, string[]>;
  rosterIds?: string[];
  /** Computed at mirror time from `allowGuests` (see `mirrorSessionFromEntry`). */
  driveVisibility?: 'domain' | 'anyone';
  /** Merged student page flags, mirrored from the library entry. */
  studentsCanSeePosts?: boolean;
  allowLikes?: boolean;
  allowComments?: boolean;
  allowCommentResponses?: boolean;
  /** Timeline layout only: posts carry a validated date and sit on a dated axis. */
  timelineDates?: boolean;
  /** Dated timeline only: teacher-named time periods, mirrored from the library entry. */
  timePeriods?: ActivityWallPeriod[];
  /** Dated timeline only: group lanes, mirrored from the library entry. */
  timelineGroups?: ActivityWallSection[];
  /** Dated timeline only: dates hidden by the teacher, mirrored from the library entry. */
  timelineDatesHidden?: boolean;
}

/**
 * Firestore document shape for `shared_activity_walls/{shareId}`.
 *
 * Created by the teacher when they want to publish a view-only gallery
 * link to the submissions of an existing Activity Wall session. The
 * gallery viewer is unauthenticated (uses anonymous Firebase Auth) so the
 * doc carries everything the viewer needs to render the page without
 * touching the owning user's `/users/{uid}/...` collections.
 */
export interface SharedActivityWall {
  id: string;
  /** Activity wall session id (`${teacherUid}_${activityId}`). */
  sessionId: string;
  /** Teacher uid — used to gate update/delete. */
  originalAuthor: string;
  /** Snapshot of the activity's title at share time. */
  title: string;
  /** Snapshot of the activity's prompt at share time. */
  prompt: string;
  mode: ActivityWallMode;
  /**
   * Inherited from the parent activity. Gallery commenters identify
   * themselves the same way the original submitters did.
   */
  identificationMode: ActivityWallIdentificationMode;
  allowComments: boolean;
  allowCommentResponses: boolean;
  allowLikes: boolean;
  /** Millis epoch — `null` means the link never expires. */
  expiresAt: number | null;
  createdAt: number;
  /**
   * Teacher can revoke a link without deleting the doc, which keeps
   * existing comments/likes intact in case they want to re-enable later.
   */
  revoked?: boolean;
}

/**
 * Comment on a specific submission. Lives at
 * `activity_wall_sessions/{sessionId}/comments/{commentId}` (share-level
 * comments from before the merged student page are read-only history).
 */
export interface ActivityWallComment {
  id: string;
  /** Submission this comment is attached to. */
  submissionId: string;
  /**
   * Parent comment id when this is a reply, or `null` for a top-level
   * comment. Replies are only allowed when the share has
   * `allowCommentResponses === true`.
   */
  parentCommentId: string | null;
  content: string;
  /** Display label built from the share's `identificationMode`. */
  participantLabel: string;
  /** Firebase auth uid of the commenter (anonymous uid for viewers). */
  authorUid: string;
  createdAt: number;
}

/**
 * Like on a submission. Lives at
 * `activity_wall_sessions/{sessionId}/likes/{submissionId}__{authorUid}` —
 * the deterministic doc id enforces one-like-per-viewer-per-submission
 * without a separate counter document.
 */
export interface ActivityWallLike {
  id: string;
  submissionId: string;
  authorUid: string;
  createdAt: number;
}

export interface WebcamConfig {
  deviceId?: string;
  /** Digital zoom, 1 to 4 (document-camera-pro). */
  zoomLevel?: number;
  /** Feed rotation in degrees: 0, 90, 180 or 270 (document-camera-pro). */
  rotation?: number;
  /** Requested camera resolution (document-camera-pro). */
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
  /**
   * Provenance for a team seeded straight from a saved class group. Distinct
   * from `linkedGroupId`, which points at a board-local `SharedGroup` that a
   * direct class-group import never creates. The group's private name never
   * syncs either way.
   */
  linkedRosterGroupId?: string;
  /** Seeded at import and refreshed only by the explicit re-sync action. */
  memberStudentIds?: string[];
}

export interface ScoreboardScoreChange {
  teamId: string;
  from: number;
  to: number;
}

export interface ScoreboardHistoryEntry {
  id: string;
  /** Epoch ms. */
  at: number;
  /** `reset` marks a Reset all scores step. */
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
  /** Display layout: card grid or compact rows */
  layout?: 'cards' | 'rows';
  /** When set, indicates this scoreboard is being live-synced from a quiz widget */
  liveQuizWidgetId?: string;
  /** Point button amounts, one of SCOREBOARD_POINT_PRESETS; unset means a single 1. */
  pointValues?: number[];
  /** Rows layout only; unset sorts by score. */
  sortByScore?: boolean;
  /** Amounts in the tap-the-score menu, each shown as minus and plus; unset means 5 and 10. */
  quickAmounts?: ScoreboardQuickAmount[];
  /** Recent score changes, oldest first, capped at SCOREBOARD_HISTORY_LIMIT. */
  history?: ScoreboardHistoryEntry[];
}

export interface ExpectationsConfig {
  voiceLevel: number | null; // 0, 1, 2, 3, or 4
  workMode: 'individual' | 'partner' | 'group' | null;
  interactionMode:
    'none' | 'respectful' | 'listening' | 'productive' | 'discussion' | null;
  instructionalRoutine?: string; // Legacy/K-8
  activeRoutines?: string[]; // New: 9-12 Multi-select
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

// --- WORK SYMBOLS ---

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
  /** Building IDs this symbol is available in. Empty = all buildings. */
  buildings: string[];
}

/**
 * Per-building appearance defaults for the Work Symbols widget. These
 * pre-populate a new widget instance's appearance for teachers in the given
 * building; teachers can still override them per-instance from the widget's
 * Appearance tab. Only the fields the widget actually consumes are exposed.
 */
export interface BuildingWorkSymbolsDefaults {
  buildingId: string;
  /**
   * Stored in the shared `TypographySettings` value space — a `FONTS` id such
   * as `'font-sans'` / `'font-mono'`. The `'global'` sentinel (inherit from the
   * dashboard) is represented by absence/`undefined`, never the literal string.
   * Seeds `WorkSymbolsConfig.fontFamily`, decoded at render via `getFontClass()`
   * (same prefixed space the Stations / Need-Do-Put-Then widgets use).
   */
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  titlePosition?: 'bottom' | 'top';
}

export interface WorkSymbolsGlobalConfig {
  symbols: WorkSymbol[];
  buildingDefaults?: Record<string, BuildingWorkSymbolsDefaults>;
}

// --- BLOOM'S TAXONOMY ---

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
  enabledCategories?: BloomsCategoryKey[];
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

/**
 * Per-building surface-color defaults for the Talking Tool widget. Only
 * `cardColor`/`cardOpacity` are exposed — `fontFamily`/`fontColor` are
 * never read by the face (see TalkingTool/settings.schema.ts styleKeys)
 * so seeding them would replicate the ConceptWeb/GraphicOrganizer anti-pattern.
 */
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

/** A building's own set: starters plus signal cards, or its own Arts & Letters categories. */
export interface BuildingTalkingToolContent {
  starters: TalkingToolStem[];
  signals: TalkingToolSignal[];
  categories?: TalkingToolCategory[];
}

export interface TalkingToolGlobalConfig {
  categories?: TalkingToolCategory[];
  buildingDefaults?: Record<string, BuildingTalkingToolDefaults>;
  /** Keyed by canonical building id; only read while the student-discourse flag is on. */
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
  /** Detail rows the teacher turned on, in display order. */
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

/** Station readings beyond temperature; null when the station doesn't report one. */
export interface WeatherDetails {
  high?: number | null;
  low?: number | null;
  dewPoint?: number | null;
  humidity?: number | null;
  /** Sea-level pressure in inches of mercury. */
  pressure?: number | null;
  windSpeedAvg?: number | null;
  /** Degrees clockwise from north. */
  windDirectionAvg?: number | null;
  windGust?: number | null;
  /** Epoch ms; computed from the station's location when the source has none. */
  sunrise?: number | null;
  sunset?: number | null;
  /** EPA hourly UV index forecast for one local day, indexed by hour. */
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
  /** Buildings whose teachers may turn on weather details. */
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
  /** Appearance defaults for new Schedule widget instances; fontFamily uses the prefixed FONTS-id space (shared TypographySettings). */
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
  /** Behaviour defaults — auto-advance items when their time elapses. */
  autoProgress?: boolean;
  /** Behaviour defaults — keep the active item centred as the day progresses. */
  autoScroll?: boolean;
  /** Special days: `YYYY-MM-DD` → the schedule id that runs that date, ahead of the weekday pick. */
  dateOverrides?: Record<string, string>;
}

export interface ScheduleGlobalConfig {
  buildingDefaults: Record<string, BuildingScheduleDefaults>;
}

// --- Embed Global Config ---
export interface BuildingEmbedDefaults {
  buildingId: string;
  hideUrlField?: boolean;
  whitelistUrls?: string[];
}

export interface EmbedGlobalConfig {
  buildingDefaults: Record<string, BuildingEmbedDefaults>;
}

// --- Reveal Grid Global Config ---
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

// --- Breathing Global Config ---
export interface BuildingBreathingDefaults {
  buildingId: string;
  pattern?: '4-4-4-4' | '4-7-8' | '5-5';
  visual?: 'circle' | 'lotus' | 'wave';
  color?: string;
}

export interface BreathingGlobalConfig {
  buildingDefaults: Record<string, BuildingBreathingDefaults>;
}

// --- Clock Global Config ---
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

// --- TimeTool (Timer/Stopwatch) Global Config ---
export interface BuildingTimeToolDefaults {
  buildingId: string;
  /** 'timer' counts down from `duration`; 'stopwatch' counts up from zero. */
  mode?: 'timer' | 'stopwatch';
  /** Digital readout vs the visual countdown ring. */
  visualType?: 'digital' | 'visual';
  duration?: number; // in seconds
  /** Alert sound played when a timer reaches zero. */
  selectedSound?: 'Chime' | 'Blip' | 'Gong' | 'Alert';
  /** Hex accent colour (a `WIDGET_PALETTE` value). */
  themeColor?: string;
  /** Whether the digits render with a neon glow. */
  glow?: boolean;
  /** Prefixed `FONTS`-id (e.g. `'font-mono'`); absence/`'global'` = inherit. */
  fontFamily?: string;
  /** Number-face style for the digital readout. */
  clockStyle?: 'modern' | 'lcd' | 'minimal';
  timerEndTrafficColor?: 'red' | 'yellow' | 'green' | null;
  timerEndTriggerRandom?: boolean;
  timerEndTriggerNextUp?: boolean;
  /** Rotate the first Stations widget when the timer ends. */
  timerEndTriggerStationsRotate?: boolean;
}

export interface TimeToolGlobalConfig {
  buildingDefaults: Record<string, BuildingTimeToolDefaults>;
}

// --- Checklist Global Config ---
export interface ChecklistDefaultItem {
  id: string;
  text: string;
}

export interface BuildingChecklistDefaults {
  buildingId: string;
  items?: ChecklistDefaultItem[]; // Default item labels pre-populated on widget creation
  scaleMultiplier?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface ChecklistGlobalConfig {
  buildingDefaults: Record<string, BuildingChecklistDefaults>;
}

// --- Arts & Letters Agenda Global Config ---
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

// --- Stations Global Config ---
export interface BuildingStationsDefaults {
  buildingId: string;
  /**
   * Stored in the shared `TypographySettings` value space — a `FONTS` id such
   * as `'font-sans'` / `'font-mono'`. The `'global'` sentinel (inherit from the
   * dashboard) is represented by absence/`undefined`, never the literal string.
   * Seeds `StationsConfig.fontFamily`, decoded at render via `getFontClass()`.
   */
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

export interface StationsGlobalConfig {
  buildingDefaults: Record<string, BuildingStationsDefaults>;
}

// --- Sound Global Config ---
export interface BuildingSoundDefaults {
  buildingId: string;
  visual?: 'thermometer' | 'speedometer' | 'line' | 'balls';
  sensitivity?: number;
}

export interface SoundGlobalConfig {
  buildingDefaults: Record<string, BuildingSoundDefaults>;
}

// --- Note (text) Global Config ---
export interface BuildingNoteDefaults {
  buildingId: string;
  fontSize?: number;
  bgColor?: string;
  /**
   * Prefixed `FONTS`-id value (e.g. `'font-sans'`), matching the value space
   * the TextWidget toolbar / `getFontClass()` consume. `'global'` (inherit) is
   * persisted as absence, same as the Stations/NeedDoPutThen panels.
   */
  fontFamily?: string;
  fontColor?: string;
  verticalAlign?: 'top' | 'center' | 'bottom';
}

export interface NoteGlobalConfig {
  buildingDefaults: Record<string, BuildingNoteDefaults>;
}

// --- Traffic Light Global Config ---
export interface BuildingTrafficLightDefaults {
  buildingId: string;
  active?: 'red' | 'yellow' | 'green' | null;
}

export interface TrafficLightGlobalConfig {
  buildingDefaults: Record<string, BuildingTrafficLightDefaults>;
}

// --- Random Global Config ---
export interface BuildingRandomDefaults {
  buildingId: string;
  visualStyle?: 'flash' | 'slots' | 'wheel';
  soundEnabled?: boolean;
}

export interface RandomGlobalConfig {
  buildingDefaults: Record<string, BuildingRandomDefaults>;
}

// --- Dice Global Config ---
export interface BuildingDiceDefaults {
  buildingId: string;
  count?: number; // Default number of dice (1-6)
}

export interface DiceGlobalConfig {
  buildingDefaults: Record<string, BuildingDiceDefaults>;
}

// --- Scoreboard Global Config ---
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

// --- Drawing Global Config ---
export interface BuildingDrawingDefaults {
  buildingId: string;
  width?: number;
  customColors?: string[];
}

export interface DrawingGlobalConfig {
  buildingDefaults: Record<string, BuildingDrawingDefaults>;
}

// --- QR Global Config ---
export interface BuildingQRDefaults {
  buildingId: string;
  defaultUrl?: string;
  qrColor?: string;
  qrBgColor?: string;
}

export interface QRGlobalConfig {
  buildingDefaults: Record<string, BuildingQRDefaults>;
}

// --- Materials Global Config ---
export interface BuildingMaterialsDefaults {
  buildingId: string;
  selectedItems?: string[]; // IDs of materials selected by default
}

export interface MaterialDefinition {
  id: string;
  label: string;
  icon: string;
  color: string;
  textColor?: string;
}

/** Account-wide Materials widget preferences: seed for new widgets + hidden picker entries. */
export interface MaterialsPreferences {
  /** Selection every new Materials widget starts with. */
  selectedItems?: string[];
  /** Snapshots of the non-built-in materials referenced by `selectedItems`. */
  customMaterialSnapshots?: MaterialDefinition[];
  title?: string;
  titleFont?: string;
  /** Materials (built-in or custom) the teacher removed from the picker. */
  hiddenMaterialIds?: string[];
}

export interface MaterialsGlobalConfig {
  customMaterials?: MaterialDefinition[];
  buildingDefaults: Record<string, BuildingMaterialsDefaults>;
  /** When false, teachers cannot create their own materials. Defaults to enabled. */
  allowTeacherMaterials?: boolean;
}

export interface CalendarGlobalEvent {
  id: string;
  date: string; // ISO Date string (YYYY-MM-DD)
  title: string;
}

export interface BuildingCalendarDefaults {
  buildingId: string;
  events: CalendarEvent[];
  googleCalendarIds?: string[];
  /** Latest events fetched from Google Calendar by an admin proxy */
  cachedEvents?: CalendarEvent[];
  /** Timestamp of the last successful proxy sync for this building */
  lastProxySync?: number;
  /** Widget appearance/behavior defaults — distinct from the proxy-sync fields above. */
  daysVisible?: number;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface CalendarGlobalConfig {
  blockedDates: string[]; // Array of ISO Date strings (YYYY-MM-DD)
  buildingDefaults: Record<string, BuildingCalendarDefaults>;
  /** How often the admin proxy should refresh data (in hours) */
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
  /** Block warnings already fired, item key to YYYY-MM-DD, so each fires once a day. */
  warningsFired?: Record<string, string>;
  warningAlert?: ScheduleWarningAlert;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  autoProgress?: boolean;
  /**
   * When true, the widget automatically scrolls to keep the active time slot
   * centered in the viewport, showing 1 completed + 1 active + 2 upcoming items.
   * Resets to the top each day as items re-activate based on the current time.
   */
  autoScroll?: boolean;
  /**
   * When true (default), the focused event renders its full title wrapped over
   * multiple lines instead of truncating, while every other row keeps its
   * single-line ellipsis. Font size is identical on all rows — only the focused
   * row's height differs. See `computeFocusIndex` for how focus is derived.
   */
  expandActiveItem?: boolean;
  /** Card background color as a hex string, e.g. '#ffffff'. Default: '#ffffff'. */
  cardColor?: string;
  /** Card background opacity, 0 (fully transparent) to 1 (fully opaque). Default: 1. */
  cardOpacity?: number;
  rowStyle?: 'cards' | 'lines';
  /** Persisted schedule tab selection in the settings panel. Not used by the front-face display. */
  settingsSelectedScheduleId?: string | null;
}

export interface CalendarConfig {
  events: CalendarEvent[];
  isBuildingSyncEnabled?: boolean;
  lastSyncedBuildingId?: string;
  daysVisible?: number;
  /** Individual Google Calendar IDs added by the user */
  personalCalendarIds?: string[];
  /** Today's finished events: removed, or kept above the fold. Default 'hide'. */
  pastEvents?: 'hide' | 'scroll';
  /** Day header band color. Default brand blue. */
  headerColor?: string;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  /** Card background color as a hex string, e.g. '#ffffff'. Default: '#ffffff'. */
  cardColor?: string;
  /** Card background opacity, 0 (fully transparent) to 1 (fully opaque). Default: 1. */
  cardOpacity?: number;
}

export interface LunchMenuItem {
  name: string;
  /** Nutrislice CDN URL for the food's photo. Undefined when the menu entry has no image. */
  imageUrl?: string;
}

export interface LunchMenuDay {
  hotLunch: LunchMenuItem;
  /** Items served alongside the entree, in the order Nutrislice lists them, up to (but excluding) the bento alternative. */
  hotLunchSides: LunchMenuItem[];
  bentoBox: LunchMenuItem;
  date: string; // ISO String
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
  roster: string[]; // List of student names
  assignments: Record<string, 'hot' | 'bento' | 'home' | null>;
  recipient?: string;
  syncError?: string | null; // To display E-SYNC-404 etc.
  rosterMode?: 'class' | 'custom';
  /** This widget's own class. */
  rosterId?: string;
  /** Pool: the saved class group to draw from. Unset or null = whole class. */
  rosterPoolGroupId?: string | null;
  /** Hour portion of the lunch time (e.g. "11") */
  lunchTimeHour?: string;
  /** Minute portion of the lunch time (e.g. "30") */
  lunchTimeMinute?: string;
  /** Selected grade level (K, 1, 2, MAC for Schumann; 3, 4, 5 for Intermediate) */
  gradeLevel?: string;
  /** Central-time day (YYYY-MM-DD) of the last submitted report */
  lastSubmittedDate?: string;
  /** Widget that sent it, so a duplicated widget can still submit */
  lastSubmittedWidgetId?: string;
  /** Classes (lunch time and grade) it sent that day, so another class can still submit */
  lastSubmittedClasses?: string[];
  /** Notes and pizza count sent today, by class key, so a resend can prefill them. */
  lastSubmittedDetails?: Record<
    string,
    { notes: string; extraPizza: number; sentAt?: number }
  >;
  /** Extra pizza count sent today, by class key; it names no one, so it syncs with the board. */
  lastSubmittedPizza?: Record<string, number>;
  /** When each class was sent today and whether its notes were blank; it names no one, so it syncs with the board. */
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

/** 'grade' | 'favorites' | 'all', or a category id. */
export type RoutineGuideFilter = string;

export interface RoutineGuideConfig {
  selectedRoutineId: string | null;
  stepIndex: number;
  view: 'step' | 'all';
  /** 'display' is the launched routine on the board; 'browse' is the library. */
  mode?: 'browse' | 'display';
  /** Account-wide via savedWidgetPresets, never written to the widget. */
  favorites?: string[];
  /** Account-wide via savedWidgetPresets, never written to the widget. */
  libraryFilter?: RoutineGuideFilter;
}

/** feature_permissions/routineGuide.config; unset fields mean the built-in defaults. */
export interface RoutineGuideGlobalConfig {
  routines?: RoutineGuideRoutine[];
  categories?: RoutineGuideCategory[];
}

export interface TimeToolConfig {
  mode: 'timer' | 'stopwatch';
  visualType: 'digital' | 'visual';
  duration: number; // in seconds
  elapsedTime: number; // in seconds
  isRunning: boolean;
  startTime?: number | null; // timestamp when last started (Date.now())
  selectedSound: 'Chime' | 'Blip' | 'Gong' | 'Alert';
  timerEndVoiceLevel?: number | null; // 0-4 voice level to set when timer ends
  timerEndTrafficColor?: 'red' | 'yellow' | 'green' | null;
  timerEndTriggerRandom?: boolean; // Whether to trigger random picker when timer ends
  timerEndTriggerNextUp?: boolean; // Whether to advance NextUp queue when timer ends
  timerEndTriggerStationsRotate?: boolean; // Whether to rotate the first Stations widget when timer ends
  themeColor?: string;
  glow?: boolean;
  fontFamily?: string;
  clockStyle?: 'modern' | 'lcd' | 'minimal';
  adjustStepSeconds?: number; // step size (in seconds) for the on-face +/- buttons; default 60
}

// 1. Define the Data Model for a Mini App
export interface MiniAppItem {
  id: string;
  title: string;
  /** Set by the Claude connector until the teacher opens the editor (utils/claudeReview.ts). */
  claudeReviewPendingAt?: number | null;
  /** Empty when the app is too big for Firestore and lives in `htmlFile`. */
  html: string;
  /** A big app's HTML, kept as a link-shared file in the teacher's Drive. */
  htmlFile?: MiniAppHtmlFile;
  createdAt: number;
  order?: number;
  /**
   * Optional folder assignment (Wave 3). `null` or missing = root.
   * Refers to a folder id in `/users/{userId}/miniapp_folders/{folderId}`.
   */
  folderId?: string | null;
  /** The app sends results through `SpartBoard.submit` (MINI_APP_RESULTS.md D4). */
  collectsResults?: boolean;
  /** Questions the app reports on; ids match result items and the answer key. */
  manifest?: MiniAppManifest;
  /** Whether the HTML calls `SpartBoard.submit`, checked at save against an HTML of length `len`. */
  submitCheck?: { len: number; submits: boolean };
  /** Learning targets in Quiz's tag shape; copied to the gradebook column when assigned. */
  targets?: QuestionTargetTag[];
}

/** A Mini App's HTML stored in Drive; each save makes a new file, so the id names one version. */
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

/** One question's key at `users/{uid}/mini_app_keys/{appId}`; never in the app HTML (D5). */
export interface MiniAppAnswerKeyEntry {
  /** `mc`/`tf`: the value; `multi`/`order`: the values; `numeric`: the number. */
  correct?: unknown;
  /** `numeric` only: accepted distance from `correct`. */
  tolerance?: number;
  /** `short` only: accepted answers, matched ignoring case and spacing. */
  accepted?: string[];
}

export interface MiniAppAnswerKey {
  questions: Record<string, MiniAppAnswerKeyEntry>;
}

/** What `SpartBoard.submit(result)` sends (D3). */
export interface MiniAppResult {
  items?: { id: string; answer: unknown; correct?: boolean; points?: number }[];
  score?: number;
  maxScore?: number;
  data?: Record<string, unknown>;
}

/** The best attempt on a v2 submission summary doc (D8). */
export interface MiniAppBestAttempt {
  score: number;
  maxScore: number;
  attemptNo: number;
  gradedBy: 'server' | 'app';
  /** Per-question marks from that attempt; `by` is who graded it. */
  items?: { id: string; correct: boolean; by: 'server' | 'app' }[];
}

/**
 * A MiniAppItem published to the global library by an admin.
 * Lives in the `/global_mini_apps/{id}` Firestore collection.
 * `buildings` is a list of building IDs this app is targeted to;
 * an empty array means it is available to all buildings.
 * This field is always persisted (never omitted) so Firestore queries on it are reliable.
 */
export interface GlobalMiniAppItem extends MiniAppItem {
  buildings: string[];
  gradeLevels?: GradeLevel[];
}

// 2. Define the Widget Configuration
export interface MiniAppConfig {
  activeApp: MiniAppItem | null;
  /** True when activeApp was created via smart-paste and has not yet been saved to the library */
  activeAppUnsaved?: boolean;
  /** Persisted library grid/list toggle. */
  libraryViewMode?: 'grid' | 'list';
  /**
   * @deprecated Pre-unification memory, written as ClassLink class
   * `sourcedId`s. Read as a fallback (via `mapLegacyClassIdsToRosterIds`) to
   * seed the picker only when `lastRosterIdsByAppId` is absent; never written
   * by new code.
   */
  lastClassIdsByAppId?: Record<string, string[]>;
  /**
   * Remembers the last roster selection the teacher made per app, keyed by
   * appId. Used to pre-populate the picker on subsequent assigns.
   */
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

/**
 * A persistent assignment session for a MiniApp.
 * Lives in the `/mini_app_sessions/{sessionId}` Firestore collection.
 * Created by teachers; read by students via the `/miniapp/{sessionId}` route.
 */
export interface MiniAppSession
  extends
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string;
  appId: string;
  appTitle: string;
  appHtml: string;
  /** Set instead of `appHtml` for a big app whose HTML lives in Drive. */
  appHtmlFile?: MiniAppHtmlFile;
  /** Per-period sessions keep the app in `content/app`; `appHtml` here stays empty. */
  appInContent?: boolean;
  teacherUid: string;
  assignmentName: string;
  status: 'active' | 'ended';
  createdAt: number;
  endedAt?: number;
  /**
   * ClassLink class sourcedIds this session is targeted to. Present when the
   * teacher picked one or more classes in the assign modal; absent (or empty)
   * for shareable-link-only launches. Used by the student `/my-assignments`
   * feed (array-contains-any) to surface the session to every enrolled
   * student across any of the selected classes.
   */
  classIds?: string[];
  /**
   * Roster IDs backing this session (new unified path). Derived from the
   * teacher's picker selection; `classIds[]` above is derived from these
   * rosters' `classlinkClassId` for the SSO gate. Absent on legacy sessions.
   */
  rosterIds?: string[];
  /** Classes taken off this assignment; their students' work is hidden until re-added. */
  removedClasses?: { classIds: string[]; periodNames: string[] };
  /**
   * Whether the sandboxed mini-app iframe should show its Submit button and
   * accept student submissions into the `submissions/` subcollection. Absent
   * for legacy sessions (treated as `false` — view-only — by the runner).
   */
  submissionsEnabled?: boolean;
  /**
   * Frozen at creation from the org-wide `assignment-modes` admin setting.
   * Determines whether students see a tracked Share link (`'view-only'`) or
   * the full assignment experience (`'submissions'`). Absent on pre-feature
   * sessions; consumers must default to `'submissions'`.
   */
  mode?: AssignmentMode;
  /** Mirrors `MiniAppAssignment.openAt`/`closeAt`. Absent = always open. */
  openAt?: number | null;
  closeAt?: number | null;
  /** Mirrors `MiniAppAssignment.dueAt`. Display-only metadata within the
   *  open/close window; read by class-wide students on /my-assignments,
   *  which sources due dates from this session doc, not the archive row. */
  dueAt?: number | null;
  /** Per-class due dates by ClassLink/test class id; a matching class wins over `dueAt`. */
  dueAtByClassId?: Record<string, number>;
  /** True when this assignment used per-student targeting (spec §2a). Class
   *  channel drops these client-side; not a security boundary. */
  individualTargeting?: boolean;
  /** M17 E2 F1: the teacher archive's `MiniAppAssignment.id`, which is a
   *  distinct UUID from the session id for this kind only (unlike
   *  quiz/VA/GL where they're the same shared UUID). `setAssignmentTargetsV1`
   *  keys per-student pointer docs by this id — absent on legacy sessions
   *  created before this field existed. */
  assignmentId?: string;
  /** 2: every submission goes through `submitMiniAppResultV1` (MINI_APP_RESULTS.md D6). */
  resultsVersion?: 2;
  /** Set by `setMiniAppStudentResultsV1` once any student is shown their own results. */
  studentResultsShown?: true;
  /** v2 only: graded attempts allowed per student; null = unlimited (D8). */
  attemptLimit?: number | null;
  /** v2 only: students see per-question correctness after submitting (D9). */
  showCorrectAnswers?: boolean;
  /** Set at create when answers are hidden; rules then keep the summary teacher-only and students read a receipt. */
  summaryHidden?: true;
  /** v2 only: frozen copy of the app's manifest at assign. */
  manifest?: MiniAppManifest;
  /** v2 only: what students see of their results, set by publishMiniAppScoresV1. */
  scoreVisibility?: QuizScoreVisibility;
  scorePublishedAt?: number;
}

/** A student's own published copy at `mini_app_sessions/{id}/published/{key}`. */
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

/**
 * A single student submission inside `/mini_app_sessions/{sessionId}/submissions/{submissionId}`.
 *
 * `submissionId` is:
 *   - The per-assignment HMAC pseudonym for ClassLink-authenticated students
 *     (returned from the `getAssignmentPseudonymV1` Cloud Function). Stable
 *     within the assignment so a student cannot double-submit but unlinkable
 *     across assignments without the server HMAC secret.
 *   - The anonymous Firebase Auth UID for legacy shared-link launches. Also
 *     stable per-device per-session.
 *
 * No PII is ever persisted for students; a Staff-audience submission carries the staff member's name and email.
 */
export interface MiniAppSubmission extends StaffResponseFields {
  submittedAt: number;
  /**
   * The submitting student's Firebase Auth uid. Matches `request.auth.uid` at
   * write time. For studentRole (ClassLink) launches this is the ephemeral
   * per-session SSO uid — the stable identity is the doc ID (pseudonym). For
   * anonymous launches this equals the doc ID. Firestore rules key self-reads
   * off this field so studentRole users can read their own submission back
   * via the completion check in /my-assignments without exposing anyone
   * else's submission.
   */
  studentUid: string;
  /**
   * Payload forwarded from the sandboxed iframe's postMessage. Always a
   * top-level object because Firestore rules enforce `payload is map`;
   * scalar/array payloads from the iframe are wrapped in `{ value }` by
   * the submission handler before persisting.
   */
  payload: Record<string, unknown>;
  /** v2 sessions: graded attempts so far; each is in `attempts/{n}`. */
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
  /** Page-pinned drawing, oldest stroke first; present once the teacher has drawn on it. */
  pageStrokes?: PdfPageStroke[];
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

// --- MATH TOOLS TYPES ---

/** All individual math manipulative types available in the Math Tools suite */
export type MathToolType =
  | 'ruler-in' // 12-inch ruler (standard)
  | 'ruler-cm' // 30 cm metric ruler
  | 'protractor' // 180° semicircular protractor
  | 'number-line' // Interactive number line
  | 'base-10' // Base-10 blocks (units, rods, flats)
  | 'fraction-tiles' // Fraction bar tiles
  | 'geoboard' // Virtual geoboard with pegs
  | 'pattern-blocks' // Pattern blocks (hexagons, trapezoids, etc.)
  | 'algebra-tiles' // Algebra tiles (x², x, 1 tiles)
  | 'coordinate-plane' // Cartesian coordinate plane
  | 'calculator'; // Basic four-function calculator

/** Default grade levels for each individual math tool */
export type MathToolGradeLevels = Record<MathToolType, GradeLevel[]>;

/** Global admin config for the mathTools widget – stored in feature_permissions */
export interface MathToolsGlobalConfig {
  /** Per-tool grade level overrides (which building levels can see each tool) */
  toolGradeLevels?: Partial<MathToolGradeLevels>;
  /**
   * DPI calibration factor per building (pixels per CSS inch).
   * Defaults to 96 (the CSS spec reference pixel).
   * Admins can calibrate this for their specific IFP hardware.
   */
  dpiCalibration?: number;
}

/** Config for the mathTools PALETTE widget (the toolbox that launches tools) */
export interface MathToolsConfig {
  /** DPI calibration override stored locally; admin may override at building level */
  dpiCalibration?: number;
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
}

/** Number line display mode */
export type NumberLineMode = 'integers' | 'decimals' | 'fractions';

// Legacy: no reader since the place value tool was replaced; kept for saved boards.
export interface PlaceValueBlock {
  id: string;
  type: '1' | '10' | '100' | '1000';
  x: number;
  y: number;
}

/** Config for an individual mathTool widget instance */
export interface MathToolConfig {
  /** Which math tool this instance displays */
  toolType: MathToolType;
  /**
   * Pixels per physical inch used for true-scale rendering.
   * Defaults to 96 (CSS reference pixel = 1in exactly per CSS spec).
   * Can be calibrated per-device in widget settings.
   */
  pixelsPerInch?: number;
  /** Ruler measurement system ('in' | 'cm' | 'both') — for ruler tools */
  rulerUnits?: 'in' | 'cm' | 'both';
  /** Number line mode — for number-line tool */
  numberLineMode?: NumberLineMode;
  /** Number line range minimum — for number-line tool */
  numberLineMin?: number;
  /** Number line range maximum — for number-line tool */
  numberLineMax?: number;
  /** Rotation angle in degrees (0–360) — for measurement tools */
  rotation?: number;
  /** Fraction denominator — for fraction-tiles tool */
  fractionDenominator?: number;
  /** Calculator display string */
  calcDisplay?: string;
  /** Calculator expression accumulator */
  calcExpression?: string;
  /** If true, render as a bare sticker without widget header chrome */
  stickerMode?: boolean;
  /** For manipulative piece stickers – identifies the specific piece (e.g. 'unit', 'rod', '1-2', 'hexagon') */
  stickerPiece?: string;
  // Legacy saved-board data; nothing reads it.
  placeValueBlocks?: PlaceValueBlock[];
  // Legacy saved-board data; nothing reads it.
  placeValueColumns?: string[];
}

/** A pen stroke pinned to one PDF page; x, y and width are fractions of the page width. */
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
  /** Page-pinned drawing per PDF id, oldest stroke first. */
  pageStrokes?: Record<string, PdfPageStroke[]>;
}

export interface MaterialsConfig {
  selectedItems: string[];
  activeItems: string[];
  title?: string;
  titleFont?: string;
  titleColor?: string;
  /** Definitions of referenced non-built-in materials, so shared/exported boards still render them. */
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
  /** Students it holds, when not the type's usual number. */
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
  assignments: Record<string, string>; // studentId -> furnitureId
  gridSize: number;
  rosterMode?: 'class' | 'custom';
  names?: string; // Line separated names for custom roster
  /** This widget's own class. */
  rosterId?: string;
  /** Pool: the saved class group to draw from. Unset or null = whole class. */
  rosterPoolGroupId?: string | null;
  template?: SeatingChartTemplate;
  templateColumns?: number; // Number of columns for 'rows' template
  /** Named seat assignments for this board; furniture is shared across them. */
  savedPlans?: SeatingPlan[];
  /** The saved plan whose seats `assignments` currently holds. */
  activePlanId?: string | null;
  /** Shuffle rules for this board; student ids, class rosters only. */
  seatingRules?: SeatingChartRules;
  /** Room size in room units; furniture sits inside it and the room scales to fit the widget. */
  room?: { w: number; h: number };
  /** Side of the room the board is on; top when unset. */
  frontSide?: RoomFrontSide;
  /** Seats of the board's other classes, keyed by roster id; `assignments` holds the class on screen. */
  assignmentsByClass?: Record<string, Record<string, string>>;
  /** Show student photos on seats (photos live in the teacher's Drive). */
  showPhotos?: boolean;
  /** Saved rooms; lives only in the profile's `savedWidgetPresets['seating-chart']`, never on a widget. */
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
  /** Pairs of students who shouldn't sit at the same or neighbouring seats (objects: Firestore has no nested arrays). */
  keepApart?: { a: string; b: string }[];
  /** Students who need a front-row seat. */
  frontSeat?: string[];
}

export interface SeatingPlan {
  id: string;
  name: string;
  assignments: Record<string, string>;
  /** The class the plan seats; unset on plans saved before seats were kept per class. */
  rosterId?: string;
}

/**
 * A lesson/section within an imported notebook. SMART Notebook files group
 * their pages into lessons (e.g. "9.1", "Review") in their imsmanifest.xml;
 * the importer preserves that grouping (from the raw manifest, or from a
 * converted .spartnb bundle's manifest.json) so the Viewer can offer lesson
 * navigation. Optional — notebooks imported without section metadata simply
 * have no sections.
 */
export interface NotebookSection {
  /** Lesson/section title from the source notebook. */
  title: string;
  /** 0-based index of this section's first page within pageUrls. */
  startIndex: number;
  /** Number of pages in this section. */
  pageCount: number;
}

export interface NotebookItem {
  id: string;
  title: string;
  pageUrls: string[];
  pagePaths: string[];
  assetUrls?: string[];
  createdAt: number;
  /** Optional lesson grouping; present when the imported file carried it. */
  sections?: NotebookSection[];
  /**
   * Object-to-page hyperlinks authored in edit mode. In present mode each
   * link renders as an invisible clickable hotspot over the page image
   * (positioned by xFrac/yFrac/wFrac/hFrac of the page's intrinsic size)
   * that jumps to `targetPage` when tapped. The hotspot box is captured at
   * link creation; it does not auto-track subsequent moves of the linked
   * object (re-link to refresh).
   */
  objectLinks?: NotebookObjectLink[];
  /**
   * 0-based indices of pages hidden from presenting (e.g. teacher answer
   * keys). Sorted and deduped. Present mode skips these when stepping
   * through the deck; they remain reachable from the page-jump menu.
   */
  hiddenPages?: number[];
}

export interface NotebookObjectLink {
  /** Stable id for this link, separate from objectId so the same object
   *  could in principle carry multiple hotspots in the future. */
  id: string;
  /** data-edit-id of the linked SVG object (assigned by the page editor). */
  objectId: string;
  /** 0-based page index the link lives on. */
  sourcePage: number;
  /** 0-based page index to jump to when the hotspot is clicked. */
  targetPage: number;
  /** Hotspot box, normalized [0..1] against the page's intrinsic dims. */
  xFrac: number;
  yFrac: number;
  wFrac: number;
  hFrac: number;
}

/**
 * An asset image placed on a notebook page (from the Assets panel). Position
 * and size are stored as fractions of the rendered page rectangle so they track
 * the page across widget resizes and maximize. Scoped to a specific notebook +
 * page, persisted per widget instance in SmartNotebookConfig.placedAssets.
 */
export interface PlacedNotebookAsset {
  id: string;
  notebookId: string;
  /** 0-based page index the asset is placed on. */
  page: number;
  url: string;
  /** Top-left position as a fraction of page width/height [0..1]. */
  xFrac: number;
  yFrac: number;
  /** Width as a fraction of page width (0..1]; height follows the image ratio. */
  wFrac: number;
}

export interface SmartNotebookConfig {
  activeNotebookId: string | null;
  /** Whose library the open notebook is in, so other members of a shared board can find it. */
  activeNotebookOwnerUid?: string | null;
  storageLimitMb?: number;
  /**
   * Appearance fields, surfaced as `styleKeys` in
   * `components/widgets/SmartNotebook/settings.schema.ts`.
   * These are user-level only and are intentionally NOT admin-configurable
   * per building: the widget renders imported SMART pages as image/SVG and
   * has no themed text/surface chrome to apply them to, so there is no
   * per-building default worth exposing. See `BuildingSmartNotebookDefaults`
   * (storage limit only) and the `case 'smartNotebook'` handler in
   * `utils/adminBuildingConfig.ts`.
   */
  cardColor?: string;
  cardOpacity?: number;
  fontFamily?: GlobalFontFamily;
  fontColor?: string;
  /** Library layout preference; persists per widget instance. Defaults to cards. */
  libraryDisplayMode?: 'cards' | 'list';
  /** Assets placed on pages (Assets panel → page overlay), per widget instance. */
  placedAssets?: PlacedNotebookAsset[];
}

/**
 * A notebook published for staff sharing, stored at `/shared_notebooks/{shareId}`.
 * Pages/assets reference the original author's Storage download URLs (the
 * token in each URL grants cross-user read), so no files are duplicated to
 * create the share. A recipient pastes `${origin}/share/notebook/{shareId}` to
 * import a copy. Mirrors the shared_quizzes / shared_assignments shape.
 */
export interface SharedNotebook {
  title: string;
  pageUrls: string[];
  assetUrls?: string[];
  sections?: NotebookSection[];
  /**
   * Object-to-page hyperlinks authored by the original teacher. Page indices
   * (sourcePage/targetPage) and normalized hotspot fractions stay valid across
   * a copy import because the importer preserves page order, and the linked
   * SVG objects' `data-edit-id`s round-trip unchanged through the re-upload.
   */
  objectLinks?: NotebookObjectLink[];
  /** Hidden page indices, preserved so a copy hides the same answer keys. */
  hiddenPages?: number[];
  originalAuthor: string;
  sharedAt: number;
}

export interface BuildingSmartNotebookDefaults {
  buildingId: string;
  storageLimitMb?: number; // Admin-only: MB limit for notebook file uploads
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

// --- QUIZ TYPES ---

/**
 * Question types supported in the quiz widget.
 * MC = Multiple Choice, FIB = Fill in the Blank,
 * Matching = Match left to right, Ordering = Place items in correct sequence,
 * MA = choose all that apply (one or more correct options),
 * free-response = open-ended written or spoken answer (manually graded).
 * Legacy 'short'/'essay' values are normalized on read; see
 * `utils/quizQuestionNormalize.ts`.
 */
/** A picture tied to an answer by its text, so it follows the answer through edits and shuffles. */
export interface QuizAnswerImage {
  text: string;
  url: string;
}

/** An answer that is only a picture: `text` is its generated label ("Picture 7KQ"), hidden from students. */
export interface QuizImageOnlyAnswer {
  text: string;
  /** Teacher's description of the picture for screen readers and read aloud. */
  alt?: string;
}

export type QuizQuestionType =
  'MC' | 'FIB' | 'Matching' | 'Ordering' | 'MA' | 'free-response';

/** True iff the question type requires manual teacher grading. */
export function isFreeResponseType(type: QuizQuestionType): boolean {
  return type === 'free-response';
}

/**
 * Kinds of stimulus content a teacher can attach to quiz questions.
 * `gdoc-embed` covers Google Docs/Slides shared as embeds by URL.
 */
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

/** Which Desmos calculator a `calculator` stimulus shows. */
export type QuizCalculatorKind = 'graphing' | 'scientific' | 'four-function';

/**
 * A stimulus attached to one or more quiz questions. Lives on
 * `QuizData.stimuli`; questions reference entries via `stimulusIds` —
 * the pointer array IS the grouping (no group objects).
 */
export interface QuizStimulus {
  /** Stable UUID — question `stimulusIds` pointers reference this. */
  id: string;
  type: QuizStimulusType;
  /** Source URL (pasted or derived from the Drive file). */
  url: string;
  /** Set when the file lives in the teacher's Google Drive. */
  driveFileId?: string;
  /**
   * text only: the passage students read
   * (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D16). A text stimulus has no file, so
   * `url` is empty and this carries the content.
   */
  text?: string;
  /** Authoring-only name; stripped before the session doc is written. */
  label: string;
  /** audio/video/youtube only: max completed plays per attempt. Undefined = unlimited. */
  playLimit?: number;
  /** image/pdf only: teacher-reviewed text spoken by read-aloud. Absent = no speaker (plan §3). */
  readAloudText?: string;
  /**
   * How `readAloudText` was produced; 'edited' once the teacher touches it.
   * 'text' means the passage is its own spoken text and needs no review.
   */
  readAloudSource?: 'pdf-text' | 'ocr' | 'edited' | 'text';
  /** calculator only: which Desmos calculator; `url` stays empty and is never trusted. */
  calculator?: QuizCalculatorKind;
  /** calculator only: students can change the calculator type; absent = locked to `calculator`. */
  calculatorSwitch?: boolean;
  /** Student-visible tab name in the stimulus panel; unnamed tabs are numbered (M12). */
  tabLabel?: string;
  /** word-bank only: how many columns students see; absent = 1. */
  wordBankColumns?: 1 | 2 | 3;
  /** image only: beside the question or in it; absent = beside (M13). */
  placement?: QuizStimulusPlacement;
  /** Printed test paper: in each question or on a resource page; absent = by how many questions use it. */
  paperPlacement?: QuizStimulusPaperPlacement;
}

/** Where a stimulus prints on the paper test. */
export type QuizStimulusPaperPlacement = 'question' | 'resource';

/** Where an image stimulus shows: in the panel beside the question, or above the question. */
export type QuizStimulusPlacement = 'panel' | 'inline';

/** How students fill a FIB question's blanks; absent means typed (M6). */
export type FibBlankType = 'typed' | 'dropdown' | 'drag';

/** A teacher's recording of a question prompt, saved link-shared in their Drive. */
export interface QuestionAudio {
  driveFileId: string;
  durationSec: number;
  mimeType: string;
  /** Plays a student may start per attempt (first listen plus replays); absent = unlimited. */
  playLimit?: number;
}

/** One random number in a random-number question; students each get their own value. */
export interface CalcVariable {
  name: string;
  min: number;
  max: number;
  decimals: number;
}

export type CalcTolerance =
  { kind: 'relative'; percent: number } | { kind: 'absolute'; amount: number };

/** FIB only: random numbers in the prompt as `{name}` and the formula that grades each student's answer. */
export interface CalcSpec {
  /** Random text set when the question is made; with each response key it fixes that student's numbers. */
  seed: string;
  variables: CalcVariable[];
  formula: string;
  tolerance: CalcTolerance;
  /** Decimals the shown answer is rounded to; grading uses the unrounded value. */
  roundTo?: number;
  unit?: string;
  /** Answer for students given a modified prompt with typed numbers instead of {name} links. */
  modifiedAnswer?: string;
  /** Stored answer keys only: Level 2's typed answer, after its fallback to Level 1. */
  level2Answer?: string;
}

/** A question's Level 2 Modified version; each part absent falls back to Level 1 (ADR 0020). */
export interface QuizModifiedLevel2 {
  text?: string;
  stimulusIds?: string[];
  promptAudio?: QuestionAudio;
  /** Random-number FIB: the answer when Level 2's prompt types its own numbers. */
  answer?: string;
  /** Free Response only; totals the same points as `rubricSnapshot`. */
  rubricSnapshot?: Rubric;
  rubricId?: string;
}

export interface QuizQuestion {
  id: string;
  /** Time limit in seconds. 0 = no time limit. */
  timeLimit: number;
  /** May be empty when `promptAudio` is set. */
  text: string;
  /** Modified wording of the prompt for students in a group with modified questions; same answer key. */
  modifiedText?: string;
  /** Ids of `QuizData.stimuli` shown instead of `stimulusIds` to students with modified questions; absent = the same stimuli. */
  modifiedStimulusIds?: string[];
  /** The recorded modified prompt, played to students with modified questions instead of `promptAudio`. */
  modifiedPromptAudio?: QuestionAudio;
  /** The Level 2 Modified version; read it only through `modifiedPartsFor`. */
  modifiedLevel2?: QuizModifiedLevel2;
  /** The teacher's recorded prompt, played to students with or instead of `text`. */
  promptAudio?: QuestionAudio;
  type: QuizQuestionType;
  /**
   * MC/FIB: the correct answer text. Multi-blank FIB: one answer per blank joined by `FIB_BLANK_SEP`.
   * Matching: pipe-separated pairs "term1:def1|term2:def2"
   * Ordering: pipe-separated items in correct order "item1|item2|item3"
   * MA: pipe-separated correct options "opt1|opt2"
   * free-response: always empty string (no key — graded manually).
   */
  correctAnswer: string;
  /** MC: up to 4 incorrect answer choices. MA: the wrong options. */
  incorrectAnswers: string[];
  /** FIB only: other answers also marked correct (e.g. "colour" beside "color"). Never sent to students. */
  alternateAnswers?: string[];
  /** Multi-blank FIB only: other accepted answers per blank, index-aligned with the blanks in `correctAnswer`. Never sent to students. */
  blankAlternates?: { answers: string[] }[];
  /** Why the answer is right. Teacher-only until results are published with Show explanations on. */
  explanation?: string;
  /** MC/MA: why each option is right or wrong, keyed by the option's text. Same visibility as `explanation`. */
  optionExplanations?: Record<string, string>;
  /** Depth of Knowledge level, 1 to 4. Teacher-side only. */
  dok?: 1 | 2 | 3 | 4;
  /** FIB only: how students fill the blanks; absent = typed. */
  blankType?: FibBlankType;
  /** FIB dropdown only: each blank's choices in authored order, index-aligned with the blanks; includes its answer. */
  blankChoices?: { choices: string[] }[];
  /** FIB drag only: every word in the bank, each blank's answer included; students get it shuffled. */
  wordBank?: string[];
  /** FIB drag only: a bank word can fill more than one blank. */
  wordBankReuse?: boolean;
  /** MC/MA: editor-only display order over `[right options..., incorrectAnswers...]`; students still get a shuffle. */
  optionOrder?: number[];
  /** MC from the teacher's own test paper: answer sheets letter options in the editor order above, never shuffled. */
  paperOwnTest?: boolean;
  /** MC/MA: options always show in the editor order above, even when the assignment shuffles answer options. Absent = shuffle. */
  keepOptionOrder?: boolean;
  /**
   * Set by a document import that read the question but not its key
   * (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D5). The question saves and prints
   * with `correctAnswer: ''`; assigning, starting live and sharing to a PLC
   * stay blocked until a teacher fills it in.
   */
  needsKey?: boolean;
  /** Point value for this question. Defaults to 1 if not set. */
  points?: number;
  /** The number the imported test printed (`2·3`, `5A`), set only when it differs from the question's position; display only. */
  sourceLabel?: string;
  /**
   * Matching only. Extra incorrect definitions added to the student's
   * word bank to increase difficulty (e.g., 3 terms but 6 definitions).
   * Empty/undefined = no distractors. Stored separately so they can never
   * be mistakenly read as correct pairs.
   */
  matchingDistractors?: string[];
  /** Ordering only: image URL per item, index-aligned with `correctAnswer.split('|')`; '' = no image. */
  orderingImages?: string[];
  /** MC/MA options and the match side of Matching (extras included). */
  answerImages?: QuizAnswerImage[];
  /** Matching only: pictures on the terms. */
  matchingTermImages?: QuizAnswerImage[];
  /** Answers saved with a picture and no typed text, keyed by their generated label. */
  imageOnlyAnswers?: QuizImageOnlyAnswer[];
  /**
   * Per-question opt-in for partial credit on Matching/Ordering/MA. Ignored
   * for MC/FIB/free-response. Defaults to false.
   */
  allowPartialCredit?: boolean;
  /** Set only on a grading copy for an assignment using the extra-pick choose-all rule; never saved. */
  extraPickScoring?: boolean;
  /**
   * Free Response only. Optional placeholder shown inside the student's
   * editor (e.g. "Cite at least two pieces of evidence.").
   */
  placeholder?: string;
  /** Free Response only. Lower word bound shown in the editor; 0/undefined = none. */
  minWords?: number;
  /** Free Response only. Upper word bound shown in the editor; 0/undefined = none. */
  maxWords?: number;
  /** Free Response only. When set, Submit is disabled outside the word range. */
  enforceWordLimit?: boolean;
  /** Free Response only. True turns off the browser's spelling and grammar underlines in the answer. */
  noSpellCheck?: boolean;
  /** FIB and Free Response: the student keyboard. Absent = plain typing. */
  answerKeyboard?: AnswerKeyboard;
  /** FIB only: random numbers; the formula replaces `correctAnswer` for grading. Never sent to students. */
  calc?: CalcSpec;
  /** Set only on a copy graded for one student: that student's numbers. Never saved. */
  calcValues?: Record<string, number>;
  /** Free Response only. Size of the lined box on paper answer sheets. */
  paperBoxSize?: PaperBoxSize;
  /** Free Response only. What prints inside the paper answer box; absent = lines. */
  paperBoxStyle?: PaperBoxStyle;
  /** Free Response only. The image an `'image'` box prints lightly for students to label. */
  paperBoxImage?: PaperSheetStimulus;
  /**
   * Free Response only (M12 rubrics). Id of the rubric in the teacher's
   * `/users/{teacherUid}/rubrics` library that produced `rubricSnapshot`.
   * Informational only — graders always read the snapshot.
   */
  rubricId?: string;
  /**
   * Free Response only (M12 rubrics). Frozen copy of the rubric captured at
   * attach time; library edits never alter authored quizzes or past grades.
   * When present, the rubric's criteria max-sum is the question's `points`.
   */
  rubricSnapshot?: Rubric;
  /** Free Response only. Students see the attached rubric while answering; hidden unless true. */
  rubricVisibleToStudents?: boolean;
  /** Free Response only. Library id of `modifiedRubricSnapshot`; informational. */
  modifiedRubricId?: string;
  /** Free Response only. Rubric for students in a group with modified questions; totals the same points as `rubricSnapshot`. */
  modifiedRubricSnapshot?: Rubric;
  /**
   * Ids of `QuizData.stimuli` entries shown alongside this question.
   * Empty/missing = no stimuli. The shared-pointer array is the grouping:
   * consecutive questions carrying the same id form a stimulus set.
   */
  stimulusIds?: string[];
  /** District library item this question came from; travels with every copy so share links refuse it (M30). */
  districtItemId?: string;
  /**
   * Opt-in media-response block. Absent on every question authored before
   * this feature and on every non-recording question — its absence is the
   * marker that the whole capture flow stays dormant.
   */
  recording?: RecordingConfig;
  /**
   * Learning-target tags (standards, PLC targets, personal targets). Frozen
   * snapshots like `rubricSnapshot`: rollups key on `id`, display survives
   * renames. Absent = untagged. See docs/plans/shipped/QUIZ_QUESTION_BANKS_AND_LEARNING_TARGETS.md §4.1.
   */
  targets?: QuestionTargetTag[];
}

// --- LEARNING TARGETS AND STANDARDS ---

export type StandardSubject =
  | 'ela'
  | 'social-studies'
  | 'math'
  | 'science'
  | 'pe-health'
  | 'art'
  | 'music'
  | 'world-language';

/** One benchmark in the seeded `standards_catalog`. Doc id = `${set}:${code}`. */
export interface StandardBenchmark {
  id: string;
  set: string;
  subject: StandardSubject;
  /** Official benchmark code, e.g. '6.4.2.2'. */
  code: string;
  /** 'K', '1' … '12', or a band like '11-12'. */
  grade: string;
  strand: string;
  /** Parent (anchor) standard text. */
  standard: string;
  /** Benchmark text. */
  text: string;
  /** Lowercased code + text for client-side filtering. */
  searchText: string;
  /** Short standard id within the set, e.g. 'R9' or '5'; absent until re-seeded. */
  standardCode?: string;
  /** Standard heading without its code, e.g. 'Media Literacy in Reading'. */
  standardTitle?: string;
}

export type LearningTargetKind = 'standard' | 'plc' | 'personal';

/** A PLC- or teacher-authored target. Lives inside an owner's array doc. */
export interface LearningTarget {
  id: string;
  code?: string;
  label: string;
  /** StandardBenchmark ids this target drills down from. */
  standardIds?: string[];
  /** Explicit grades ('K', '1' … '12'); absent = inherit from standardIds, else everywhere. */
  grades?: string[];
  /** Subject id from config/subjects.ts; absent = inherit from standardIds, else everywhere. */
  subject?: string;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Cap on `LearningTargetList.targets`. */
export const LEARNING_TARGET_LIST_CAP = 1000;

/**
 * Array doc at `plcs/{plcId}/meta/learningTargets` and
 * `users/{uid}/userProfile/learningTargets`.
 */
export interface LearningTargetList {
  targets: LearningTarget[];
  /** PLC doc only; defaults 80 / 60. */
  masteryCutoffs?: { proficient: number; approaching: number };
  updatedAt: number;
}

/** Snapshot of a target stored on a question. */
export interface QuestionTargetTag {
  /** StandardBenchmark.id or LearningTarget.id */
  id: string;
  kind: LearningTargetKind;
  /** plcId for 'plc'; absent for 'standard' and 'personal'. */
  ownerId?: string;
  code?: string;
  label: string;
  /** Copied from LearningTarget.standardIds so standard rollups need no lookup. */
  standardIds?: string[];
  /** For benchmark tags: the standard-level tag id (`set:std:standardCode`) they roll up into. */
  parentId?: string;
  /** Standard title snapshot so rollup rows can label the parent without a catalog lookup. */
  parentLabel?: string;
}

// --- QUESTION BANKS ---

/** Soft cap on questions in one bank (the editor warns past it). */
export const QUESTION_BANK_SIZE_WARN = 200;
/** Hard cap on fixed + pool questions in one assignment (assign is blocked past it). */
export const QUIZ_ASSIGNMENT_POOL_CAP = 150;

/** Where an imported quiz or bank came from (docs/plans/shipped/SCHOOLOGY_QUIZ_IMPORT.md Q11). */
export interface ImportSource {
  system: 'schoology';
  kind: 'testQuiz' | 'assessment' | 'questionBank';
  itemId: string;
  sectionId?: string;
  collectionId?: string;
  importedAt: number;
}

/** Drive JSON for a question bank: the QuizData shape plus bank-level tags. */
export interface QuestionBankData {
  id: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  /** Inherited by every question when it is copied into a quiz or frozen into a pool. */
  targets?: QuestionTargetTag[];
  language?: string;
  source?: ImportSource;
  createdAt: number;
  updatedAt: number;
}

/** PLC share linkage on a bank; the owner republishes on every save. */
export interface QuestionBankSyncLinkage {
  /** Doc id under `/synced_question_banks/{groupId}`. */
  groupId: string;
  /** PLCs that carry a `plcs/{plcId}/question_banks` header for this bank. */
  plcIds: string[];
}

/** Firestore metadata at `users/{uid}/question_banks/{bankId}`. */
export interface QuestionBankMetadata {
  id: string;
  title: string;
  driveFileId: string;
  questionCount: number;
  folderId?: string | null;
  /** Quiz library folder once banks share the quiz folders; null = filed at the top. */
  libraryFolderId?: string | null;
  order?: number;
  searchText?: string;
  /** Union of bank tags and every question's tags. */
  targetIds: string[];
  /** targetId → questions eligible for that tag (bank tags count every question). */
  targetCounts: Record<string, number>;
  sync?: QuestionBankSyncLinkage;
  /** `importSourceKey` of the bank's `source`, so a re-import finds it without a Drive read. */
  sourceKey?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Read-only canonical copy of a PLC-shared bank at
 * `/synced_question_banks/{groupId}`. Only `ownerUid` writes; members read.
 */
export interface SyncedQuestionBank {
  id: string;
  ownerUid: string;
  plcIds: string[];
  /** Bumped by one on every owner publish. */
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
  /** Set when this is a District library item's canonical (site admins write it). */
  districtItemId?: string;
}

/** Header at `plcs/{plcId}/question_banks/{entryId}` pointing at the synced doc. */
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

/**
 * A bank reference on a quiz. `selected` slots are resolved into fixed
 * copies at add time, so at rest only `random` slots survive in
 * `QuizData.bankSlots`.
 */
export interface QuizBankSlot {
  id: string;
  /** Owner's bank id (informational when `syncGroupId` is set). */
  bankId: string;
  /** Resolve from `/synced_question_banks/{syncGroupId}` when set. */
  syncGroupId?: string;
  /** Uid of the sharer who owns the synced doc; a doc owned by anyone else is refused. Absent on older slots. */
  syncOwnerUid?: string;
  bankTitle: string;
  mode: 'selected' | 'random';
  /** selected mode: the picks; random mode: draws only from these ids (absent = whole bank) */
  questionIds?: string[];
  /** random mode: questions drawn per attempt */
  count?: number;
  /** random mode: any-of match on tag ids; absent = whole bank */
  targetFilter?: string[];
  /** random mode: any-of match on DOK levels; absent = every level */
  dokFilter?: number[];
  /** random mode: points applied to every drawn question (default 1) */
  points?: number;
  /** random mode: ids of `QuizData.stimuli` shown with every drawn question */
  stimulusIds?: string[];
  /** Set when the slot draws from a District library bank; share links refuse the quiz. */
  districtItemId?: string;
  /** random mode: `balanced` deals pool questions in turn per class period; absent = independent random. */
  dealing?: 'random' | 'balanced';
}

/** Position of fixed questions and slots in the quiz editor list. */
export interface QuizOrderEntry {
  /** A `section` entry owns the question and slot entries after it, up to the next section. */
  kind: 'question' | 'slot' | 'section';
  id: string;
}

/** A heading that groups the questions after it (QUIZ_EXAMVIEW_IMPORT.md E12). */
export interface QuizSection {
  id: string;
  title: string;
  directions?: string;
  /** Students answer any this many of the section's questions; absent = all. */
  chooseCount?: number;
  /** Self-paced students stop after this section until the teacher opens the next part. */
  stopAfter?: boolean;
  /** These questions stay in order even when the assignment shuffles questions. */
  keepOrder?: boolean;
}

/** Highest part opened past a Stop; part 1 is always open. Absent = only part 1. */
export interface QuizPartsOpen {
  /** Whole session, for sessions without class periods. */
  all?: number;
  /** Class period name → highest part opened. */
  periods?: Record<string, number>;
  /** Response doc key → highest part opened for that student. */
  students?: Record<string, number>;
}

/** A section frozen onto a session, with the question ids it owns (bank pool ids included). */
export interface QuizSessionSection extends QuizSection {
  questionIds: string[];
}

/** The teacher's pick of which answers count in over-answered choose-N sections. */
export interface QuizCountedChoices {
  /** The response's `completedAttempts` when picked; a later attempt ignores the pick. */
  attempt: number;
  /** Section id to the question ids that count. */
  bySection: Record<string, string[]>;
  /** Answers a pick brought back from passed; "Use the first N" sets them aside again. */
  revived?: string[];
}

/** Frozen slot on a session; the student draws `count` ids from `poolQuestionIds`. */
export interface QuizSessionBankSlot {
  id: string;
  count: number;
  points: number;
  poolQuestionIds: string[];
  /** Number of fixed questions that precede the slot. */
  position: number;
  /** Deal in turn per class period (`bank_deals` counter); absent = independent random. */
  dealing?: 'balanced';
}

/** What happens when a recording question's prep countdown runs out. */
export type RecordingPrepExpiry =
  'auto-start' | 'auto-advance' | 'armed' | 'unanswered';

/**
 * Per-question audio capture settings. `limitSeconds` is a hard stop with a
 * wrap-up warning before it and no grace tail; `timeLimit` is forced to 0 on
 * a recording question and never doubles as the recording limit.
 */
export interface RecordingConfig {
  /** Thinking time before the recorder arms. */
  prepSeconds: number;
  /** Hard cap on one take; {@link AUDIO_LIMIT_SECONDS_MAX} is the ceiling. */
  limitSeconds: number;
  prepExpiry: RecordingPrepExpiry;
  /** Counts takes, not re-takes. `null` = unlimited (the default). */
  takeLimit: number | null;
  /** Authoring-only stash of the `timeLimit` this block zeroed; never projected to students. */
  priorTimeLimit?: number;
  /** Absent means audio, so every quiz saved before whiteboard keeps its meaning. */
  mode?: RecordingResponseMode;
  /** Whiteboard only: `false` makes the question draw-only (no mic). Absent means true. */
  explainAloud?: boolean;
  /** Student reviews a take before it commits. Absent means true. */
  review?: boolean;
  /** Whiteboard only: the locked background every take starts from. */
  startingPage?: WhiteboardStartingPage;
}

/** Which kind of take a recording question captures. */
export type RecordingResponseMode = 'audio' | 'whiteboard';

/** One shape drawn large and centred on a whiteboard starting page. */
export type WhiteboardShapeKind =
  'triangle' | 'rectangle' | 'circle' | 'polygon';

/** The code-drawn pattern under a whiteboard starting page. */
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

/** A teacher image fitted whole and centred on the 1600x1200 page. */
export interface WhiteboardStartingImage {
  /** Reuses the quiz-stimulus upload (teacher Drive, `Assets/QuizStimuli`, link-public). */
  driveFileId: string;
  /** The lh3 URL that upload returns; what students load. */
  url: string;
  mimeType: string;
  width: number;
  height: number;
}

/** A teacher image placed on the page; `x`, `y`, `w`, `h` are page units, top-left plus size. */
export interface WhiteboardPlacedImage extends WhiteboardStartingImage {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A teacher pen stroke on the starting page; `points` is flat x,y pairs in page units. */
export interface WhiteboardInkStroke {
  color: string;
  size: number;
  points: number[];
}

/** Locked background of a whiteboard response: a pattern, placed images and teacher ink. */
export interface WhiteboardStartingPage {
  pattern: WhiteboardStartingPattern;
  /** Legacy single fitted image; read only, new edits write `images`. */
  image?: WhiteboardStartingImage;
  images?: WhiteboardPlacedImage[];
  ink?: WhiteboardInkStroke[];
}

/** Whether the mic was live for a take; a silent take with `'on'` is silent by choice. */
export type TakeMicState = 'on' | 'denied' | 'unavailable';

/**
 * Result of grading a student's answer to a single quiz question.
 * Replaces the legacy boolean return so partial credit (Matching / Ordering)
 * can be expressed without changing wire formats.
 */
export interface GradeResult {
  /** True iff the answer earned full credit. */
  isCorrect: boolean;
  /** Points actually awarded (fractional ok). */
  pointsEarned: number;
  /** Max points for this question (= q.points ?? 1). */
  pointsMax: number;
  /**
   * Grading lifecycle for this slot. `awaiting-grade` means `pointsEarned` is
   * a placeholder, not a real 0 — such slots are omitted from gradebook /
   * Classroom pushes and marked provisional wherever a total displays.
   */
  state: GradeState;
  /**
   * The teacher excused this question for this student: terminal, and worth
   * 0 of 0, so the percentage is computed over the questions that remain.
   */
  excused?: boolean;
  /** The teacher's override replaced the computed score, which is kept here. */
  autoPointsEarned?: number;
}

/**
 * Grading lifecycle of a single answer slot.
 * - `scored` — a real, final score (auto-graded, or a teacher grade).
 * - `awaiting-grade` — answered but not yet fully graded (ungraded written
 *   response, or a rubric with some criteria still unscored).
 * - `not-attempted` — no answer to grade; a genuine 0.
 */
export type GradeState = 'scored' | 'awaiting-grade' | 'not-attempted';

/**
 * A blank drawn at print time rather than stored as a file, so it is always
 * sharp and needs no Drive (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D9).
 */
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

/**
 * One item printed in the right-hand band of a single-column answer sheet
 * (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md). Nothing a student draws on one is
 * ever read back: the scan import still reads bubbles only.
 */
export interface PaperSheetStimulus {
  id: string;
  /** Authoring-only name shown in the print modal. */
  label: string;
  source: 'image' | 'template';
  /** image: Drive file; its pixel size drives auto-fit without loading it. */
  driveFileId?: string;
  url?: string;
  widthPx?: number;
  heightPx?: number;
  template?: PaperSheetTemplate;
  caption?: string;
  /** 1-based page it is pinned to; absent = every page. */
  page?: number;
}

/** Full quiz data stored in Google Drive as JSON */
export interface QuizData {
  id: string;
  title: string;
  questions: QuizQuestion[];
  /** Stimuli attachable to questions via `QuizQuestion.stimulusIds`. */
  stimuli?: QuizStimulus[];
  /**
   * Items printed beside the bubbles on a paper answer sheet. Their presence
   * is what makes a sheet single-column; absent or empty prints as it always
   * did (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D14).
   */
  paperSheetStimuli?: PaperSheetStimulus[];
  /** BCP-47 tag that picks the read-aloud voice. Absent = 'en-US'. */
  language?: string;
  /** Random bank slots; see `QuizBankSlot`. Absent = no banks referenced. */
  bankSlots?: QuizBankSlot[];
  /** Interleaving of questions and slots; absent = questions in order, slots last. */
  order?: QuizOrderEntry[];
  /** Section records the `order` entries of kind `section` point at. */
  sections?: QuizSection[];
  source?: ImportSource;
  createdAt: number;
  updatedAt: number;
}

/**
 * Synchronized-quiz linkage on a library quiz. Present iff the quiz
 * participates in a `/synced_quizzes/{groupId}` group shared with one
 * or more PLC peers. Edits by any participant publish to the canonical
 * doc and bump its `version`; library cards show a "Sync available"
 * pill when `lastSyncedVersion < group.version`.
 *
 * Modeled as a single optional sub-object (rather than two parallel
 * optional fields) so the type forbids partial states like "synced but
 * no version" or "version but no group" — both fields are required or
 * neither is present.
 */
export interface QuizMetadataSyncLinkage {
  /** Doc id under `/synced_quizzes/{groupId}`. */
  groupId: string;
  /**
   * The `version` of the canonical group doc this local Drive replica
   * was last reconciled with. Used as a stale-detector against the
   * canonical's live `version`.
   */
  lastSyncedVersion: number;
}

/** Lightweight metadata stored in Firestore (avoids Drive API on every list) */
export interface QuizMetadata {
  id: string;
  title: string;
  /** Set by the Claude connector until the teacher opens the editor (utils/claudeReview.ts). */
  claudeReviewPendingAt?: number | null;
  driveFileId: string;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
  /**
   * Optional folder assignment (Wave 3). `null` or missing = root.
   * Refers to a folder id in `/users/{userId}/quiz_folders/{folderId}`.
   */
  folderId?: string | null;
  /** Synchronized-quiz linkage; see `QuizMetadataSyncLinkage`. */
  sync?: QuizMetadataSyncLinkage;
  /**
   * Lowercased question-text blob (capped) written on save so library search
   * can match question content without a Drive load. Absent on quizzes not
   * re-saved since the field was introduced — search falls back to title.
   */
  searchText?: string;
  /**
   * How many questions still carry `needsKey`, written on save beside
   * `searchText` so the library can gate Assign without a Drive load.
   * Absent on quizzes not re-saved since the field was introduced.
   */
  needsKeyCount?: number;
  /** Behavior settings authored in the editor; synced to PLC members. */
  behavior?: QuizBehaviorSettings;
  /**
   * Optional manual ordering index for drag-reorder in the Library view.
   * Omitted for quizzes never manually reordered.
   */
  order?: number;
  /**
   * Per-locale translation index (plan §3.3). Absent on quizzes with no
   * translation — never written as an empty object.
   */
  translations?: Record<string, QuizTranslationIndexEntry>;
  /** Copy of `QuizData.language` (D32). Absent = English. */
  language?: string;
  /** `importSourceKey` of the quiz's `source`, so a re-import finds it without a Drive read. */
  sourceKey?: string;
  /** District library items any of this quiz's content came from; never cleared, and share links refuse the quiz. */
  districtOrigin?: string[];
  /** Set on a linked, read-only copy of a District library quiz (QUIZ_MCA_PRACTICE.md M27). */
  districtLinkedItemId?: string;
}

/** One locale's row in `QuizMetadata.translations`; a Drive-free coverage answer (plan §3.3). */
export interface QuizTranslationIndexEntry {
  driveFileId: string;
  reviewedCount: number;
  staleCount: number;
  questionCount: number;
  /** Copy of the sidecar's `sourceHashes` (D31), so staleness needs no Drive read. */
  sourceHashes: Record<string, string>;
  updatedAt: number;
}

export type QuizSessionStatus = 'waiting' | 'active' | 'paused' | 'ended';
export type QuizSessionMode = 'teacher' | 'auto' | 'student' | 'game';
/** Which widget owns a quiz assignment; absent on legacy docs (see `getAssignmentWidgetKind`). */
export type QuizWidgetKind = 'quiz' | 'review';

/**
 * Common session-level toggles applicable to any assignment widget that
 * mirrors the Quiz pattern. Currently extended by `QuizSessionOptions`
 * and `VideoActivitySessionOptions`; other widgets may opt in by
 * extending too. Keep this surface small — only fields with the same
 * semantics across widgets belong here; widget-specific knobs go on the
 * per-widget extension type.
 */
/** Monitor, Redirect or Lock (docs/plans/CHROME_EXTENSION.md F2). */
export type FocusLevel = 'monitor' | 'redirect' | 'lock';

export interface BaseSessionOptions {
  tabWarningsEnabled?: boolean;
  /** Tab-away limit in seconds (5-300); stamped only with the tab-away-timer flag. */
  tabAwayLimitSeconds?: number;
  /** Submit when a student stays away past the limit; off = count up and log it. */
  tabAwayAutoSubmit?: boolean;
  /**
   * Block copy / cut / paste in the student answer UI. Adds a layer of test
   * integrity alongside tab-switch detection — a student can't switch to
   * another tab, compose an answer there, then paste a block of text back in.
   * Default false (copy/paste allowed) preserves the pre-existing behavior.
   */
  blockCopyPaste?: boolean;
  /** Block printing the student page; stamped only with the focus-sessions flag. */
  blockPrint?: boolean;
  /** Focus level (Chrome extension plan F2); 'lock' asks for fullscreen on the student page. */
  focusLevel?: FocusLevel;
  /** Stamped only with the require-school-profile flag; with Focus mode on the student page opens only in a school Chrome profile. */
  requireSchoolProfile?: boolean;
  showResultToStudent?: boolean;
  showCorrectAnswerToStudent?: boolean;
  showCorrectOnBoard?: boolean;
  /**
   * Group the student results screen by learning target and project question
   * tags into the session. Default off: students never see tags otherwise.
   */
  showLearningTargets?: boolean;
  /**
   * Randomize the order of questions per student per attempt. When on, every
   * student in the class sees questions in their own order, and each retake
   * by the same student gets a fresh order too. (Self-paced quiz only —
   * teacher-paced/auto sessions ignore this toggle.)
   */
  shuffleQuestions?: boolean;
  /**
   * Randomize the order of answer options (MC choices, Matching right side,
   * Ordering items) per student per attempt. Independent of the always-on
   * teacher-client shuffle in `toPublicQuestion`; this toggle controls the
   * second per-student shuffle that runs in the student client. Default
   * (when the field is absent on legacy/in-flight sessions) is treated as
   * ON to preserve pre-toggle behavior.
   */
  shuffleAnswerOptions?: boolean;
}

/** Options passed from the quiz assignment modal to configure session toggles. */
export interface QuizSessionOptions extends BaseSessionOptions {
  /** Students see explanations under their published results. Default off. */
  showExplanations?: boolean;
  speedBonusEnabled?: boolean;
  streakBonusEnabled?: boolean;
  showPodiumBetweenQuestions?: boolean;
  soundEffectsEnabled?: boolean;
  /**
   * During-taking tab-switch auto-submit threshold (M17 B4). Distinct from
   * `protection.tabWarningThreshold` (results-viewing lockout). `'off'`
   * disables auto-submit-on-tab-switch entirely; absent = default of 3
   * (pre-existing hardcoded behavior). Per-student override lives on
   * `StudentOverride.tabWarningThreshold`.
   */
  tabWarningThreshold?: number | 'off';
  /** Read aloud for every signed-in student on the assignment, not only overrides. */
  readAloudAll?: boolean;
  /** Teacher opt-in for the student raise-hand button. Absent = off. */
  handRaiseEnabled?: boolean;
  /** Score each attempt on submit and show it; ignored when a question needs manual grading. */
  showScoreOnSubmit?: boolean;
  /** With score on submit, students also see which answers were right or wrong. */
  showRightWrongOnSubmit?: boolean;
  /** On a later attempt, students can show their answer from the last attempt. */
  showPreviousAnswers?: boolean;
  /** With `showPreviousAnswers`, those answers are marked right or wrong, and graded typed answers show a score. */
  showPreviousVerdicts?: boolean;
  /** With `showPreviousAnswers`, students can copy their typed last answer into the answer box, even with copy and paste blocked. */
  allowPreviousAnswerCopy?: boolean;
  /** Results protection set at assign; mirrored to the session's `protection`. */
  resultsProtection?: ResultsProtection | null;
  /** Overall time limit per attempt in minutes, self-paced only; null/absent = none. */
  timeLimitMinutes?: number | null;
  /** Review: leaderboard rows on the board; absent keeps the legacy top 3. */
  boardRankLimit?: ReviewBoardRankLimit;
  /** Students can select passage or PDF text and add it to a written answer as a quote. */
  allowStimulusQuotes?: boolean;
}

/** A Firestore Timestamp or epoch ms on the game clock fields. */
export type GameClockStamp = number | { toMillis: () => number };

/** Server-written game score on a response (functions/src/checkQuizGameAnswer.ts). */
export interface QuizGameState {
  points: number;
  streak: number;
  answered: number;
  correct: number;
  /** First try per question: true only for full credit (plan D25). */
  firstTry: Record<string, boolean>;
  /** Latest try per question, so a reloaded device rebuilds its repeat queue. */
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

/** Review board leaderboard size: a row count, or 'all' for everyone. */
export type ReviewBoardRankLimit = 5 | 10 | 'all';

/** Review's Start dialog settings, remembered per teacher (plan D15). */
export interface ReviewLaunchSettings {
  sessionMode: 'teacher' | 'auto' | 'game';
  sessionOptions: QuizSessionOptions;
  /** Self-paced game length in minutes (plan D22). */
  gameMinutes?: number;
}

/**
 * Behavior settings that travel WITH a quiz (authored in the editor, synced
 * to PLC members). Distinct from per-assignment targeting (class periods,
 * dueAt) which is chosen at Assign time. Snapshotted onto the assignment/
 * session docs at create time, so editing these later only affects FUTURE
 * assigns (freeze-live).
 */
/** Accent key sets offered to students; ids are the language's primary subtag. */
export type AccentSetId = 'es' | 'fr' | 'de' | 'it' | 'pt';

/** A typed question's student keyboard: equation boxes, or one language's accent keys. */
export type AnswerKeyboard = 'math' | AccentSetId;

export interface QuizBehaviorSettings {
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  /** null = unlimited; positive int = hard cap. */
  attemptLimit: number | null;
  /** Which attempt's score counts; saved as the Gradebook column's `attemptPolicy`. Absent = latest. */
  finalScore?: 'latest' | 'highest' | 'average';
}

/**
 * Student-safe question stored in the session document.
 * Never contains correctAnswer so students cannot cheat by inspecting
 * Firestore/network traffic. Answer choices are pre-shuffled by the teacher
 * client at session-create time (in `toPublicQuestion`) before the doc is
 * written to Firestore.
 */
export interface QuizPublicQuestion {
  id: string;
  type: QuizQuestion['type'];
  text: string;
  /** Projected verbatim from {@link QuizQuestion.promptAudio}. */
  promptAudio?: QuestionAudio;
  /** The teacher's modified prompt, shown only to students whose override asks for it. */
  modifiedText?: string;
  /** Ids into `QuizSession.stimuli` shown instead of `stimulusIds` to students whose override asks for modified questions. */
  modifiedStimulusIds?: string[];
  /** Projected verbatim from {@link QuizQuestion.modifiedPromptAudio}. */
  modifiedPromptAudio?: QuestionAudio;
  /** Projected from {@link QuizQuestion.modifiedLevel2}, without its answer. */
  modifiedLevel2?: Omit<QuizModifiedLevel2, 'answer' | 'rubricId'>;
  timeLimit: number;
  /** MC/MA: all answer choices pre-shuffled (correct identity unknown), or in editor order with `keepOptionOrder` */
  choices?: string[];
  /** MC/MA: `choices` are in the teacher's order; never re-shuffled per student. */
  keepOptionOrder?: boolean;
  /** FIB only: number of blanks to fill, set only when there are two or more. */
  blankCount?: number;
  /** FIB only: set for dropdown and drag blanks; absent = typed. */
  blankType?: Exclude<FibBlankType, 'typed'>;
  /** FIB dropdown only: each blank's choices in authored order (the key is not marked). */
  blankChoices?: { choices: string[] }[];
  /** FIB drag only: the shuffled word bank, answers and extra words mixed. */
  wordBank?: string[];
  /** FIB drag only: a bank word can fill more than one blank. */
  wordBankReuse?: boolean;
  /** Matching only: left-side terms (prompt side) */
  matchingLeft?: string[];
  /**
   * Matching only: right-side definitions, pre-shuffled and merged with any
   * teacher-provided distractors. Distractors are intentionally NOT exposed
   * as a separate field on the public payload — that would let a student
   * read off the exact wrong options from devtools.
   */
  matchingRight?: string[];
  /** Ordering only: items to sequence, pre-shuffled */
  orderingItems?: string[];
  /** Ordering only: image URL per item, index-aligned with `orderingItems`; '' = no image. */
  orderingImages?: string[];
  /** MC/MA: image URL per option, index-aligned with `choices`; '' = no image. */
  choiceImages?: string[];
  /** Matching only: image URL per term, index-aligned with `matchingLeft`; '' = no image. */
  matchingLeftImages?: string[];
  /** Matching only: image URL per match, index-aligned with `matchingRight`; '' = no image. */
  matchingRightImages?: string[];
  /** Labels of answers that are only a picture, with their descriptions; students see the picture instead. */
  imageOnlyAnswers?: QuizImageOnlyAnswer[];
  /** Free Response only: optional editor placeholder */
  placeholder?: string;
  /** Free Response only: optional lower word bound shown in the editor */
  minWords?: number;
  /** Free Response only: optional upper word bound shown in the editor */
  maxWords?: number;
  /** Free Response only: when set, Submit is disabled outside the word range */
  enforceWordLimit?: boolean;
  /** Free Response only: turns off the browser's spelling and grammar underlines */
  noSpellCheck?: boolean;
  /** FIB and Free Response: the student keyboard. */
  answerKeyboard?: AnswerKeyboard;
  /** Random-number FIB only: the numbers' ranges, so each student's values can be worked out. No formula. */
  calcVariables?: CalcVariable[];
  /** Random-number FIB only: the question's seed, so each student works out their own numbers. */
  calcSeed?: string;
  /** Client only: the question before this student's numbers were written in. */
  calcUnfilled?: QuizPublicQuestion;
  /** Free Response only: max points the teacher can award. */
  points?: number;
  /**
   * Free Response only (M12 decision 6). Frozen rubric snapshot, projected
   * unchanged from `QuizQuestion.rubricSnapshot` — contains no answer key,
   * so it's safe to expose to students while answering and in results.
   */
  rubricSnapshot?: Rubric;
  /** Free Response only. The teacher hid the rubric while answering; the snapshot carries only what scored results show. */
  rubricHidden?: boolean;
  /** Free Response only. The modified rubric, projected like `rubricSnapshot`, for students whose override asks for it. */
  modifiedRubricSnapshot?: Rubric;
  /** Ids into `QuizSession.stimuli` shown alongside this question. */
  stimulusIds?: string[];
  /**
   * Projected verbatim from {@link QuizQuestion.recording} so the student
   * client and the archival callable (`takeLimit`) can read it off the
   * session doc without a Drive fetch. Carries no answer key.
   */
  recording?: RecordingConfig;
  /**
   * Projected from {@link QuizQuestion.targets} only when the assignment's
   * `showLearningTargets` is on; students otherwise never receive tags.
   */
  targets?: QuestionTargetTag[];
  /**
   * Locale strings that ride ALONGSIDE the English fields, never replacing them
   * — the English arrays stay authoritative for every value the student writes.
   * Absent on every untranslated question; the key is omitted, never undefined.
   */
  localized?: Record<string, LocalizedQuestionStrings>;
}

/** One question's translated strings, positionally aligned with the English question (plan §3.2). */
export interface QuestionTranslation {
  text: string;
  /** FIB only: the translated accepted answer. Teacher-private — never projected to students. */
  answer?: string;
  /** MC: index-aligned with `[correctAnswer, ...incorrectAnswers.filter(Boolean)]`. MA: with `multiAnswerOptions`. */
  choices?: string[];
  /** Matching: index-aligned with the parsed pairs of `correctAnswer`. */
  matchingLeft?: string[];
  matchingRight?: string[];
  /** Matching: index-aligned with `(matchingDistractors ?? []).filter(Boolean)`. */
  matchingDistractors?: string[];
  /** Ordering: index-aligned with `correctAnswer.split('|')`. */
  orderingItems?: string[];
  /** Free response only. */
  placeholder?: string;
  /** Free response only. Structurally identical to the English `rubricSnapshot`. */
  rubricSnapshot?: Rubric;
}

/** One language's authoring payload for a quiz, stored as a Drive sidecar (plan §3.2). */
export interface QuizTranslation {
  locale: string;
  title: string;
  questions: Record<string, QuestionTranslation>;
  /** Per-question hash of the English source at translation time (§9). */
  sourceHashes: Record<string, string>;
  /** Question ids the teacher has explicitly approved. Only these are ever projected. */
  reviewedQuestionIds: string[];
  model: string;
  generatedAt: number;
  updatedAt: number;
}

/**
 * Locale-specific strings for one public question. Every array is the same
 * length and order as the sibling array on the question. Note the absence of
 * `matchingDistractors` — exposing it would tell a student which right-side
 * entries are wrong, so never spread a `QuestionTranslation` into this (§4.2).
 */
export interface LocalizedQuestionStrings {
  text: string;
  choices?: string[];
  matchingLeft?: string[];
  matchingRight?: string[];
  orderingItems?: string[];
  placeholder?: string;
  rubricSnapshot?: Rubric;
}

export interface QuizLeaderboardEntry {
  /** Optional — SSO `studentRole` joiners have no PIN; identity is `name`. */
  pin?: string;
  /**
   * Auth uid of the student who owns this row. Lets the student-side
   * leaderboard highlight "my row" for SSO joiners (whose `pin` is missing)
   * by matching `auth.currentUser.uid` instead of a roster PIN.
   */
  studentUid?: string;
  name?: string;
  score: number;
  rank: number;
}

/** Who an assignment is for; absent means students. A Staff link needs district Google sign-in. */
export type AssignmentAudience = 'students' | 'staff';

/** Frozen on a session and its assignment doc at assign time. */
export interface AudienceSessionFields {
  audience?: AssignmentAudience;
  /** A Professional Learning Part's session: the module it belongs to. */
  plModuleId?: string;
  /** A Professional Learning Part's session: the Part it serves. */
  plPartId?: string;
}

/** A Staff-audience joiner's identity, copied from their ID token; the rules check both. */
export interface StaffResponseFields {
  staffEmail?: string;
  staffName?: string;
}

/**
 * Stamped on both docs a substitute's launch writes — the session and the
 * teacher's own assignment record (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md §3.6,
 * D7). Written only by `launchSubAssignmentV1`; the run itself belongs to the
 * teacher, and the session rules pin all three fields against a client write.
 */
export interface SubLaunchedSessionFields {
  /** Who started it, for the "Launched by" tag in the teacher's Results. */
  launchedBy?: { uid: string; email: string; shareId: string };
  /** Uids that may monitor this one run — read by the `isSubMonitor` rule. */
  subMonitorUids?: string[];
  /** ms when monitoring ends: the share's own expiry. */
  subMonitorUntil?: number;
}

/** Every assignment widget kind; tests/assignmentShells.static.test.ts reads this union. */
export type AssignmentKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing'
  | 'activity-wall';

/** Per-period gate state (docs/plans/shipped/PER_PERIOD_ASSIGNMENT_ACCESS.md). */
export type PeriodAccessState = 'closed' | 'open' | 'paused';

/** One targeted class's gate, keyed by the class id its roster contributes. */
export interface PeriodAccess {
  state: PeriodAccessState;
  /** Epoch ms; null = no scheduled open. */
  openAt: number | null;
  /** Epoch ms; the bell end in assessment mode, the window end in assignment mode. */
  closeAt: number | null;
  bellPeriodId: string | null;
  /** The roster supports SSO or the PIN bridge, so its students carry a class claim. */
  verified: boolean;
  /** Roster name, shown on the chip and matched by anonymous PIN joiners. */
  label: string;
  rosterId?: string;
  /** Epoch ms of the last pause or close, so a draft flush landing just after it is kept. */
  pausedAt?: number;
  /** Epoch ms the teacher closed this class; absent or null means Ready, never closed (ASSIGNED_TAB D24). */
  closedAt?: number | null;
  /** Epoch ms the teacher last opened or resumed this class (ASSIGNED_TAB D11). */
  openedAt?: number | null;
  /** Quiz: this class's closed pauses, which its students' time limit skips. */
  pauseSpans?: PauseSpan[];
}

export type AccessMode = 'assessment' | 'assignment';

/** D8: set by the teacher on the session; absent means the kind's default (`resolveWorkKind`). */
export interface SessionWorkKindFields {
  workKind?: WorkKind;
}

/** Session fields read by the `periodOpen` / `studentLetIn` rules. Absent = legacy global gate. */
export interface PeriodAccessSessionFields {
  accessMode?: AccessMode;
  periodAccess?: Record<string, PeriodAccess>;
  /** "Let in now": auth uid → epoch ms the pass lasts until. */
  studentAccess?: Record<string, number>;
  /** "Set a time": auth uid → epoch ms the pass starts; absent means it starts at once. */
  studentAccessFrom?: Record<string, number>;
  /** Quiz "Let in now": auth uid → when it was given and the `studentAccess` it was given with, so the time limit runs through it. */
  studentLetIn?: Record<string, { at: number; until: number }>;
  /** Epoch ms of the last whole-session pause; see `PeriodAccess.pausedAt`. */
  pausedAt?: number;
  /** Manual due date: true locks every period at `dueAt`; false allows late work past it. */
  dueLocks?: boolean;
  /** Reopened after End for these student uids only; cleared on End or a whole reopen. */
  reopenedFor?: string[];
  /** Every class closed while students still had passes; the run ends when the last one runs out. */
  passHold?: PassHold | null;
  /** Assigned with "Different time for each student": each student's own Opens and Closes become their pass. */
  studentTimes?: boolean;
  /** Marked Absent in the monitor: auth uid → epoch ms the block lasts until (end of the teacher's day). */
  absentUntil?: Record<string, number>;
  /** Paused alone in the monitor: auth uid → epoch ms of the pause; Resume deletes the entry. */
  pausedStudents?: Record<string, number>;
}

/** Students whose Let in or Schedule pass kept a fully closed run live, and when the last pass ends. */
export interface PassHold {
  until: number;
  /** Auth uid to the pass; a null `from` is a Let in running now. */
  students: Record<string, HeldPass>;
}

export interface HeldPass {
  from: number | null;
  until: number;
}

/** One closed pause, epoch ms; the overall time limit does not run through it. */
export interface PauseSpan {
  from: number;
  to: number;
}

/** Live quiz session document in Firestore (/quiz_sessions/{sessionId}) */
export interface QuizSession
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    SessionWorkKindFields,
    AudienceSessionFields {
  id: string; // session UUID (same as QuizAssignment.id)
  /** Quiz password for every student; the password itself is in the teacher-only `key/passwords` doc. */
  passwordAll?: boolean;
  /** Students (auth uid) with their own quiz password. */
  passwordStudents?: Record<string, true>;
  /** Students (auth uid) who entered their quiz password; only `unlockQuizWithPasswordV1` writes it. */
  passwordPassed?: Record<string, true>;
  /** FK back to /users/{teacherUid}/quiz_assignments/{assignmentId}. 1:1 with session. */
  assignmentId: string;
  quizId: string;
  /** Set by functions when a student has a Student version of this quiz; students then ask for theirs. */
  hasStudentVersions?: boolean;
  quizTitle: string;
  teacherUid: string;
  /** PLC that pools this session's results (docs/plans/shipped/PLC_ASSESSMENT_DATA.md §3.1). */
  plcId?: string;
  /** Pooling key across teachers: synced group id, or the quiz id when un-synced. */
  syncGroupId?: string;
  /** ms when the PLC link was written (assign time or a retroactive link). */
  plcLinkedAt?: number;
  status: QuizSessionStatus;
  /** Closed pauses, newest last; each Resume appends one. */
  pauseSpans?: PauseSpan[];
  sessionMode: QuizSessionMode;
  /** Owning widget, written on create. */
  widgetKind?: QuizWidgetKind;
  /** -1 = lobby/waiting room, 0+ = currently displayed question index */
  currentQuestionIndex: number;
  startedAt: number | null;
  endedAt: number | null;
  /** Timestamp when the session will automatically advance (auto-progress mode) */
  autoProgressAt?: number | null;
  /** Short alphanumeric code students use to join */
  code: string;
  /** Teacher's `anonymous-join` access at create time; false hides PIN join. Absent = allowed. */
  allowAnonymousJoin?: boolean;
  totalQuestions: number;
  /**
   * Student-safe questions (no correctAnswer) so the session document can be
   * read by students without leaking the answer key. Teachers grade using the
   * full QuizData loaded from Drive, not from this field.
   */
  publicQuestions: QuizPublicQuestion[];
  /** Per-period sessions keep publicQuestions, stimuli and stimulus text in `content/questions`; the session copies stay empty. */
  questionsInContent?: boolean;
  /** D27's translated titles by BCP-47 code. Frozen with publicQuestions. */
  quizTitleLocalized?: Record<string, string>;
  /** Deploy-safety opt-in: `1` means this session understands `unresponded` entries. */
  completenessModel?: number;
  /**
   * Deploy-safety marker for student media responses. Stamped `true` by the
   * teacher client only when `canAccessQuizMediaResponse()` passed AND at
   * least one public question kept its `recording` block. The student app
   * mounts capture and writes takes only when this is `true`, which is how the
   * fail-closed gate reaches `/quiz` — a route that mounts no AuthProvider.
   */
  mediaResponseEnabled?: boolean;
  /** Whiteboard capture gate for `/quiz`, stamped only when `canAccessQuizWhiteboardResponse()` passed. */
  whiteboardResponseEnabled?: boolean;
  /**
   * Stimuli referenced by at least one public question, projected from the
   * quiz at session-create time with authoring labels stripped. `playLimit`
   * is kept — students enforce it client-side. Absent on pre-feature
   * sessions and on quizzes with no attached stimuli.
   */
  stimuli?: QuizStimulus[];
  /** Snapshot of `sessionOptions.readAloudAll` at assign time; absent on pre-feature sessions. */
  readAloudAll?: boolean;
  /** Resolved admin gate + teacher checkbox at assign time; absent = raise hand disabled. */
  handRaiseEnabled?: boolean;
  /** Snapshot of `QuizData.language` at assign time; absent = 'en-US'. */
  language?: string;

  /** Reviewed stimulus text by id; the only stimulus text the synth function may speak (plan §3). */
  readAloudTextByStimulusId?: Record<string, string>;
  /** Written by `prepareQuizReadAloudV1`; absent on pre-feature sessions (plan §3). */
  readAloud?: QuizReadAloudManifest;
  /**
   * Frozen bank slots (docs/plans/shipped/QUIZ_QUESTION_BANKS_AND_LEARNING_TARGETS.md §4.4).
   * `publicQuestions` then holds fixed questions plus every pool question and
   * `totalQuestions` counts fixed + Σ count. Absent on quizzes without banks.
   */
  bankSlots?: QuizSessionBankSlot[];
  /** Sections frozen at assignment; absent = one run of questions. */
  sections?: QuizSessionSection[];
  /** Parts the teacher has opened past a Stop section. */
  partsOpen?: QuizPartsOpen;

  /**
   * True once at least one Schoology LTI student has launched this session and
   * the launch carried an NRPS membership endpoint (set server-side by the
   * launch-exchange CF). Signals the teacher monitor to resolve Schoology
   * student names on-read via `ltiResolveNamesForAssignmentV1`. Absent/false on
   * every non-LTI session, so the monitor skips that call entirely. No PII —
   * just a routing flag.
   */
  ltiNrps?: boolean;

  // ─── Toggles (Phase 1) ─────────────────────────────────────────────────────
  /** Whether tab-switch detection is active on student devices (default true) */
  tabWarningsEnabled?: boolean;
  /**
   * During-taking tab-switch auto-submit threshold (M17 B4). See
   * `QuizSessionOptions.tabWarningThreshold`; mirrored here at session
   * creation. Absent = default of 3.
   */
  tabWarningThreshold?: number | 'off';
  /** Mirrors `BaseSessionOptions.tabAwayLimitSeconds`; absent = no tab-away clock. */
  tabAwayLimitSeconds?: number;
  tabAwayAutoSubmit?: boolean;
  /**
   * Block copy / cut / paste in the student quiz UI (default false). Mirrored
   * from the assignment's `sessionOptions.blockCopyPaste` so the student
   * client doesn't need a second fetch.
   */
  blockCopyPaste?: boolean;
  /** Mirrors `BaseSessionOptions.blockPrint`. */
  blockPrint?: boolean;
  /** Mirrors `BaseSessionOptions.focusLevel`. */
  focusLevel?: FocusLevel;
  /** Stamped only with the require-school-profile flag. */
  requireSchoolProfile?: boolean;
  /** Stamped only with the quiz-stimulus-quotes flag; absent = no quote button. */
  allowStimulusQuotes?: boolean;
  /** Stamped only with the quiz-passage-tools flag; absent = no highlights or notes. */
  allowStimulusHighlights?: boolean;
  /** Stamped only with the quiz-passage-tools flag; absent = no guide bar. */
  allowLineReader?: boolean;
  /** Stamped on every assignment since cross-out shipped; absent = no cross-out buttons. */
  allowCrossOut?: boolean;
  /** Stamped at assign and publish; the published recap lists every choice. */
  recapAllOptions?: boolean;
  /** Stamped only with the input-signals flag; with Focus mode on the student page records input counters. */
  inputSignals?: boolean;
  /** Stamped on every new assignment; Ordering shows one list to drag into order (absent on older sessions = slots and word bank). */
  orderingList?: boolean;
  /** Stamped on every session since the tabbed layout went public; older sessions keep the stacked layout. */
  stimulusTabs?: boolean;
  /** Stamped on every new self-paced assignment; ends on a review screen (absent on older sessions = no review screen). */
  reviewStep?: boolean;
  /** Show right/wrong indicator to students after they submit (default false) */
  showResultToStudent?: boolean;
  /** Reveal the correct answer text to students after submit (default false) */
  showCorrectAnswerToStudent?: boolean;
  /** Show the correct answer on the teacher's projected board (default false) */
  showCorrectOnBoard?: boolean;
  /** Group published answer feedback by the projected learning-target tags. */
  showLearningTargets?: boolean;
  /** Explanations are published to students with results. */
  showExplanations?: boolean;
  /** Students see their score as soon as the server grades a submitted attempt. */
  showScoreOnSubmit?: boolean;
  /** With `showScoreOnSubmit`, students also see right/wrong per question before any publish. */
  showRightWrongOnSubmit?: boolean;
  /** Students can show their last attempt's answers during a later attempt (getMyPreviousAnswersV1). */
  showPreviousAnswers?: boolean;
  /** With `showPreviousAnswers`, the callable also returns marks and graded scores. */
  showPreviousVerdicts?: boolean;
  /** With `showPreviousAnswers`, a Copy to my answer button on typed last answers. */
  allowPreviousAnswerCopy?: boolean;
  /** Results show points per question and mark each choose-all pick. */
  answerPoints?: boolean;
  /** Choose-all extra picks cost a point and selecting every option scores 0 (flag choose-all-extra-picks). */
  extraPickScoring?: boolean;
  /** Overall time limit per attempt in minutes, counted from `QuizResponse.attemptStartedAt`. */
  timeLimitMinutes?: number | null;
  /**
   * Teacher-written map of questionId → correct answer text.
   * Students read from this after submitting; only populated when the
   * teacher reveals an answer.
   */
  revealedAnswers?: Record<string, string>;

  // ─── Gamification (Phase 2) ─────────────────────────────────────────────────
  /** Award bonus points for fast answers (default false) */
  speedBonusEnabled?: boolean;
  /** Award streak multipliers for consecutive correct answers (default false) */
  streakBonusEnabled?: boolean;
  /** Show a podium/leaderboard between questions (default false) */
  showPodiumBetweenQuestions?: boolean;
  /** Review: board leaderboard size chosen at launch (plan D21). */
  boardRankLimit?: ReviewBoardRankLimit;
  /** Play sound effects during the quiz (default false) */
  soundEffectsEnabled?: boolean;
  /**
   * Per-student per-attempt question-order shuffle (default false / absent).
   * Mirrored from the assignment's `sessionOptions.shuffleQuestions` so the
   * student client doesn't need a second fetch.
   */
  shuffleQuestions?: boolean;
  /**
   * Per-student per-attempt answer-option shuffle. Absent on legacy sessions
   * — consumers must default to `true` to preserve the pre-toggle behavior
   * (the second client-side shuffle was always on before this flag landed).
   */
  shuffleAnswerOptions?: boolean;
  /** Current phase within a question: 'answering' (default) or 'reviewing' (between-question review) */
  questionPhase?: 'answering' | 'reviewing';
  /**
   * Teacher-written reason shown while paused — on the projected board AND on
   * each student's paused overlay, so a heads-down student sees it too.
   */
  pauseMessage?: string;
  /** Top-N leaderboard snapshot broadcast by the teacher for student view. */
  liveLeaderboard?: QuizLeaderboardEntry[];

  // ─── Self-paced Review game clock (plan D22) ────────────────────────────────
  /** Game length chosen at launch, before any added time. */
  gameDurationMs?: number;
  /** When the game ends; absent until the teacher starts it. Timestamp or ms. */
  gameEndsAt?: GameClockStamp;
  /** Set while the teacher has the game paused. */
  gamePausedAt?: GameClockStamp | null;
  /** Total time the teacher added with +1 min. */
  gameAddedMs?: number;

  // ─── Multi-class period support ─────────────────────────────────────────────
  /** Selected class period roster names available for students to join. */
  periodNames?: string[];

  // ─── ClassLink target class (Phase 3A, Phase 5A multi-class) ───────────────
  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  /**
   * Multi-class ClassLink target: the list of ClassLink class `sourcedId`s
   * this session is targeted at. When non-empty, students who signed in via
   * the ClassLink / Google flow will see this session on their
   * `/my-assignments` page, and Firestore rules (via
   * `passesStudentClassGateList`) enforce that the student has at least one
   * of these classes in their `classIds` auth-token claim. An empty or
   * missing list preserves the classic code/PIN-only flow — the gate is a
   * no-op for non-studentRole users.
   */
  classIds?: string[];
  /**
   * Roster IDs backing this session (unified targeting). `classIds` above is
   * derived from these rosters' `classlinkClassId` metadata.
   */
  rosterIds?: string[];
  /**
   * Map from each targeted classId (`classlinkClassId` or `testClassId`) to
   * its corresponding roster name (= period name). SSO students read this
   * at join time to write `classPeriod` directly onto their response doc,
   * matching the snapshot-at-write-time semantics of the anonymous PIN
   * flow. Empty/missing for legacy sessions and for sessions with no
   * SSO-eligible rosters — those fall back to teacher-side roster
   * enrichment in `QuizResults`.
   */
  classPeriodByClassId?: Record<string, string>;
  /** Classes taken off this assignment; their students' work is hidden until re-added. */
  removedClasses?: { classIds: string[]; periodNames: string[] };

  /**
   * Max completed submissions allowed per student (mirrored from the
   * assignment so student-side code can read it without a second fetch).
   * `null`/`undefined` = unlimited (legacy sessions).
   */
  attemptLimit?: number | null;

  /**
   * Frozen at creation from the org-wide `assignment-modes` admin setting.
   * Determines whether students see a tracked Share link (`'view-only'`) or
   * the full live-quiz experience (`'submissions'`). Absent on pre-feature
   * sessions; consumers must default to `'submissions'`.
   */
  mode?: AssignmentMode;
  /**
   * Mirror of `QuizAssignment.scoreVisibility`. Absent / `'none'` means
   * scores have not been published to students yet. Read by the student
   * `/my-assignments` Completed review screen to decide which fields
   * (score / per-answer correctness / correct-answer text) to surface.
   *
   * Correct-answer text for a publish lives on each response's
   * `revealedAnswers`; `revealedAnswers` above is only read as a fallback
   * for publishes made before that move.
   */
  scoreVisibility?: QuizScoreVisibility;
  /** Copied from Publish Scores when paper written answers exist; cleared on unpublish. */
  writtenReturnMode?: WrittenReturnMode;
  /** Written questions students answer on a printed sheet instead of the device (`paper-written-hybrid`). */
  paperWrittenQuestionIds?: string[];
  /**
   * Mirror of QuizAssignment.protection so the student app — which only reads
   * /quiz_sessions — can decide whether to mount watermark + tab-warning UI.
   * Cleared by `unpublishAssignmentScores`.
   */
  protection?: ResultsProtection;
  /**
   * Server-set timestamp for the most recent `publishAssignmentScores` call.
   * Mirrored from the assignment doc so the student app (which only reads
   * `/quiz_sessions`) can stamp the watermark with a publish time without
   * needing access to the teacher's assignment doc. Cleared by
   * `unpublishAssignmentScores`.
   */
  scorePublishedAt?: number;
  /**
   * Set when this assignment is attached to a Google Classroom coursework
   * item via the add-on. Drives the "Push grades to Google Classroom" action
   * in the Results view. `maxPoints` is the quiz's total point value (the
   * grade scale) so a pushed grade reads identically in Classroom (e.g.
   * 17/20, not a percentage out of 100). Mirrored onto the matching
   * `QuizAssignment` doc.
   */
  classroomAttachment?: ClassroomAttachmentLink;
  /**
   * Item D part 2: when posted to MULTIPLE Google courses (one per linked
   * ClassLink class), every attachment is recorded here. Read via
   * `getClassroomAttachments()`, which falls back to the singular
   * `classroomAttachment` (single-course + student-initiated) for back-compat.
   */
  classroomAttachments?: ClassroomAttachmentLink[];
  /**
   * Set server-side (launch-exchange CF) when a Schoology LTI student launches
   * this assignment. Carries the resource-link id needed to resolve each
   * student's AGS line item, so the teacher can push grades to the Schoology
   * gradebook from the dashboard Results view — the LTI analogue of
   * `classroomAttachment`. No PII; just routing ids. The grade scale
   * (`maxPoints`) is derived from the quiz at push time, not stored here.
   */
  ltiAttachment?: LtiAttachmentLink;
  /** Set by the server once SpartBoard made a Schoology gradebook column for this assignment (SCHOOLOGY_TOOL_COLUMNS.md D5). */
  ltiToolColumn?: boolean;
  /** Mirrors `QuizAssignment.openAt`/`closeAt`. Absent = always open. */
  openAt?: number | null;
  closeAt?: number | null;
  /** Mirrors `QuizAssignment.dueAt` — display-only metadata within the
   *  open/close window; read by class-wide students on /my-assignments,
   *  which sources due dates from this session doc, not the archive row. */
  dueAt?: number | null;
  /** True when this assignment used per-student targeting (spec §2a). Class
   *  channel drops these client-side; not a security boundary. */
  individualTargeting?: boolean;
}

/**
 * Linkage between a SpartBoard quiz assignment and a Google Classroom
 * coursework attachment created via the add-on. Persisted on BOTH the
 * `QuizSession` (read by the Results monitor) and the per-teacher
 * `QuizAssignment` doc (the teacher-owned archive copy).
 */
export interface ClassroomAttachmentLink {
  attachmentId: string;
  courseId: string;
  itemId: string;
  /** = the quiz's total points; the grade scale pushed grades are capped to. */
  maxPoints: number;
  attachedAt?: number;
  /**
   * True ONLY for the partner-first assign flow, where SpartBoard CREATED the
   * parent courseWork (`itemId`) and therefore may set its `assignedGrade` +
   * return it — the FINAL-grade ("Publish = Push") path. Absent for
   * student-initiated attachments (the teacher's Classroom composer owns the
   * courseWork, so Google rejects assignedGrade patches); those use the DRAFT
   * pointsEarned path via the manual "Push grades" button instead.
   */
  ownsCourseWork?: boolean;
}

/**
 * Linkage between a SpartBoard assignment and a Schoology LTI 1.3 resource
 * link, captured server-side on the first student launch. Drives the "Push to
 * Schoology" action in the Results view (the AGS analogue of
 * `ClassroomAttachmentLink`). Persisted on the session doc (`QuizSession` /
 * `VideoActivitySession`). The per-student AGS line item is resolved from
 * `lti_grade_links/{pseudonymUid}/resources/{resourceLinkId}`, so only the
 * `resourceLinkId` (+ originating context) needs to live here. No PII.
 */
export interface LtiAttachmentLink {
  /** The Schoology resource-link id; keys each student's AGS line item. */
  resourceLinkId: string;
  /** The Schoology context (course) id the attachment was launched in. */
  contextId?: string;
}

/** Why an `answers[]` entry exists for a question the student never responded to. */
export type UnrespondedReason =
  | 'passed'
  | 'expired'
  | 'abandoned'
  | 'capture-unavailable'
  /** A paper bubble row the reader could not trust and the teacher left unresolved. */
  | 'paper-unclear'
  /** A whiteboard question stayed behind the portrait-orientation gate. */
  | 'device-gated';

/** Which response slot an artifact fills: the answer itself, or a supporting addendum. */
export type ArtifactSlot = 'primary' | 'addendum';
/** Full peer-mode union; only `'audio'` (and inline `'text'`) ships today. */
export type ArtifactKind =
  | 'text'
  | 'audio'
  | 'video'
  | 'whiteboard'
  /** A cropped paper answer box, uploaded by the teacher at import. */
  | 'handwriting'
  /** A whole scanned sheet page, straightened, kept at import (`paper-kept-pages`); id `pg_{scanId}_{page}`. */
  | 'paper-page';
/** Upload is its own axis, separate from the student-intent `status` on the answer. */
export type ArtifactUploadState = 'pending' | 'uploaded' | 'failed';

/**
 * One media or text sub-response attached to a {@link QuizResponseAnswer}.
 * Written by the student client; the server-owned archival lifecycle lives in
 * the sibling {@link QuizResponse.artifactArchive} map, keyed by `id`.
 */
export interface ResponseArtifact {
  /** Minted client-side at record-stop; never changes, even after archival. */
  id: string;
  /** Stored on the response, never derived from the question config at read time. */
  slot: ArtifactSlot;
  kind: ArtifactKind;
  /** Inline text - `kind: 'text'` only; nothing else is ever inlined. */
  text?: string;
  /** Firebase Storage transit path (never a resolved download URL); absent once archived. */
  storagePath?: string;
  mimeType?: string;
  bytes?: number;
  /** Client-measured - Chrome webm reports Infinity on the media element. */
  durationMs?: number;
  /** `'pending'` is an expected value, not an error: metadata lands before the bytes do. */
  uploadState: ArtifactUploadState;
  /** `kind: 'whiteboard'` only: the final picture or the drawing log of the take. */
  part?: WhiteboardArtifactPart;
  /** The teacher uploaded this file for the student; it plays as stored, not as an archived M4A. */
  teacherUpload?: true;
}

/** A whiteboard take is up to three artifacts: audio, `picture` and `log`. */
export type WhiteboardArtifactPart = 'picture' | 'log';

export interface QuizResponseAnswer {
  questionId: string;
  /** MC/FIB: string. Matching: "term1:def1|term2:def2". Ordering: "item1|item2|item3" */
  answer: string;
  answeredAt: number;
  /**
   * Not written by the student (to prevent client-side forgery).
   * Always recomputed from the question + answer using gradeAnswer() on the
   * teacher / results side. Optional so existing Firestore documents with a
   * stored value are still valid.
   */
  isCorrect?: boolean;
  /** Written with `isCorrect` by a grader and hidden with it: points earned, partial credit included. */
  earnedPoints?: number;
  /** Written with `earnedPoints`. */
  possiblePoints?: number;
  /** Choose-all only, written with `isCorrect`: the student's picks that are right options. */
  rightPicks?: string[];
  /** Percentage speed bonus earned from answering quickly (0–50 means +0% to +50%). */
  speedBonus?: number;
  /**
   * Distinguishes a debounced autosave draft (written-response only) from an
   * explicit submit. Missing on legacy docs written before drafts existed and
   * on MC/FIB/Matching/Ordering answers (those have no autosave path) —
   * treat missing as `'submitted'` via {@link isAnswerSubmitted}.
   */
  status?: 'draft' | 'submitted';
  /** Absent means the student responded; see `utils/quizCompleteness.ts`. */
  unresponded?: UnrespondedReason;
  /**
   * Which take this entry belongs to, for questions that allow more than
   * one submission (e.g. a media-response retake). Absent on every entry
   * written before takes existed — treated as `0` by
   * {@link selectRepresentativeAnswers}, which resolves duplicate-questionId
   * entries by highest `takeIndex`, tie-broken by earliest `answeredAt`.
   * Written by the take-append path, not read here; see
   * `utils/answerTakeOrdering.ts`.
   */
  takeIndex?: number;
  /** Media/text sub-responses. A sibling to `answer`, which it never overloads. */
  artifacts?: ResponseArtifact[];
  /**
   * When the student acknowledged the Tennessen notice for this assignment.
   * Stamped on the take it authorised, inside `answers[]`, because the
   * student write whitelist in `firestore.rules` admits no new top-level
   * response field. Absent on every non-recording answer.
   */
  noticeAckedAt?: number;
  /** A question timeout auto-submitted this answer below the enforced `minWords`. */
  timedOutUnderMinimum?: true;
  /** The question's countdown ran out; the student can no longer change this answer. */
  timedOut?: true;
  /**
   * BCP-47 code the student was READING when they answered (D18). Per-call,
   * client-asserted, display hint only — never an input to grading, scoring or
   * routing. Absent means English; the key is omitted, never written undefined.
   */
  locale?: string;
  /** Recording takes: mic state during the take. Absent on takes written before it existed. */
  micState?: TakeMicState;
  /** Paper written answers: the scan that produced this answer. */
  paperScanId?: string;
  /** Paper written answers: public transcription state; failures read as `'pending'`. */
  paperTranscript?: PaperTranscriptState;
}

/** Size of a handwritten answer box on a paper sheet; S/M/L and a number are line counts, full is a page, pages-N is N pages. */
export type PaperBoxSize = 'S' | 'M' | 'L' | 'full' | PaperBoxPages | number;

/** A written answer that runs over several whole pages. */
export type PaperBoxPages = 'pages-2' | 'pages-3' | 'pages-4';

/** What prints inside a handwritten answer box: rule lines, nothing, a 5 mm grid, or a grid with x and y axes. */
export type PaperBoxStyle =
  'lines' | 'blank' | 'graph' | 'coordinate' | 'image';

/** Public transcription state on a paper written answer; `image` is ink imported with transcription off. */
export type PaperTranscriptState = 'pending' | 'done' | 'blank' | 'image';

/** Teacher-side transcription state, kept in the private subdoc. */
export type PaperPrivateStatus =
  'pending' | 'done' | 'failed' | 'blank' | 'over-quota' | 'image';

/** `quiz_sessions/{sid}/responses/{key}/paperPrivate/{questionId}`: teacher-only AI internals. */
export interface PaperPrivateAnswer {
  scanId: string;
  status: PaperPrivateStatus;
  /** Model output, plain text. */
  rawTranscript?: string;
  /** Offsets into `rawTranscript`. */
  uncertainSpans?: { start: number; end: number }[];
  illegibleCount?: number;
  attempts: number;
  lastError?: string;
  charged: boolean;
  editedBy?: string;
  editedAt?: number;
  /** A rescan whose box was not applied because this answer was graded or edited (D28). */
  newerScan?: { scanId: string; page: number; state: 'ink' | 'blank' };
  /** A custom image box: graded from the scan, archived but never transcribed. */
  noTranscript?: true;
  updatedAt: number;
}

/** How a student sees a handwritten answer once responses are published. */
export type WrittenReturnMode = 'handwriting' | 'typed' | 'both';

export type PaperTranscriptionJobStatus =
  'queued' | 'running' | 'done' | 'failed' | 'over-quota' | 'superseded';

/** `users/{uid}/paper_transcription_jobs/{scanId}_{seat}_{page}_{attempt}`: one page to transcribe. */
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

/**
 * True when the answer should be treated as the student's final submission.
 * Returns `true` for legacy rows missing the `status` field — they predate
 * draft autosave and were always explicit submits.
 */
export function isAnswerSubmitted(a: QuizResponseAnswer): boolean {
  return a.status !== 'draft';
}

export type QuizResponseStatus = 'joined' | 'in-progress' | 'completed';

/**
 * Archival lifecycle of one {@link ResponseArtifact}. Any value other than
 * `'archived'` with a `driveFileId` means "not currently playable".
 */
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

/** Server-owned archival record for one artifact; see {@link QuizResponse.artifactArchive}. */
export interface ArtifactArchiveEntry {
  driveFileId?: string;
  /** Required - an entry only exists once a status is known. */
  archiveStatus: ArtifactArchiveStatus;
  archiveStartedAt?: number;
  /** Server time of the most recent failed archive attempt; drives the sweep window. */
  lastAttemptAt?: number;
  /** Failed attempts so far; at `MAX_ARCHIVE_ATTEMPTS` the status becomes `'lost'`. */
  attemptCount?: number;
  archivedAt?: number;
  archiveError?: string;
  /** Drive holds the file but the Storage transit copy survived; the sweep retries the delete. */
  storageCleanupPending?: boolean;
  deletedAt?: number;
  /** Admin uid that ran the compliance delete. */
  deletedBy?: string;
  deleteAttemptedAt?: number;
  /** Drive copy an archive created after a delete claimed the artifact; still owed a delete. */
  orphanedDriveFileId?: string;
  /** When a crop first went `'awaiting-drive'`; drives the 60-day hold. */
  awaitingDriveSince?: number;
}

/**
 * Per-student response document in Firestore
 * (/quiz_sessions/{sessionId}/responses/{responseKey}).
 *
 * `responseKey` (the Firestore doc id) is deterministic:
 *   - For studentRole (SSO) auth: equals the student's auth uid.
 *   - For PIN/anonymous auth: derived from pin + classPeriod so it survives
 *     storage/device resets, preventing attempt-limit bypass.
 *
 * The `studentUid` field below still carries the Firebase auth uid of whoever
 * wrote the doc — Firestore rules enforce ownership against this field
 * (not the key), since the key is no longer guaranteed to match the uid.
 */
/** One cached machine back-translation of a student's free-response answer (plan §6). */
export interface QuizResponseBackTranslation {
  text: string;
  locale: string;
  model: string;
  at: number;
}

/** How an exit from a quiz or video activity ended; unset while the student is still away. */
export type TabExitOutcome =
  'returned' | 'over-limit' | 'auto-submitted' | 'session-ended';

/** One time a student left a quiz or video activity (docs/plans/shipped/TAB_AWAY_TIMER.md §3.1). */
export interface TabExit {
  /** Epoch ms on the student's clock. */
  leftAt: number;
  returnedAt?: number;
  /** From performance.now(), so a clock change can't shorten it. */
  durationMs?: number;
  /** Quiz: the question on screen. */
  questionIndex?: number;
  /** Video Activity: playback position in seconds. */
  videoTime?: number;
  /** Completed attempts at the time, since the warning count never resets. */
  attempt: number;
  outcome?: TabExitOutcome;
}

/** Rules refuse a log past this length; the warning count keeps going. */
export const TAB_EXITS_MAX = 50;

/** Input counters for one question, recorded by the student page; evidence for a teacher, never proof. */
export interface InputSignalCounts {
  /** Mouse clicks. */
  clicks?: number;
  /** Mouse clicks that landed far from the last one with no pointer travel. */
  jumpClicks?: number;
  /** Mouse clicks that followed a straight path at constant speed. */
  lineClicks?: number;
  /** Character key presses in answer boxes. */
  keys?: number;
  /** Key presses released in under 10 ms. */
  instantKeys?: number;
  /** Gaps under 2 s between key presses: how many, their sum and sum of squares in ms. */
  ikN?: number;
  ikSum?: number;
  ikSq?: number;
  /** Characters that arrived in answer boxes. */
  chars?: number;
  /** Characters that arrived with no key press. */
  unkeyedChars?: number;
  /** Paste and drop attempts, blocked or not. */
  pastes?: number;
  /** Characters a paste or drop put into an answer box. */
  pastedChars?: number;
  /** Characters the student dictated with Speech to text. */
  dictatedChars?: number;
  /** Clicks, key presses and edits the browser marks as made by a script. */
  scripted?: number;
  /** Edits that removed text, and how many characters they removed. */
  dels?: number;
  delChars?: number;
  /** Text added somewhere other than the end of an answer. */
  midInserts?: number;
  /** Ms the question was on screen with the page visible. */
  ms?: number;
  /** Times the page got narrower while the window kept its size, as when a side panel opens. */
  panelOpens?: number;
  /** Page loads with a second screen attached. */
  extraScreen?: number;
  /** Every edit to a written answer, for playback (utils/writingLog.ts). */
  log?: string;
  /** Browsers the attempt ran in, such as "Chrome 141, macOS", joined by `|`; kept on the `_` entry. */
  browser?: string;
  /** Profile states the attempt ran in (utils/quizEnvironment.ts), joined by `|`; kept on the `_` entry. */
  profile?: string;
}

/** Keyed by completed-attempt count, then by question id. */
export type InputSignals = Record<string, Record<string, InputSignalCounts>>;

/** The server's own time for a turn-in, vouching for the client time it was written against. */
export interface TurnInStamp {
  at: number;
  claimed: number | null;
}

/** Fixed Nudge notes (docs/plans/shipped/QUIZ_LIVE_VIEW.md D15); no free text. */
export type QuizNudgeNoteId = 'see-me' | 'own-work' | 'keep-going';

/** Teacher-written while Live view is open on this attempt; the student page reads it on its own listener. */
export interface QuizLiveViewStamp {
  /** Server-clock ms; the student reports the question on screen while this is ahead. */
  until: number;
  /** True shows the student "Your teacher is viewing your quiz". */
  notify: boolean;
  /** Each `at` pulses the border once on the student's quiz. */
  nudge?: { at: number; noteId?: QuizNudgeNoteId };
}

/** `responses/{key}/live/state`: the question a watched student is showing. */
export interface QuizLiveState {
  questionId: string;
  /** Server-clock ms the student reached this question. */
  at: number;
  /** Server-clock ms of the student's last real click, key or scroll; absent from older clients. */
  activeAt?: number;
  /** The red tab warning is on the student's screen. */
  warning?: boolean;
  /** Whether this attempt's question order is shuffled on the student's device; absent from older clients. */
  shuffle?: boolean;
}

/** `users/{uid}/quiz_assignments/{id}/live_log/{id}`: what a teacher did in Live view. Never on the response doc. */
export interface QuizLiveLogEntry {
  id: string;
  kind: 'screenshot' | 'nudge' | 'banner';
  responseKey: string;
  /** Server-clock ms. */
  at: number;
  /** 1-based place in the student's own question order, when known. */
  questionNumber?: number;
  questionId?: string;
  noteId?: QuizNudgeNoteId;
  /** The screenshot in the teacher's Drive. */
  driveFileId?: string;
}

/** Points earned of points possible behind a published quiz score. */
export interface QuizScorePoints {
  earned: number;
  possible: number;
  /** The `completedAttempts` these points scored; a retake leaves them stale. */
  attempt: number;
}

/** Key for a response's read-time choose-N omissions; a symbol, so no stored document field can supply it. */
export const NOT_CHOSEN: unique symbol = Symbol('notChosen');

export interface QuizResponse extends StaffResponseFields {
  /**
   * The Firestore doc key under /responses. Populated at read time by the
   * teacher/student hooks from snapshot.doc.id; never persisted as a field.
   * Callers should use this (rather than `studentUid`) when deleting a
   * response, since the key may be pin-derived for anonymous joiners.
   */
  _responseKey?: string;
  /**
   * Questions left out of a choose-N section, derived at read time from the
   * session's `sections` (utils/quizSections.ts); never persisted.
   */
  [NOT_CHOSEN]?: string[];
  /**
   * Firebase Auth UID of the student who wrote the doc — anonymous for PIN
   * joiners, the SSO uid for studentRole joiners. Used for ownership checks
   * in Firestore rules. Historically also served as the doc key; that is no
   * longer guaranteed for anonymous joiners (see `_responseKey`).
   */
  studentUid: string;
  /**
   * Student's roster PIN. Teacher cross-references this with the Drive roster
   * to identify the student. No name or email is stored in Firestore.
   *
   * Optional because SSO `studentRole` joiners (launched from /my-assignments)
   * have no PIN — their identity is `studentUid`, resolved to a name via
   * `getPseudonymsForAssignmentV1` on the teacher side. Anonymous PIN joiners
   * always set this field.
   */
  pin?: string;
  joinedAt: number;
  /**
   * Firestore server-stamped time of the student's most recent answer
   * write (draft or submitted). Stamped on every `submitAnswer` call,
   * at join time, and whenever a join/unlock path resets the response.
   * NOT touched by tab-switch warnings. Used by the scheduled idle
   * auto-submit Cloud Function to find responses that have been
   * sitting in `joined`/`in-progress` past the assignment's idle
   * threshold.
   *
   * Server-stamped (Firestore Timestamp) — not a client `Date.now()` —
   * so a Chromebook with a skewed clock can't (a) seed a past
   * timestamp and get force-finalized on the next sweep, (b) seed a
   * future timestamp to evade auto-submit indefinitely, or (c) trip
   * the monotonic rule when two tabs disagree on the wall clock.
   *
   * Optional on legacy responses written before the field existed —
   * those are skipped by the inequality query, which is the correct
   * behavior (don't retroactively auto-submit historical attempts).
   */
  lastWriteAt?: import('firebase/firestore').Timestamp;
  /** Server-stamped start of the current attempt; the overall time limit counts from it. */
  attemptStartedAt?: import('firebase/firestore').Timestamp;
  /** The attempt was submitted because the overall time limit ran out. */
  timeUp?: boolean;
  /**
   * Epoch ms at which this student acknowledged the Tennessen recording
   * notice. Response-level so the acknowledgement is provable even when the
   * student then refused and no take was ever committed.
   */
  recordingNoticeAckedAt?: number;
  /**
   * Set by the idle auto-submit Cloud Function when a stale response
   * was finalized without the student clicking Submit. Lets the
   * teacher's results view differentiate "submitted intentionally"
   * from "auto-submitted after timeout".
   */
  autoSubmitted?: boolean;
  status: QuizResponseStatus;
  answers: QuizResponseAnswer[];
  /**
   * Snapshot of the question-id subset actually served to this student
   * (M17 individual overrides), written by the student app alongside each
   * answer write and validated by rules against the student's own pointer
   * doc. `publishAssignmentScores` prefers this over the assignment's live
   * `overridesByStudentUid` map so removing an override AFTER a student
   * submits can't re-score their historical answers against the full set.
   * Absent = the full question set was served.
   */
  servedQuestionIds?: string[];
  /** Teacher-written; which answers count where the student answered more than a section's N. */
  countedChoices?: QuizCountedChoices;
  /** Pool ids balanced bank slots have dealt this student across attempts; never cleared by a retake. */
  dealtQuestionIds?: string[];
  /** Self-paced Review game score; only checkQuizGameAnswerV1 writes it. */
  game?: QuizGameState;
  /**
   * Percentage score 0–100 if computed and persisted, or null if not yet graded.
   * Not currently written by either the student or the teacher app — scoring is
   * computed on the fly in the results view using gradeAnswer() against the
   * full quiz data loaded from Drive.
   */
  score: number | null;
  /** Points behind a published `score`, written with it; shown only while it still matches `score`. */
  scorePoints?: QuizScorePoints;
  submittedAt: number | null;
  /** Server-written at turn-in (functions/src/quizTurnIn.ts); read through `trustedTurnInMs`. */
  turnIn?: TurnInStamp;
  /** Server-written when the student starts (functions/src/quizModificationStamp.ts); read through `servedLevelOf`. */
  modificationLevel?: 0 | 1 | 2;
  /**
   * Tracks how many times the student left the quiz tab or minimized the window.
   * Used for maintaining quiz integrity.
   */
  tabSwitchWarnings?: number;
  /** Set only while the teacher has Live view open on this attempt. */
  liveView?: QuizLiveViewStamp | null;
  /** One entry per exit (capped at `TAB_EXITS_MAX`); `tabSwitchWarnings` stays the count. */
  tabExits?: TabExit[];
  /** Written only when the session carries `inputSignals`. */
  inputSignals?: InputSignals;
  /** Ids of questions the student dictated any part of with Speech to text. */
  dictated?: string[];
  /**
   * Number of tab-switch / focus-loss events the student has accumulated while
   * viewing **published results**. Distinct from `tabSwitchWarnings`, which
   * tracks tab switches during the active quiz-taking attempt. Server-rule
   * enforced to only ever increase from a student write — teacher writes (via
   * `unlockResultsForStudent`) can decrement.
   */
  resultsTabWarnings?: number;
  /**
   * True once `resultsTabWarnings` reaches `session.protection.tabWarningThreshold`.
   * Read by the student app to redirect to My Assignments, and by the teacher's
   * monitor to surface the lock badge + unlock affordance.
   */
  resultsLockedOut?: boolean;
  /** Wall-clock ms when `resultsLockedOut` last flipped from false → true. */
  resultsLockedOutAt?: number;
  /** Which class period the student selected when joining (multi-class support). */
  classPeriod?: string;
  /**
   * Class id (`classlinkClassId` or `testClassId`) the SSO student belongs to.
   * Written at SSO join time as the intersection of the student's `classIds`
   * custom-token claim with the session's targeted `classIds`. Only populated
   * for non-anonymous (SSO) joiners — anonymous PIN joiners pick a period
   * directly and write `classPeriod` instead. The teacher-side results view
   * resolves this id to a roster name when `classPeriod` is missing, which
   * keeps the period filter and shared-sheet "Class Period" column populated
   * for SSO students who never went through the period picker.
   */
  classId?: string;
  /**
   * Number of times this student has completed the quiz under this response
   * doc. Incremented on the transition `in-progress -> completed` via
   * `completeQuiz`. Used together with `QuizSession.attemptLimit` to enforce
   * the attempts cap: a student can re-join (and the doc is reset to
   * `status: 'joined'`) until `completedAttempts >= attemptLimit`.
   *
   * Undefined on legacy docs written before multi-attempt support; the hook
   * treats missing+`status==='completed'` as a single completed attempt.
   */
  completedAttempts?: number;
  /** Blank retakes the server dropped to restore the attempt before; each still used a slot (server-written). */
  discardedAttempts?: number;
  /**
   * The assignment's `syncedVersion` at the moment this response was
   * created OR last touched before a sync rebuilt the session questions.
   * Set to the assignment's pre-sync `syncedVersion` when
   * `syncAssignmentToLatest` runs against a session with existing
   * responses, so the results UI can flag rows as "Answered before
   * v{N+1} update." Absent on responses written outside synced mode.
   */
  preSyncVersion?: number;
  /**
   * Completed-play counters for play-limited stimuli, keyed
   * `a{attemptIndex}:{stimulusId}` so each retake starts fresh without a
   * reset write. Client-side enforcement only (a hostile client can skip
   * counting; the limit is a pacing tool, not a security boundary).
   */
  stimulusPlays?: Record<string, number>;
  /**
   * Load-failure counters per stimulus id, written by the student client
   * when a stimulus fails to load (after its scoped retry). Read by the
   * teacher monitor roster to flag students who can't see a stimulus.
   */
  stimulusErrors?: Record<string, number>;
  /**
   * True when a teacher has manually unlocked an auto-submitted or
   * attempt-limit-locked response so the student can resume. The hooks
   * preserve `answers` on the next rejoin and skip the "Warning N of 3"
   * modal — any further tab-switch finalizes the attempt immediately.
   * Cleared back to false on the student's next completion.
   */
  unlocked?: boolean;
  /** Client timestamp (ms) when the teacher unlocked the attempt. */
  unlockedAt?: number;
  /** 'reopen' when a teacher reopened a turned-in attempt; that unlock skips the one-exit submit. */
  unlockKind?: 'reopen';
  /** Support staff's pause and added time for this student; only the run callables write it. */
  supportRun?: SupportRunState;
  /** The last Support staff run action, shown on the teacher's monitor row. */
  supportAction?: SupportRunMark;
  /**
   * Set by `importPaperResponsesV1` on a response read from a scanned answer
   * sheet. Its presence is the paper-sourced flag: no speed or streak bonus,
   * no tab warnings, and speed-ranked views may exclude the row (plan Q33).
   */
  paperBatchId?: string;
  /** Seat number printed on that sheet, so a rescan lands on the same doc. */
  paperSeat?: number;
  /** Written-answers-only stack merged onto a device response; unlike `paperBatchId` the row stays device-sourced. */
  paperWrittenBatchId?: string;
  /** Seat on that written-answers stack. */
  paperWrittenSeat?: number;
  /** Parts submitted at a Stop; those questions are locked. Absent = 0. */
  partsDone?: number;
  /** True while the student waits at a Stop; the idle sweep skips the attempt. */
  partHeld?: boolean | null;
  /**
   * Teacher-written manual grades for written question types
   * (`short`, `essay`). Keyed by `QuizQuestion.id`. Lives outside the
   * `answers[]` array so teacher writes don't need to rewrite the
   * student's answer payload, and so Firestore rules can lock students
   * out of grading: a student may only delete it, on a retake.
   *
   * Auto-graded question types (MC/FIB/Matching/Ordering) do not use
   * this map; their correctness is recomputed on the fly by `gradeAnswer`.
   *
   * Keys are composite: an unsuffixed `questionId` is the primary slot (so
   * every grade written before media responses stays valid), and any other
   * slot is `` `${questionId}::${slot}` ``. Always read and write through
   * `gradingKey`/`parseGradingKey` in `utils/mediaGrading.ts`.
   */
  grading?: { [gradingKey: string]: WrittenAnswerGrade };
  /**
   * Teacher-only cache of machine back-translations of this student's own
   * free-response answers (plan §6), keyed by `sha256(answerText + locale)`.
   * Written through the same teacher-owner path as `grading` and excluded
   * from the student write whitelist; never inside `answers[]`, and never
   * copied into a `gradingSnapshot`.
   */
  backTranslations?: Record<string, QuizResponseBackTranslation>;
  /**
   * Server-written only (Admin SDK, via the archival callable), keyed by
   * {@link ResponseArtifact.id}. Lives outside `answers[]` for the same reason
   * `grading` does - a server write must never race the student's wholesale
   * array rewrite - and must never appear in the student write whitelist.
   */
  artifactArchive?: Record<string, ArtifactArchiveEntry>;
  /** Server-written kept scan pages (`kind: 'paper-page'`, id `pg_{scanId}_{page}`), one per sheet page of the live scan; archived through `artifactArchive`. */
  paperPages?: ResponseArtifact[];
  /**
   * Server-maintained denormalization of "some `artifactArchive` entry is still
   * `'syncing'`/`'failed'`". Firestore cannot query into map values, so this is
   * what makes the hourly `sweepStuckQuizArchives` straggler sweep an indexed
   * collection-group query instead of a full scan. Absent on every response
   * without media; never written by the client.
   */
  hasStuckArchive?: boolean;
  /**
   * Server-stamped time the student raised their hand from the live quiz UI,
   * or null when lowered (by the student or cleared by the teacher). Absent on
   * responses written before the feature existed — treat as null. Deliberately
   * NOT mirrored into `lastWriteAt` so a raised hand can't defer idle
   * auto-submit.
   */
  handRaisedAt?: import('firebase/firestore').Timestamp | null;
  /** Student-written: the page is covered because it isn't in a school Chrome profile. */
  profileBlocked?: boolean | null;
  /** Teacher-written: this student may work outside a school Chrome profile. */
  allowAnyBrowser?: boolean;
  /**
   * Correct-answer text written by a class-wide publish at the
   * `score-responses-and-answers` level. Teacher-written only; the student app
   * prefers it over the legacy `QuizSession.revealedAnswers`.
   */
  revealedAnswers?: Record<string, string>;
  /** Scoring-guide example responses by question then criterion, published with the answer key. */
  revealedRubricExamples?: RevealedRubricExamples;
  /** Rubrics hidden while answering, published in full with the student's responses. */
  revealedRubrics?: RevealedRubrics;
  /** Explanations by question, published with the answer key when Show explanations is on. */
  revealedExplanations?: RevealedExplanations;
  /**
   * Per-student results publication, independent of the class setting.
   * Absent = follows the class. Teacher-written only.
   */
  resultsOverride?: QuizResultsOverride;
}

/** A single student's results publication, overriding the class setting. */
export type QuizResultsOverride =
  | {
      mode: 'shown';
      visibility: Exclude<QuizScoreVisibility, 'none'>;
      publishedAt: number;
      /** Epoch ms after which the student follows the class again; null = never. */
      expiresAt?: number | null;
      /** Answer key, present only at the `score-responses-and-answers` level. */
      revealedAnswers?: Record<string, string>;
      /** Scoring-guide example responses, at the same level as `revealedAnswers`. */
      revealedRubricExamples?: RevealedRubricExamples;
      /** Rubrics hidden while answering, at the levels that show responses. */
      revealedRubrics?: RevealedRubrics;
      /** Explanations by question, at the same level as `revealedAnswers`. */
      revealedExplanations?: RevealedExplanations;
      /** Protection for this student; absent on older overrides, which use the class one. */
      protection?: ResultsProtection;
    }
  | {
      mode: 'hidden';
      publishedAt: number;
      expiresAt?: number | null;
    };

/**
 * Which roster row a printed seat belongs to. Carries the roster id as well as
 * the student id because import resolves an unmatched student to
 * `pin-{classPeriod}-{pin}`, and a student on two rosters has two periods.
 */
export interface PaperSeatAssignment {
  rosterId: string;
  /** Opaque `Student.id`; the name lives only in the roster's Drive file. */
  studentId: string;
}

/**
 * A printed run of paper answer sheets, at
 * `users/{teacherUid}/paper_batches/{batchId}`.
 *
 * Deliberately PII-free, like the roster doc it mirrors: seats hold opaque ids
 * and names are resolved from the Drive roster at print and import time.
 * See docs/plans/shipped/QUIZ_PAPER_ANSWER_SHEETS.md §3.
 */
/** Answer columns a printed sheet carries; one column frees its right half. */
export type PaperColumns = 1 | 2;

/** Row geometry a page is printed in: 1 or 2 answer columns, or tall rows carrying each question's text. */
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

/** One printed thing on a v2 page: an MC bubble row or a handwritten answer box. */
export type PaperPageItem =
  | {
      kind: 'mc';
      questionId: string;
      /** Index across the whole sheet, 0..questionCount-1. */
      sheetRow: number;
      /** Printed question number (position in the quiz). */
      label: string;
      originMm: PaperPointMm;
      /** Bubbles this row prints, up to 10; absent = the sheet's `choiceCount`. */
      choices?: number;
      /** Matching, ordering and choose all: which answer row of the question this is. */
      group?: PaperRowGroup;
      /** 0-based row within the question; absent = the question's only row. */
      part?: number;
      /** Question-text sheets: bubbles run left to right after the row's term, not down the page. */
      across?: true;
      /** One-column sheets: bubbles per line; later bubbles wrap onto the next 8 mm line. */
      wrap?: number;
      /** First row of a question-text block: top of its stem, printed above the rows. */
      headTopMm?: number;
      /** With `headTopMm`: height of the stem's lines; the instruction prints under them. */
      stemMm?: number;
      /** Question-text sheets: top of the section heading printed above this question. */
      sectionTopMm?: number;
    }
  | {
      kind: 'written';
      questionId: string;
      label: string;
      headerMm: PaperRectMm;
      boxMm: PaperRectMm;
      lines: number;
      /** Absent = lines, as every map printed before box styles. */
      style?: PaperBoxStyle;
      /** Fill in the blank: one write-in line per blank. */
      blanks?: number;
      /** A later page of a multi-page answer; its crop joins the first page's. */
      continued?: true;
      /** Question-text sheets: top of the section heading printed above this question. */
      sectionTopMm?: number;
      /** Teacher score bubbles under the box (`paper-score-bubbles`, QUIZ_PAPER_SCORE_BUBBLES.md D2). */
      score?: PaperScoreRow;
    }
  | {
      /** A written question's rubric with a bubble per level (`paper-rubric-pages`, QUIZ_PAPER_RUBRIC_PAGES.md D3). */
      kind: 'rubric';
      questionId: string;
      label: string;
      /** The table's outer edge; the header row is its top `headerMm` mm. */
      tableMm: PaperRectMm;
      headerMm: number;
      /** Width of the category column at the table's left. */
      criteriaColMm: number;
      /** Level text size the rows were measured at; the printer sets the same. */
      textPt: number;
      /** Criteria printed on this page, top to bottom. */
      criteria: PaperRubricCriterionItem[];
      /** A later page of the same rubric: the table carries on from the page before. */
      continued?: true;
    };

/** One rubric category's printed row; every bubble position is stored, so readers never re-plan. */
export interface PaperRubricCriterionItem {
  criterionId: string;
  rowMm: PaperRectMm;
  /** Printed level bubbles, left to right; a teacher fills one. */
  levels: PaperRubricLevelBubble[];
}

export interface PaperRubricLevelBubble {
  levelId: string;
  /** The level's points, printed in the bubble. */
  points: number;
  /** The level's cell; a scoring guide row has none (its bubbles share one cell). */
  cellMm?: PaperRectMm;
  centerMm: PaperPointMm;
}

/** One written box's score bubbles: tens (printed 1, 2, … for 10, 20, …), ones (0 up), then ".5"; geometry in `utils/paperScoreRow.ts`. */
export interface PaperScoreRow {
  /** Top-left of the row's "Score" label. */
  originMm: PaperPointMm;
  /** Tens bubbles printed, labelled 1, 2, … (worth 10, 20, …); 0 when the question is worth under 10. */
  tens: number;
  /** Ones bubbles printed, labelled 0 up to `ones - 1`. */
  ones: number;
  /** Narrow box: bubbles per line; tens, ones and ".5" flow onto further lines under the first. */
  wrap?: number;
  /** The question's points, printed as "Total (N possible):"; the most any printed version asks. */
  points?: number;
}

/** How a grouped question reads its bubbles: `all` fills several in one row, `match` one row per term, `order` one row per position (or per item, bubbling its position, when `across`), `blank` one row per drop-down or drag blank. */
export type PaperRowGroup = 'all' | 'match' | 'order' | 'blank';

/** Positions of everything on one physical page; `page` is 1-based and absolute. */
export interface PaperPageMap {
  page: number;
  grid: PaperGrid;
  items: PaperPageItem[];
  /** Question id whose prompt and figures this item-free page prints, before its box (QUIZ_IMPORT_VERSIONS.md V25). */
  prompt?: string;
  /** Printed landscape; item positions are landscape millimetres (`utils/paperRubricPage.ts`). */
  orientation?: 'landscape';
}

/** One version a stack printed when balanced bank slots were dealt at print time (QUIZ_IMPORT_VERSIONS.md V24). */
export interface PaperBatchVersion {
  /** "Version B", as Results labels it. */
  label: string;
  /** Written to the response as its `servedQuestionIds` on scan import. */
  servedQuestionIds: string[];
  /** Page-map question id -> the id this version printed there, where they differ. */
  swaps: Record<string, string>;
}

/** The modification rules a printed group's stack was built with (`paper-printed-versions`). */
export interface PaperPrintedGroupRecord {
  /** 1-based group position at assign, for "Group 2". */
  number: number;
  answerChoices: 'all' | 'drop-one' | 'two';
  modifiedQuestions?: boolean;
  /** With `modifiedQuestions`: the stack printed Level 2. */
  modificationLevel?: 1 | 2;
  supports?: QuizSupport[];
  /** The group's language, so a reprint prints the same translation. */
  language?: string;
  /** One student's copy printed from the monitor, rather than a group's stack. */
  single?: true;
  /** Copies printed with no student on them, from the assignment's menu. */
  blank?: true;
  /** Copies printed from the assignment's menu for picked students, with or without blank copies. */
  copies?: true;
  /** Option text left off per question id: a student copy's own hidden answer choices. */
  hiddenChoices?: Record<string, string[]>;
  /** The questions a student copy or group printed, when given only some. */
  questionIds?: string[];
}

/** A printed group planned at assign, kept so a version closed before printing can still print. */
export interface PaperCopyGroupPlan extends PaperPrintedGroupRecord {
  students: { rosterId: string; studentId: string }[];
}

export interface PaperBatch {
  id: string;
  /** Quiz these sheets were printed for. Deleted with the quiz. */
  quizId: string;
  /** Rosters the seats were drawn from, for name resolution at import. */
  rosterIds: string[];
  questionCount: number;
  /** Bubbles printed per row, 2..5. One count for the whole sheet (plan Q14). */
  choiceCount: number;
  /** Seat number -> roster row. The only identity mapping, and it is opaque. */
  seats: Record<number, PaperSeatAssignment>;
  /** Seats printed without a student, for walk-ins (plan Q15). */
  spareSeats: number[];
  /** Seat carrying the bubbled ANSWER KEY sheet, when one was printed (plan Q16). */
  keySheetSeat?: number;
  /** Every key seat, one per version, when a versioned stack printed more than one key; the first is `keySheetSeat`. */
  keySheetSeats?: number[];
  /**
   * Option text per question id in the lettered order the test paper printed
   * (A first). Authored quizzes only; import maps a bubbled letter through it
   * (plan Q36). A stub has none — its options are the letters themselves.
   */
  choiceOrder?: Record<string, string[]>;
  /** Pages each student's sheet occupies. */
  pagesPerSheet: number;
  /**
   * Answer columns each page printed; absent = 2, which is every batch printed
   * before sheet stimuli existed. Recorded here rather than derived from the
   * quiz, because the teacher can add or remove stimuli after the stack is on
   * desks (docs/plans/shipped/QUIZ_PAPER_SHEET_STIMULI.md D2).
   */
  columnsPerPage?: PaperColumns;
  /** Set when each row printed with its question text beside the bubbles; overrides `columnsPerPage`. */
  sheetLayout?: 'questions';
  /** Printed as the response sheet only: no question text, stimuli or test paper, so reprints match. */
  answersOnly?: true;
  /** A responses-only stack whose letters follow the editor order (the teacher's own copy); older ones were shuffled. */
  editorLetters?: true;
  /** Drop-down and drag fill in the blanks printed as bubble rows, or as lines with their choices, so reprints match. */
  blankChoices?: true;
  /** Present iff `pageMaps` is: every reader and planner then reads positions from the maps. */
  layoutVersion?: 2;
  /** Written boxes printed score bubbles (`paper-score-bubbles`); each item's `score` holds its row. */
  scoreBubbles?: true;
  /** Height in mm of each stimulus block printed in the flow of a question-text page, by page map id, so a reprint can refuse a taller one. */
  stimulusMm?: Record<string, number>;
  /** Each sheet ends with a rubric page per rubric-graded written question (`paper-rubric-pages`). */
  rubricPages?: true;
  /** One per physical page of a student sheet; `pagesPerSheet` equals its length when present. */
  pageMaps?: PaperPageMap[];
  /** Present iff `seatVersions` is; version 0 is what `pageMaps` carries. */
  versions?: PaperBatchVersion[];
  /** Seat -> index into `versions`, keys included; a seat that is absent reads as version 0. */
  seatVersions?: Record<number, number>;
  /** Printed for a modification group of a device assignment: the rules its version applied, so a reprint matches. */
  printedGroup?: PaperPrintedGroupRecord;
  createdAt: number;
  /** A review the teacher left unfinished, resumable from any device (plan Q26). */
  pendingReview?: PaperPendingReview;
  /**
   * Set only when a PLC teammate printed this stack for the owner
   * (docs/plans/shipped/PLC_DELEGATED_PAPER_PRINTING.md D21). Their absence is what
   * makes a batch self-printed. Still no student names, still no PINs.
   */
  printedByUid?: string;
  printedByName?: string;
  printedAt?: number;
  /**
   * Set when a teammate printed this stack before the owner had the quiz in
   * their library and their Drive was unreachable, so the copy is materialized
   * on the owner's next sign-in instead (PLC_DELEGATED_PAPER_PRINTING.md D20).
   */
  pendingQuizCopy?: PaperBatchPendingQuizCopy;
}

/** What the owner's client needs to build the deferred library copy itself. */
export interface PaperBatchPendingQuizCopy {
  /** Canonical content lives at `/synced_quizzes/{groupId}`. */
  groupId: string;
  plcId: string;
  plcQuizId: string;
  title: string;
  requestedByName: string;
  requestedAt: number;
}

/** One read row, compact enough for 150 sheets to sit inside the batch doc. */
export interface PaperPendingAnswer {
  question: number;
  choice: number | null;
  /** A choose all row: every choice marked. */
  marked?: number[];
  doubt?: 'multiple' | 'unclear';
  /** Settled in review, or picked but not yet Done on a choose all row (false). */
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

/**
 * The in-progress review of one scan, persisted on the batch so a closed tab
 * never means rescanning. Row crops are too large for Firestore and stay in
 * the browser that read the scan (IndexedDB); without them a resumed review
 * shows the read choice and the doubt reason only.
 */
export interface PaperPendingReview {
  savedAt: number;
  /** Administration the teacher chose; `''` means "new paper administration". */
  assignmentId: string;
  sheets: PaperPendingSheet[];
  keySheet: PaperPendingSheet | null;
  unreadablePages: number[];
  foreignPages: number[];
  unknownPages: number[];
  /** Key choices per question id after the teacher's edits; null where blank. */
  key: Record<string, number | null>;
  keyConfirmed: boolean;
  spareAssignments: Record<number, PaperSeatAssignment>;
  /** Learning targets tagged during review, per question id (plan Q27). */
  targets: Record<string, QuestionTargetTag[]>;
  /** Handwritten boxes read from a `layoutVersion: 2` scan; their crops sit in Storage under `scanId`. */
  written?: PaperPendingWritten;
}

export interface PaperPendingWrittenBox {
  seat: number;
  questionId: string;
  page: number;
  state: 'ink' | 'blank';
  uploaded: boolean;
  /** The crop's upload type; absent when the crop could not be made. */
  mimeType?: 'image/webp' | 'image/png';
  /** Score bubbles printed under the box (`paper-score-bubbles`). */
  scoreRow?: true;
  /** Bubbled or teacher-picked score; absent = ungraded. */
  score?: number;
  /** Why the bubbles gave no score, until the teacher settles it. */
  scoreDoubt?: 'multiple' | 'unclear' | 'over-max';
  scoreReviewed?: true;
}

/** One category of a scanned rubric page, read but not yet imported. */
export interface PaperPendingRubricPick {
  criterionId: string;
  /** Bubbled or teacher-picked level; null = left blank, so the category stays unscored. */
  levelId: string | null;
  /** Why the bubbles gave no level, until the teacher settles it. */
  doubt?: 'multiple' | 'unclear';
  reviewed?: true;
}

/** A rubric page of one seat's sheet (`paper-rubric-pages`). */
export interface PaperPendingRubric {
  seat: number;
  questionId: string;
  /** Printed sheet page the rubric was read from. */
  page: number;
  picks: PaperPendingRubricPick[];
}

export interface PaperPendingWritten {
  scanId: string;
  boxes: PaperPendingWrittenBox[];
  /** Rubric pages read from the scan. */
  rubrics?: PaperPendingRubric[];
}

/**
 * Per-question manual grade record for written-response questions.
 * Stored under `QuizResponse.grading[questionId]`.
 */
export interface WrittenAnswerGrade {
  /**
   * Points awarded. Clamped client-side to `0 <= pointsAwarded <=
   * (question.points ?? 1)`. Phase 2/3 will add a server-side cap
   * in Firestore rules once rules can look up the question by id.
   */
  pointsAwarded: number;
  /** The latest bubbled score from a scanned sheet; a different `pointsAwarded` is the teacher's override. */
  paperScore?: { scanId: string; score: number };
  /** The latest bubbled rubric levels from a scanned rubric page; `rubricScores` picking other levels is the teacher's override (QUIZ_PAPER_RUBRIC_PAGES.md D7). */
  paperRubric?: PaperRubricScore;
  /** Optional summary comment the teacher leaves on the response. */
  overallComment?: string;
  /**
   * Phase 2: sanitized HTML snapshot of the student's `answer` captured the
   * first time the teacher saves a grade carrying annotations. Frozen and
   * immutable from that point on. Annotation `from`/`to` offsets index into
   * the plaintext projection of THIS snapshot — not the student's live
   * `answer` text — so annotations stay anchored even if the teacher later
   * unlocks the attempt and the student edits. Optional so Phase 1 grades
   * (no annotations) remain valid.
   */
  gradingSnapshot?: string;
  /** Phase 2 (annotations). Empty/undefined when no highlights were added. */
  annotations?: WrittenAnswerAnnotation[];
  /**
   * Unit of the `annotations` offsets. Absent means character offsets into
   * `gradingSnapshot` (every grade written before media responses); `'ms'`
   * means milliseconds into the graded audio take, which only the audio
   * playback surfaces can render.
   */
  annotationUnit?: 'chars' | 'ms';
  /** Phase 3 (rubrics). Empty/undefined in Phase 1. */
  rubricScores?: WrittenAnswerRubricScore[];
  /**
   * Which committed take this manual grade is about (media responses only).
   * Absent means "the winning take". Provenance only: auto-computed scoring
   * and the leaderboard always read the highest `takeIndex` regardless.
   */
  gradedTakeIndex?: number;
  /**
   * The teacher excused this slot: permanently resolved, and omitted from the
   * gradebook and both LMS pushes exactly like an ungraded slot. Distinct from
   * "not yet graded" so the grading queue stops re-surfacing it; both compute
   * to `GradeResult.state === 'awaiting-grade'` downstream.
   */
  excused?: boolean;
  /** The teacher's score replaces the computed one on an auto-scored question (QUIZ_ROSTER_GRADING_AND_REOPEN.md D6). */
  override?: true;
  /** Teacher's auth uid that wrote the grade. */
  gradedBy: string;
  /** Client timestamp (ms) when the grade was saved. */
  gradedAt: number;
  /** Video Activity short answer: the marked answer's `answeredAt`, so a retake's new answer starts unmarked. */
  answeredAt?: number;
  /** Paper written answers: shapes, stamps and pins drawn on the handwriting (`paper-image-markup`). */
  imageMarkup?: PaperImageMarkup;
}

/** Most markup items one answer may hold. */
export const PAPER_MARKUP_MAX_ITEMS = 40;
/** Longest comment on one markup item. */
export const PAPER_MARKUP_MAX_COMMENT_CHARS = 500;
/** Most saved comment snippets in `savedWidgetPresets.quiz.markupComments`. */
export const QUIZ_MARKUP_COMMENTS_MAX = 30;

export type PaperMarkupKind =
  'highlight' | 'rect' | 'ellipse' | 'stamp' | 'pin';
/** Stamp symbols (K11). */
export type PaperMarkupStamp = 'check' | 'x' | 'question' | 'star';
/** Absent color means the kind's default: yellow for a highlight, red for everything else. */
export type PaperMarkupColor = 'yellow' | 'green' | 'pink' | 'blue' | 'red';

interface PaperMarkupItemBase {
  id: string;
  color?: PaperMarkupColor;
  /** Printed as a numbered pin with the text listed under the answer (K10). */
  comment?: string;
}

/** One markup mark, in millimetres from the sheet page's top-left (K7, K21). */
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

/** A written answer's image markup, made on one scan's page (docs/plans/shipped/QUIZ_PAPER_KEPT_PAGES.md §3.3). */
export interface PaperImageMarkup {
  /** The scan the markup was drawn on (K12). */
  scanId: string;
  /** Sheet page number the answer's box printed on. */
  page: number;
  /** Set when the teacher confirmed this markup against a newer scan. */
  reviewedForScanId?: string;
  /** At most `PAPER_MARKUP_MAX_ITEMS`. */
  items: PaperMarkupItem[];
}

/**
 * Phase 2 annotation shape. Reserved here so we don't churn the type
 * later. The exact storage model (marks-in-document vs sidecar offsets)
 * is an open question deferred to Phase 2 design.
 */
export interface WrittenAnswerAnnotation {
  id: string;
  /**
   * Inclusive start offset into the sanitized plaintext projection — or, when
   * the graded slot holds an audio artifact, milliseconds into the take.
   */
  from: number;
  /** Exclusive end offset, in the same unit as `from`. */
  to: number;
  highlightColor?: 'yellow' | 'green' | 'pink' | 'blue';
  comment?: string;
  /** Rubric strands this passage is evidence for; name snapshotted for the student view. */
  rubricCriteria?: { criterionId: string; name: string }[];
  /** Comment bank items on this passage; name snapshotted for the student view. */
  bankComments?: CommentBankTag[];
  authorUid: string;
  createdAt: number;
}

/** A Comment bank item on a highlight, its name snapshotted (docs/plans/COMMENT_BANK.md D1). */
export interface CommentBankTag {
  itemId: string;
  name: string;
}

export const COMMENT_BANK_MAX_ITEMS = 200;
export const COMMENT_BANK_MAX_GROUPS = 20;
export const COMMENT_BANK_NAME_MAX = 40;
export const COMMENT_BANK_TEXT_MAX = 500;

/** One reusable comment: a short name, optional text and highlight color. */
export interface CommentBankItem {
  id: string;
  name: string;
  text?: string;
  color?: 'yellow' | 'green' | 'pink' | 'blue';
  groupId?: string;
  /** Times it was tagged on a highlight; the most used list first. */
  uses?: number;
}

export interface CommentBankGroup {
  id: string;
  name: string;
}

/** A teacher's Comment bank, at `users/{uid}/comment_bank/bank`; array order is display order. */
export interface CommentBank {
  groups: CommentBankGroup[];
  items: CommentBankItem[];
}

/** Rubric levels bubbled on one scanned rubric page; categories left blank are absent. */
export interface PaperRubricScore {
  scanId: string;
  levels: { criterionId: string; levelId: string }[];
}

/**
 * Phase 3 rubric score shape. Reserved here so we don't churn the type
 * later.
 */
export interface WrittenAnswerRubricScore {
  criterionId: string;
  levelId: string;
  /** Snapshot for resilience against later rubric edits. */
  points: number;
  note?: string;
}

/**
 * A single performance level within a rubric criterion. Ordered
 * low-to-high in storage; the grader renders high-to-low.
 */
export interface RubricLevel {
  id: string;
  label: string;
  /** Non-negative; unique within a criterion. */
  points: number;
  description?: string;
}

/** Teacher's rubric grading order: highest proficiency first (left/top) or lowest first. */
export type RubricLevelOrder = 'high-first' | 'low-first';

/** A single scoring dimension in a rubric (e.g. "Thesis & Argument"). */
export interface RubricCriterion {
  id: string;
  name: string;
  description?: string;
  /** 2–6 levels, ordered low → high. */
  levels: RubricLevel[];
  /** Set on scoring-guide rows: `description` holds the guidelines and levels run 0..max points. */
  guide?: RubricGuideRow;
}

/** `{ questionId: { criterionId: examples } }` published to a student with the answer key. */
export type RevealedRubricExamples = Record<string, Record<string, string[]>>;

/** `{ questionId: rubric }` for rubrics hidden while answering: the version this student was graded on, without examples. */
export type RevealedRubrics = Record<string, { rubric: Rubric }>;

/** Explanations by question id: the question's own and one per answer option, keyed by option text. */
export type RevealedExplanations = Record<
  string,
  { explanation?: string; options?: Record<string, string> }
>;

/** Scoring-guide extras for one row; examples are teacher-only until results are published with answers. */
export interface RubricGuideRow {
  examples?: string[];
}

/**
 * Teacher-owned reusable rubric at `/users/{teacherUid}/rubrics/{rubricId}`.
 * Attaching to a question embeds a snapshot in `QuizQuestion.rubricSnapshot`;
 * the library doc is never read at grading time.
 */
export interface Rubric {
  id: string;
  title: string;
  description?: string;
  criteria: RubricCriterion[];
  /** What the rubric is worth: a whole number of 1 or more. Absent means the criteria total. */
  totalPoints?: number;
  /** `scale[n]` is the percent a Rubric score of `n` is worth (ADR 0016, ADR 0023). */
  scale?: number[];
  createdAt: number;
  updatedAt: number;
}

/** Link-share copy at `/shared_rubrics/{shareId}` — full payload inlined. */
export interface SharedRubric extends Rubric {
  originalAuthor: string;
  sharedAt: number;
}

/**
 * PLC library copy at `/plcs/{plcId}/rubrics/{id}` — the full inline rubric
 * payload plus attribution. Doc id === `id`. Mirrors `PlcQuizEntry`'s
 * attribution + soft-delete tombstone contract.
 */
export interface PlcRubricEntry extends Rubric {
  /** UID of the original sharer. Immutable. */
  sharedBy: string;
  /** Lowercased email snapshot for display. Immutable. */
  sharedByEmail: string;
  /** Display name snapshot for attribution. Immutable. */
  sharedByName: string;
  /** ms timestamp at first share. Immutable. */
  sharedAt: number;
  /** Soft-delete tombstone; absent/null on live entries. */
  deletedAt?: number | null;
}

/**
 * Per-roster, non-PII PIN index. Stored at
 * `/users/{teacherUid}/rosters/{rosterId}/pin_index/{indexKey}`.
 *
 * Bridges PIN-joining students into the same identity space as SSO
 * (`studentLoginV1`) joiners. The index maps `(period, pin)` → the same
 * HMAC pseudonym uid `studentLoginV1` would mint for the student, so a
 * PIN client can sign in via `pinLoginV1` with a custom token whose uid
 * matches the SSO uid. Result: one student, one response doc per
 * session, regardless of which auth path they took. Closes the
 * mixed-auth duplicate path (Hypothesis E in the attempt-cap fix).
 *
 * Non-PII by design: the doc holds only opaque hashes and ids. PIN
 * values are SpartBoard-internal join codes and don't identify a person
 * without the (private) roster.
 *
 * Index key (`indexKey`):
 *   `${encodeResponseKeySegment(period)}__${encodeResponseKeySegment(pin)}`
 * — same encoder Quiz response docs use, so the shape is consistent
 * across PIN-related collections.
 *
 * Populated by `commitRosterPinIndexV1` (callable, teacher-only). Read
 * via `admin SDK` inside `pinLoginV1` (callable, public). Clients never
 * read or write these docs directly.
 */
export interface RosterPinIndexEntry {
  /** HMAC(STUDENT_PSEUDONYM_HMAC_SECRET, `sid:${classlinkSourcedId}`). */
  pseudonym: string;
  /**
   * The student's ClassLink class `sourcedId`. Written into the minted
   * custom token's `classIds` claim so the student passes
   * `passesStudentClassGateList` on the session's responses.
   */
  classId: string;
  /**
   * ClassLink organization id (from the parent roster's `classlinkOrgId`).
   * Stored on each pin_index entry so `pinLoginV1` can mint the custom
   * token with the right `orgId` claim using a single doc read per
   * roster probe — without it, the function would have to fan out a
   * `collectionGroup('rosters').where('classlinkClassId'…)` lookup on
   * every PIN login (a hot path: every PIN-bridged join). Empty string
   * for rosters whose roster doc is missing the field.
   */
  orgId: string;
  /** Raw period name. Diagnostic only — `indexKey` carries the encoded form. */
  period: string;
  /** Server-time ms of the most recent index rebuild for this entry. */
  updatedAt: number;
}

/**
 * Cross-launch attempt ledger. Stored at the top level
 * `/quiz_attempt_ledger/{ledgerId}` where
 * `ledgerId = ${assignmentId}__${studentUid}` (`assignmentId` = the session id).
 *
 * Per-session response docs reset every launch, so they can't enforce a
 * teacher's "1 attempt" intent across re-launches of the SAME assignment. The
 * ledger sits above the per-launch responses and accumulates a student's
 * completed attempts on ONE assignment — scoped per ASSIGNMENT, NOT per quiz
 * template. Each assignment a teacher builds from the same library quiz gets its
 * own ledger entry, so a student can complete every one of them; the cap only
 * blocks re-attempts of the same assignment.
 *
 * Identity: keyed by the student's auth.uid, which for SSO joiners is the
 * stable HMAC pseudonym minted by `studentLoginV1`. PIN joiners' anonymous
 * auth uids rotate per device, so the ledger only enforces meaningfully for
 * SSO joiners — until Phase 3's `pinLoginV1` unifies the PIN flow onto the
 * same uid space, at which point the ledger covers PIN joiners too without
 * any change to this shape.
 */
export interface QuizAttemptLedger {
  /**
   * The quiz template id (`QuizSession.quizId`). Metadata only — retained for
   * reference/analytics and required by the Firestore rules; NOT part of the
   * ledger key (the key is `${assignmentId}__${studentUid}`).
   */
  quizId: string;
  /** Matches `auth.uid`. Other half of the deterministic ledger key. */
  studentUid: string;
  /**
   * UID of the teacher who owns the quiz. Carried so Firestore rules can
   * authorize the teacher's reset action without a second `get()` to look
   * up the parent quiz; also supports admin-only repair flows.
   */
  teacherUid: string;
  /**
   * Monotonic counter — incremented inside the same transaction that flips
   * a session's response doc to `status: 'completed'`. The teacher reset
   * path (see `removeStudent`) sets this back to 0.
   */
  completedAttempts: number;
  /** Server-time `Date.now()` of the most recent successful completion. */
  lastAttemptAt: number;
  /**
   * Session id of the most recent successful completion. Diagnostic
   * breadcrumb only — never read for enforcement.
   */
  lastSessionId?: string;
}

/** Global admin configuration for the Quiz widget */
export interface QuizGlobalConfig {
  dockDefaults?: Record<string, boolean>;
  buildingDefaults?: Record<string, QuizBuildingConfig>;
}

/** The Review widget runs the same quiz library, so it shares Quiz's config shape. */
export type ReviewConfig = QuizConfig & {
  /** Last Start dialog settings; lives only in `savedWidgetPresets.review`, never on a board. */
  lastLaunch?: ReviewLaunchSettings;
};

/** Widget configuration for the quiz widget (teacher side) */
export interface QuizConfig {
  view: 'manager' | 'import' | 'preview' | 'results' | 'monitor';
  /** Tab within the manager view: library of saved quizzes, in-progress assignments, or archived (inactive) assignments. */
  managerTab?: 'library' | 'banks' | 'active' | 'archive';
  selectedQuizId: string | null;
  selectedQuizTitle: string | null;
  /** Whose library the open quiz is in, so other members of a shared board can find its copy. */
  selectedQuizOwnerUid?: string | null;
  /** A link asked the widget to preview this quiz; cleared once it opens. */
  pendingPreviewQuizId?: string | null;
  /** Assignment currently opened in monitor/results views. */
  activeAssignmentId: string | null;
  /** Session code when a live quiz is running (denormalized from the active assignment for display). */
  activeLiveSessionCode: string | null;
  /** Quiz session ID for viewing historical results */
  resultsSessionId: string | null;
  /** PLC mode: export results to a shared Google Sheet */
  plcMode?: boolean;
  /** URL of the shared Google Sheet for PLC exports */
  plcSheetUrl?: string;
  /** Teacher's display name for the export sheet */
  teacherName?: string;
  /** @deprecated Use periodNames instead. */
  periodName?: string;
  /** Selected class period roster names. */
  periodNames?: string[];
  /** PLC member emails (informational only for v1) */
  plcMemberEmails?: string[];
  /** Whether the live scoreboard sync is enabled during a quiz session */
  liveScoreboardEnabled?: boolean;
  /** Widget ID of the synced scoreboard widget */
  liveScoreboardWidgetId?: string;
  /** Whether to display student names or PINs on the live scoreboard */
  liveScoreboardMode?: 'pin' | 'name';
  /** When to update scores: on quiz completion or after each question */
  liveScoreboardScoring?: 'completion' | 'per-question';
  /** Persisted library grid/list toggle. */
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
  /**
   * Per-quiz memory of the last roster selection in the Assign modal.
   * Pre-selects the picker on re-launch.
   */
  lastRosterIdsByQuizId?: Record<string, string[]>;
  /** Live monitor: hide WHO raised a hand / is idle and show counts only (on = projector-safe default). */
  monitorBoardView?: boolean;
  /** Live monitor roster toolbar: show per-student score pills (off = projector-safe default). */
  monitorShowScores?: boolean;
  /** Live monitor roster toolbar: show tab-switch warning badges. */
  monitorShowTabWarnings?: boolean;
  /** Live monitor roster toolbar: tint rows by proficiency band. */
  monitorShowProficiency?: boolean;
  /** Live monitor roster sort order. */
  monitorSortBy?: 'first' | 'last' | 'status' | 'score';
  /** Live monitor roster filter. */
  monitorFilterBy?: 'all' | 'hi' | 'mid' | 'low' | 'tabs';
  /** Saved markup comment snippets, at most `QUIZ_MARKUP_COMMENTS_MAX`; lives only in `savedWidgetPresets.quiz`, never on a widget. */
  markupComments?: string[];
}

// --- QUIZ ASSIGNMENT TYPES ---

/**
 * Lifecycle state of a quiz assignment.
 * - `active`: the student URL is live and accepting submissions.
 * - `paused`: the student URL is live but submissions are blocked; students see a paused placeholder.
 * - `inactive`: the student URL is dead; existing responses are preserved for review.
 */
export type QuizAssignmentStatus = 'active' | 'paused' | 'inactive';

/**
 * Score-publication visibility level for a quiz assignment.
 *
 * Set by the teacher's "Publish Scores" action on an archived assignment.
 * Controls what each student sees on the `/my-assignments` Completed
 * review screen.
 *
 * - `none`: scores not published. Students see only "submitted".
 * - `score-only`: students see their numeric score (out of total).
 * - `score-and-responses`: students see score + each of their answers
 *   marked correct/incorrect, but not the correct answer.
 * - `score-responses-and-answers`: students see score, their answers
 *   marked correct/incorrect, AND the correct answer for each question.
 *
 * Mirrored to the matching `QuizSession` doc so students can read the
 * level without needing access to the teacher's assignment doc.
 */
export type QuizScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

/**
 * Anti-screenshot protections applied to a student's view of published quiz
 * results. Mirrored from QuizAssignment → QuizSession at publish time so the
 * student app (which only reads sessions) can render protection without
 * needing access to the teacher's assignment doc.
 */
export interface ResultsProtection {
  /** Show a repeating low-opacity overlay with student name + publish timestamp. */
  watermarkEnabled: boolean;
  /** Detect visibility/focus changes and warn → lock student when threshold hit. */
  tabWarningEnabled: boolean;
  /**
   * Number of warnings before lockout. 1–10 inclusive. Only meaningful when
   * `tabWarningEnabled` is true. Defaults to 3 in the UI but persisted
   * explicitly so historical assignments stay accurate after the default changes.
   */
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

/**
 * PLC linkage for a quiz assignment. Present iff the assignment is in PLC
 * mode (the originator opted into "Share with PLC" at create time, or the
 * importer is a member of the originator's PLC). The presence of this
 * sub-object is the canonical predicate — `plcMode` was a separate boolean
 * pre-refactor and is now derived as `!!settings.plc`.
 *
 * All four fields are required-when-present so the type makes the implicit
 * invariant explicit: a PLC-mode assignment always has an id, a name, a
 * sheet URL, and a member-email roster snapshot. Pre-refactor docs that
 * had `plcMode === true` but were missing one of `plcId`/`plcName`/
 * `plcSheetUrl` are degraded-state — the read mapper passes them through
 * WITHOUT a `plc` field, matching the non-PLC code path so downstream
 * consumers don't see partial-PLC objects.
 */
export interface PlcLinkage {
  /**
   * Id of the PLC this assignment is shared with. Used by the importer to
   * decide whether to preserve PLC linkage (member) or strip it and surface
   * a "you're not in this PLC" prompt (non-member).
   */
  id: string;
  /**
   * Display name of the PLC at the time of assignment creation. Snapshotted
   * onto the share doc so the non-member toast can name the PLC even though
   * the importer can't read the live `/plcs/{plcId}` doc (rules block it).
   */
  name: string;
  /** Optional Google Sheet export target; pooled results never depend on it. */
  sheetUrl?: string;
  /** Snapshot of the PLC member emails at create time. */
  memberEmails: string[];
  /**
   * True iff this sheet was created by the system (`createPlcSheetAndShare`)
   * rather than pasted by the teacher. The settings modal uses this to decide
   * whether the "Auto-Generated PLC Sheet" toggle should default ON, including
   * after a PLC peer imports the share. Absent on legacy/manual-paste linkages.
   */
  autoGenerated?: boolean;
}

// === M17 — Individual assignment targeting (A1) ===
// Shared per-student targeting/window/override model, added to all four
// assignment docs (quiz/VA/GL/mini-app) and their paired session docs. See
// docs/plans/shipped/specs/M17-individual-assignments-spec.md §2/§2a for the fan-out
// architecture (Cloud Function `setAssignmentTargetsV1`, `/student_assignments`).

/** A student a teacher can individually target. sourcedId is PII-adjacent — see spec §2a. */
export type StudentTargetRef =
  { kind: 'classlink'; sourcedId: string } | { kind: 'test'; email: string };

/** Embedded rubric snapshot used by per-student rubric overrides. */
export type RubricSnapshot = Rubric;

/** Per-student accommodation override. Never stored on session docs (spec §2a). */
export interface StudentOverride {
  timeMultiplier?: 1.5 | 2 | 'unlimited';
  questionIds?: string[]; // quiz question ids, or Flashcards Check card ids: subset to serve
  /** Quiz only. Values are option TEXT, not ids (teacher-side translated; never the correct answer). */
  hiddenOptionIdsByQuestion?: Record<string, string[]>;
  // quiz only; 'points' means grade this question by raw points, ignoring any rubric
  rubricOverrideByQuestion?: Record<string, RubricSnapshot | 'points'>;
  tabWarningThreshold?: number | 'off'; // quiz and Flashcards Check
  tabAwayLimit?: number | 'off'; // quiz and Flashcards Check; seconds to auto-submit at, or 'off' for no auto-submit
  /** Flashcards Check only: multiple choice shows this many answers instead of 4. */
  answerChoices?: 2 | 3;
  readAloud?: boolean; // quiz only; signed-in students, needs 'quiz-read-aloud'
  /** Block (true) or allow (false) copy, paste and print for this student; absent = the session's rule. */
  blockCopyPaste?: boolean;
  /** Opens Focus mode work outside a school Chrome profile; needs 'require-school-profile'. */
  skipSchoolProfile?: boolean;
  /** Writing only (D22): leaves the right-click spelling menu on. */
  spellingHelp?: boolean;
  /** Quiz and Writing: the student may dictate written answers; needs 'speech-to-text'. */
  speechToText?: boolean;
  openAt?: number;
  closeAt?: number; // per-student window shift (epoch ms)
  /** BCP-47 code, e.g. 'es' | 'so' | 'hmn'. Absent = English. Shape-validated only. */
  language?: string;
  /** Quiz only: serve each question's modified wording where the teacher wrote one. */
  modifiedQuestions?: boolean;
  /** Quiz only, with `modifiedQuestions`: 2 serves Level 2 where written; absent or 1 = Level 1. */
  modificationLevel?: 1 | 2;
  /** Quiz only: teacher-provided supports shown in the student's Supports panel. */
  supports?: QuizSupport[];
  /** Quiz only: takes a printed copy, so never Missing before the scan (`paper-printed-versions`). */
  onPaper?: boolean;
  /** Student app only, never stored: this student's Student versions from `getMyStudentVersionsV1`. */
  studentVersions?: StudentVersionServed;
}

/** A word bank, a link or a Drive file the teacher gives a student during a quiz. */
export type QuizSupport =
  | { kind: 'text'; title: string; text: string }
  | { kind: 'link'; title: string; url: string }
  | { kind: 'drive'; title: string; fileId: string };

/**
 * Server-fan-out pointer doc at `/student_assignments/{studentUid}/items/{assignmentId}`.
 * Written only by the `setAssignmentTargetsV1` Cloud Function. Never queried
 * grouped across assignments per-student (spec §A3 non-goal).
 */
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
  /** Skipped by the teacher: the class channel hides this session for them. */
  excluded?: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * Settings that can be carried between assignments and are shareable in PLCs.
 * These do NOT include the quiz content itself — content is always sourced from the library.
 */
export interface QuizAssignmentSettings {
  /** Free-text label shown in the archive (e.g. "Period 2"). */
  className?: string;
  sessionMode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  /**
   * PLC linkage. Present iff the assignment is "PLC mode" — exporting to
   * a shared Google Sheet for the PLC team. Use `!!settings.plc` as the
   * canonical predicate; pre-refactor flat fields (`plcMode`, `plcSheetUrl`,
   * `plcId`, `plcName`, `plcMemberEmails`) are mapped into this sub-object
   * by `migrateLegacyAssignmentShape` on read.
   */
  plc?: PlcLinkage;
  teacherName?: string;
  /** @deprecated Use periodNames instead. Kept for backwards compat. */
  periodName?: string;
  /** Selected class period roster names. Replaces singular periodName. */
  periodNames?: string[];
  /**
   * Unified roster targeting (new post-unification assignments). Written
   * additively alongside `periodNames` for back-compat: the edit modal
   * derives both fields from the selected rosters on save. Legacy
   * assignments without `rosterIds` continue to read via `periodNames`
   * (and session `classIds`). No backfill of existing assignments.
   */
  rosterIds?: string[];
  /** Session class ids mirrored onto the assignment (e.g. `schoology:<contextId>`); read-only. */
  classIds?: string[];
  /** Display titles for `classIds`, mirrored from the session; read-only. */
  classPeriodByClassId?: Record<string, string>;
  /**
   * Max completed submissions allowed per student. `null`/`undefined` means
   * unlimited (legacy). `1` (default for new assignments) means one-and-done.
   * Enforced at `joinQuizSession` time by checking the student's own existing
   * response doc; teachers can reset a student's attempt by removing them from
   * the live monitor, which deletes the response doc.
   */
  attemptLimit?: number | null;
  /** Optional due date (ms epoch). Absent / null = no due date. PLC-config + board both honor it. */
  dueAt?: number | null;
  /**
   * Whether `dueAt` encodes a chosen time-of-day (set by the date+time picker)
   * vs a legacy/date-only value stored as UTC midnight. Read back by the picker
   * and by the Classroom due-date conversion to choose verbatim-time vs
   * end-of-day. Absent = date-only (legacy/other create paths).
   */
  dueAtHasTime?: boolean;
  /** Per-class due dates by roster id; `dueAt` then holds the earliest. Absent = one shared date. */
  dueAtByRosterId?: Record<string, number>;
  /**
   * Drive file holding the resolved quiz (fixed questions + every pool
   * question with slot points) written at assign time when the quiz has bank
   * slots. `quizDriveFileId` points at the same file so grading needs no
   * special case. Absent on quizzes without banks.
   */
  resolvedDriveFileId?: string;
  /** Drive copy of a quiz without bank slots, saved at assign so later edits don't re-score it. */
  frozenDriveFileId?: string;
}

/**
 * A single instance of a quiz being assigned out. Stored per-teacher at
 * `/users/{teacherUid}/quiz_assignments/{assignmentId}`. The assignment id is
 * also the id of the matching `/quiz_sessions/{sessionId}` document (1:1).
 */
export interface QuizAssignment
  extends
    QuizAssignmentSettings,
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  /** Assignment UUID — also the sessionId. */
  id: string;
  /** Owning widget, written on create. */
  widgetKind?: QuizWidgetKind;
  /** Teacher-side twin of `QuizSession.answerPoints`, so graders know to write per-question points. */
  answerPoints?: boolean;
  /** Teacher-side twin of `QuizSession.extraPickScoring`. */
  extraPickScoring?: boolean;
  /**
   * FIB answer keys translated at assign time, `{ [questionId]: { [locale]: string[] } }`; locale `*` holds answers a teacher accepted for everyone.
   * Teacher-owned only: the session doc is world-readable to students, so it never carries this.
   */
  localizedFibAnswers?: Record<string, Record<string, string[]>>;
  /** Served locales whose FIB answers are graded with typo leniency (an EL student's translation, never the quiz's own language). */
  lenientFibLocales?: string[];
  quizId: string;
  quizTitle: string;
  /** Drive file id of the source quiz so the monitor can hydrate after reload. */
  quizDriveFileId: string;
  /**
   * Compact, teacher-private frozen tag snapshot used by server-side PLC
   * recomputes. It includes resolved bank-pool questions without exposing
   * learning-target metadata in the student session payload.
   */
  questionSnapshot?: Array<{
    id: string;
    targets?: QuestionTargetTag[];
  }>;
  teacherUid: string;
  /** Join code for the student URL. Denormalized from the session doc for archive display. */
  code: string;
  status: QuizAssignmentStatus;
  /** Assigned on paper: no live door; the card offers Import responses instead of Start. */
  paper?: true;
  /** The printed stack an on-paper assignment imports from (`users/{uid}/paper_batches`). */
  paperBatchId?: string;
  /** Set by `importPaperResponsesV1`; publish then writes student pointers (plan Q34). */
  hasPaperResponses?: boolean;
  /** Set by import when any paper sheet carried a written answer box. */
  hasPaperWritten?: boolean;
  /** A device assignment whose written questions print on paper (`paper-written-hybrid`); `paperBatchId` names the stack. */
  writtenOnPaper?: true;
  /** Mirrored on the session: the written questions on that stack. */
  paperWrittenQuestionIds?: string[];
  /** Student seats printed on that stack, set at assign. */
  paperWrittenSeats?: number;
  /** Responses carrying a scan from that stack, recounted by each import. */
  paperWrittenScanned?: number;
  /** Stacks printed for modification groups of this device assignment (`paper-printed-versions`). */
  paperCopyBatchIds?: string[];
  /** Every printed group planned at assign, printed or not. */
  paperCopyGroups?: PaperCopyGroupPlan[];
  /** D37 mode last chosen in Publish Scores; mirrored on the session and cleared on unpublish. */
  writtenReturnMode?: WrittenReturnMode;
  createdAt: number;
  updatedAt: number;
  /**
   * URL of the Google Sheet produced by the teacher's last Results → Export.
   * Persisted so re-entering the Results view after navigating away keeps the
   * "Open Sheet" shortcut instead of reverting to "Export". Export is
   * idempotent (same title ⇒ same sheet) so a stale URL safely regenerates
   * the same sheet if re-exported.
   */
  exportUrl?: string;
  /**
   * Response keys (`getResponseDocKey`) that have already been written to
   * the linked sheet. Powers the "Update Sheet" affordance: the next update
   * appends only the responses NOT in this set, so re-exporting after more
   * students finish doesn't duplicate already-exported rows.
   *
   * Set chosen over a (createdAt, key) cursor because the set is correct
   * even when responses arrive out-of-order (network hiccups, retroactive
   * writes from anonymous students reconnecting), whereas a cursor would
   * silently miss any response with `createdAt < cursor`. The unbounded-
   * growth concern is real but distant: each key is ~15-20 bytes, and the
   * realistic ceiling for a single PLC assignment shared across a team is
   * a few hundred to low thousands of rows — orders of magnitude under
   * Firestore's 1MiB doc limit. If a PLC ever sustains tens of thousands
   * of rows on one assignment, switch this to a separate subcollection or
   * a (createdAt, key) cursor with a deterministic sort order at append
   * time.
   */
  exportedResponseIds?: string[];
  /** Finished attempts per exported response key when the PLC sheet was last written (attempt history). */
  exportedAttempts?: Record<string, number>;
  /**
   * Synchronized-quiz linkage. Present iff the assignment was created
   * from a synced library quiz; mirrored from the source quiz's
   * linkage at assignment-create time rather than re-derived on read,
   * so a later quiz detach can't silently strip the linkage from
   * in-flight assignments.
   *
   * `groupId` points at `/synced_quizzes/{groupId}`. `syncedVersion` is
   * the canonical version reflected in the assignment's session
   * `publicQuestions[]`; `group.version > syncedVersion` flips the
   * assignment card's "Sync" affordance.
   *
   * Modeled as a single optional sub-object so partial states ("group
   * but no version", or vice versa) can't typecheck.
   */
  sync?: QuizAssignmentSyncLinkage;
  /** Frozen at creation from the org-wide `assignment-modes` admin setting.
   *  Mirrors QuizSession.mode. Absent on pre-feature assignments. */
  mode?: AssignmentMode;
  /**
   * Teacher-side twin of `QuizSession.mediaResponseEnabled`, written by the
   * same code path so a sync can tell whether this assignment ever recorded
   * without reading the session doc. Absent means it never did.
   */
  mediaResponseEnabled?: boolean;
  /**
   * Score-publication visibility level. Absent / `'none'` means scores
   * have not been published to students yet. Mirrored to the matching
   * `QuizSession` doc by `publishAssignmentScores`.
   */
  scoreVisibility?: QuizScoreVisibility;
  /**
   * Anti-screenshot protections applied when results are visible to students.
   * `undefined` = no protection (legacy assignments pre-feature). Mirrored to
   * the session doc by `publishAssignmentScores`.
   */
  protection?: ResultsProtection;
  /**
   * Timestamp of the most recent `publishAssignmentScores` call. Used by
   * the archive UI to surface "Published <date>" text on cards whose
   * scores have been shared with students.
   */
  scorePublishedAt?: number;
  /**
   * Set when this assignment is attached to a Google Classroom coursework
   * item via the add-on. Mirrors the matching `QuizSession.classroomAttachment`
   * (written together at attach time). `maxPoints` is the quiz's total point
   * value so pushed grades read identically in Classroom.
   */
  classroomAttachment?: ClassroomAttachmentLink;
  /** Item D part 2 — multi-course attachments (read via getClassroomAttachments). */
  classroomAttachments?: ClassroomAttachmentLink[];
  /** Individual-student targeting mode. Default 'class' — legacy behavior untouched. */
  targetMode?: 'class' | 'students';
  /** Only meaningful when `targetMode === 'students'`. */
  targetStudents?: StudentTargetRef[];
  /** Classes narrowed to picked students, written by `setAssignmentTargetsV1`. */
  studentTargetClassIds?: string[];
  /** Provenance of picked groups (display only); does not drive resolution. */
  targetGroupIds?: string[];
  /** Per-student accommodation overrides, keyed by `StudentTargetRef.sourcedId`/`email`. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** Students skipped at assign time — no pointer doc is written for them. */
  excludedTargets?: StudentTargetRef[];
  /** Same overrides keyed by pseudonym uid (written ONLY by `setAssignmentTargetsV1`)
   *  so teacher-side scoring can match response docs. Owner-read-only doc only —
   *  never mirrored onto a session or any shared surface (spec §2a). */
  overridesByStudentUid?: Record<string, StudentOverride>;
  /** Write-once served language per pseudonym uid; survives a de-target so old work still grades. */
  servedLanguageByStudentUid?: Record<string, string>;
  /** Open/close window (epoch ms). Absent = always open (legacy behavior). */
  openAt?: number | null;
  closeAt?: number | null;
  /** Teacher-only close mark for an assignment with no `periodAccess` (ASSIGNED_TAB D24). */
  closedAt?: number | null;
  /** Set by Move to Finished (ASSIGNED_TAB D5): Done while ended, whatever its grading. */
  doneAt?: number | null;
  /** Last Resume or Assigned tab open of a single line (ASSIGNED_TAB D11). */
  openedAt?: number | null;
  /**
   * Count of student-target refs the most recent `setAssignmentTargetsV1`
   * call couldn't add (PII-free — a plain number, no names). Persisted so
   * the "N skipped" list-row marker survives a reload; the toast with names
   * shown at assign time is ephemeral only.
   */
  targetSkippedCount?: number;
  /** Individually-targeted refs removed via the hub (M17 §5 D3). Kept so a
   *  removed-but-submitted student's row still renders (marked "removed")
   *  in the D2 roster instead of vanishing. Pruned only when the underlying
   *  response is deleted; never grows past `targetSkippedCount`-scale lists. */
  removedStudentRefs?: StudentTargetRef[];
}

/** See `QuizAssignment.sync`. */
export interface QuizAssignmentSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

/**
 * Synchronized canonical quiz shared by multiple PLC peers, stored at
 * `/synced_quizzes/{groupId}`.
 *
 * This is the source-of-truth for synced-mode shares. Each peer's local
 * `quiz_metadata` carries `syncGroupId` referencing this doc; the Drive-
 * resident JSON acts as an editing canvas + cached replica. When any peer
 * saves an edit, the editor runs a Firestore transaction that increments
 * `version`, writes the new `questions` + `title`, and stamps `updatedBy`.
 * Other peers' `onSnapshot` listeners fire and the library card surfaces a
 * "Sync available" pill.
 *
 * Last-write-wins on content; the transaction's monotonic `version`
 * increment serializes concurrent saves. Participants are added/removed via
 * the `joinSyncedQuizGroup` / `leaveSyncedQuizGroup` Cloud Functions so
 * Firestore rules can keep client writes scoped to existing participants.
 */
export interface SyncedQuizGroup {
  /** Group id (Firestore doc id). */
  id: string;
  /**
   * Monotonically increasing version. Bumped inside a Firestore transaction
   * on every content write so peers can detect divergence without diffing
   * questions. Initial value is `1` at create time.
   */
  version: number;
  title: string;
  questions: QuizQuestion[];
  /** Stimuli referenced by `questions[].stimulusIds`. Absent on legacy groups. */
  stimuli?: QuizStimulus[];
  /** Mirrors `QuizData.paperSheetStimuli`, so every member prints the same sheet. */
  paperSheetStimuli?: PaperSheetStimulus[];
  /** Mirrors `QuizData.language`. */
  language?: string;
  /** Mirrors `QuizData.bankSlots`; slots resolve through `syncGroupId` for peers. */
  bankSlots?: QuizBankSlot[];
  /** Mirrors `QuizData.order`. */
  order?: QuizOrderEntry[];
  /** Mirrors `QuizData.sections`. */
  sections?: QuizSection[];
  /** Behavior settings authored in the editor; synced to PLC members. */
  behavior?: QuizBehaviorSettings;
  /**
   * Whole translation sidecars by BCP-47 code, carried on the group doc because
   * a peer cannot read the author's `drive.file`-scoped sidecars (plan §11 PR5).
   */
  translations?: Record<string, QuizTranslation>;
  /**
   * Roster of participating teachers. Keyed by Firebase Auth uid → metadata.
   * Modified only by the Cloud Function paths so the rules-side write check
   * can be a simple `auth.uid in resource.data.participants` predicate.
   */
  participants: Record<string, { joinedAt: number }>;
  /**
   * Optional PLC linkage. Populated when the originating share was generated
   * from a PLC-mode assignment. Reserved for downstream PLC notification
   * routing (so stale-content alerts can be scoped to the right PLC inbox);
   * no behavior consumes this field today.
   */
  plcId?: string;
  createdAt: number;
  updatedAt: number;
  /** Auth uid of whoever last published an edit (for participant attribution). */
  updatedBy: string;
  /** Set when this is a District library item's canonical: read-only for teachers, written by site admins. */
  districtItemId?: string;
}

/**
 * Shared-assignment document stored at `/shared_assignments/{shareId}`.
 * Unlike a shared quiz, this carries assignment settings (including the PLC
 * sheet URL) so another teacher can paste the link and get both the library
 * quiz and a preconfigured, paused assignment in one step.
 */
export interface SharedQuizAssignment {
  /** Shared-doc id (Firestore auto-id). */
  id: string;
  /** Inlined quiz data so the importer can copy it into their own library. */
  title: string;
  questions: QuizQuestion[];
  /** Stimuli referenced by `questions[].stimulusIds`. Absent on legacy shares. */
  stimuli?: QuizStimulus[];
  /** Mirrors `QuizData.language`. */
  language?: string;
  /** Printable stimuli, sections and bank draws; absent on older shares. */
  paperSheetStimuli?: PaperSheetStimulus[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  bankSlots?: QuizBankSlot[];
  /** Banks the slots draw from, inlined; see `utils/quizShareContent.ts`. */
  banks?: (Pick<
    QuestionBankData,
    'id' | 'title' | 'questions' | 'stimuli' | 'targets'
  > & { key: string })[];
  createdAt: number;
  updatedAt: number;
  assignmentSettings: QuizAssignmentSettings;
  /** Original author's UID. */
  originalAuthor: string;
  sharedAt: number;
  /**
   * If present, this share offers a "Sync" import option that joins the
   * importer to the named synced group. The inlined `questions[]` above is
   * still the source of truth for "Make a copy" imports and as a bootstrap
   * snapshot for the synced importer's initial Drive write.
   *
   * Absent on legacy share docs and on shares explicitly published as
   * copy-only — the import-mode picker only appears when this is set.
   */
  syncGroupId?: string;
}

/**
 * Synchronized canonical Video Activity shared by multiple PLC peers, stored
 * at `/synced_video_activities/{groupId}`. Counterpart to `SyncedQuizGroup`.
 *
 * Each peer's local `video_activity_metadata` carries `sync.groupId`
 * referencing this doc; the Drive-resident JSON acts as an editing canvas +
 * cached replica. Edits run inside a Firestore transaction that increments
 * `version`, writes the new `questions`/`title`/`youtubeUrl`, and stamps
 * `updatedBy`. Other peers' `onSnapshot` listeners surface a "Sync available"
 * pill on the library card.
 *
 * Last-write-wins on content; the monotonic `version` increment serializes
 * concurrent saves. Participants are added/removed via the
 * `joinSyncedVideoActivityGroup` / `leaveSyncedVideoActivityGroup` Cloud
 * Functions so Firestore rules can keep client writes scoped to existing
 * participants.
 */
export interface SyncedVideoActivityGroup {
  /** Group id (Firestore doc id). */
  id: string;
  /**
   * Monotonically increasing version. Bumped inside a Firestore transaction
   * on every content write. Initial value is `1` at create time.
   */
  version: number;
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  /** Behavior settings authored in the editor; synced to PLC members. */
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  /** Always written by current clients (possibly empty); absent on docs that predate synced playback. */
  notes?: VideoActivityNote[];
  /**
   * Roster of participating teachers. Keyed by Firebase Auth uid → metadata.
   * Modified only by the Cloud Function paths so the rules-side write check
   * can be a simple `auth.uid in resource.data.participants` predicate.
   */
  participants: Record<string, { joinedAt: number }>;
  /** Optional PLC linkage for downstream notification routing. */
  plcId?: string;
  createdAt: number;
  updatedAt: number;
  /** Auth uid of whoever last published an edit. */
  updatedBy: string;
}

/**
 * A single bounded version-history snapshot of a synced group's PRE-edit
 * content, stored at `/synced_quizzes/{groupId}/versions/{versionId}` and
 * `/synced_video_activities/{groupId}/versions/{versionId}` (PRD §5.1, §3.10,
 * Decision 5.1).
 *
 * Snapshots are written fire-and-forget by the publish path AFTER the
 * canonical transaction commits, so versioning never blocks (or fails) a
 * publish. The collection is pruned to the newest `VERSION_HISTORY_LIMIT`
 * (10) on each write; a server-side GC handles any further trimming.
 * "Restore version" copies a snapshot's `content` back to canonical via the
 * normal version-precondition publish path, which bumps `version`.
 *
 * `content` is the discriminated payload — a quiz snapshot carries the quiz
 * shape (`title` + `questions` + optional `behavior`), a video-activity
 * snapshot additionally carries `youtubeUrl`. The `version` field records the
 * canonical version this snapshot's content represented at capture time.
 *
 * Identity is immutable: the doc is create-only from the client; no update or
 * delete is permitted (GC is server-side via the Admin SDK).
 */
export interface PlcQuizVersionContent {
  title: string;
  questions: QuizQuestion[];
  /** Present when the snapshotted quiz carried stimuli. */
  stimuli?: QuizStimulus[];
  /** Present when the snapshotted quiz carried paper answer-sheet stimuli. */
  paperSheetStimuli?: PaperSheetStimulus[];
  /** Mirrors `QuizData.language`. */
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
  /** Absent on snapshots taken before synced playback; restore then keeps the canonical clip and notes. */
  notes?: VideoActivityNote[];
}

/**
 * Generic version snapshot shape, parameterized by the canonical content it
 * captures. `SyncedQuizVersionSnapshot` and `SyncedVideoActivityVersionSnapshot`
 * are the two concrete forms; `SyncedVersionSnapshot` is the union the rules +
 * restore path discriminate over (a quiz snapshot has no `youtubeUrl`; a VA
 * snapshot does).
 */
export interface PlcVersionSnapshot<
  TContent = PlcQuizVersionContent | PlcVideoActivityVersionContent,
> {
  /** The canonical `version` this snapshot's content represented. */
  version: number;
  /** The pre-edit content captured at snapshot time (discriminated by shape). */
  content: TContent;
  /** Auth uid of whoever published the edit that produced this snapshot. */
  savedBy: string;
  /** Wall-clock millis the snapshot was written. */
  savedAt: number;
}

export type SyncedQuizVersionSnapshot =
  PlcVersionSnapshot<PlcQuizVersionContent>;
export type SyncedVideoActivityVersionSnapshot =
  PlcVersionSnapshot<PlcVideoActivityVersionContent>;
export type SyncedVersionSnapshot =
  SyncedQuizVersionSnapshot | SyncedVideoActivityVersionSnapshot;

/**
 * Shared-assignment document stored at
 * `/shared_video_activity_assignments/{shareId}`. Counterpart to
 * `SharedQuizAssignment` — kept in a parallel collection rather than mixed
 * into `/shared_assignments` so the existing quiz-only `originalAuthor`-
 * gated rules don't need a `kind` discriminator.
 */
export interface SharedVideoActivityAssignment {
  /** Shared-doc id (Firestore auto-id). */
  id: string;
  /** Inlined activity data so the importer can copy it into their own library. */
  title: string;
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  questions: VideoActivityQuestion[];
  createdAt: number;
  updatedAt: number;
  assignmentSettings: VideoActivityAssignmentSettings;
  /** Original author's UID. */
  originalAuthor: string;
  sharedAt: number;
  /**
   * If present, this share offers a "Sync" import option that joins the
   * importer to the named synced group. Absent on copy-only shares.
   */
  syncGroupId?: string;
}

// --- VIDEO ACTIVITY TYPES ---

/**
 * Question types supported by the Video Activity widget. Distinct from
 * `QuizQuestionType` — VA introduces `'MA'` (multi-answer / "select all
 * that apply") and does not surface Matching or Ordering, which don't
 * map cleanly to a video-cue-point pause.
 */
export type VideoActivityQuestionType = 'MC' | 'FIB' | 'MA' | 'SA';

/**
 * A question tied to a specific timestamp in a YouTube video.
 *
 * Storage shape per `type`:
 *   - `MC`:  `correctAnswer` is the correct option text;
 *            `incorrectAnswers` are distractors.
 *   - `FIB`: `correctAnswer` is the canonical accepted answer;
 *            `acceptableVariants` (optional) is a list of additional
 *            accepted forms (e.g. ["color", "colour"]).
 *   - `MA`:  `correctAnswer` is `|`-encoded correct selections
 *            ("opt1|opt2|opt3"); `incorrectAnswers` are the distractor
 *            options shown alongside. Mirrors the Matching/Ordering
 *            convention so the wire format stays uniform.
 *   - `SA`:  short answer; `correctAnswer` is `''` and the teacher marks it.
 *
 * Inherits `points?` and `allowPartialCredit?` from `QuizQuestion`. MA
 * uses `allowPartialCredit` to score (|correct ∩ given| − |given − correct|)
 * / |correct| × points; without partial credit the question is all-or-nothing.
 */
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
  /** Seconds into the video when this question should trigger. */
  timestamp: number;
  /**
   * FIB only — additional accepted answers beyond `correctAnswer`. Each
   * variant is normalized (whitespace + case collapsed) before comparison
   * via `normalizeAnswer`. Empty/missing = the canonical answer is the
   * only accepted form.
   */
  acceptableVariants?: string[];
  /** A picture with the prompt, stored in the teacher's Drive (IMPORT.md D32). */
  imageDriveFileId?: string;
};

/** Student-safe VA question on the session doc; the key lives in `key/answers`. */
export interface VideoActivityPublicQuestion {
  id: string;
  timestamp: number;
  text: string;
  type: VideoActivityQuestionType;
  /** MC/MA choices, correct and incorrect mixed in random order. */
  options?: string[];
  imageDriveFileId?: string;
}

/** Server grading of one VA answer (`checkVideoActivityAnswerV1`). */
export interface VideoActivityCheckResult {
  /** Null when right and wrong is hidden from this student. */
  isCorrect: boolean | null;
  /** Canonical key for feedback; MA selections are `|`-joined. */
  correctAnswer: string;
}

/** Part of the video students watch, in seconds; a missing end plays to the end. */
export interface VideoActivityClip {
  start?: number;
  end?: number;
}

/** A stop that pauses the video on text, with nothing to answer and no score. */
export interface VideoActivityNote {
  id: string;
  /** Seconds into the video. */
  timestamp: number;
  text: string;
  imageDriveFileId?: string;
}

/** Full video activity data stored in Google Drive as JSON. */
export interface VideoActivityData {
  id: string;
  title: string;
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  /** Where Import got this activity (IMPORT.md D7); teacher only. */
  importedFrom?: ImportAttribution;
  /** Total video duration in seconds, populated after the first player load. */
  videoDuration?: number;
  questions: VideoActivityQuestion[];
  createdAt: number;
  updatedAt: number;
}

/**
 * See `VideoActivityMetadata.sync`. Mirrors `QuizMetadataSyncLinkage`:
 * present iff the activity participates in a `/synced_video_activities/{groupId}`
 * group. Both fields are required or neither is present so the type forbids
 * partial states.
 */
export interface VideoActivityMetadataSyncLinkage {
  /** Doc id under `/synced_video_activities/{groupId}`. */
  groupId: string;
  /**
   * The `version` of the canonical group doc this local Drive replica was
   * last reconciled with. Used as a stale-detector against the canonical's
   * live `version`.
   */
  lastSyncedVersion: number;
}

/** Lightweight metadata stored in Firestore (avoids Drive API on every list). */
export interface VideoActivityMetadata {
  id: string;
  title: string;
  /** Set by the Claude connector until the teacher opens the editor (utils/claudeReview.ts). */
  claudeReviewPendingAt?: number | null;
  youtubeUrl: string;
  driveFileId: string;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
  /** Optional manual ordering index for drag-reorder in the Library view. */
  order?: number;
  /**
   * Optional folder assignment (Wave 3). `null` or missing = root.
   * Refers to a folder id in `/users/{userId}/video_activity_folders/{folderId}`.
   */
  folderId?: string | null;
  /**
   * Optional sync-group linkage for PR3 PLC sharing. Present iff this
   * activity participates in a synced group. Mirrors `QuizMetadata.sync`.
   */
  sync?: VideoActivityMetadataSyncLinkage;
  /** Behavior settings authored in the editor; synced to PLC members. */
  behavior?: VideoActivityBehaviorSettings;
}

export type VideoActivityView = 'manager' | 'create' | 'results' | 'monitor';

/** Widget configuration for the video activity widget (teacher side). */
export interface VideoActivityConfig {
  view: VideoActivityView;
  selectedActivityId: string | null;
  selectedActivityTitle: string | null;
  /** Whose library the open activity is in, so other members of a shared board can find its copy. */
  selectedActivityOwnerUid?: string | null;
  /** Session ID for the currently viewed results session. */
  resultsSessionId: string | null;
  /** Default settings for sessions created via this widget */
  autoPlay?: boolean;
  requireCorrectAnswer?: boolean;
  allowSkipping?: boolean;
  /** Persisted library grid/list toggle. */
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
  /**
   * Per-activity memory of the last roster selection in the Assign modal.
   * Pre-selects the picker on re-launch.
   */
  lastRosterIdsByActivityId?: Record<string, string[]>;
}

/**
 * Player-behavior controls that the student-side VideoPlayer reads directly.
 * Captured at assignment-create time and mirrored onto the session doc so the
 * student client can enforce them without a teacher round-trip.
 */
export interface VideoActivitySessionSettings {
  autoPlay: boolean;
  /**
   * Legacy "rewind to section start on incorrect answer" flag. New code
   * prefers `VideoActivitySessionOptions.rewindOnIncorrectSeconds`. When that
   * field is absent, `requireCorrectAnswer === true` is interpreted as
   * "rewind to the previous question's timestamp" (the historical behavior).
   */
  requireCorrectAnswer: boolean;
  allowSkipping: boolean;
}

/**
 * Score-visibility levels mirroring `QuizAssignment.scoreVisibility`. Controls
 * what the student sees on the post-completion screen.
 */
export type VideoActivityScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

/**
 * Assignment-policy options for a Video Activity session. Distinct from
 * `VideoActivitySessionSettings` (player behavior) — these are the
 * security/feedback/scoring knobs that mirror the Quiz toggle group.
 */
export interface VideoActivitySessionOptions extends BaseSessionOptions {
  /**
   * Hard cap on the number of times the student may attempt the activity
   * (one increment per `completedAttempts` bump). null/undefined = unlimited.
   * Compared against `VideoActivityResponse.completedAttempts`, which is a
   * single counter — not per-question.
   */
  attemptLimit?: number | null;
  /** Exits before auto-submit (1-10) or 'off'; absent = 3. */
  tabWarningThreshold?: number | 'off';
  /**
   * Seconds to rewind on a wrong submission. 0 / undefined = no rewind. When
   * set and > 0, supersedes the legacy `requireCorrectAnswer` rewind-to-
   * section-start behavior.
   */
  rewindOnIncorrectSeconds?: number;
  /** Points to deduct per incorrect submission. 0 / undefined = no penalty. */
  pointPenaltyOnIncorrect?: number;
  /** Controls how much of the result the student sees post-completion. */
  scoreVisibility?: VideoActivityScoreVisibility;
  /** Optional due date (ms epoch). Absent / null = no due date. */
  dueAt?: number | null;
  /** Whether `dueAt` encodes a chosen time-of-day vs a legacy date-only epoch. */
  dueAtHasTime?: boolean;
  /** Stamped by assigns that carry their own rules; only then does the player honor shuffle, right/wrong and reveal answer. */
  answerRulesSet?: boolean;
  /** Each student's tab accommodations apply; sessions made before this shipped lack it. */
  studentTabRules?: boolean;
}

/** VA counterpart of QuizBehaviorSettings. */
export interface VideoActivityBehaviorSettings {
  sessionMode: Exclude<QuizSessionMode, 'game'>;
  sessionOptions: Omit<
    VideoActivitySessionOptions,
    'attemptLimit' | 'dueAt' | 'dueAtHasTime' | 'answerRulesSet'
  >;
  attemptLimit: number | null;
}

export interface GlobalVideoActivity extends VideoActivityMetadata {
  /** Building IDs this activity is assigned to; empty array = all buildings */
  buildings?: string[];
}

export interface VideoActivityGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

/**
 * A Firestore session document giving students access to an activity.
 * Stored at /video_activity_sessions/{sessionId}
 */
export type VideoActivitySessionStatus = 'waiting' | 'active' | 'ended';

export type VideoActivitySessionMode = 'student' | 'teacher';

/** Teacher-paced pacing state on the session doc (docs/plans/shipped/VA_TEACHER_PACED.md §4.1). */
export interface VideoActivityLiveState {
  /** null while the video plays or in the lobby. */
  currentQuestionId: string | null;
  questionPhase: 'open' | 'closed';
  resultsShown: boolean;
  answerRevealed: boolean;
  /** The open question's key while revealed; live students never get it from the server. */
  revealedAnswer?: string | null;
  /** Questions the class was asked; the score denominator. */
  askedQuestionIds: string[];
  /** Questions the teacher scrubbed past; not asked, not scored. */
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
  youtubeUrl: string;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  /**
   * Keyed questions. Empty on stored docs that carry `publicQuestions`; teacher
   * code reads the key via `useVideoActivityKeyQuestions`.
   */
  questions: VideoActivityQuestion[];
  /** Student-facing projection with no answer key. Absent on legacy docs. */
  publicQuestions?: VideoActivityPublicQuestion[];
  /** Per-period sessions keep publicQuestions in `content/questions`; the session copy stays empty. */
  questionsInContent?: boolean;
  /** Session-level player-behavior controls configured at assignment time. */
  settings?: VideoActivitySessionSettings;
  /**
   * Assignment-policy options (security, feedback, attempt limits, scoring).
   * Mirrors QuizSession.sessionOptions. Absent on pre-PR1 sessions.
   */
  sessionOptions?: VideoActivitySessionOptions;
  /** 'waiting' is the teacher-paced lobby before Start. */
  status: VideoActivitySessionStatus;
  /** Absent means 'student' (self-paced); 'teacher' is a live, board-paced session. */
  sessionMode?: VideoActivitySessionMode;
  /** Board pacing state; present only when sessionMode is 'teacher'. */
  live?: VideoActivityLiveState;
  /**
   * Roster PINs allowed to join. Teacher sets this when assigning to a class.
   * Empty array means any PIN is accepted.
   */
  allowedPins: string[];
  /** Teacher's `anonymous-join` access at create time; false hides PIN join. Absent = allowed. */
  allowAnonymousJoin?: boolean;
  createdAt: number;
  endedAt?: number;
  /** Optional Unix timestamp when the session link expires. */
  expiresAt?: number;
  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  /**
   * Multi-class ClassLink target list. ClassLink-authenticated students whose
   * token `classIds` claim overlaps this list see the session on their
   * `/my-assignments` page; Firestore rules (`passesStudentClassGateList`)
   * enforce the class gate. An empty/missing list preserves the classic
   * PIN-only flow.
   */
  classIds?: string[];
  /**
   * Optional class-period names (typically local roster names) available for
   * students to choose from after entering their PIN. When present and > 1,
   * the student app shows a post-PIN picker and writes the chosen value to
   * the response's `classPeriod` field. Mirrors the QuizSession pattern.
   */
  periodNames?: string[];
  /**
   * Roster IDs backing this session (unified targeting). `classIds` above is
   * derived from these rosters' `classlinkClassId` metadata.
   */
  rosterIds?: string[];
  /** Classes taken off this assignment; their students' work is hidden until re-added. */
  removedClasses?: { classIds: string[]; periodNames: string[] };
  /**
   * Optional map of ClassLink `classId` → period name. Lets the SSO join
   * path resolve the joining student's period without prompting them.
   * Mirrors `QuizSession.classPeriodByClassId`.
   */
  classPeriodByClassId?: Record<string, string>;
  /**
   * Frozen at creation from the org-wide `assignment-modes` admin setting.
   * Determines whether students see a tracked Share link (`'view-only'`) or
   * the full assignment experience (`'submissions'`). Absent on pre-feature
   * sessions; consumers must default to `'submissions'`.
   */
  mode?: AssignmentMode;
  /**
   * Map of question id → revealed correct answer string. Populated by the
   * teacher's Publish Scores flow (PR3) when the chosen `scoreVisibility`
   * level reveals correct answers to students. Absent until publish runs.
   * Mirrors `QuizSession.revealedAnswers`.
   */
  revealedAnswers?: Record<string, string>;
  /** Results protection from the class publish; cleared on unpublish. */
  protection?: ResultsProtection;
  /**
   * Optional sync-group linkage. Mirrors `QuizSession.sync`. Set when the
   * assignment was created from (or imported as) a synced share so peer
   * edits to the canonical group flow through to this session on next
   * teacher sync-pull.
   */
  sync?: VideoActivitySessionSyncLinkage;
  /**
   * Mirror of `VideoActivityAssignmentSettings.scoreVisibility`. Authoritative
   * for what the student sees on the post-completion screen. Absent /
   * `'none'` means the teacher hasn't published scores yet — student-side
   * UI must hide percentages/correct counts in that case (matches Quiz
   * `'none'` semantics).
   */
  scoreVisibility?: VideoActivityScoreVisibility;
  /** Server-set timestamp for when scores were published. */
  scorePublishedAt?: number;
  /**
   * Set when this assignment is attached to a Google Classroom coursework item
   * via the add-on. Drives the "Push grades to Google Classroom" action in the
   * VA Results view. `maxPoints` is the activity's total point value (the grade
   * scale) so a pushed grade reads identically in Classroom. Mirrors the
   * matching `VideoActivityAssignment.classroomAttachment` and the Quiz pattern.
   */
  classroomAttachment?: ClassroomAttachmentLink;
  /** Item D part 2 — multi-course attachments (read via getClassroomAttachments). */
  classroomAttachments?: ClassroomAttachmentLink[];
  /**
   * True once a Schoology LTI student has launched this session carrying an
   * NRPS membership endpoint (set server-side). Signals the monitor/results to
   * resolve Schoology student names on-read via `ltiResolveNamesForAssignmentV1`
   * (`kind: 'va'`). Mirrors `QuizSession.ltiNrps`. No PII — a routing flag.
   */
  ltiNrps?: boolean;
  /**
   * Schoology LTI resource-link linkage, captured server-side on the first
   * student launch. Drives the "Push to Schoology" action in the VA Results
   * view. Mirrors `QuizSession.ltiAttachment`.
   */
  ltiAttachment?: LtiAttachmentLink;
  /** Set by the server once SpartBoard made a Schoology gradebook column for this assignment (SCHOOLOGY_TOOL_COLUMNS.md D5). */
  ltiToolColumn?: boolean;
  /** Mirrors `VideoActivityAssignment.openAt`/`closeAt`. Absent = always open. */
  openAt?: number | null;
  closeAt?: number | null;
  /** Mirrors `VideoActivityAssignment.dueAt` — display-only metadata within the
   *  open/close window; read by class-wide students on /my-assignments,
   *  which sources due dates from this session doc, not the archive row. */
  dueAt?: number | null;
  /** Each class's own due date by class id, when the classes differ. */
  dueAtByClassId?: Record<string, number>;
  /** True when this assignment used per-student targeting (spec §2a). Class
   *  channel drops these client-side; not a security boundary. */
  individualTargeting?: boolean;
}

/** Per-session sync linkage to `/synced_video_activities/{groupId}`. */
export interface VideoActivitySessionSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

/** A single answer submitted by a student for a video activity question. */
export interface VideoActivityAnswer {
  questionId: string;
  answer: string;
  /** Server-check verdict for the student's own summary; teacher views and Publish re-grade from the key. */
  isCorrect?: boolean;
  answeredAt: number;
}

/**
 * Per-student response document in Firestore.
 *
 * Document ID format mirrors the Quiz pattern:
 *   - SSO students:         {auth.uid}            (stable identity)
 *   - Anonymous PIN joiners: pin-{period}-{pin}    (deterministic, period-scoped)
 *
 * The deterministic anon key prevents two students with the same PIN in
 * different periods from colliding, and lets the response doc be addressed
 * server-side without prior knowledge of the auth UID.
 *
 * Stored at /video_activity_sessions/{sessionId}/responses/{responseKey}
 */
export interface VideoActivityResponse extends StaffResponseFields {
  /**
   * The Firestore doc key under /responses. Populated at read time by the
   * teacher hook from snapshot.doc.id; never persisted as a field. Callers
   * should use this (rather than `studentUid`) when targeting a specific
   * response doc, since the key may be pin-derived for anonymous joiners.
   * Mirrors `QuizResponse._responseKey`.
   */
  _responseKey?: string;
  /** Roster PIN — present for anonymous joiners, absent on SSO joiners. */
  pin?: string;
  /**
   * Self-typed name. Optional from PR1 onward — the student app no longer
   * collects a name. Pre-PR1 archived responses still carry one; the Results
   * UI prefers `useAssignmentPseudonyms` for display so legacy values remain
   * harmless.
   */
  name?: string;
  /** Firebase auth UID of the student who created this response. Used for Firestore ownership rules. */
  studentUid: string;
  joinedAt: number;
  answers: VideoActivityAnswer[];
  /** Answers the check callable recorded, by question id; students can't write it. */
  checkedAnswers?: Record<string, { answer?: string; attempt?: number }>;
  completedAt: number | null;
  /** Server-written at completion (functions/src/quizTurnIn.ts); read through `trustedTurnInMs`. */
  turnIn?: TurnInStamp;
  score: number | null;
  /** Which class period the student selected when joining (multi-class support). */
  classPeriod?: string;
  /** The `periodAccess` key this student joined under; set once at join on per-period sessions. */
  classId?: string;
  /** Count of tab/focus losses while the activity is in progress. Append-only at the rules layer. */
  tabSwitchWarnings?: number;
  /** One entry per exit (capped at `TAB_EXITS_MAX`); `tabSwitchWarnings` stays the count. */
  tabExits?: TabExit[];
  /**
   * Number of completed activity attempts. Used to enforce
   * `VideoActivitySessionOptions.attemptLimit`. Initialized to 0 at create
   * time and incremented on each completion. Append-only at the rules layer
   * (a student can only write a value `>=` the existing one). Mirrors
   * `QuizResponse.completedAttempts`.
   */
  completedAttempts?: number;
  /**
   * Per-attempt correctness flag, set by the teacher-side score-publish
   * flow. **Semantics for VA are intentionally left to the publisher in
   * PR1b** — the publish UI will choose between "all questions correct"
   * vs "score >= threshold" and write the resulting boolean here. Until
   * then this field is always absent on VA responses; UI consumers must
   * tolerate `undefined`. Mirrors `QuizResponse.isCorrect`.
   */
  isCorrect?: boolean;
  /**
   * Server-published score visibility for the response. Set when the teacher
   * publishes scores; mirrors `VideoActivityScoreVisibility`.
   */
  scoreVisibility?: VideoActivityScoreVisibility;
  /**
   * True when a teacher has manually unlocked an auto-submitted or
   * attempt-limit-locked response so the student can resume. The hook
   * preserves `answers` on rejoin and the student-side visibility handler
   * skips the warning modal — any further tab-switch finalizes immediately.
   */
  unlocked?: boolean;
  /** Client timestamp (ms) when the teacher unlocked the attempt. */
  unlockedAt?: number;
  /** Per-student results publication; absent = follows the class. Teacher-written only. */
  resultsOverride?: QuizResultsOverride;
  /** Results-view tab-away count; students only raise it, the teacher's unlock lowers it. */
  resultsTabWarnings?: number;
  /** True once `resultsTabWarnings` reaches the protection threshold. */
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
  /** Teacher marks for short-answer questions, keyed by question id. Teacher-written only. */
  grading?: Record<string, WrittenAnswerGrade>;
  /** Set when the last publish kept right/wrong off `answers`, so the student sees only `score`. */
  verdictsWithheld?: boolean;
}

/**
 * Cross-launch attempt ledger for Video Activity. Mirrors
 * `QuizAttemptLedger` exactly — see that type's docs for the rationale.
 * Stored at `/video_activity_attempt_ledger/{ledgerId}` where
 * `ledgerId = ${assignmentId}__${studentUid}` (`assignmentId` = the session id):
 * scoped per ASSIGNMENT, not per activity template.
 */
export interface VideoActivityAttemptLedger {
  /**
   * The activity template id (`VideoActivitySession.activityId`). Metadata only
   * — required by the Firestore rules; NOT part of the ledger key.
   */
  activityId: string;
  /** Matches `auth.uid`. */
  studentUid: string;
  /** UID of the teacher who owns the activity. */
  teacherUid: string;
  /** Monotonic counter; reset to 0 by the teacher's removeStudent action. */
  completedAttempts: number;
  /** Server-time `Date.now()` of the most recent successful completion. */
  lastAttemptAt: number;
  /** Diagnostic breadcrumb — most recent session id; not used for enforcement. */
  lastSessionId?: string;
}

/** Which part of a building's Student Discourse set shows. */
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
  createdAt: number; // Used for midnight auto-expiry
  lastUpdated: number;
  displayCount: number;
  autoStartTimer?: boolean; // Nexus connection
  externalTrigger?: number; // Nexus connection
  styling: {
    fontFamily: string;
    themeColor: string;
    animation: 'slide' | 'fade' | 'none';
  };
  /** Set only inside a substitute share, from the share's names file. */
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
  icon: string; // Lucide icon key
  color: string; // Tailwind color class
  gradeLevels: string[]; // e.g., ["K", "1", "2"]
  isLocked: boolean; // Teachers cannot edit/delete
  widgets: Omit<WidgetData, 'id'>[]; // The snapshot of widget states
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
  startDate: string; // ISO date string
  eventDate: string; // ISO date string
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

// --- SPECIALIST SCHEDULE TYPES ---

export interface SpecialistScheduleItem {
  id: string;
  startTime: string; // HH:mm
  endTime?: string; // HH:mm
  task: string;
  linkedWidgets?: WidgetType[];
  /** Warn this many minutes before the block ends; needs an end time. */
  warning?: ScheduleItemWarning;
}

export interface SpecialistScheduleRecurringItem extends SpecialistScheduleItem {
  type: 'daily' | 'weekly';
  dayOfWeek?: number; // 0-6 (Sunday-Saturday), only for 'weekly'
}

export interface SpecialistScheduleCycleDay {
  dayNumber: number; // 1 to cycleLength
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
  label?: string; // e.g., "+5"
}

export interface NumberLineConfig {
  min: number;
  max: number;
  step: number; // e.g., 1, 0.5, 10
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
  // Optional at building level; NumberLineConfig requires non-null arrays but buildings can leave these unset.
  markers?: NumberLineMarker[];
  jumps?: NumberLineJump[];
};

export interface NumberLineGlobalConfig {
  buildingDefaults?: Record<string, BuildingNumberLineDefaults>;
}

export type SpecialistScheduleRotationMode = 'calendar' | 'blocks';

export interface SpecialistScheduleBuildingConfig {
  /** Number of days/blocks in the rotation (admin-configurable). */
  cycleLength: number;
  /** 'calendar' counts marked school days; 'blocks' uses explicit date ranges. Legacy docs omit it (10 => blocks). */
  rotationMode?: SpecialistScheduleRotationMode;
  /** Optional at runtime: docs written before this field existed omit it. */
  startDate?: string; // YYYY-MM-DD
  /** List of dates (YYYY-MM-DD) that are school days and should count in the rotation. */
  schoolDays: string[];
  /** Custom label for "Day" (e.g., "Day" for Schumann, "Block" for Intermediate) */
  dayLabel?: string;
  /** Custom names for each day in the cycle (e.g., { 1: "Day 1", 2: "Music Day" }) */
  customDayNames?: Record<number, string>;
  /** Explicit date blocks for block-range rotation (e.g. Intermediate School) */
  blocks?: { dayNumber: number; startDate: string; endDate: string }[];
  /** Predefined specialist options for this building (e.g., ["🎵 Music", "👟 PE"]) */
  specialistOptions?: string[];
}

export interface SpecialistScheduleGlobalConfig {
  /** Building ID -> Config */
  buildingDefaults: Record<string, SpecialistScheduleBuildingConfig>;
  dockDefaults?: Record<string, boolean>;
}

export interface SpecialistScheduleConfig {
  /** The specific specialist class name for this teacher (e.g., "3A", "Mrs. Smith's Class") */
  specialistClass?: string;
  /** Mapping of Day Number (1-based) to its schedule items. */
  cycleDays: SpecialistScheduleCycleDay[];
  /** Items that repeat every day or on specific days of the week */
  recurringItems?: SpecialistScheduleRecurringItem[];
  /** Block warnings already fired, item id to YYYY-MM-DD, so each fires once a day. */
  warningsFired?: Record<string, string>;
  warningAlert?: ScheduleWarningAlert;
  fontFamily?: string;
  fontColor?: string;
  textSizePreset?: TextSizePreset;
  cardColor?: string;
  cardOpacity?: number;
}

export interface NextUpSession {
  id: string; // widgetId
  teacherUid: string;
  sessionName: string;
  activeDriveFileId: string;
  isActive: boolean;
  createdAt: number;
  lastUpdated: number;
  buildingId?: string; // For default settings
  /** The teacher tab that moves joins into the queue. */
  drainLease?: NextUpDrainLease;
  /** The owner's board the widget sits on; a copy of the widget on another board is not bound. */
  boardId?: string;
  /** Set outside Orono only. */
  orgId?: string;
}

export interface NextUpDrainLease {
  clientId: string;
  seq: number;
}

// Music widget types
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
  /** Predefined genre tag for the station */
  genre?: MusicGenre;
  /**
   * Building IDs this station is visible to.
   * Empty array or undefined means visible to all buildings.
   */
  buildingIds?: string[];
}

/**
 * Music widget audio source.
 * - `curated` — pick from admin-managed stations (`global_music_stations`).
 * - `personal` — teacher's own Spotify account (requires OAuth connection;
 *   full playback requires Spotify Premium, free accounts fall back to embed).
 */
export type MusicSource = 'curated' | 'personal';

/** A YouTube song a teacher saved to their own Music list (`users/{uid}/music_stations`). */
export interface MySong {
  id: string;
  title: string;
  channel: string;
  /** Always the canonical `https://www.youtube.com/watch?v={id}` form. */
  url: string;
  thumbnail: string;
  createdAt: number;
}

export interface MusicConfig {
  stationId: string;
  syncWithTimeTool?: boolean;
  /** Timer widget on this board that sync follows; the board's first Timer when absent or removed. */
  linkedTimerId?: string;
  bgColor?: string;
  textColor?: string;
  /** Widget display layout */
  layout?: MusicLayout;
  /** Audio source — defaults to 'curated' for backward compatibility. */
  source?: MusicSource;
  /**
   * Personal Spotify resource URL or URI to play when `source === 'personal'`.
   * Supports https://open.spotify.com/{track|album|playlist}/{id} or
   * spotify:{type}:{id}. Validated at play-time via `parseSpotifyResource`.
   */
  personalSpotifyUrl?: string;
  /** Human-readable label for the personal selection (track/album/playlist name). */
  personalSpotifyLabel?: string;
  /** Optional thumbnail for the personal selection. */
  personalSpotifyThumbnail?: string;
  /** Copy of the teacher's own song picked in `stationId`, so shared and sub boards can still play it. */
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
  defaultNodes: Record<string, string>; // Map of node keys to default text
  fontFamily?: GlobalFontFamily;
}

export interface GraphicOrganizerBuildingConfig {
  templates: GraphicOrganizerTemplate[];
}

/**
 * Per-building appearance/content defaults that pre-seed a new GraphicOrganizer
 * instance for a teacher in that building. Distinct from `buildings` above,
 * which stores admin-authored custom templates. Applied by
 * `getAdminBuildingConfig()` between the widget defaults and explicit overrides.
 */
export interface BuildingGraphicOrganizerDefaults {
  buildingId: string;
  /**
   * Built-in layout to pre-select as the default template. Only the five
   * built-in layouts are admin-defaultable; per-building custom template ids
   * are intentionally excluded (the admin validator restricts to this enum).
   */
  templateType?: GraphicOrganizerLayoutType;
  /**
   * Stored in the shared `TypographySettings` value space — a `FONTS` id such
   * as `'font-sans'` / `'font-mono'`. The `'global'` sentinel (inherit from the
   * dashboard) is represented by absence/`undefined`, never the literal string.
   * Seeds `GraphicOrganizerConfig.fontFamily`, decoded at render via
   * `getFontClass()` (same prefixed space Stations / Need-Do-Put-Then use).
   */
  fontFamily?: string;
  cardColor?: string;
  cardOpacity?: number;
  // NOTE: no `fontColor` — GraphicOrganizer's Appearance tab exposes a
  // fontColor picker via the shared TypographySettings primitive, but
  // GraphicOrganizer/Widget.tsx renders node text with hardcoded slate colors
  // and never reads `config.fontColor`. Seeding it here would set a value the
  // widget never consumes (same dead-control situation handled for ConceptWeb).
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
  isRevealed: boolean; // Synced to Firebase: Triggers the 3D flip on all screens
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
  // Accepts `font-*` ids (TypographySettings) and bare GlobalFontFamily values; getFontClass normalizes both.
  fontFamily?: string;
  defaultCardColor?: string;
  defaultCardBackColor?: string;
  activeDriveFileId?: string | null;
  setName?: string;
}

export interface ConceptNode {
  id: string;
  text: string;
  x: number; // X position as a percentage of container
  y: number; // Y position as a percentage of container
  width?: number; // Width as a percentage of container
  height?: number; // Height as a percentage of container
  bgColor?: string;
}

export interface ConceptEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string; // e.g., "causes", "eats"
  lineStyle: 'solid' | 'dashed';
}

export interface ConceptWebConfig {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  fontFamily?: GlobalFontFamily;
  defaultNodeWidth?: number; // Width as a percentage of container
  defaultNodeHeight?: number; // Height as a percentage of container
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
  // NOTE: `ConceptWebConfig.fontColor` exists (written by the shared
  // TypographySettings panel) but ConceptWeb's widget renders node text with
  // a hardcoded `text-slate-800` and never reads it — so there is no
  // per-building `fontColor` default here (it would be a dead control).
}

export interface ConceptWebGlobalConfig {
  buildingDefaults: Record<string, BuildingConceptWebDefaults>;
}

export interface SyntaxToken {
  id: string;
  value: string; // the word, punctuation, or math operator
  color?: string;
  isMasked: boolean; // Renders as a blank underscore if true
}

export interface SyntaxFramerConfig {
  mode: 'text' | 'math'; // Math mode adds an equation-style font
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
  xPct: number; // Use percentages so pins stay anchored if the widget scales
  yPct: number;
  title: string;
  detailText: string;
  icon: 'search' | 'info' | 'question' | 'star';
  isViewed: boolean; // Syncs state so teachers know which ones they've covered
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

// --- GUIDED LEARNING WIDGET TYPES ---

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

/**
 * Score-visibility levels for a Guided Learning assignment. Structurally
 * identical to {@link QuizScoreVisibility} and
 * {@link VideoActivityScoreVisibility} so the shared `PublishScoresModal`
 * picker works across all three widgets.
 */
export type GuidedLearningScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

export interface GuidedLearningQuestion {
  type: GuidedLearningQuestionType;
  text: string;
  /** MC options (includes the correct answer) */
  choices?: string[];
  /** MC correct answer — never sent to students */
  correctAnswer?: string;
  /** Matching pairs — correct pairings */
  matchingPairs?: { left: string; right: string }[];
  /** Sorting items in the correct order */
  sortingItems?: string[];
}

export interface GuidedLearningStep {
  id: string;
  /** % position on image (0–100) */
  xPct: number;
  yPct: number;
  /** Which image in set.imageUrls this step belongs to */
  imageIndex: number;
  label?: string;
  interactionType: GuidedLearningInteractionType;
  /**
   * @deprecated Read-only legacy field kept for back-compat. New writes use
   * `hotspotAlwaysHidden`. Reads still honor this when the new field is
   * absent so existing sets keep working without migration.
   */
  hideStepNumber?: boolean;
  /**
   * When true, this hotspot's marker is never rendered in the player. The
   * underlying image region is still clickable in explore mode, so this is
   * for "find the click zone yourself" exercises where the visual marker
   * would give the answer away. Default false.
   */
  hotspotAlwaysHidden?: boolean;
  /** Overlay style for pan-zoom/spotlight interactions */
  showOverlay?: GuidedLearningOverlayType;
  /** Tooltip anchor relative to hotspot (default 'auto') */
  tooltipPosition?: 'above' | 'below' | 'left' | 'right' | 'auto';
  /** Distance in px from hotspot to tooltip edge (default 16) */
  tooltipOffset?: number;
  /** Content for text-popover and tooltip */
  text?: string;
  /** Firebase Storage URL for audio */
  audioUrl?: string;
  audioStoragePath?: string;
  /** YouTube/external URL or Firebase Storage URL for video */
  videoUrl?: string;
  videoStoragePath?: string;
  /** Zoom scale for pan-zoom interaction (default 2.5) */
  panZoomScale?: number;
  /** Spotlight radius as % of image min-dimension (schemaVersion 2; legacy sets: % of container cqmin) — default 25 */
  spotlightRadius?: number;
  /** Banner color tone for banner overlay (default 'blue') */
  bannerTone?: 'blue' | 'red' | 'neutral';
  question?: GuidedLearningQuestion;
  /** Learning-target tags on a question step; teacher-only, never mirrored to `publicSteps`. */
  targets?: QuestionTargetTag[];
  /** Seconds before auto-advance in guided mode */
  autoAdvanceDuration?: number;
  /** Click zone / spotlight / zoom focus. Absent = default circle centred on xPct/yPct. */
  region?: GuidedLearningRegion;
  /** Absent = auto placement. Present = callout box centre pinned in image-%. */
  calloutPin?: GuidedLearningCalloutPin;
  /** Callout width, % of stage width (10-95). Absent = auto width. */
  calloutWidthPct?: number;
  /** Callout text and padding scale, 0.75-2. Absent = 1. */
  calloutScale?: number;
  /** Callout colour preset. Absent = 'dark'. */
  calloutTone?: GuidedLearningCalloutTone;
  /** Callout text alignment. Absent = 'left'. */
  calloutAlign?: GuidedLearningCalloutAlign;
  /** Explicit callout box in image-%, top-left origin; overrides pin, width, scale and tooltip position. */
  calloutBox?: GuidedLearningCalloutBox;
  /** Watch-mode demonstration override; absent = cursor goes to region centre. */
  cursor?: GuidedLearningStepCursor;
  /** Narration track: generated TTS or the author's recorded voice. */
  narration?: GuidedLearningNarration;
  /** Live-tour binding. Teacher-only: never mirrored to public steps. */
  tour?: GuidedLearningTourBinding;
  /** Web-tour binding (a set with `surface: 'web'`); such a step has no `tour`. */
  web?: WebTourBinding;
  /** Message step in a `surface: 'web'` set (cross-site X9): text only, has no `web`. */
  message?: true;
  /** AI-drafted text the author has not yet edited or marked reviewed. Editor-only. */
  aiDraft?: boolean;
}

export interface GuidedLearningRegion {
  shape: 'rect' | 'ellipse' | 'polygon';
  /** Bounding-box size as % of image width / height, centred on xPct/yPct. */
  wPct: number;
  hPct: number;
  /** rect only: corner radius as % of the shorter side (0–50). */
  cornerPct?: number;
  /** polygon only: 3–24 vertices in image-%. The bbox fields and xPct/yPct are derived from them. */
  points?: { x: number; y: number }[];
}

export interface GuidedLearningCalloutPin {
  xPct: number;
  yPct: number;
}

/** All four fields are image-%; x/y may fall outside 0-100 so a box can sit in the letterbox. */
export interface GuidedLearningCalloutBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

/** Callout colour presets; stored as an enum, never a free colour. */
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

/** Student-safe narration: playback fields only. */
export type GuidedLearningPublicNarration = Pick<
  GuidedLearningNarration,
  'url' | 'voice' | 'durationMs'
>;

export type GuidedLearningTourAction =
  'click' | 'observe' | 'toggle' | 'select' | 'type' | 'drag' | 'resize';

/** Where a live tour plays; absent = 'spartboard'. */
export type GuidedLearningTourSurface = 'spartboard' | 'web';

/** A web tour step that only shows words: no `web` binding, never played against a page. */
export type WebTourMessageStep = GuidedLearningStep & {
  message: true;
  web?: undefined;
};

/** A hint for the tip only; the extension never performs it. */
export type WebTourAction = 'observe' | 'click' | 'type' | 'select';

/** One frame on the way from the top document to the target. */
export interface WebTourFrame {
  /** The frame's address as origin plus path, ids replaced by `*`. */
  urlPattern: string;
  /** Position among its parent document's frames. */
  index: number;
}

/** Clues that find a web step's target, tried role+name, then text, then css. */
export interface WebTourLocator {
  role?: string;
  name?: string;
  text?: string;
  /** Short CSS path. */
  css?: string;
  /** Frames from the top document down; absent = the top document. */
  frames?: WebTourFrame[];
  /** Viewport box when recorded, as fractions 0-1; breaks ties, never matches alone. */
  box?: { x: number; y: number; w: number; h: number };
  /** Nearest heading or field label text above the control. */
  heading?: string;
  /** The page's `document.title` when recorded; context only, never scored. */
  pageTitle?: string;
  attrs?: WebTourStableAttrs;
}

/** Attributes sites keep stable across builds; `href` is a path with ids as `*`. */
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

/** A web step's picture in web_tour_pictures/{setId}/; read through the Storage SDK, never a download URL. */
export interface WebTourPicture {
  path: string;
  w: number;
  h: number;
  /** Where the target sits in this picture, as 0-1 of its width and height; absent on older recordings. */
  target?: { x: number; y: number; w: number; h: number };
  /** The picture's width in CSS pixels when captured, so previews draw the tour to scale. */
  cssW?: number;
  /** The uncropped capture it was cut from, for re-cropping; editor only, never published or played. */
  original?: WebTourOriginalPicture;
  /** Arrows, boxes and numbers drawn over the picture; never baked into the file. */
  markup?: TourMarkupShape[];
}

/** A step's uncropped capture and where its picture sits in it, as 0-1 of the capture. */
export interface WebTourOriginalPicture {
  path: string;
  w: number;
  h: number;
  crop: { x: number; y: number; w: number; h: number };
}

/** A markup shape over a step picture; coordinates are 0-1 of the picture. */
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

/** What a web step condition tests: its own target on the page, or the page address. */
export type WebTourCondition =
  { kind: 'target' } | { kind: 'url'; pattern: string };

/** A web-tour step's target; the step's `label` and `text` are its tip. */
export interface WebTourBinding {
  /** Origin plus path, ids replaced by `*`. */
  urlPattern: string;
  locator: WebTourLocator;
  action: WebTourAction;
  picture?: WebTourPicture;
  /** The admin's private note for Claude; never played or published. */
  note?: string;
  /** Claude's question when it couldn't tell why the step happens; editor only, never published. */
  claudeQuestion?: string;
  /** Played only when this holds: its target shows up, or the page address matches; absent = always. */
  showWhen?: WebTourCondition;
  /** Moves on when this holds instead of at the learner's action: the target goes away, or the address matches. */
  doneWhen?: WebTourCondition;
  /** The https page Go and a start on this step open; absent = the address guessed from `urlPattern`. */
  openUrl?: string;
  /** Lights every control like the recorded one, and the learner may pick any of them. */
  pickAny?: true;
  /** A check stops here for the author to press or skip; absent = decided from the control's name. Never published. */
  noPress?: boolean;
  /** What a check types or chooses here; never a password, never published. */
  checkValue?: string;
  /** Claude added the step from written clues instead of a recording; never published. */
  written?: true;
}

export interface WebTourStudentDataCheck {
  by: string;
  at: number;
  sig: string;
}

/** How a check run found a step's target (C12): only `found` passes. */
export type WebTourCheckResult = 'found' | 'weak' | 'ambiguous' | 'none';

/** The draft's last check run; `sig` fingerprints the targets it played. */
export interface WebTourCheckRun {
  by: string;
  at: number;
  sig: string;
  /** By step id; a step the run never reached has none. */
  results: Record<string, WebTourCheckResult>;
  /** Weak steps the admin confirmed are the right element: step id to the `fixKey` of the locator confirmed. */
  accepted?: Record<string, string>;
}

/** Better clues the extension found for a step that missed or played weak (C14); the admin accepts or dismisses them. */
export interface WebTourSuggestion {
  locator: WebTourLocator;
  source: 'admin' | 'check' | 'teacher';
  /** Runs that suggested these clues. */
  count: number;
  at: number;
  /** Fingerprint of the step's clues it would replace; a changed step hides it. */
  base: string;
}

export interface GuidedLearningTourBinding {
  /** TOUR_ANCHORS key */
  anchor: string;
  fallback?: { role: string; name: string };
  /** observe = learner presses Next; toggle, select and type complete like click until Autopilot performs them; drag and resize move on once the widget moved or changed size. */
  action: GuidedLearningTourAction;
  /** toggle: target state; select: option value; type: text Autopilot enters. */
  value?: boolean | string;
  /** Guided autopilot demonstrates, then waits for the teacher; absent = the anchor's `destructive` default. */
  teacherMustClick?: boolean;
  /** Widget-scoped anchors: which tour widget slot the anchor belongs to. */
  slot?: number;
  /** This step's action opens a widget, placed at this layout. */
  spawns?: TourWidgetLayout;
  /** Recorded moves of slotted widgets, applied when this step starts. */
  layoutKeyframes?: TourLayoutKeyframe[];
  /** Unmapped-anchor queue fingerprint for an untagged recorded click; cleared on rebind. */
  unmapped?: string;
  /** Optional picture of the control; never decides whether a step shows or can be edited. */
  thumbnail?: GuidedLearningTourThumbnail;
  /** The board this step starts from; a jump straight here loads it instead of replaying earlier steps. */
  start?: TourStepStart;
  /** Played only when every condition holds when the tour starts; absent = always. */
  showWhen?: TourConditionRef[];
  /** Waits for this fact instead of moving on at its own click; the teacher can skip it. */
  doneWhen?: TourDoneFact;
}

/** A step's starting board: widget places and the material open in an editor. */
export interface TourStepStart {
  layouts: TourWidgetLayout[];
  open?: TourOpenMaterial;
}

/** A tour material open in the editor of the widget in `slot`. */
export interface TourOpenMaterial {
  materialId: string;
  slot: number;
  /** Content of a material the tour made earlier, so a jump here can recreate it. */
  content?: TourMaterialContent;
}

export type TourMaterialKind =
  'quiz' | 'video-activity' | 'guided-learning' | 'mini-app' | 'activity-wall';

/** A library item's library entry and full content, as its widget stores them. */
export interface TourMaterialContent {
  meta: Record<string, unknown>;
  data: Record<string, unknown>;
}

/** sample: a copy kept in the tour; teacher: one of theirs, picked at start; created: made during the tour. */
export type TourMaterialSource = 'sample' | 'teacher' | 'created';

/** A library item a live tour works on. */
export interface TourMaterial {
  id: string;
  kind: TourMaterialKind;
  source: TourMaterialSource;
  label: string;
  /** sample: the copied item, and the author's item it came from. */
  sample?: TourMaterialContent & { fromId: string; title: string };
}

/** A step's picture; `anchor` differing from the binding's anchor marks it stale. */
export interface GuidedLearningTourThumbnail {
  url: string;
  anchor: string;
  w: number;
  h: number;
  /** Where the control sits in the picture, as 0-1 of its width and height; absent on older pictures. */
  target?: { x: number; y: number; w: number; h: number };
}

/** A widget's recorded place on the board; `slot` is its stable index within the tour. */
export interface TourWidgetLayout {
  slot: number;
  type: WidgetType;
  xProp: number;
  yProp: number;
  wProp: number;
  hProp: number;
  aspectRatio?: number;
  /** APPEARANCE_CONFIG_KEYS only; content never travels with a tour. */
  appearance?: Record<string, unknown>;
}

export type TourLayoutKeyframe = Pick<
  TourWidgetLayout,
  'slot' | 'xProp' | 'yProp' | 'wProp' | 'hProp'
>;

/** Watch-mode pacing. 'calm' multiplies step durations by 1.3; absent = 'standard'. */
export type GuidedLearningWatchPace = 'calm' | 'standard';

/**
 * Playback-range trim for a video slide, in seconds from the start of the
 * file. Invariant: `0 <= start < end <= duration` (enforced by the editor
 * trim UI; the player additionally clamps against the loaded metadata).
 */
export interface GuidedLearningVideoTrim {
  start: number;
  end: number;
}

/** Full set data stored in Google Drive as JSON */
export interface GuidedLearningSet {
  id: string;
  /** Absent/1 = legacy semantics (per-step zoom reset, container-relative spotlight); 2+ = zoom persistence + image-relative spotlight; 3 adds regions, pinned callouts and narration. */
  schemaVersion?: number;
  title: string;
  description?: string;
  /** Firebase Storage URLs for one or more activity images */
  imageUrls: string[];
  imagePaths?: string[];
  /** Drive file ids of this personal set's slides; mirrored to the metadata doc. */
  driveFileIds?: string[];
  /** Slide URL → its 400px Storage thumbnail URL; slides without one use the full image. */
  slideThumbnails?: Record<string, string>;
  /**
   * Per-slide media kind aligned by index with `imageUrls`. `'video'` slides
   * (uploaded MP4/WebM or screen recordings) render in a muted looping
   * `<video>` element; `'image'` covers static images and animated GIFs.
   * Missing array or missing entries = `'image'`, so legacy sets need no
   * migration. Only persisted when at least one slide is a video.
   */
  imageKinds?: ('image' | 'video')[];
  /**
   * Per-slide playback-range trim aligned by index with `imageUrls`. Only
   * meaningful for `'video'` slides: the player seeks to `start` and loops
   * back when playback reaches `end` (seconds). Non-destructive — the full
   * file stays in Storage, so trims can be adjusted later without
   * re-recording. `null`/missing entries = play the whole video. Only
   * persisted when at least one slide has a trim.
   */
  videoTrims?: (GuidedLearningVideoTrim | null)[];
  steps: GuidedLearningStep[];
  mode: GuidedLearningMode;
  createdAt: number;
  updatedAt: number;
  /** Admin-created building-level sets stored in Firestore, not Drive */
  isBuilding?: boolean;
  /** Building set owned by the Help Center: edited in Admin Settings, hidden from the library. */
  helpCenter?: boolean;
  authorUid?: string;
  /** The author's display name, kept beside `authorUid` so a list can show it without a lookup. */
  authorName?: string;
  /** Who saved the tour last, written on every web tour save. */
  updatedByUid?: string;
  updatedByName?: string;
  /** The `updatedAt` of that person's save; a later Claude edit leaves it behind. */
  updatedByAt?: number;
  /**
   * Hotspot pulse animation for the player. Default `'consistent'` (matches
   * pre-feature behavior — a continuous breathing pulse). `'reminder'` does
   * a brief wiggle every ~6s and stays still otherwise. `'off'` removes the
   * pulse entirely. All variants honor `prefers-reduced-motion`.
   */
  hotspotPulse?: 'consistent' | 'reminder' | 'off';
  /**
   * Image-to-image transition style when the player switches between
   * images. Default `'none'` (instant swap — pre-feature behavior).
   * `'slide'` moves the new image in from the right while the previous
   * image exits to the left. `'fade'` cross-dissolves the two. All
   * variants honor `prefers-reduced-motion`.
   */
  imageTransition?: 'none' | 'slide' | 'fade';
  /**
   * When true, the student start screen replaces the default mode/step
   * subtitle with a custom message and changes the Start button label
   * to "Get started". The message lives in `welcomeMessage`. Falsy =
   * default behavior (mode + step count subtitle).
   */
  welcomeEnabled?: boolean;
  /**
   * Custom welcome message displayed on the student start screen when
   * `welcomeEnabled` is true. Newlines are preserved. Empty/whitespace
   * strings fall back to the default subtitle even when the toggle is
   * on, so an enabled-but-empty welcome doesn't render an empty card.
   */
  welcomeMessage?: string;
  /** Welcome screen image, above the message; Storage or Drive URL. */
  welcomeImageUrl?: string;
  /** Alt text for `welcomeImageUrl`; absent = decorative. */
  welcomeImageAlt?: string;
  watchPace?: GuidedLearningWatchPace;
  /** Live tour prerequisites. Teacher-only: never mirrored to sessions. */
  tourSetup?: {
    widgets: WidgetType[];
    /** Recorded setup widget layouts; absent = default placement. */
    layouts?: TourWidgetLayout[];
    /** Play on the teacher's board as-is; absent = hide their widgets and add fresh ones. */
    useTeacherBoard?: true;
    /** A tour-mode set starts with Autopilot on (what `mode: 'guided'` did before tours had a mode). */
    autopilot?: true;
    /** Library items the tour works on; absent = a tour from before materials, which runs on real items. */
    materials?: TourMaterial[];
    /** Listed on Getting Started only when every condition holds; absent = always. */
    showWhen?: TourConditionRef[];
  };
  /** Stamped on every building-set save: true for tour mode or when any step has a live-tour binding. */
  hasLiveTour?: boolean;
  /** Tour sets only: 'web' plays on other websites through the Chrome extension; absent = 'spartboard'. */
  surface?: GuidedLearningTourSurface;
  /** Web tours: the admin confirmed no private data in the pictures; `sig` fingerprints which pictures. */
  webPicturesChecked?: WebTourStudentDataCheck;
  /** Web tours: what the tour explains, for Claude; never published. */
  webGoal?: string;
  /** Web tours: the https page the tour opens on; absent = the first step's page. */
  webStartUrl?: string;
  /** Web tours: the last Check tour run, which Publish needs passing for these targets (C13). */
  webTourChecked?: WebTourCheckRun;
  /** Web tours: suggested fixes from check runs, by step id; never published. */
  webSuggestions?: Record<string, WebTourSuggestion>;
  /** Web tours: the fingerprint of the fix the admin dismissed, by step id; never published. */
  webFixDismissed?: Record<string, string>;
  /** Web tours: pictures a Claude step-list revision still needs, kept until `until` (X18); never published. */
  webRevisionPictures?: WebTourRevisionPicture[];
}

/** A picture path a stored Claude revision of a web tour references, and when that revision expires (ms). */
export interface WebTourRevisionPicture {
  path: string;
  until: number;
}

/** A live tour's notes for Claude and last editor playtest, at building_guided_learning/{setId}/review/current; admins only. */
export interface TourReview {
  tourNote?: TourReviewNote;
  /** By step id. */
  stepNotes?: Record<string, TourReviewNote>;
  playtest?: TourPlaytest;
}

/** A note an admin leaves for Claude to act on in its finish pass (LIVE_TOUR_CONSISTENT_START.md C10). */
export interface TourReviewNote {
  text: string;
  /** Email of the admin who wrote it. */
  by: string;
  at: number;
}

export type TourPlaytestResult = 'found' | 'missing' | 'left' | 'not-reached';

/** What each step did the last time an admin played the tour in the editor (C9). */
export interface TourPlaytest {
  at: number;
  /** Email of the admin who played it. */
  by: string;
  /** tourPlaytestKey() of the steps it ran, so a later change marks it stale. */
  fingerprint: string;
  steps: { stepId: string; result: TourPlaytestResult }[];
}

/** Lightweight metadata stored in Firestore (avoids Drive API on every list) */
export interface GuidedLearningSetMetadata {
  id: string;
  title: string;
  description?: string;
  stepCount: number;
  mode: GuidedLearningMode;
  /** Firebase Storage URL used as thumbnail */
  imageUrl: string;
  driveFileId: string;
  createdAt: number;
  updatedAt: number;
  /** Storage paths of slides this set owns; read by the slide GC function on delete. */
  imagePaths?: string[];
  /** Drive file ids of this set's slides; read by the client when the set is deleted. */
  driveFileIds?: string[];
  /**
   * Optional manual sort order, written by the Library "Manual order" reorder
   * flow. Omitted for sets that have never been manually reordered.
   */
  order?: number;
  /**
   * Optional folder assignment (Wave 3). `null` or missing = root.
   * Refers to a folder id in `/users/{userId}/guided_learning_folders/{folderId}`.
   */
  folderId?: string | null;
  /** Set when the Claude connector last saved this set (functions/src/mcp/glTools.ts). */
  claudeEditedAt?: number;
  /** Claude made or changed this set and the teacher hasn't opened it since. */
  claudeReviewPendingAt?: number;
  /** Copied into the Help Center while students had it open; removed once none do (H5). */
  movedToHelpCenterAt?: number;
}

/** Library entry for a building set, written only by the glBuildingIndexMirror function. */
export interface GuidedLearningBuildingSetIndex {
  id: string;
  title: string;
  description: string | null;
  stepCount: number;
  mode: GuidedLearningMode;
  /** First non-video slide URL, or '' */
  thumbnail: string;
  createdAt: number;
  updatedAt: number;
  hasLiveTour: boolean;
  /** From the set's `helpCenter: true` flag. */
  isHelpCenter: boolean;
  folderId: string | null;
  order: number | null;
  /** The set's district outside Orono; Orono's sets carry none. */
  orgId?: string;
}

/**
 * Student-safe step — no answer keys.
 * Choices/pairs/items are pre-shuffled before writing to session doc.
 */
export interface GuidedLearningPublicStep {
  id: string;
  xPct: number;
  yPct: number;
  imageIndex: number;
  label?: string;
  interactionType: GuidedLearningInteractionType;
  /** @deprecated Legacy back-compat read; new writes use `hotspotAlwaysHidden`. */
  hideStepNumber?: boolean;
  /** Mirrors `GuidedLearningStep.hotspotAlwaysHidden`. */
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
    /** MC: all choices pre-shuffled (correct identity not marked) */
    choices?: string[];
    /** Matching: left side (prompt), pre-shuffled */
    matchingLeft?: string[];
    /** Matching: right side (definitions), pre-shuffled */
    matchingRight?: string[];
    /** Sorting: items pre-shuffled */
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

/** Firestore session document granting student access to an experience */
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
  /**
   * Mirrors `GuidedLearningSet.imageKinds` so the student player knows which
   * slides are videos. Missing = all slides are images (legacy sessions).
   */
  imageKinds?: ('image' | 'video')[];
  /**
   * Mirrors `GuidedLearningSet.videoTrims` so the student player honors
   * per-slide playback ranges. Missing = play full videos (legacy sessions).
   */
  videoTrims?: (GuidedLearningVideoTrim | null)[];
  /** Student-safe steps (no answer keys) */
  publicSteps: GuidedLearningPublicStep[];
  /** Per-period sessions keep steps and slides in `content/steps`; the session copies stay empty. */
  stepsInContent?: boolean;
  teacherUid: string;
  createdAt: number;
  expiresAt?: number;
  // ─── ClassLink target class (Phase 3C, Phase 5A multi-class) ───────────────
  /**
   * @deprecated Phase 5A — retained only for transitional compatibility.
   * Populated to `classIds[0]` when `classIds` is non-empty so older clients
   * and pre-migration Firestore rules keep working. Prefer `classIds`.
   */
  classId?: string;
  /**
   * Multi-class ClassLink target list. ClassLink-authenticated students whose
   * token `classIds` claim overlaps this list see the session on their
   * `/my-assignments` page; Firestore rules (`passesStudentClassGateList`)
   * enforce the class gate. An empty/missing list preserves the classic
   * join-link flow.
   */
  classIds?: string[];
  /**
   * Optional class-period names (typically local roster names) available for
   * students to choose from after entering their PIN. When present and > 1,
   * the student app shows a post-PIN picker and writes the chosen value to
   * the response's `classPeriod` field. Mirrors the QuizSession pattern.
   */
  periodNames?: string[];
  /**
   * Roster IDs backing this session (unified targeting). `classIds` above is
   * derived from these rosters' `classlinkClassId` metadata.
   */
  rosterIds?: string[];
  /** Classes taken off this assignment; their students' work is hidden until re-added. */
  removedClasses?: { classIds: string[]; periodNames: string[] };
  /**
   * Frozen at creation from the org-wide `assignment-modes` admin setting.
   * Determines whether students see a tracked Share link (`'view-only'`) or
   * the full assignment experience (`'submissions'`). Absent on pre-feature
   * sessions; consumers must default to `'submissions'`.
   *
   * NOTE: The GL session's own `mode` field is already in use (play-mode
   * — structured / guided / explore), so the assignment mode lives under
   * `assignmentMode` here. Quiz, Video Activity, and Mini App store it as
   * `mode`.
   */
  assignmentMode?: AssignmentMode;
  /** Mirrors `GuidedLearningSet.schemaVersion` so the student player applies matching semantics. */
  schemaVersion?: number;
  /** Mirrors `GuidedLearningSet.hotspotPulse` so the student app sees it. */
  hotspotPulse?: 'consistent' | 'reminder' | 'off';
  /** Mirrors `GuidedLearningSet.imageTransition`. */
  imageTransition?: 'none' | 'slide' | 'fade';
  /** Mirrors `GuidedLearningSet.welcomeEnabled`. */
  welcomeEnabled?: boolean;
  /** Mirrors `GuidedLearningSet.welcomeMessage`. */
  welcomeMessage?: string;
  /** Mirrors `GuidedLearningSet.welcomeImageUrl`. */
  welcomeImageUrl?: string;
  /** Mirrors `GuidedLearningSet.welcomeImageAlt`. */
  welcomeImageAlt?: string;
  /** Mirrors `GuidedLearningSet.watchPace`. */
  watchPace?: GuidedLearningWatchPace;
  /** Set on every new session; unmarked sessions predate progress tracking, so Results shows them as not tracked. */
  playerV2?: boolean;
  /**
   * Mirror of {@link GuidedLearningAssignment.scoreVisibility} for the
   * student-facing `/my-assignments` Completed review screen. Absent /
   * `'none'` ⇒ the student app shows the "Ask your teacher" placeholder
   * instead of the score/Trophy screen. Realtime via `onSnapshot`, so
   * teacher unpublish propagates instantly.
   */
  scoreVisibility?: GuidedLearningScoreVisibility;
  /**
   * Canonical correct answer per step, keyed by `stepId`. Populated only
   * when `scoreVisibility === 'score-responses-and-answers'`; cleared
   * (via `deleteField`) on unpublish so unpublished sessions never leak
   * answer keys to the client.
   */
  revealedAnswers?: Record<string, string>;
  /** Results protection from the class publish; cleared on unpublish. */
  protection?: ResultsProtection;
  /** Mirrors `GuidedLearningAssignment.openAt`/`closeAt`. Absent = always open. */
  openAt?: number | null;
  closeAt?: number | null;
  /** Mirrors `GuidedLearningAssignment.dueAt` — display metadata only. */
  dueAt?: number | null;
  /** Each class's own due date by class id, when the classes differ. */
  dueAtByClassId?: Record<string, number>;
  /** True when this assignment used per-student targeting (spec §2a). Class
   *  channel drops these client-side; not a security boundary. */
  individualTargeting?: boolean;
}

/** Per-student response in /guided_learning_sessions/{id}/responses/{studentUid} */
export interface GuidedLearningResponse extends StaffResponseFields {
  sessionId: string;
  studentAnonymousId: string;
  pin?: string;
  answers: {
    stepId: string;
    answer: string | string[];
    isCorrect: boolean | null; // null when correctness can't be computed client-side (student mode)
  }[];
  completedAt: number | null;
  startedAt: number;
  score: number | null;
  /** Which class period the student selected when joining (multi-class support). */
  classPeriod?: string;
  /** The `periodAccess` key the student's seat named; set on per-period sessions. */
  classId?: string;
  /** Per-student results publication; absent = follows the class. Teacher-written only. */
  resultsOverride?: QuizResultsOverride;
  /** Results-view tab-away count; students only raise it, the teacher's unlock lowers it. */
  resultsTabWarnings?: number;
  /** True once `resultsTabWarnings` reaches the protection threshold. */
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
}

/** How far live-tour Autopilot may go for the teacher; absent = `tour-safe`. */
export type TourAutopilotPolicy = 'tour-safe' | 'destructive-only' | 'confirm';

export interface GuidedLearningGlobalConfig {
  dockDefaults?: Record<string, boolean>;
  tourAutopilotPolicy?: TourAutopilotPolicy;
}

/** Widget config (teacher-side, stored in WidgetData.config) */
export interface GuidedLearningConfig {
  view: 'library' | 'editor' | 'player' | 'results';
  /** ID of the set currently loaded in player view */
  playerSetId?: string | null;
  /** Whose library the player's set is in, so other members of a shared board can find its copy. */
  playerSetOwnerUid?: string | null;
  /** Session ID when viewing results */
  resultsSessionId?: string | null;
  /** Persisted library grid/list toggle. */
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
  /**
   * Per-set memory of the last roster selection in the Assign dialog.
   * Pre-selects the picker on re-launch.
   */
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
  /** Columns shown, in display order (redesign); unset shows all four. */
  visibleSections?: NeedDoPutThenSectionId[];
  /** Width per column weight from the last column toggle, trusted while the widget is still `w` wide. */
  columnUnit?: { px: number; w: number };
  /** Column width weights the teacher set by dragging the borders. */
  columnWeights?: Partial<Record<NeedDoPutThenSectionId, number>>;
  /** Per-column title and color (redesign). */
  sections?: Partial<Record<NeedDoPutThenSectionId, NeedDoPutThenSectionStyle>>;
  /** True once the Need items have been matched to the board's Materials widget. */
  materialsSynced?: boolean;
}

export type NeedDoPutThenSectionId = 'need' | 'do' | 'put' | 'then';

export interface NeedDoPutThenSectionStyle {
  /** Custom column title; unset uses the default. */
  title?: string;
  /** False hides the column title. */
  showTitle?: boolean;
  /** Text and icon color for the column; unset uses the widget text color. */
  color?: string;
}

// --- Need / Do / Put / Then Global Config ---
export interface BuildingNeedDoPutThenDefaults {
  buildingId: string;
  /**
   * Stored in the shared `TypographySettings` value space — a `FONTS` id such
   * as `'font-sans'` / `'font-mono'`. The `'global'` sentinel (inherit from the
   * dashboard) is represented by absence/`undefined`, never the literal string.
   * Seeds `NeedDoPutThenConfig.fontFamily`, decoded at render via
   * `getFontClass()` (same prefixed space the Stations widget uses).
   */
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
  textSizePreset?: TextSizePreset;
}

export interface NeedDoPutThenGlobalConfig {
  buildingDefaults: Record<string, BuildingNeedDoPutThenDefaults>;
}

/**
 * One station in the Stations widget. Stations are defined by the teacher in the
 * settings panel; students drag their name chips into the corresponding StationCard
 * on the front face. `iconName` and `imageUrl` are mutually exclusive — `imageUrl`
 * wins when both are present so the renderer can show either via
 * `renderCatalystIcon`.
 */
export interface Station {
  id: string;
  title: string;
  description?: string;
  /** Maximum students permitted in this station; undefined = unlimited. */
  maxStudents?: number;
  /** Lucide icon name (e.g. 'BookOpen'). */
  iconName?: string;
  /** Drive/Storage URL for an uploaded or pasted image. Takes precedence over iconName. */
  imageUrl?: string;
  /** Hex string for the card accent color (e.g. '#10b981'). */
  color: string;
  /** Stable order index used by Rotate. Lowest first. */
  order: number;
}

/** A saved Stations preset (just the station definitions, never assignments). */
export interface SavedStationsPreset {
  id: string;
  name: string;
  stations: Station[];
  createdAt: number;
}

export interface StationsConfig {
  /** Teacher-defined stations. Sorted by `order` for rotation/display. */
  stations: Station[];
  /** Map: roster studentId (or display name for custom-list / legacy entries) -> stationId, or null/missing for unassigned. */
  assignments: Record<string, string | null>;
  rosterMode?: 'class' | 'custom';
  customRoster?: string[];
  /** This widget's own class. */
  rosterId?: string;
  /** Pool: the saved class group to draw from. Unset or null = whole class. */
  rosterPoolGroupId?: string | null;
  /** Lock: saved class groups Shuffle keeps in the same station. */
  lockedRosterGroupIds?: string[];
  /**
   * Bumped (e.g. to Date.now()) by a linked Timer when its countdown hits zero.
   * The widget watches this with a useRef and fires the rotate action when the
   * value increases. Mirrors the `externalTrigger` pattern used by Random/NextUp.
   */
  rotationTrigger?: number;
  /**
   * Saved-library snapshot — populated only when this config object is stored
   * in `savedWidgetPresets.stations`, never on a live widget instance.
   */
  savedLibrary?: SavedStationsPreset[];
  /**
   * Appearance — consumed by both the front-face card grid and the unassigned
   * bucket. `fontFamily` matches the value space written by the shared
   * `TypographySettings` primitive: `'global'` (inherit from dashboard) or one
   * of the prefixed font keys (`'font-sans'`, `'font-mono'`, etc.). Decoded
   * via `getFontClass()` from `utils/styles.ts`.
   */
  fontFamily?: string;
  fontColor?: string;
  cardColor?: string;
  cardOpacity?: number;
}

// === Flashcards ===

/** A single term/definition pair. The stable id keys future study progress. */
export interface FlashcardCard {
  id: string;
  term: string;
  definition: string;
  /** Pictures shown with each side. */
  termImageUrl?: string;
  definitionImageUrl?: string;
  speak?: FlashcardCardSpeak;
}

/** A teacher-owned flashcard set stored inline in Firestore. */
export interface FlashcardSet {
  id: string;
  title: string;
  /** Set by the Claude connector until the teacher opens the editor (utils/claudeReview.ts). */
  claudeReviewPendingAt?: number | null;
  description?: string;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  folderId?: string | null;
  publicShareId?: string | null;
  /** Speak settings; the source of the student-facing stamp (docs/multilingual-pronunciation-engine.md F21). */
  speak?: FlashcardSpeakSettings;
  /** Where Import got this set (IMPORT.md D7); never copied to the public snapshot. */
  importedFrom?: ImportAttribution;
  /** The PLC set this copy came from, so teammates' checks pool into one PLC result. */
  plcOrigin?: { plcId: string; setId: string };
  /** Set-level learning targets in Quiz's tag shape, for standards rollups across assessments. Absent = untagged. */
  targets?: QuestionTargetTag[];
  createdAt: number;
  updatedAt: number;
}

/** Public, read-only snapshot written when a teacher enables link sharing. */
export interface PublicFlashcardSet {
  teacherUid: string;
  setId: string;
  title: string;
  description?: string;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  /** Present means Speak is shown. */
  speak?: FlashcardSpeakStudentSettings;
  updatedAt: number;
}

export type FlashcardMode = 'flashcards' | 'write' | 'test' | 'speak';

// === Flashcards Speak (docs/multilingual-pronunciation-engine.md §5) ===

export type SpeakLanguage = 'es' | 'de' | 'en';
export type SpeakDialect = 'es-419' | 'es-ES' | 'de-DE' | 'en-US';
export type SpeakGroupSetting = 'follow' | 'forgive' | 'require';
export type SpeakPreset = 'beginner' | 'intermediate' | 'advanced' | 'custom';
export type SpeakVerdict = 'exact' | 'accepted' | 'wrong' | 'unclear';

export interface FlashcardSpeakSettings {
  /** At least one, all of the set's language. */
  dialects: SpeakDialect[];
  preset: SpeakPreset;
  strict: boolean;
  /** Keys are group ids from config/pronunciationGroups.ts. */
  groups: Partial<Record<string, SpeakGroupSetting>>;
  /** 1-10. */
  attempts: number;
  /** "Hear it" shown. */
  example: boolean;
}

/** Speak rules the teacher picks when assigning; groups belong to the set's language. */
export type FlashcardSpeakChoice = Pick<
  FlashcardSpeakSettings,
  'preset' | 'strict' | 'groups' | 'attempts' | 'example'
>;

/** What students read: the settings plus the district's "Repeat when unclear" cut-off (0-1), stamped at save. */
export type FlashcardSpeakStudentSettings = FlashcardSpeakSettings & {
  unclearConfidence?: number;
};

export interface FlashcardSpeakReference {
  dialect: SpeakDialect;
  /** Tokens from the 392-token vocabulary; non-empty. */
  tokens: string[];
  /** Accepted 0-based syllable indices; [] means not stress-judged. */
  stress: number[];
  /** Flat [start, end) pairs into the spoken variant, one pair per token (Firestore can't nest arrays). */
  letterSpans?: number[];
  /** Absent means espeak; voice refs are a Cloud TTS voice's reading and carry no letterSpans. */
  source?: 'espeak' | 'voice';
  /** What was looked up, when it isn't the term's first variant ("el guía" for "el/la guía"). */
  text?: string;
  /** 0-based indices of tokens that end a word inside a phrase, so word-final sound rules apply there too. */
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
  /** The term the refs were computed for; a changed term invalidates them. */
  term: string;
  refs: FlashcardSpeakReference[];
  g2pVersion: string;
  status: FlashcardSpeakStatus;
  reasons?: FlashcardSpeakReason[];
  /** Accents the lookup covered, so a card with no refs is looked up again for a new one. */
  dialects?: SpeakDialect[];
  /** Teacher confirmed a needs-review card. */
  confirmedAt?: number;
  /** Advanced panel: per accent, one IPA reading or several joined by "|". */
  ipaOverride?: Partial<Record<SpeakDialect, string>>;
}

export interface FlashcardSpeakProgress extends FlashcardCardProgress {
  /** 0-100 accuracy, best deciding attempt. */
  best: number;
  /** 0-100, last deciding attempt. */
  last: number;
  /** Scored attempts used in the last round (1-10). */
  tries: number;
}

/** `admin_settings/flashcardsSpeak`: district defaults (normalized by config/flashcardsSpeakAdmin.ts). */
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
  /** 0-1. */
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

/** Compact per-card state shared by public practice and future assignments. */
export interface FlashcardCardProgress {
  s: 0 | 1 | 2 | 3 | 4;
  due: number;
  c: number;
  w: number;
}

/** Study state shared by every progress adapter. */
export interface FlashcardStudyState {
  cards: Record<string, FlashcardCardProgress>;
  starred: string[];
  round: number;
  /** Speak has its own schedule and round counter (F7). */
  speak?: Record<string, FlashcardSpeakProgress>;
  speakRound?: number;
  /** Per-token tallies: n attempted, m missed, f forgiven (F8). */
  speakSounds?: Record<string, { n: number; m: number; f: number }>;
}

export type FlashcardAssignmentKind = 'check' | 'study';

/** Study resource: the settings students start with, and whether they can change them. */
export interface FlashcardStudySettings {
  showFirst: FlashcardSide;
  shuffle: boolean;
  strict: boolean;
  testTypes: FlashcardTestType[];
  locked: boolean;
}
/** Which cards a Check uses; `random` is drawn once at assign time. */
export type FlashcardCardSelection =
  | { mode: 'all' }
  | { mode: 'random'; count: number }
  | { mode: 'pick'; cardIds: string[] };
export type FlashcardMasteryThreshold = 2 | 3 | 4;
export type FlashcardScoreVisibility = 'none' | 'score' | 'score-and-answers';

/** A published Check level: today's assign-time values, or Quiz's levels from Publish scores. */
export type FlashcardPublishedVisibility =
  FlashcardScoreVisibility | QuizScoreVisibility;

/** Quiz session options a Check stamps, under Quiz's own names. */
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

/** Check rules from the Quiz-style assign steps; absent on older sessions (one attempt, no limits). */
export interface FlashcardCheckRules {
  /** null = unlimited. */
  attemptLimit: number | null;
  sessionOptions: FlashcardCheckSessionOptions;
}

/** One graded item in a Check submission; `correct` is written by the server. */
export interface FlashcardAnswerLogEntry {
  cardId: string;
  response: string;
  /** `speak` entries carry the device's verdict in `passed` and an empty response. */
  type?: FlashcardTestType | 'speak';
  attempts?: number;
  passed?: boolean;
  correct?: boolean;
}

/** A student's "I think this is right" flag on a Check answer. */
export interface FlashcardFlag {
  cardId: string;
  response: string;
  accepted?: boolean;
}

/** Resumable Check · Write state: first try per card plus whether it is finished. */
export interface FlashcardCheckWriteEntry {
  response: string;
  attempts: number;
  done: boolean;
  flagged?: boolean;
  /** Speak checks: the device's verdict once the card is decided. */
  passed?: boolean;
}

/** `flashcard_sessions/{assignmentId}`: what assigned students load. */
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
  /** Set when a card fix still needs its server re-grade; cleared once it runs. */
  rescorePending?: string | boolean;
  lockedSettings?: FlashcardModeSettings;
  /** Teacher-stamped Speak settings (F21); absent means Speak is hidden. */
  speak?: FlashcardSpeakStudentSettings & { locked: boolean };
  /** The teacher turned Speak off for this assignment, so a set save never stamps it. */
  speakOff?: true;
  /** Study: students can study just the cards they missed. */
  missedCards?: true;
  /** Speak rules picked when assigning; a set save re-stamps with these instead of the set's. */
  speakChoice?: FlashcardSpeakChoice;
  /** Study: the teacher's starting settings; absent means the player defaults, unlocked. */
  studySettings?: FlashcardStudySettings;
  /** Check: how the set's cards were narrowed at assign time; absent means all. */
  cardSelection?: FlashcardCardSelection;
  /** Check: attempts, time limit, shuffle, integrity and What students see. */
  rules?: FlashcardCheckRules;
  /** Check shared with a PLC: pools into `plcs/{plcId}/assessments/{syncGroupId}`. */
  plcId?: string;
  syncGroupId?: string;
  masteryThreshold?: FlashcardMasteryThreshold;
  termLanguage: string;
  definitionLanguage: string;
  cards: FlashcardCard[];
  /** Per-period sessions keep their cards in `content/cards`; `cards` here stays empty. */
  cardsInContent?: boolean;
  classIds: string[];
  classId?: string;
  periodNames?: string[];
  rosterIds?: string[];
  status: 'active' | 'ended';
  openAt?: number | null;
  dueAt?: number | null;
  /** Each class's own due date by class id, when the classes differ. */
  dueAtByClassId?: Record<string, number>;
  closeAt?: number | null;
  scoreVisibility?: FlashcardPublishedVisibility;
  scorePublishedAt?: number;
  /** Results watermark and tab lockout from Publish scores. */
  protection?: ResultsProtection;
  individualTargeting?: boolean;
  createdAt: number;
  endedAt?: number;
}

/** `users/{uid}/flashcard_assignments/{assignmentId}`: the teacher's record (id == session id). */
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
  /** Check: how the set's cards were narrowed at assign time; absent means all. */
  cardSelection?: FlashcardCardSelection;
  /** Check: the session's rules, kept here for the edit modal. */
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
  /** Per-class due dates by roster id. Absent = one shared date. */
  dueAtByRosterId?: Record<string, number>;
  /** PLC this assignment's class-level results are shared with. */
  plcShare?: { plcId: string; sharedAt: number } | null;
  /** Assigned tab: single-line Close mark (D24) and Move to Finished mark (D5). */
  closedAt?: number | null;
  doneAt?: number | null;
}

/** `flashcard_sessions/{assignmentId}/progress/{studentUid}`. */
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
  // Server-written only (Check):
  submittedAt?: number;
  score?: number;
  total?: number;
  answerLog?: FlashcardAnswerLogEntry[];
  flags?: FlashcardFlag[];
  /** Teacher-written: this student's results setting, overriding the class one. */
  resultsOverride?: QuizResultsOverride;
  /** Times the student left their published results; the teacher's Unlock lowers it. */
  resultsTabWarnings?: number;
  resultsLockedOut?: boolean;
  resultsLockedOutAt?: number;
  /** Server-written: submissions so far, against `rules.attemptLimit`. */
  completedAttempts?: number;
  /** Server-written: submitted for the student when time ran out or they left the tab too often. */
  forcedSubmit?: 'time' | 'tab';
  /** Server-stamped start of this attempt's time limit; older attempts hold ms. */
  attemptStartedAt?: number | import('firebase/firestore').Timestamp;
  handRaisedAt?: number | null;
  /** Times the student left the Check's tab this attempt. */
  tabSwitchWarnings?: number;
  tabExits?: TabExit[];
  /** The student's card subset copied from their pointer (rules check it), so teacher counts use it. */
  cardSubset?: string[] | null;
}

/** `plcs/{plcId}/flashcard_sets/{setId}`: a set shared with a PLC, payload inline. */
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

/** One card's class tally in a shared flashcard result. */
export interface PlcFlashcardCardTally {
  term: string;
  definition: string;
  correct: number;
  answered: number;
}

/** `plcs/{plcId}/flashcard_results/{assignmentId}`: class-level results, no student ids. */
export interface PlcFlashcardResultEntry {
  id: string;
  setId: string;
  setTitle: string;
  kind: FlashcardAssignmentKind;
  classLabel: string;
  /** Students with progress. */
  students: number;
  /** Submitted (check) or started (study). */
  completed: number;
  /** Average score (check) or average mastered (study), 0-100. */
  averagePercent: number;
  cards: PlcFlashcardCardTally[];
  sharedBy: string;
  sharedByEmail: string;
  sharedByName: string;
  sharedAt: number;
  updatedAt: number;
}

/** Per-board state only. Set content lives in the teacher's Firestore library. */
export interface FlashcardsConfig {
  view: 'library' | 'present' | 'results';
  libraryTab?: 'library' | 'active' | 'archive';
  /** Assignment whose teacher results are open in the `results` view. */
  activeAssignmentId?: string;
  /** Which screen the `results` view shows a Check on: the live monitor or the Results screen. */
  resultsScreen?: 'monitor' | 'results';
  presentSetId?: string;
  /** Whose library the presented set is in, so other members of a shared board can find it. */
  presentSetOwnerUid?: string | null;
  presentShowFirst: FlashcardSide;
  presentShuffle: boolean;
  /** Teacher's text size step for present mode cards; 1 is the fitted size. */
  presentTextZoom?: number;
  lastRosterIdsBySetId?: Record<string, string[]>;
  /** In-memory pasted cards (Flashcards/utils/pastedDrafts.ts) the editor opens with. */
  pasteDraftId?: string;
  /** Monitor student list, as in Quiz: score pills, tab warnings, proficiency tint, sort and filter. */
  monitorShowScores?: boolean;
  monitorShowTabWarnings?: boolean;
  monitorShowProficiency?: boolean;
  monitorSortBy?: 'first' | 'last' | 'status' | 'score';
  monitorFilterBy?: 'all' | 'hi' | 'mid' | 'low' | 'tabs';
}

// --- PROJECTS WIDGET TYPES (docs/plans/shipped/PROJECTS_WIDGET.md) ---

/**
 * Per-step progress (D1/D2). A group's board position is derived from its step
 * states.
 */
export type ProjectStepState =
  'notStarted' | 'inProgress' | 'readyForReview' | 'done';

export interface ProjectStep {
  id: string;
  title: string;
  description?: string;
  dueAt?: number;
  /** Students stop at `readyForReview`; only the teacher sets `done` (D3). */
  requiresApproval?: boolean;
}

/** Library entry — `/users/{uid}/projects/{projectId}` (D12). */
export interface ProjectDefinition {
  id: string;
  title: string;
  description?: string;
  steps: ProjectStep[];
  rubric?: Rubric;
  rubricMaxPoints?: number;
  dueAt?: number;
  /** Learning targets in Quiz's tag shape; copied to the gradebook column when the run starts. */
  targets?: QuestionTargetTag[];
  /** Library folder this project sits in. Absent/null means the root. */
  folderId?: string | null;
  /** Manual library ordering; absent sorts after everything ordered. */
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

/** `/project_runs/{runId}`, runId = `${teacherUid}_${projectId}` (D13). */
export interface ProjectRun extends SessionWorkKindFields {
  id: string;
  projectId: string;
  teacherUid: string;
  title: string;
  steps: ProjectStep[];
  rubric?: Rubric;
  rubricMaxPoints?: number;
  dueAt?: number;
  /** Every ClassLink sourcedId with at least one group in this run (D44). */
  classIds: string[];
  /** D43 — display name per class id, so the board picker works with no rosters loaded. */
  classNames?: Record<string, string>;
  /**
   * Ids of the steps carrying `requiresApproval`, denormalized off `steps`.
   * `firestore.rules` needs the approval set without walking a nested list,
   * which CEL cannot do — see the student step-write gate in `project_runs`.
   */
  approvalStepIds: string[];
  /** Retired: students only ever see their own group. Old runs keep it until backfilled. */
  showStatusToStudents?: boolean;
  acceptingUpdates: boolean;
  /** Groups can submit; set when the teacher starts or edits an open run. Absent on older runs. */
  studentSubmit?: boolean;
  /** D42 — absent on runs made before the field existed. */
  createdAt?: number;
  updatedAt: number;
}

/** `/project_runs/{runId}/groups/{groupId}`. */
export interface ProjectGroup {
  id: string;
  name: string;
  /** Section this group belongs to. Gates student reads without a parent get() (A3). */
  classId: string;
  memberUids: string[];
  order: number;
  /** D33 — a `SCOREBOARD_COLORS` class; absent on groups made before colors. */
  color?: string;
  stepStates: Record<string, ProjectStepState>;
  /** Legacy (D40): links now live on `private/work`; read only as a fallback until backfilled. */
  workLinks?: ProjectWorkLink[];
  /** Populated once the teacher's session archives uploads to Drive (D20). */
  driveFolderId?: string;
  /**
   * The single step a student write moved. `firestore.rules` checks it against
   * the actual `stepStates` diff, so it cannot lie about which step changed —
   * that is what makes the per-step approval ceiling enforceable.
   */
  lastStepChange?: { stepId: string; at: number };
  /** Set by `submitProjectGroupV1` for the whole group; the teacher's Reopen clears it. */
  submittedAt?: number;
  submittedByUid?: string;
  /** Submitted after the run's due date. */
  submittedLate?: boolean;
  updatedAt: number;
}

/** `/project_runs/{runId}/groups/{groupId}/private/work` — run teacher and members only (D40). */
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

/**
 * One uploaded file at `/project_runs/{runId}/groups/{groupId}/uploads/{uploadId}`.
 * D20 — Storage is a transit buffer; the Drive copy is the durable one, so
 * `storagePath` is deleted once `archiveStatus` reaches `archived`.
 */
export interface ProjectUpload {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** D19 — optional, so "ready for review" on step 4 can point at something. */
  stepId?: string;
  uploadedByUid: string;
  uploadedAt: number;
  /** Present until the Drive archive claims it. */
  storagePath?: string;
  archiveStatus: ActivityWallArchiveStatus;
  archiveStartedAt?: number;
  archivedAt?: number;
  archiveError?: string;
  driveFileId?: string;
  driveUrl?: string;
  /** Drive has the file but the transit copy survived; the sweep retries. */
  storageCleanupPending?: boolean;
}

/** `/project_runs/{runId}/groups/{groupId}/events/{eventId}` — teacher read only (D24). */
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

/** `/project_runs/{runId}/grades/{groupId}` — members read only when released (A2). */
export interface ProjectGroupGrade {
  groupId: string;
  rubricScores: WrittenAnswerRubricScore[];
  points: number;
  maxPoints: number;
  comment?: string;
  released: boolean;
  gradedAt: number;
  /** Absolute per-member points + note by member uid (A4); stored as `grades/{groupId}/overrides/{uid}`, never on this doc. */
  overridesByUid?: Record<string, { points: number; note?: string }>;
}

/**
 * One group's membership as the client resolved it, sent to
 * `commitProjectGroupsV1`. The roster lives in the teacher's Drive file, so the
 * client resolves `Student.id` → `classLinkSourcedId` and the function applies
 * the server-side HMAC to mint member uids (D8).
 */
export interface ProjectGroupImportEntry {
  id: string;
  name: string;
  classId: string;
  order: number;
  /** D33 — a `SCOREBOARD_COLORS` class; omitted leaves a stored group's color alone. */
  color?: string;
  classLinkSourcedIds: string[];
  /** Test-class members, who have no sourcedId; the server checks each against its test class. */
  testEmails?: string[];
  /** Current members the client cannot name; the server keeps only uids already on the group. */
  keepMemberUids?: string[];
}

/**
 * A group set the Group Maker handed over, waiting on the teacher to confirm
 * the import (A5). Holds `Student.id`s, which only resolve against the roster
 * that produced them — the import panel turns them into ClassLink sourcedIds.
 */
export interface ProjectsPendingImport {
  rosterId: string;
  at: number;
  groups: { name: string; studentIds: string[]; color?: string }[];
}

export interface ProjectsGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

/** Per-board state only. Project definitions live in the teacher's library (R1). */
export interface ProjectsConfig {
  /**
   * Which face the widget body shows. Absent resolves to `'board'` when a
   * project is already selected, so widgets placed before R1 keep their
   * tracker, and `'manager'` otherwise.
   */
  view?: 'manager' | 'board';
  /** Tab within the manager view. */
  managerTab?: 'library' | 'active' | 'archive';
  /** The project open in board view. Not a binding — the manager retargets it. */
  projectId?: string;
  /** Whose library the open project is in, so other members of a shared board can find it. */
  projectOwnerUid?: string | null;
  /** Legacy D27 toggle; `false` still reads as collapsed until `boardCollapsed` is written. */
  showStatus?: boolean;
  /** D37 — board drawn as one segmented bar per group. Per board, not an appearance key. */
  boardCollapsed?: boolean;
  /** D32 — the run class this board shows. Per board, not an appearance key. */
  boardClassId?: string;
  pendingImport?: ProjectsPendingImport | null;
  /** Persisted library grid/list toggle. */
  libraryViewMode?: 'grid' | 'list';
  /** Persisted folder-panel state; `'auto'` derives it from widget width. */
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  fontFamily?: string;
  cardColor?: string;
  cardOpacity?: number;
}

// --- WRITING WIDGET TYPES (docs/plans/WRITING_ASSIGNMENT.md) ---

/** How a Writing assignment is graded (D14); a rubric is a snapshot, like quiz `rubricSnapshot`. */
export type WritingGrading =
  | { mode: 'ungraded' }
  | { mode: 'points'; points: number }
  | { mode: 'rubric'; rubricId: string; rubricSnapshot: Rubric };

/** Library item at `/users/{uid}/writing_assignments/{id}`; doc id === `id`. */
export interface WritingAssignmentDefinition {
  id: string;
  title: string;
  /** Prompt in the quiz prompt's text marks (bold, italic, underline, lists). */
  prompt: string;
  /** Stimulus tabs shown beside the editor (D6). */
  stimuli?: QuizStimulus[];
  /** Optional word limits, as on a quiz written answer (D7). */
  minWords?: number;
  maxWords?: number;
  /** Turn in is refused outside the word limits. */
  enforceWordLimit?: boolean;
  grading: WritingGrading;
  /** Learning targets in Quiz's tag shape; copied to the gradebook column when assigned. */
  targets?: QuestionTargetTag[];
  /** Library folder; absent or null means the root. */
  folderId?: string | null;
  /** Manual library order; absent sorts after everything ordered. */
  order?: number;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

/** Per-board state only; Writing assignments live in the teacher's library. */
export interface WritingConfig {
  /** Which face the widget shows; `results` grades `resultsSessionId`. */
  view?: 'manager' | 'monitor' | 'results';
  /** The session the monitor shows. */
  monitorSessionId?: string;
  /** The session the results face shows. */
  resultsSessionId?: string;
  /** Tab within the manager view. */
  managerTab?: 'library' | 'active' | 'archive';
  /** Persisted library grid/list toggle. */
  libraryViewMode?: 'grid' | 'list';
  /** Persisted folder-panel state; `'auto'` derives it from widget width. */
  folderPanelMode?: 'auto' | 'full' | 'rail' | 'hidden';
  /** The monitor's Word counts switch; off by default. */
  monitorShowWordCounts?: boolean;
}

export type { WritingResponseStatus, WritingTurnedInBy };

/** Session at `writing_assignment_sessions/{id}`; created by `assignWritingV1` with the Library item snapshotted. */
export interface WritingAssignmentSession
  extends PeriodAccessSessionFields, SessionWorkKindFields {
  id: string;
  teacherUid: string;
  /** The Library item at `/users/{teacherUid}/writing_assignments/{itemId}`. */
  itemId: string;
  title: string;
  prompt: string;
  stimuli?: QuizStimulus[];
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
  /** Snapshot at assign time, rubric included without example responses (D14); those are on the record. */
  grading: WritingGrading;
  /** D8: paste and drop from outside the piece; off blocks both. */
  allowPaste: boolean;
  /** D10: the line telling students their writing is recorded. */
  recordingNotice: boolean;
  /** D11: students can open their own Writing record; the teacher can change it when returning. */
  studentCanViewRecord: boolean;
  /** D4: Chrome's red underlines. */
  spellCheck: boolean;
  /** D7: minutes from the student opening it; absent means no limit and the work can span days. */
  timeLimitMinutes?: number;
  /** Focus mode (glossary): counting time away, plus fullscreen at the lock level. */
  tabWarningsEnabled?: boolean;
  tabAwayLimitSeconds?: number;
  blockPrint?: boolean;
  focusLevel?: FocusLevel;
  /** Stamped only with the require-school-profile flag. */
  requireSchoolProfile?: boolean;
  /** D5: read aloud of the prompt and sources for every student (F wires it). */
  readAloudAll?: boolean;
  /** BCP-47 language of the prompt, for read aloud; absent = 'en-US'. */
  language?: string;
  classIds: string[];
  classId?: string;
  periodNames?: string[];
  rosterIds?: string[];
  /** Classes narrowed to picked students (D5b), written by `setAssignmentTargetsV1`. */
  studentTargetClassIds?: string[];
  individualTargeting?: boolean;
  status: 'active' | 'ended';
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  /** Per-class due dates, as quizzes have them. */
  dueAtByClassId?: Record<string, number>;
  /** D16: grades published to students; the grade shows once returned or published, whichever is first. */
  scorePublishedAt?: number;
  /** Peer review, while it runs or after it ended. */
  peerReview?: WritingPeerReview | null;
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
}

/** `users/{uid}/writing_assignment_records/{sessionId}`: the teacher's server-written record, the targeting archive. */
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
  /** Manual assign: each class starts paused; mirrored from the session by `updateWritingSessionV1`. */
  accessMode?: AccessMode;
  periodAccess?: Record<string, PeriodAccess>;
  /** Every class closed while students still had passes; the server ends the run when the last one runs out. */
  passHold?: PassHold | null;
  dueLocks?: boolean;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  /** Classes narrowed to picked students, written by `setAssignmentTargetsV1`. */
  studentTargetClassIds?: string[];
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  excludedTargets?: StudentTargetRef[];
  overridesByStudentUid?: Record<string, StudentOverride>;
  targetSkippedCount?: number;
  removedStudentRefs?: StudentTargetRef[];
  /** Assigned tab marks, written by `updateWritingSessionV1`: single-line Close (D24) and Move to Finished (D5). */
  closedAt?: number | null;
  doneAt?: number | null;
  /** Peer review groups, written by `setWritingPeerReviewV1`; each student reads the next one's writing. */
  peerGroups?: { members: string[] }[];
  /** Scoring-guide example responses by criterion id; teacher-only, so the session's rubric carries none. */
  rubricExamples?: Record<string, string[]>;
}

/** The Writing record summary (D9), kept on the response and copied onto each frozen copy. */
export interface WritingResponseSummary {
  wordCount: number;
  /** Client ms of the last save. */
  savedAt: number;
  /** Time spent writing, pauses capped as in `summarizeWriting`. */
  writingMs: number;
  /** Writing sessions (glossary): stretches with no gap over 15 minutes. */
  sessions: number;
  pasteCount: number;
  pastedChars: number;
  /** Text added without typing or pasting (an extension, dictation). */
  untypedCount: number;
  untypedChars: number;
  /** Speech to text: passages dictated and their characters; absent until a student dictates. */
  dictatedCount?: number;
  dictatedChars?: number;
  /** Time away from the tab and how many times. */
  awayMs: number;
  awayCount: number;
  /** D25: when recording stopped because the log was full; the summary keeps counting. */
  logStoppedAt?: number;
}

/** A frozen copy's or the response's teacher feedback (D13); offsets index the frozen copy's plain text. */
export interface WritingFeedback {
  pointsAwarded?: number;
  overallComment?: string;
  annotations?: WrittenAnswerAnnotation[];
  rubricScores?: WrittenAnswerRubricScore[];
  excused?: boolean;
  gradedBy: string;
  gradedAt: number;
}

/** Quiz's per-student override; a shown one carries the newest scored copy's grade, returned or not. */
export type WritingResultsOverride = QuizResultsOverride & {
  grade?: WritingGrade;
};

/** A frozen copy's score (D14). On the copy from `saveWritingFeedbackV1`; on the response only once returned. */
export interface WritingGrade {
  draftId: string;
  draftNumber: number;
  pointsAwarded?: number;
  maxPoints?: number;
  rubricScores?: WrittenAnswerRubricScore[];
  excused?: boolean;
  gradedAt: number;
}

/**
 * `writing_assignment_sessions/{sid}/responses/{studentUid}`, created by `openWritingV1`.
 * The student writes only html, summary, saveCount, saveKey, tabId, tabAt and logChunk; functions write the rest.
 */
export interface WritingResponse {
  studentUid: string;
  /** The class the student reached it through, from their claim or pointer. */
  classId: string;
  /** Sanitized editor HTML; sanitize again on render and export. */
  html: string;
  summary: WritingResponseSummary;
  status: WritingResponseStatus;
  /** D23/D24: rises with every save; the rules refuse a write that does not raise it. */
  saveCount: number;
  /** D23: `${tabId}:${saveCount}`, sent with every student save so the save names its tab. */
  saveKey?: string;
  /** D23: the tab that holds the piece; a write from another tab is refused unless it claims the piece. */
  tabId: string;
  /** Server time of the last claim; a claiming write sets it to the request time. */
  tabAt?: { toMillis: () => number } | null;
  /** D25: index of the open log chunk, 0 to 9; never moves back. */
  logChunk: number;
  startedAt: number;
  /** D7: the clock's start and end on timed work, stamped by `openWritingV1`; the end includes extra time. */
  timerStartedAt?: number;
  deadlineAt?: number;
  /** Frozen copies that still exist (take back lowers it). */
  draftCount: number;
  /** Copy ids handed out so far; never lowered, so a taken-back id is never reused (`drafts/{String(seq)}`). */
  draftSeq?: number;
  /** The newest copy; each copy links to the one before through `prevDraftId`. */
  latestDraftId?: string;
  turnedInAt?: number;
  turnedInBy?: WritingTurnedInBy;
  returnedAt?: number;
  /** The returned score that counts (D14), copied at Return; teacher scores before Return stay on the copies. */
  grade?: WritingGrade;
  /** This student's results apart from Return, written by `setWritingResultsV1`. */
  resultsOverride?: WritingResultsOverride;
  /** D21: the 1 August deletion removed this piece's log chunks. */
  logPurgedAt?: number;
  /** D15: Live view's watch and Nudge; only the session's teacher writes it. */
  liveView?: QuizLiveViewStamp | null;
  /** The last Support staff run action, shown on the teacher's monitor row. */
  supportAction?: SupportRunMark;
  updatedAt: number;
}

/** `.../responses/{studentUid}/log/{index}`: one chunk of the edit log (D25). */
export interface WritingLogChunk {
  /** `WritingLogWriter` encoding; at most `WRITING_LOG_CHUNK_BYTES` bytes. */
  log: string;
  /** Closed chunks never change; the next one opens at index + 1. */
  closed: boolean;
  updatedAt: number;
}

/** `.../responses/{studentUid}/drafts/{seq}`: the frozen copy one turn in makes, with its feedback. */
export interface WritingDraft {
  /** Shown as "Draft n": the count of copies at turn in. */
  number: number;
  /** The id's number; ids are never reused. */
  seq?: number;
  prevDraftId?: string;
  html: string;
  summary: WritingResponseSummary;
  turnedInAt: number;
  turnedInBy: WritingTurnedInBy;
  /** Where the edit log stood at turn in, so the record can mark each draft. */
  logMark: { chunk: number; length: number };
  feedback?: WritingFeedback;
  feedbackAt?: number;
  /** This copy's own score; the student reads it once the copy is returned. */
  grade?: WritingGrade;
  returnedAt?: number;
  returnKind?: 'return' | 'revision';
}

/** Peer review access: read the partner's writing, also comment on it, or also suggest edits. */
export type WritingPeerAccess = 'view' | 'comment' | 'edit';

/** On the session while peer review runs; who reads whom stays on each student's own pointer. */
export interface WritingPeerReview {
  access: WritingPeerAccess;
  startedAt: number;
  endedAt?: number | null;
}

/** `.../responses/{authorUid}/peer/{id}`: a partner's comment or suggested edit, offsets into the plain text. */
export interface WritingPeerMark {
  id: string;
  /** The partner's student uid; names come from the reader's own roster or pointer, never this doc. */
  by: string;
  kind: 'comment' | 'edit';
  start: number;
  end: number;
  /** The text the mark covered when made, to find it again after the writer keeps writing. */
  quote: string;
  /** Edit: the text to put in place of the quote; empty deletes it. */
  insert?: string;
  /** Comment: what the partner wrote. */
  body?: string;
  status: 'open' | 'accepted' | 'rejected' | 'resolved';
  createdAt: number;
  resolvedAt?: number;
}

// Union of all widget configs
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

// Helper type to get config type for a specific widget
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
  /**
   * True when this widget's host Board is currently visible (active).
   * False when the Board is mounted-but-hidden via the LRU cache.
   * Resource-heavy widgets (Webcam, SoundWidget, SmartNotebook) gate their
   * MediaStream/AudioContext/onSnapshot acquisitions on this flag so hidden
   * Boards release their hardware/listeners. Most widgets ignore it.
   * Defaults to `true` so student-facing and non-LRU surfaces are unaffected.
   */
  isActive?: boolean;
}

export interface WidgetLayout {
  /** Optional header content (stays fixed at top) */
  header?: React.ReactNode;

  /** Main content (grows to fill available space) */
  content: React.ReactNode;

  /** Optional footer content (stays fixed at bottom) */
  footer?: React.ReactNode;

  /** Optional: Override default flex behavior */
  contentClassName?: string;

  /** Optional: Custom padding (default: 'p-2') */
  padding?: string;
}

// Widget components can return either:
// 1. WidgetLayout object (new standardized way)
// 2. React.ReactNode (backwards compatible)
export type WidgetOutput = WidgetLayout | React.ReactNode;

export interface WidgetData {
  id: string;
  type: WidgetType;
  /**
   * Pixel position/size in the current viewport. These are DERIVED on dashboard
   * load (and on viewport resize) from the canonical {@link xProp}, {@link yProp},
   * {@link wProp}, {@link hProp}, and {@link aspectRatio} fields. Widget components
   * can keep reading w/h as pixels for canvas sizing, layout math, etc.
   */
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * Canonical proportional bounds — fraction of the safe board (viewport minus
   * SNAP_LAYOUT_CONSTANTS.PADDING on each side). These are persisted to
   * Firestore; pixel x/y/w/h are recomputed from them per device. Optional
   * during the migration window; populated by `migrateWidgetToProportional`
   * the first time a legacy dashboard loads.
   */
  xProp?: number;
  yProp?: number;
  wProp?: number;
  hProp?: number;
  /**
   * Pixel-W / pixel-H at the time of the last resize. Used to lock visual
   * shape across viewports of different aspect ratios (e.g. a clock stays
   * square going from a 16:9 projector to a 4:3 tablet). Stretch-behavior
   * widgets (drawing, embed, hotspot-image, pdf, custom-widget) ignore this
   * and fill their proportional rect.
   */
  aspectRatio?: number;
  z: number;
  flipped: boolean;
  version?: number;
  minimized?: boolean;
  maximized?: boolean;
  customTitle?: string | null;
  isLive?: boolean;
  isLocked?: boolean; // When true: widget cannot be moved, resized, or deleted by end-users
  /**
   * User-pinned widget: drag, resize, maximize, and snap are disabled. This is
   * a widget-level interaction lock — distinct from `Dashboard.isPinned`, which
   * marks a Board for the modal/FAB Pinned quick-access section.
   */
  isPinned?: boolean;
  transparency?: number;
  /** Version of the applied per-type config migration table (utils/migration.ts). */
  configVersion?: number;
  annotation?: DrawingConfig;
  /** Override which building's admin defaults this widget uses (falls back to user's primary building) */
  buildingId?: string;
  /** Widgets sharing the same groupId form a group — they move and resize together */
  groupId?: string;
  /** Added by a live tour and not yet kept: never saved or recorded in undo history. */
  transient?: boolean;
  /** Who last clicked, tapped or typed in this widget, stamped once a day for admin analytics. */
  lastUse?: { uid: string; at: number };
  config: WidgetConfig;

  // Universal style properties
  /** Frame background: a hex color, or a legacy `bg-*` Tailwind class on older boards */
  backgroundColor?: string;
  fontFamily?: GlobalFontFamily;
  baseTextSize?: 'sm' | 'base' | 'lg' | 'xl' | '2xl';
}

/**
 * Looser overrides type for addWidget: allows partial config objects so callers
 * don't need `as Partial<WidgetData>` assertions when supplying only a subset
 * of a widget's config fields (e.g. { config: { layout: 'elementary' } }).
 * Uses a distributive Partial so each config union member is made optional
 * independently, preserving per-widget type information.
 */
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
  /** Remote control: widget to spotlight (dim all others). Cleared on dismiss. */
  spotlightWidgetId?: string | null;
  /** Whether remote control is enabled for this dashboard. Default is usually true or false depending on the user. */
  remoteControlEnabled?: boolean;
  /** The app set this board's background; cleared on any background change. */
  backgroundFromApp?: boolean;
}

export interface UserRolesConfig {
  students: string[];
  teachers: string[];
  betaTeachers: string[];
  admins: string[];
}

/**
 * Per-user profile data stored in Firestore at /users/{userId}/userProfile/profile.
 * This is separate from dashboard settings and persists across dashboards.
 *
 * OWNERSHIP CONTRACT — this single document is written by two contexts:
 *  - `AuthContext` owns the account-level/identity fields: `selectedBuildings`,
 *    `language`, `savedWidgetConfigs`, `savedWidgetPresets`,
 *    `savedWidgetConfigsPreV2`, `setupCompleted`, `disableCloseConfirmation`,
 *    `remoteControlEnabled`, `dockPosition`, `settingsDrawerWidth`, `quizMonitorColorsEnabled`,
 *    `quizMonitorScoreDisplay`, `spartyEnabled`, `alignmentGuidesEnabled`, `spellCheckEnabled`, `favoriteBackgrounds`, `recentBackgrounds`.
 *  - `DashboardContext` owns the board/dock state fields: `dockItems`,
 *    `libraryOrder`, `dockInitialized`, `lastActiveCollectionId`,
 *    `lastBoardIdByCollection`.
 *  - `useClaudeBoardActivity` (components/layout) owns `boardScreen`.
 *
 * INVARIANT: because both contexts write the same doc, every write MUST use
 * `setDoc(ref, partial, { merge: true })` (or `updateDoc`) so it only touches
 * its own fields. A non-merge `setDoc` would silently clobber the fields owned
 * by the other context. Do not introduce a non-merge write to this path.
 */
export interface UserProfile {
  /** IDs of the buildings the user works in (matches Building.id in config/buildings.ts) */
  selectedBuildings: string[];
  /** Individual grades taught ('K', '1' … '12'); absent or empty = derive from buildings. */
  gradesTaught?: string[];
  /** Subject ids from `config/subjects.ts`; absent or empty = no subject filter. */
  subjectsTaught?: string[];
  /** Optional language preference */
  language?: string;
  /**
   * Account-wide widget appearance defaults, keyed by widget type. Holds ONLY
   * the keys in `APPEARANCE_CONFIG_KEYS` (utils/widgetConfigPersistence.ts) —
   * widget content is per-board and must never land here.
   */
  savedWidgetConfigs?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  /**
   * Opt-in preset libraries the teacher explicitly saved (Stations station
   * sets, Hotspot Image library). Deliberately account-wide, which is why they
   * live apart from the appearance defaults above.
   */
  savedWidgetPresets?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  /** Window size (CSS px) the last time this teacher went full screen; the connector lays boards out for it. */
  boardScreen?: { w: number; h: number; at: number };
  /**
   * Pre-migration backup of `savedWidgetConfigs`, written once when the
   * account-wide store was narrowed to appearance keys. Kept so content
   * wrongly persisted globally can be recovered if a teacher asks.
   */
  savedWidgetConfigsPreV2?: Partial<Record<WidgetType, Partial<WidgetConfig>>>;
  /** Teacher's 5 pen color presets, shared by the whiteboard and both annotation toolbars. */
  penColors?: string[];
  /** True after the user has completed the first-time setup wizard */
  setupCompleted?: boolean;
  /**
   * The Collection the teacher was most recently in. App-open restores
   * this. `null` means "root level (no collection)". Set by
   * `loadDashboard` in DashboardContext when a Board is opened.
   */
  lastActiveCollectionId?: string | null;
  /**
   * Per-Collection last-visited Board memory. Keys are Collection ids
   * (or {@link ROOT_COLLECTION_KEY} for root-level Boards).
   * Populated whenever a Board within a Collection is opened.
   */
  lastBoardIdByCollection?: Record<string, string>;
  /** Skip the confirmation dialog when closing widgets (account-level) */
  disableCloseConfirmation?: boolean;
  /** Whether remote control is enabled for all boards (account-level) */
  remoteControlEnabled?: boolean;
  /** Where the dock is anchored on screen (account-level) */
  dockPosition?: DockPosition;
  /**
   * Widget settings drawer width in px, clamped to 360-560. Per-user
   * account-level preference; falls back to 400 when absent.
   */
  settingsDrawerWidth?: number;
  /**
   * Quiz live-monitor row tinting toggle. When `true` (default), rows are
   * tinted by score band for completed students; when `false`, rows render
   * white. Per-teacher account-level preference.
   */
  quizMonitorColorsEnabled?: boolean;
  /**
   * Quiz live-monitor right-column display. `percent` = score percentage
   * (default), `count` = "answered/total" progress, `hidden` = blank.
   * Per-teacher account-level preference.
   */
  quizMonitorScoreDisplay?: 'percent' | 'count' | 'hidden';
  /** Show Sparty the mascot; absent means shown. */
  spartyEnabled?: boolean;
  /** Alignment guides while moving or resizing widgets; absent means off. */
  alignmentGuidesEnabled?: boolean;
  /** Browser spell check in the teacher's text boxes; absent means on. */
  spellCheckEnabled?: boolean;
  /** Starting length in seconds for the teacher's new timers. 0 or absent means the building default. */
  timeToolStartSeconds?: number;
  /**
   * The user's dock layout (tools + folders, ordered). Synced across devices.
   * When absent, the dock is seeded from building-level admin defaults.
   */
  dockItems?: DockItem[];
  /**
   * Ordered list of all widget/tool types as the user arranged them in the
   * "More" library. Synced across devices.
   */
  libraryOrder?: (WidgetType | InternalToolType)[];
  /**
   * True once the dock has been seeded for this user (either via admin
   * defaults on first sign-in or via wizard completion). Prevents the dock
   * from being re-seeded on subsequent logins.
   */
  dockInitialized?: boolean;
  /**
   * Widget types the user hid from the Widget Library's default view.
   * Independent of dock membership. Synced across devices.
   */
  hiddenTools?: (WidgetType | InternalToolType)[];
  /**
   * IDs of backgrounds the user has starred as favorites. May be preset IDs
   * (Tailwind class strings like `'bg-gradient-to-br from-blue-400'`), HTTPS
   * URLs (Drive uploads or preset images), or `custom:` values (custom solid
   * colors or gradients entered via the color picker).
   */
  favoriteBackgrounds?: string[];
  /**
   * Recently applied background IDs, newest first, capped at 12. Same ID
   * shapes as {@link favoriteBackgrounds}: Tailwind class strings, HTTPS
   * URLs, or `custom:` values.
   */
  recentBackgrounds?: string[];
}

/**
 * Sentinel key used in {@link UserProfile.lastBoardIdByCollection} for
 * root-level Boards (those with no Collection). All read/write sites of the
 * `lastBoardIdByCollection` map must use this constant instead of a literal
 * string to prevent silent typo bugs.
 *
 * Must not both begin and end with `__` — Firestore rejects such field names
 * (the map is written via dotted field path `lastBoardIdByCollection.${key}`).
 */
export const ROOT_COLLECTION_KEY = '_root_' as const;

export interface SharedGroup {
  id: string;
  name: string;
  color?: string;
  /** Provenance only — the roster group's private name never syncs either way. */
  rosterGroupId?: string;
}

export interface SpartStickerDropPayload {
  icon: string;
  color: string;
  label?: string;
  url?: string;
}

/**
 * Role this user plays in a live-shared board link.
 * - `owner`: created the share. Mirrors local edits to /shared_boards/{shareId}.
 * - `collaborator`: joined a Synced share. Mirrors local edits + receives remote.
 * - `viewer`: joined a View-Only share. Read-only locally; receives remote.
 */
export type DashboardShareRole = 'owner' | 'collaborator' | 'viewer';

/** One widget doing one thing inside a Sequence step (docs/adr/0002). */
export interface ConnectionAction {
  widgetId: string;
  /** Action id from config/widgetConnections.ts, e.g. 'restart', 'next'. */
  action: string;
  /** The step's own choice for actions that take one, e.g. which Work Symbol to show. */
  params?: Record<string, unknown>;
}

/** One numbered Step; no actions plus `waitSeconds` makes it a Wait step. */
export interface ConnectionStep {
  id: string;
  actions: ConnectionAction[];
  waitSeconds?: number;
  /** What moves the Sequence on: unset waits for the step's widgets, 'now' doesn't wait, 'next' waits for the Next button. */
  advance?: 'now' | 'next';
}

/** The live pass of a Sequence, carried out only by `deviceId`. */
export interface ConnectionRun {
  deviceId: string;
  stepIndex: number;
  /** When the current step's actions were applied. */
  stepStartedAt: number;
  /** Completed passes through the whole list. */
  loops: number;
  /** The Schedule block that started this Run, for steps that use its end time. */
  block?: ConnectionBlock;
}

/** A Schedule block that is about to end (its warning is due). */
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

/** `followerId` keeps matching `leaderId` the whole time. */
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
  /**
   * Parent collection id, or `null` for root-level Boards (no collection).
   * Optional during the migration window; populated by
   * `collectionsMigration.ts` the first time a legacy dashboard loads.
   */
  collectionId?: string | null;
  /**
   * When true, this Board appears in the Pinned section of the Boards
   * modal and the FAB kebab popover. Independent of `collectionId` —
   * pinned Boards still belong to their Collection. Distinct from
   * `WidgetData.isPinned`, which is a widget-level interaction lock.
   */
  isPinned?: boolean;
  settings?: DashboardSettings;
  libraryOrder?: (WidgetType | InternalToolType)[];
  /** The class most recently picked by a widget on this board; new roster widgets start on it. */
  defaultRosterId?: string;
  updatedAt?: number;
  /** Viewport width (px) when the dashboard was last saved. Used for proportional layout scaling on load. */
  viewportWidth?: number;
  /** Viewport height (px) when the dashboard was last saved. Used for proportional layout scaling on load. */
  viewportHeight?: number;
  /** ID of the /shared_boards/{shareId} doc this dashboard is linked to (live share). */
  linkedShareId?: string;
  /** This user's role in the linked share. */
  linkedShareRole?: DashboardShareRole;
  /** Cached host display name for the share banner. */
  linkedShareHostName?: string;
  /** The share's host uid, recorded at join; a share doc naming another host is treated as ended. */
  linkedShareHostUid?: string;
  /** True after the host has revoked the share — guests see a "share ended" indicator. */
  linkedShareEnded?: boolean;
  /**
   * Live annotation overlay (the pencil-icon draw-over). When the dashboard is
   * part of a live share, this rides through the mirror so host + collaborator
   * strokes propagate to all participants. Viewers receive but cannot write.
   */
  annotationOverlay?: {
    objects: DrawableObject[];
    updatedAt?: number;
    /** Canvas the ink was authored on, so a different window scales it. */
    canvasWidth?: number;
    canvasHeight?: number;
  };
  /** When Claude last created or edited this board through the connector (server-written). */
  claudeEditedAt?: number;
  /** Whether Claude's last change made the board or edited it. */
  claudeAction?: 'created' | 'edited';
  /** True until the teacher opens the board after Claude's change; drives the Boards list badge. */
  claudeUnseen?: boolean;
  /** Last trigger value each widget acted on, so one device acts per Timer or Connection trigger (utils/boardTriggerClaim.ts). */
  triggerClaims?: Record<string, number>;
  /** Teacher-made Connections between this board's widgets (docs/adr/0002). */
  connections?: WidgetConnection[];
}

/**
 * Mode the host chose when creating a share link. Persisted on the
 * /shared_boards/{shareId} doc as `intendedMode` so the recipient flow can
 * honor the host's choice instead of letting the recipient pick.
 */
export type SharedBoardIntendedMode =
  'copy' | 'synced' | 'view-only' | 'substitute';

/**
 * Per-roster Drive permission record persisted on a substitute share when the
 * host opts to share their rosters with a sub. The expiration sweep cloud
 * function (Phase 5) iterates this list to revoke each grant by
 * `permissionId` once the share expires or is deleted.
 */
export interface SubstituteShareDriveGrant {
  email: string;
  fileId: string;
  permissionId: string;
}

/** Non-PII roster metadata on a substitute share; names stay in the Drive file. */
export interface SubstituteShareRoster {
  id: string;
  name: string;
  driveFileId: string;
}

/**
 * Substitute-mode-only fields persisted on `/shared_boards/{shareId}` when
 * `intendedMode === 'substitute'`. The widgets field on the doc carries the
 * same snapshot as `initialState`; the host never updates either after
 * creation, so the sub view is frozen for the lifetime of the share.
 */
export interface SubstituteShareFields {
  /** ms epoch — defaults to sharedAt + 48h, max 14 days. */
  expiresAt: number;
  /** Canonical building id (config/buildings.ts). Subs filter by this. */
  buildingId: string;
  /** Immutable widgets snapshot at creation time. */
  initialState: WidgetData[];
  /** Optional @orono.k12.mn.us emails granted Drive access. */
  subEmails?: string[];
  /** Phase 5: per-email/file Drive permission ids for revocation. */
  driveGrants?: SubstituteShareDriveGrant[];
  /** Rosters the sub may load from Drive; the first is the active one. */
  sharedRosters?: SubstituteShareRoster[];
  /** Drive file holding the shared boards' student names (plan §3.4). */
  namesFileId?: string;
}

/** Per-participant entry on a /shared_boards/{shareId} doc. */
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
    /** A quieter second choice beside the action, such as "No thanks". */
    secondary?: { label: string; onClick: () => void };
    /** Live-tour anchor id for the action button. */
    tourId?: string;
    /** Keeps the toast until the teacher dismisses it or takes the action. */
    persist?: boolean;
  };
  /** Set while the toast eases out, just before it is removed. */
  leaving?: boolean;
  /** A newer toast with the same key replaces this one. */
  replaceKey?: string;
}

export type WidgetCategory =
  'time' | 'management' | 'instruction' | 'interaction' | 'media' | 'fun';

export interface ToolMetadata {
  type: WidgetType | InternalToolType;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  color: string;
  /** Library filter category; see WIDGET_CATEGORIES in config/tools.ts */
  category?: WidgetCategory;
  /** Synonyms/related terms matched by the library's fuzzy search */
  keywords?: string[];
  defaultWidth?: number;
  defaultHeight?: number;
  minWidth?: number;
  minHeight?: number;
  /** For custom-widget type: the Firestore doc ID of the specific custom widget */
  customWidgetId?: string;
  /** For custom-widget type: the emoji icon of the custom widget */
  customWidgetIcon?: string;
}

export type AccessLevel = 'admin' | 'beta' | 'public';

/**
 * Distribution tier of the signed-in user (docs/wide-distro-plan.md Phase 3).
 * Ordering for `minTier` checks: free < org < internal.
 * - 'internal': email domain is in the internal-domains list (Orono staff).
 * - 'org': not internal, but a member of an organization
 *   (`/organizations/{orgId}/members/{email}` doc exists).
 * - 'free': everyone else.
 */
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
  | 'choose-all-extra-picks'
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
  /** Generate with AI on a Help Center tour: fills its title, description, category, audience and widgets. */
  | 'help-center-ai'
  /** Embed: a Reload button on the floating toolbar that reloads just the embedded page. */
  | 'embed-reload'
  /** Mini App results: Show, Hide or Follow class for one student on the results page (AB-520). */
  | 'mini-app-student-results'
  /** Mini Apps: AI builds graded apps, with questions and an answer key, for teachers with Mini App submissions. */
  | 'mini-app-ai-graded'
  /** Fill in the blank: Dropdown and Drag blank types beside Typed (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M6). */
  | 'quiz-blank-types'
  /** Need Do Put Then redesign: toggled columns, inline editing, Materials sync. */
  | 'need-do-put-then-redesign'
  /** Students can show their answers from the last attempt during a retake. */
  | 'previous-attempt-answers'
  /** Weather: a details panel (dew point, humidity, wind and more) in buildings the admin allows. */
  | 'weather-details'
  /** Seating Chart saved seating plans, shuffle rules and print (poll-pro/SEATING_CHART_PLAN.md). */
  | 'seating-chart-plans'
  /** Seating Chart rebuild: room editor, student photos, seats per class, one-page print. */
  | 'seating-chart-v2'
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
  /** Library and Assigned tabs with a status per class (docs/plans/ASSIGNED_TAB.md D19). */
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
  | 'student-live-tours'
  /** Student Overview shows published results, and Up next rows say View results. */
  | 'student-results-overview'
  /** Quiz questions get a second Modified version, Level 2, for students with more significant needs. */
  | 'modification-levels'
  /** Support staff attached to chosen students, and their Caseload page (docs/plans/SUPPORT_STAFF.md). */
  | 'support-staff'
  /** Support notes between Support staff and a student's teachers; also needs `support-staff` (docs/plans/CASELOAD_REDESIGN.md C24). */
  | 'support-notes'
  /** Support staff run an assignment for one of their students (docs/plans/CASELOAD_REDESIGN.md C7). */
  | 'support-staff-run'
  /** Sidebar Library page; Rubrics first, then Assigned and every library. */
  | 'library-page'
  /** Another district's admins get their own District settings and Substitute Portal. */
  | 'district-admins'
  /** Writing results: show or hide one student's score and feedback apart from Return. */
  | 'writing-student-results'
  /** Quiz card menu: export a quiz as a PDF or CSV, with or without its answer key. */
  | 'quiz-export'
  /** Dice widget: coin flip, spinner, random number, tally and add/remove on the face. */
  | 'dice-modes'
  /** Scoreboard: click a team name on the widget to rename it. */
  | 'scoreboard-face-edit'
  /** Grading: a teacher's reusable Comment bank on written-answer highlights (docs/plans/COMMENT_BANK.md). */
  | 'comment-bank'
  /** Quiz Print paper copies: pick Blank copies or Specific students first. */
  | 'paper-copies-choice'
  /** Quiz passwords: one for the class and one for any student, checked on the server before the quiz opens. */
  | 'assignment-passwords'
  /** Quiz monitor: one Let in now that also reopens or unlocks, past any close. */
  | 'student-let-in'
  /** To-Dos and Text: link words to a web address, a widget or a library item. */
  | 'widget-links';

/** Which paid dictation extras a student's page may use, from `getSpeechToTextAccessV1`. */
export interface SpeechToTextSettings {
  /** `hybrid` sends each spoken phrase to the AI transcriber; `browser` is the free engine alone. */
  engine: 'browser' | 'hybrid';
  /** Offers the student the Tidy up button. */
  tidyUp: boolean;
}

/** `ai_usage/global_speech_to_text_{YYYY-MM}`: this month's paid dictation use. */
export interface SpeechToTextUsage {
  seconds?: number;
  clips?: number;
  tidyCalls?: number;
}

/** `admin_settings/quiz_translation` — curated languages and org monthly caps (plan §7). */
export interface QuizTranslationSettings {
  /** Codes from `QUIZ_TRANSLATION_LANGUAGES` the district offers. */
  enabledLanguages: string[];
  monthlyCapUnits: number;
  monthlyCapOutputTokens: number;
  updatedAt: number;
  updatedBy: string;
}

/** `admin_settings/quiz_read_aloud` — voice mapping for quiz read-aloud (docs/plans/shipped/QUIZ_READ_ALOUD.md §3). */
/** One spoken unit of a question (docs/plans/shipped/QUIZ_READ_ALOUD.md §4.1). */
export type QuizReadAloudPart =
  | { kind: 'question' }
  | { kind: 'choice'; index: number }
  | { kind: 'matchingLeft' | 'matchingRight' | 'orderingItem'; index: number }
  | { kind: 'stimulus'; stimulusId: string }
  | { kind: 'whole' };

/** SSML mark timing inside a `whole` recording; drives the row highlight (D9). */
export interface QuizReadAloudTiming {
  kind: string;
  index?: number;
  startMs: number;
}

/** `session.readAloud`: part key → Storage path, plus timings and stimulus chunk order. */
export interface QuizReadAloudManifest {
  status: 'preparing' | 'ready' | 'partial' | 'failed';
  voice: string;
  preparedAt?: number;
  startedAt?: number;
  files: Record<string, string>;
  timings?: Record<string, QuizReadAloudTiming[]>;
  stimulusChunks?: Record<string, string[]>;
  failedKeys?: string[];
  /** Translated audio, keyed by translation locale; English above is never touched. */
  localized?: Record<string, QuizReadAloudLocaleManifest>;
  /** Why a `failed` prepare gave up, when it was not per-part synthesis. */
  failedReason?: string;
}

/** One translated locale's slice of `session.readAloud` (same part keys, translated voice). */
export interface QuizReadAloudLocaleManifest {
  voice: string;
  files: Record<string, string>;
  timings?: Record<string, QuizReadAloudTiming[]>;
  failedKeys?: string[];
}

export interface QuizReadAloudAdminSettings {
  /** BCP-47 tag -> Neural2 voice name. */
  voicesByLanguage: Record<string, string>;
  /** BCP-47 tag -> Standard voice name used past the monthly Neural2 cap. */
  standardVoicesByLanguage: Record<string, string>;
  defaultLanguage: string;
  neural2MonthlyCapChars: number;
  speakingRateDefault: number;
}

export interface GlobalFeaturePermission {
  featureId: GlobalFeature;
  accessLevel: AccessLevel;
  betaUsers: string[];
  /** People who never get this feature, admins included; beats every other rule. */
  excludedUsers?: string[];
  enabled: boolean;
  /**
   * Building IDs allowed access. Empty array or `undefined` means
   * "no building restriction" — the feature applies org-wide.
   * Non-empty array means: user must have at least one of these
   * buildings in their `selectedBuildings` to pass the gate.
   */
  buildings?: string[];
  /**
   * Minimum user tier required to access the feature (free < org <
   * internal). `undefined` means available to all tiers — the back-compat
   * default for every doc written before the tier model existed.
   * Admins bypass this check (same as accessLevel).
   */
  minTier?: UserTier;
  config?: Record<string, unknown>;
  /** Set by the Graduate button: a `keep` preview now sits with its widget or on the Features tab. */
  graduated?: boolean;
  /** Teachers may add or remove themselves on the Beta list (setPreviewOptInV1). */
  userOptIn?: boolean;
  /** Public only: the percent of teachers who get it; unset or 100 means everyone. Beta Users stay in. */
  rolloutPercent?: number;
}

/**
 * Assignment mode for student-facing widgets that can either collect submissions
 * or be shared as view-only experiences. Set org-wide by an admin via Global
 * Settings; frozen onto each assignment/session at creation time so flipping
 * the admin toggle never alters the behavior of in-flight assignments.
 */
export type AssignmentMode = 'submissions' | 'view-only';

/** Widgets whose assignment behavior is controlled by AssignmentModesConfig. */
export type AssignmentWidgetKey =
  'quiz' | 'videoActivity' | 'miniApp' | 'guidedLearning';

/**
 * Stored as the `config` of the `assignment-modes` GlobalFeaturePermission doc.
 * Missing keys default to `'submissions'` (preserves pre-feature behavior).
 */
export type AssignmentModesConfig = Partial<
  Record<AssignmentWidgetKey, AssignmentMode>
>;

export interface AppSettings {
  geminiDailyLimit: number;
  logoUrl?: string;
  /**
   * The protection settings the teacher last published with. Used as the
   * pre-fill for the next "Publish Results" dialog so teachers don't have to
   * re-pick on every publish. Initialised from `RESULTS_PROTECTION_DEFAULTS`
   * if unset.
   */
  lastResultsProtection?: ResultsProtection;
}

/**
 * Grade level categories for widget relevance filtering.
 * Used to help teachers discover age-appropriate widgets without restricting access.
 *
 * Granular ranges (internal values → UI labels):
 * - 'k-2'  → "K-2": Kindergarten through 2nd grade
 * - '3-5'  → "3-5": 3rd through 5th grade
 * - '6-8'  → "6-8": 6th through 8th grade (middle school)
 * - '9-12' → "9-12": 9th through 12th grade (high school)
 * - 'universal' → "Universal": Appropriate for all grades
 *
 * Together with the 'all' option in {@link GradeFilter}, this corresponds to the
 * UI/metadata filter options: "K-2, 3-5, 6-8, 9-12, Universal, All".
 */
export type GradeLevel = 'k-2' | '3-5' | '6-8' | '9-12';

/**
 * Where the widget dock renders on screen. Persisted per-user in the
 * `userProfile/profile` Firestore document and surfaced via `useAuth()`.
 */
export type DockPosition = 'bottom' | 'left' | 'right';

/**
 * Grade filter values including the 'all' ("All") option used in the UI.
 * Combined with {@link GradeLevel}, this yields: "K-2, 3-5, 6-8, 9-12, All".
 * Used for filtering widgets in the sidebar.
 */
export type GradeFilter = GradeLevel | 'all';

/**
 * Feature permission settings for controlling widget access across different user groups.
 *
 * @remarks
 * - If no permission record exists for a widget, it defaults to public access (all authenticated users)
 * - When `enabled` is false, the widget is completely disabled for all users including admins
 * - Access levels:
 *   - 'admin': Only administrators can access (alpha testing)
 *   - 'beta': Only users in the betaUsers email list can access (beta testing)
 *   - 'public': All authenticated users can access (general availability)
 */
export interface FeaturePermission {
  /** The type of widget this permission applies to */
  widgetType: WidgetType | InternalToolType;
  /** The access level determining who can use this widget */
  accessLevel: AccessLevel;
  /** Array of email addresses for beta testing access (only used when accessLevel is 'beta') */
  betaUsers: string[];
  /** People who never get this widget, admins included; beats every other rule. */
  excludedUsers?: string[];
  /** When false, disables the widget for everyone including admins */
  enabled: boolean;
  /** Buildings that get the widget; empty or absent means every building. Admins bypass it. */
  buildings?: string[];
  /** Optional override for grade levels. If set, this takes precedence over the static configuration. */
  gradeLevels?: GradeLevel[];
  /** Optional override for the widget's display name. */
  displayName?: string;
  /**
   * Minimum user tier required to access the widget (free < org <
   * internal). `undefined` means available to all tiers — the back-compat
   * default for every doc written before the tier model existed.
   * Admins bypass this check (same as accessLevel).
   */
  minTier?: UserTier;
  /** Optional global configuration for the widget (e.g., API keys, target IDs). */
  config?: Record<string, unknown>;
}

/** `feature_permissions/quiz.config` — admin-level quiz gates, per building. */
export interface QuizBuildingConfig {
  /** 'teacher-choice' (default) | 'force-on' | 'force-off' for the raise-hand button. */
  handRaiseMode?: 'teacher-choice' | 'force-on' | 'force-off';
  /** Live view always shows the student "Your teacher is viewing your quiz"; absent = the teacher chooses. */
  liveViewAlwaysNotify?: boolean;
}

export interface CarRiderProGlobalConfig {
  /** District portal login URL for the Car Rider Pro dismissal widget */
  url?: string;
}

export interface BlendingBoardGlobalConfig {
  /** Embedded research/blending board URL configured by district admin */
  url?: string;
}

export interface First5GlobalConfig {
  /** The day number as of the reference date */
  activeDayNumber?: number;
  /** ISO date string (YYYY-MM-DD) when activeDayNumber was last set */
  referenceDate?: string;
  /** Per-building dock visibility overrides */
  dockDefaults?: Record<string, boolean>;
}

/**
 * Per-instance config for the `first-5` widget. The widget reads all of its
 * runtime configuration from the admin-managed {@link First5GlobalConfig}
 * (fetched from Firestore via `useFirst5Url`), so an individual `first-5`
 * widget instance carries no per-instance settings — its `widget.config` is
 * an empty object. This interface exists so `first-5` is represented in the
 * `WidgetConfig` union and `ConfigForWidget<'first-5'>` (which would otherwise
 * resolve to `never`).
 *
 * It carries a single optional brand field rather than being a truly empty
 * interface: an empty `{}` interface trips `no-empty-object-type`, while
 * `Record<string, never>` adds an index signature that breaks the
 * `WidgetConfig` union spreads in DashboardContext. An optional brand keeps an
 * empty `{}` assignable (the runtime config is always empty) without either
 * problem — so no lint suppression is needed.
 */
export interface First5Config {
  /**
   * Discriminant only — never written at runtime. Present so the interface is
   * non-empty (and has no index signature); `first-5` has no per-instance
   * settings.
   */
  readonly __brand?: 'first-5';
}

export interface LunchCountGlobalConfig {
  /** Google Sheet ID for Schumann Elementary submissions */
  schumannSheetId?: string;
  /** Google Sheet ID for Intermediate School submissions */
  intermediateSheetId?: string;
  /** Apps Script web app URL used to POST submission data (by the browser, or by submitLunchCountV1 when its preview is on). */
  submissionUrl?: string;
}

export interface BackgroundPreset {
  id: string;
  url: string;
  label: string;
  thumbnailUrl?: string;
  active: boolean; // Whether it shows up for users
  accessLevel: AccessLevel; // Who can see it
  betaUsers: string[]; // Specific users if beta
  createdAt: number;
  /** Admin-defined category label (e.g. "Nature", "Holidays") */
  category?: string;
  /** Admin-defined tags for filtering (e.g. ["calm", "holiday"]) */
  tags?: string[];
  /** Building IDs this background is assigned to; empty/undefined = all buildings */
  buildingIds?: string[];
  /** Whether this background is featured in the sidebar overview (max ~6 per category) */
  featured?: boolean;
}

// --- GLOBAL STYLING TYPES ---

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
  windowTransparency: number; // 0 to 1
  windowBorderRadius: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  dockTransparency: number; // 0 to 1
  dockBorderRadius: 'none' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | 'full';
  dockTextColor: string; // hex color
  dockTextShadow: boolean;
  /** Custom brand colors — injected as CSS variables at the dashboard root */
  primaryColor?: string; // hex, defaults to brand-blue-primary (#2d3f89)
  accentColor?: string; // hex, defaults to brand-red-primary (#ad2122)
  windowTitleColor?: string; // hex, defaults to white (#ffffff)
}

/**
 * Configuration for the universal widget scaling system.
 * Defines how a widget should be scaled within its window.
 */
export interface ScalingConfig {
  /** The target internal width (in pixels) the widget is designed for. */
  baseWidth: number;
  /** The target internal height (in pixels) the widget is designed for. */
  baseHeight: number;
  /**
   * If true, the widget's internal layout can expand horizontally or vertically
   * beyond the base dimensions while maintaining the calculated scale.
   * Useful for widgets with flexible content like text or lists.
   */
  canSpread?: boolean;
  /**
   * If true, skips the automatic JS-based scaling.
   * Modern widgets should use CSS Container Queries instead.
   */
  skipScaling?: boolean;
  /**
   * Optional padding override (e.g. 0).
   * Used to eliminate excess space in modern layouts.
   */
  padding?: number;
}

// --- ANNOUNCEMENT SYSTEM TYPES ---

export type AnnouncementActivationType = 'manual' | 'scheduled';
export type AnnouncementDismissalType =
  'user' | 'scheduled' | 'duration' | 'admin';

/**
 * An admin-created announcement that is pushed to users' dashboards as an overlay widget.
 * Stored in Firestore under /announcements/{id}.
 * All authenticated users can read; only admins can write.
 */
export interface Announcement {
  id: string;
  /** Admin-facing label for this announcement */
  name: string;
  /** The widget type to display in the overlay */
  widgetType: WidgetType;
  /**
   * The widget's configuration. Stored as a flexible record so partial configs
   * from the admin form round-trip cleanly through Firestore.
   */
  widgetConfig: Record<string, unknown>;
  /** Pixel dimensions for the widget window */
  widgetSize: { w: number; h: number };
  /** When true, the announcement expands to fill the full viewport */
  maximized: boolean;
  /** Whether activation is triggered manually or at a scheduled time of day */
  activationType: AnnouncementActivationType;
  /** HH:MM in 24h format — used when activationType is 'scheduled' */
  scheduledActivationTime?: string;
  /** YYYY-MM-DD local date — used when activationType is 'scheduled' */
  scheduledActivationDate?: string;
  /** YYYY-MM-DD local date — optional auto-deactivate end date (paired with scheduledEndTime) */
  scheduledEndDate?: string;
  /** HH:MM in 24h format — optional auto-deactivate end time (paired with scheduledEndDate) */
  scheduledEndTime?: string;
  /** Whether the announcement is currently active (visible to targeted users) */
  isActive: boolean;
  /**
   * Timestamp (ms) when this announcement was most recently activated.
   * Used as a push epoch — if a user dismissed it before this timestamp, it shows again.
   */
  activatedAt: number | null;
  /** How the overlay can be dismissed by end users */
  dismissalType: AnnouncementDismissalType;
  /** HH:MM in 24h format — used when dismissalType is 'scheduled' */
  scheduledDismissalTime?: string;
  /** Seconds until auto-dismiss — used when dismissalType is 'duration' */
  dismissalDurationSeconds?: number;
  /**
   * Building IDs this announcement targets.
   * An empty array means no building-level targeting.
   * This is a broadcast to everyone only when targetUsers is also empty.
   */
  targetBuildings: string[];
  /**
   * Email addresses this announcement targets.
   * An empty array means no user-level targeting (falls back to building targeting).
   * When both targetBuildings and targetUsers are set, OR logic is used.
   * Older Firestore documents may omit this field; treat an omitted value the same as [].
   */
  targetUsers?: string[];
  createdAt: number;
  updatedAt: number;
  /** Email of the admin who created/last modified this announcement */
  createdBy: string;
  /**
   * The organization this announcement belongs to (multi-tenant isolation).
   * Stamped to the creating admin's `orgId` at create time (Orono = 'orono').
   * OMITTED for legacy docs created before org-isolation shipped — an absent
   * value is treated as operator-org/global and stays visible to all
   * authenticated users (the overlay's client filter and the Firestore read
   * rule both keep legacy docs readable, preserving existing behavior).
   * A backfill script (scripts/migrateAnnouncements.js) stamps 'orono' onto
   * every legacy doc before the External launch.
   */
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
  // Brand color defaults — shared source of truth used by DashboardView (CSS vars) and StylePanel (pickers)
  primaryColor: '#2d3f89', // brand-blue-primary
  accentColor: '#ad2122', // brand-red-primary
  windowTitleColor: '#ffffff',
};

// --- DASHBOARD TEMPLATE TYPES ---

/**
 * A reusable dashboard template that admins can define and assign to users.
 * Stored in Firestore under /dashboard_templates/{id}.
 * All authenticated users can read; only admins can write.
 */
export interface DashboardTemplate {
  id: string;
  name: string;
  description: string;
  /**
   * Discriminates Board templates (this interface) from Collection
   * templates (see CollectionTemplate). Optional + literal 'board' so
   * legacy docs without the field deserialize as Board templates with
   * zero migration. Always pass 'board' when writing new docs.
   */
  type?: 'board';
  /** Snapshot of widgets to pre-populate the dashboard with */
  widgets: WidgetData[];
  /** Optional global style override applied when template is deployed */
  globalStyle?: Partial<GlobalStyle>;
  /** Optional background to apply (Tailwind class, hex, gradient, or URL) */
  background?: string;
  /** The board's Connections, without Runs. */
  connections?: WidgetConnection[];
  /** Tag labels for filtering in the template browser */
  tags: string[];
  /** Grade-level targeting — empty means applicable to all grades */
  targetGradeLevels: GradeLevel[];
  /** Building IDs this template is offered to; empty = all buildings */
  targetBuildings: string[];
  /** Whether this template is available to users (replaces isPublished) */
  enabled: boolean;
  /** Who can see/use this template */
  accessLevel: 'admin' | 'beta' | 'public';
  createdAt: number;
  updatedAt: number;
  createdBy: string; // admin email
}

/**
 * A single Board's snapshot when embedded inside a CollectionTemplate.
 * Mirrors the fields that `sanitizeBoardSnapshot` preserves — the rest
 * of a Dashboard's surface is host-specific and stripped at capture
 * time. `id` is the host's original Board id; the importer assigns a
 * fresh id during instantiation, so this id is for ordering / debugging
 * only.
 */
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
  /** The board's Connections, without Runs. */
  connections?: WidgetConnection[];
  createdAt: number;
}

/**
 * A Collection's metadata captured for the template browser. Mirrors the
 * subset of `Collection` that admins curate; the recipient's
 * createCollection action stamps fresh `id`, `order`, `createdAt` /
 * `updatedAt`, and `parentCollectionId: null` (templates always land at
 * root — admins or teachers move them after).
 */
export interface CollectionTemplateSnapshot {
  name: string;
  color?: string;
  icon?: string;
  /**
   * Optional default-board hint: the snapshot id of the Board that
   * should be marked as the Collection's default on first open. Stored
   * as the `BoardTemplateSnapshot.id`; resolved to the recipient's new
   * Board id at hydration time. Undefined means no default.
   */
  defaultBoardSnapshotId?: string;
}

/**
 * A Collection-level template. Same Firestore collection as
 * `DashboardTemplate` (`/dashboard_templates/`) — the `type` field
 * discriminates. Admin-curated, authed-read, same rule gate.
 */
export interface CollectionTemplate {
  id: string;
  type: 'collection';
  name: string;
  description: string;
  collectionSnapshot: CollectionTemplateSnapshot;
  /** Ordered list — defines the order child Boards appear in the new Collection. */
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

/**
 * Union of every doc shape stored in `/dashboard_templates/`. Read sites
 * MUST discriminate via `isCollectionTemplate` / `isBoardTemplate` before
 * accessing Board-only fields like `widgets`.
 */
export type AnyTemplate = DashboardTemplate | CollectionTemplate;

export const isCollectionTemplate = (t: AnyTemplate): t is CollectionTemplate =>
  t.type === 'collection';

export const isBoardTemplate = (t: AnyTemplate): t is DashboardTemplate =>
  t.type === 'board' || t.type === undefined;

// --- CUSTOM WIDGET TYPES (Phase 3: No-Code Widget Builder) ---

/** Block types available in the visual block builder */
export type CustomBlockType =
  // Display blocks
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

/** Events that blocks can fire */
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

/** Actions that blocks can receive */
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

/** An IFTTT-style connection between two blocks */
export interface BlockConnection {
  id: string;
  sourceBlockId: string;
  event: string; // BlockEvent (string for flexibility)
  targetBlockId: string;
  action: BlockAction;
  /** Optional string payload (e.g. text for set-text, sound name for play-sound) */
  actionPayload?: string;
  /** Optional numeric payload (e.g. value for set-value, add-score) */
  actionValue?: number;
  /** Optional guard condition */
  condition?: {
    watchBlockId: string;
    operator: 'gte' | 'lte' | 'eq' | 'neq';
    value: number | boolean;
  };
}

/** Style overrides for an individual block cell */
export interface BlockStyle {
  backgroundColor?: string;
  textColor?: string;
  borderRadius?: string;
  padding?: string;
  fontSize?: string;
}

/** Per-block config types */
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
  icon: string; // lucide key (or legacy emoji)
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
  correctPairs: number[]; // rightItems[i] matches leftItems[correctPairs[i]]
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

/** A single block placed in a grid cell */
export interface CustomBlockDefinition {
  id: string;
  type: CustomBlockType;
  config: BlockConfig;
  style: BlockStyle;
  /** Auto-generated human-readable name, e.g. "Button A1" */
  name?: string;
}

/** A cell in the custom widget grid */
export interface CustomGridCell {
  id: string;
  colStart: number;
  rowStart: number;
  colSpan: number;
  rowSpan: number;
  block: CustomBlockDefinition | null;
}

/** Grid layout for a block-mode custom widget */
export interface CustomGridDefinition {
  columns: number; // 1–4
  rows: number; // 1–8
  cells: CustomGridCell[];
  connections: BlockConnection[];
}

/** An admin-configurable setting exposed by a custom widget */
export interface CustomWidgetSettingDef {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'select';
  defaultValue: string | number | boolean;
  options?: string[]; // for type 'select'
}

/** Firestore document for a published custom widget */
export interface CustomWidgetDoc {
  id: string;
  slug: string;
  title: string;
  description?: string;
  icon: string; // lucide key (or legacy emoji)
  color: string; // Tailwind bg-* class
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

/** Config stored in WidgetData for a custom-widget instance */
export interface CustomWidgetConfig {
  /** ID of the CustomWidgetDoc in Firestore */
  customWidgetId: string;
  /** Admin-configured settings values (keyed by CustomWidgetSettingDef.key) */
  adminSettings?: Record<string, string | number | boolean>;
}

/**
 * A user-saved widget shortcut. Created when a user taps "Save as widget" on
 * a configurable widget (currently Mini Apps) — the widget's config is frozen
 * into `config` and surfaced as a one-tap entry in the user's dock and
 * Widget Library. Per-user; lives at /users/{uid}/saved_widgets/{id}.
 */
/**
 * Narrow union of widget types eligible to be saved as user shortcuts.
 * Only `miniApp` produces saved widgets today; widening this requires
 * deciding what `config` shape each new type freezes (see SavedWidget.config).
 */
export type SavedWidgetType = 'miniApp';

export interface SavedWidget {
  id: string;
  /** The underlying widget type to instantiate */
  widgetType: SavedWidgetType;
  /** Display name shown in the dock and library */
  title: string;
  /** Icon key from CUSTOM_WIDGET_ICON_OPTIONS */
  icon: string;
  /** Tailwind bg-* class (e.g. 'bg-purple-500') */
  color: string;
  /** Frozen config snapshot used to instantiate the widget */
  config: Partial<MiniAppConfig>;
  /** Whether this saved widget is pinned to the dock toolbar */
  pinnedToDock: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RemoteGlobalConfig {
  dockDefaults?: Record<string, boolean>;
}

// === Video Activity assignments ===
// Assignment-lifecycle types for the Video Activity widget's Wave 2 library.
// Mirrors the shape of QuizAssignment* but scoped to Video Activity sessions.

export type VideoActivityAssignmentStatus = 'active' | 'paused' | 'inactive';

/** See `VideoActivityAssignment.sync`. Mirrors `QuizAssignmentSyncLinkage`. */
export interface VideoActivityAssignmentSyncLinkage {
  groupId: string;
  syncedVersion: number;
}

/** Persisted settings for a Video Activity assignment (session behavior flags). */
export interface VideoActivityAssignmentSettings {
  /** Free-text label shown in the archive (e.g. "Period 2"). */
  className?: string;
  /** Player-behavior toggles captured at assign time (autoPlay, etc.). */
  sessionSettings: VideoActivitySessionSettings;
  /**
   * Assignment-policy options (security, feedback, scoring). Mirrors
   * `QuizAssignmentSettings.sessionOptions`. Optional so legacy assignments
   * persist without these knobs; consumers default missing fields safely.
   */
  sessionOptions?: VideoActivitySessionOptions;
  /**
   * Score visibility level chosen by the teacher. Authoritative for what the
   * student sees on the post-completion screen.
   */
  scoreVisibility?: VideoActivityScoreVisibility;
  /** Server-set timestamp for when scores were published (publishScoresModal). */
  scorePublishedAt?: number;
  /**
   * Per-roster period name(s) the assignment targets. Mirrors
   * `QuizAssignment.periodNames` — populated at create time from the
   * roster picker so the student-app post-PIN picker has stable labels.
   */
  periodNames?: string[];
  /**
   * Single period name for legacy compatibility. Set to `periodNames[0]` at
   * write time so pre-multiclass clients can still read a single label.
   * Mirrors `QuizAssignment.periodName`.
   */
  periodName?: string;
  /**
   * Display name of the teacher who owns this assignment. Surfaces in the
   * exported PLC sheet's "Teacher" column. Mirrors `QuizAssignment.teacherName`.
   */
  teacherName?: string;
  /**
   * PLC linkage. Set when the teacher opts into PLC mode at assign time. The
   * `sheetUrl` on this sub-object is the canonical export target — when
   * absent, PR3 auto-creates the sheet on first export. Mirrors
   * `QuizAssignment.plc`.
   */
  plc?: PlcLinkage;
  /**
   * Sync-group linkage. Present iff this assignment was created from (or
   * imported as) a synced share. Drives the per-assignment "Sync" button
   * which detects divergence against `/synced_video_activities/{groupId}`
   * and offers to pull the canonical's latest content.
   */
  sync?: VideoActivityAssignmentSyncLinkage;
}

/**
 * A single instance of a Video Activity being assigned. Stored per-teacher at
 * `/users/{teacherUid}/video_activity_assignments/{assignmentId}`. The
 * assignment id is the same id as the matching `/video_activity_sessions/{sessionId}`
 * document (1:1 pairing, matches the Quiz pattern).
 */
export interface VideoActivityAssignment
  extends
    VideoActivityAssignmentSettings,
    SubLaunchedSessionFields,
    PeriodAccessSessionFields {
  /** Assignment UUID — also the sessionId. */
  id: string;
  activityId: string;
  activityTitle: string;
  /** Drive file id of the source activity so downstream views can rehydrate. */
  activityDriveFileId: string;
  teacherUid: string;
  status: VideoActivityAssignmentStatus;
  /** 'teacher' for a live, board-paced run; absent on self-paced and older assignments. */
  sessionMode?: VideoActivitySessionMode;
  createdAt: number;
  updatedAt: number;
  /** Unified roster targeting. New (post-unification) assignments write this;
   *  legacy assignments read via `className` / session.classIds only. See
   *  `utils/resolveAssignmentTargets.ts`. */
  rosterIds?: string[];
  /** Session class ids mirrored onto the assignment (e.g. `schoology:<contextId>`); read-only. */
  classIds?: string[];
  /** Display titles for `classIds`, mirrored from the session; read-only. */
  classPeriodByClassId?: Record<string, string>;
  /** Frozen at creation from the org-wide `assignment-modes` admin setting.
   *  Mirrors VideoActivitySession.mode. Absent on pre-feature assignments. */
  mode?: AssignmentMode;
  /**
   * Set when this assignment is attached to a Google Classroom coursework item
   * via the add-on. Mirrors the matching `VideoActivitySession.classroomAttachment`
   * (written together at attach time). `maxPoints` is the activity's total point
   * value so pushed grades read identically in Classroom.
   */
  classroomAttachment?: ClassroomAttachmentLink;
  /** Item D part 2 — multi-course attachments (read via getClassroomAttachments). */
  classroomAttachments?: ClassroomAttachmentLink[];
  /** Individual-student targeting mode. Default 'class' — legacy behavior untouched.
   *  Written ONLY by `setAssignmentTargetsV1` (M17 §5 B3 canonical rules) — the
   *  client never writes this field. */
  targetMode?: 'class' | 'students';
  /** Only meaningful when `targetMode === 'students'`. Written ONLY by
   *  `setAssignmentTargetsV1` — the client never writes this field. */
  targetStudents?: StudentTargetRef[];
  /** Provenance of picked groups (display only); does not drive resolution. */
  targetGroupIds?: string[];
  /** Per-student accommodation overrides, keyed by `StudentTargetRef.sourcedId`/`email`. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** Students skipped at assign time — no pointer doc is written for them. */
  excludedTargets?: StudentTargetRef[];
  /** Same overrides keyed by pseudonym uid (written ONLY by `setAssignmentTargetsV1`)
   *  so teacher-side scoring can match response docs. Owner-read-only doc only —
   *  never mirrored onto a session or any shared surface (spec §2a). */
  overridesByStudentUid?: Record<string, StudentOverride>;
  /** Write-once served language per pseudonym uid; survives a de-target so old work still grades. */
  servedLanguageByStudentUid?: Record<string, string>;
  /** Plain, PII-free count of refs `setAssignmentTargetsV1` could not target
   *  (M17 §5 B3 canonical rules) — durable "N skipped" marker for list rows,
   *  distinct from the ephemeral toast shown at assign time. */
  targetSkippedCount?: number;
  /** Optional due date (ms epoch), display metadata within the open/close window. */
  dueAt?: number | null;
  /** Per-class due dates by roster id. Absent = one shared date. */
  dueAtByRosterId?: Record<string, number>;
  /** Open/close window (epoch ms). Absent = always open (legacy behavior). */
  openAt?: number | null;
  closeAt?: number | null;
  /** Individually-targeted refs removed via the hub (M17 §5 D3). See `QuizAssignment.removedStudentRefs`. */
  removedStudentRefs?: StudentTargetRef[];
}

// === MiniApp assignments ===
// Appended by Wave 2-MA. Keep in this delimited section so other Wave 2
// migrations appending to types.ts don't collide.

/**
 * A persistent archive row for a MiniApp that the teacher has assigned to
 * students. Lives in `/users/{teacherUid}/miniapp_assignments/{assignmentId}`.
 *
 * Unlike QuizAssignment, a MiniApp assignment is a thin archive record — the
 * actual live student link is the underlying MiniAppSession (see
 * `/mini_app_sessions/{sessionId}`). `sessionId` here is that session's doc id.
 *
 * `status` mirrors the session lifecycle:
 *   - `active`: session is live.
 *   - `inactive`: session has been ended.
 */
export interface MiniAppAssignment extends PeriodAccessSessionFields {
  id: string;
  sessionId: string;
  appId: string;
  appTitle: string;
  assignmentName: string;
  teacherUid: string;
  status: 'active' | 'inactive';
  createdAt: number;
  updatedAt: number;
  /** Unified roster targeting. Present on new (post-unification) assignments.
   *
   *  The student SSO gate lives on the session doc (`MiniAppSession.classIds`,
   *  derived at assign time from these rosters' `classlinkClassId`); the
   *  assignment doc intentionally does NOT mirror `classIds`, matching the
   *  Quiz / VideoActivity / GuidedLearning assignment shapes.
   *
   *  Legacy pre-unification assignments may have no targeting fields at all
   *  and read their targeting via the paired session doc. See
   *  `utils/resolveAssignmentTargets.ts`. */
  rosterIds?: string[];
  /** Mirrors `MiniAppSession.submissionsEnabled`. When true, the runner
   * reveals the Submit button and persists student submissions. */
  submissionsEnabled?: boolean;
  /** Mirrors `MiniAppSession.mode`. Frozen at creation from the admin
   *  `assignment-modes` setting. Absent on pre-feature assignments. */
  mode?: AssignmentMode;
  /** Individual-student targeting mode. Default 'class' — legacy behavior untouched. */
  targetMode?: 'class' | 'students';
  /** Only meaningful when `targetMode === 'students'`. */
  targetStudents?: StudentTargetRef[];
  /** Provenance of picked groups (display only); does not drive resolution. */
  targetGroupIds?: string[];
  /** Per-student accommodation overrides, keyed by `StudentTargetRef.sourcedId`/`email`. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** Students skipped at assign time — no pointer doc is written for them. */
  excludedTargets?: StudentTargetRef[];
  /** Same overrides keyed by pseudonym uid (written ONLY by `setAssignmentTargetsV1`)
   *  so teacher-side scoring can match response docs. Owner-read-only doc only —
   *  never mirrored onto a session or any shared surface (spec §2a). */
  overridesByStudentUid?: Record<string, StudentOverride>;
  /** Write-once served language per pseudonym uid; survives a de-target so old work still grades. */
  servedLanguageByStudentUid?: Record<string, string>;
  /** Optional due date (ms epoch), display metadata within the open/close window. */
  dueAt?: number | null;
  /** Open/close window (epoch ms). Absent = always open (legacy behavior). */
  openAt?: number | null;
  closeAt?: number | null;
  /** Count of individually-targeted students `setAssignmentTargetsV1` could
   *  not resolve to a pointer doc (PII-free — names are shown ephemerally
   *  via a toast at assign time only, never persisted). Drives the "N
   *  skipped" row marker in the assignments list. */
  targetSkippedCount?: number;
  /** Individually-targeted refs removed via the hub (M17 §5 D3). See `QuizAssignment.removedStudentRefs`. */
  removedStudentRefs?: StudentTargetRef[];
  /** Mirrors `MiniAppSession.resultsVersion`; only these rows can publish scores. */
  resultsVersion?: 2;
  /** Mirrors `MiniAppSession.scoreVisibility`, written by publishMiniAppScoresV1. */
  scoreVisibility?: QuizScoreVisibility;
  scorePublishedAt?: number;
}

// === /MiniApp assignments ===

// === Guided Learning assignments ===
// Appended by Wave 2-GL migration. Models the per-teacher archive of guided
// learning sessions so the unified Library shell can surface "In Progress"
// and "Archive" tabs. An assignment pairs a GuidedLearningSession document
// (under /guided_learning_sessions/{sessionId}) with a per-teacher archive
// entry (under /users/{userId}/guided_learning_assignments/{id}).
export type GuidedLearningAssignmentStatus = 'active' | 'archived';

export interface GuidedLearningAssignment
  extends
    SubLaunchedSessionFields,
    PeriodAccessSessionFields,
    AudienceSessionFields {
  /** Document id — matches the session id. */
  id: string;
  /** ID of the set that was assigned. */
  setId: string;
  /** Snapshot of the set's title at assign time. */
  setTitle: string;
  /** Session id (== `id`). The student-facing URL uses this. */
  sessionId: string;
  /** Firebase UID of the teacher who created the assignment. */
  teacherUid: string;
  /** Whether the assignment is still accepting responses. */
  status: GuidedLearningAssignmentStatus;
  /** Epoch ms at create. */
  createdAt: number;
  /** Epoch ms at last status change. */
  updatedAt: number;
  /** Set to epoch ms when the teacher archives this assignment. */
  archivedAt?: number | null;
  /** Optional origin set: 'personal' (Drive) or 'building' (Firestore). */
  source?: 'personal' | 'building';
  /** Unified roster targeting (new post-unification assignments). */
  rosterIds?: string[];
  /** Frozen at creation from the org-wide `assignment-modes` admin setting.
   *  Stored under `assignmentMode` (not `mode`) to avoid colliding with the
   *  GL session's existing play-mode field. Absent on pre-feature assignments. */
  assignmentMode?: AssignmentMode;
  /**
   * Teacher-controlled gate on what students see on the `/my-assignments`
   * Completed review screen. Absent / `'none'` ⇒ unpublished (Quiz/VA
   * parity). Set by `publishAssignmentScores`. Mirrored onto
   * {@link GuidedLearningSession.scoreVisibility} so the realtime student
   * listener can react without subscribing to teacher-owned docs.
   */
  scoreVisibility?: GuidedLearningScoreVisibility;
  /** Epoch ms of the most recent `publishAssignmentScores` call. Cleared
   *  (via `deleteField`) on unpublish. */
  scorePublishedAt?: number;
  /** Individual-student targeting mode. Default 'class' — legacy behavior untouched. */
  targetMode?: 'class' | 'students';
  /** Only meaningful when `targetMode === 'students'`. */
  targetStudents?: StudentTargetRef[];
  /** Provenance of picked groups (display only); does not drive resolution. */
  targetGroupIds?: string[];
  /** Per-student accommodation overrides, keyed by `StudentTargetRef.sourcedId`/`email`. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** Students skipped at assign time — no pointer doc is written for them. */
  excludedTargets?: StudentTargetRef[];
  /** Same overrides keyed by pseudonym uid (written ONLY by `setAssignmentTargetsV1`)
   *  so teacher-side scoring can match response docs. Owner-read-only doc only —
   *  never mirrored onto a session or any shared surface (spec §2a). */
  overridesByStudentUid?: Record<string, StudentOverride>;
  /** Write-once served language per pseudonym uid; survives a de-target so old work still grades. */
  servedLanguageByStudentUid?: Record<string, string>;
  /** Optional due date (ms epoch), display metadata within the open/close window. */
  dueAt?: number | null;
  /** Open/close window (epoch ms). Absent = always open (legacy behavior). */
  openAt?: number | null;
  closeAt?: number | null;
  /** A future close that End replaced with now; Reopen puts it back while it is still ahead. */
  closeAtBeforeEnd?: number | null;
  /** Count of `setAssignmentTargetsV1` `skipped` refs from the most recent
   *  targeting save — surfaced as a discreet row marker (spec §5 B3). */
  targetSkippedCount?: number;
  /** Individually-targeted refs removed via the hub (M17 §5 D3). See `QuizAssignment.removedStudentRefs`. */
  removedStudentRefs?: StudentTargetRef[];
  /** Answer keys by step id, frozen at assign so a later set edit never rescores. */
  answerKeys?: Record<string, GuidedLearningAnswerKey>;
  /** Learning-target tags by question step id, frozen at assign for gradebook evidence. */
  stepTargets?: Record<string, QuestionTargetTag[]>;
}

/** The scoring half of a question, stored on the teacher-only assignment doc. */
export type GuidedLearningAnswerKey = Pick<
  GuidedLearningQuestion,
  'type' | 'choices' | 'correctAnswer' | 'matchingPairs' | 'sortingItems'
>;

// === Library folders (Wave 3) ===
//
// Folder organization for the library-style widgets (Quiz, Video Activity,
// Guided Learning, MiniApp, Flashcards). Each widget has its OWN folders
// collection — folders are never shared across widgets.
//
// Storage shape: a flat per-widget collection at
//   /users/{userId}/{widget}_folders/{folderId}
// where `{widget}` is one of `quiz`, `video_activity`, `guided_learning`,
// `miniapp`, `flashcards`. Nested folders are modeled via `parentId` (string id of
// the parent, or `null` for root) rather than nested subcollection paths.
//
// Why flat-collection-with-`parentId` instead of nested paths:
//   - Firestore cannot query across subcollection segments. A flat
//     collection lets us list all folders for a widget in one snapshot
//     and build the tree client-side, and lets us reorder / move between
//     folders with a single-field update.
//   - Library items (quizzes, activities, sets, miniapps) stay in their
//     existing metadata collections; each item gains an optional
//     `folderId` pointer. `null` / missing means root.
//
// Implementation lands in Wave 3-B. This schema PR only introduces the
// types, the Firestore security rules, and empty stubs for the consumer
// hook + UI components.

/** Which library the folders belong to. Folders never cross widgets. */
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

/**
 * A folder record stored at
 * `/users/{userId}/{widget}_folders/{folderId}`.
 *
 * Siblings within a given `parentId` are ordered by the `order` field
 * (ascending); ties break by `createdAt`. `parentId: null` = root-level
 * folder. Folder-name uniqueness is NOT enforced by the schema — the UI
 * layer may append " (2)" on collision, but two sibling folders are
 * allowed to share a name if the user really wants that.
 */
export interface LibraryFolder {
  id: string;
  name: string;
  /** Parent folder id, or `null` for root-level folders. */
  parentId: string | null;
  /** Sort order among siblings (ascending). */
  order: number;
  /** Epoch ms at create. */
  createdAt: number;
  /** Epoch ms at last rename / move / reorder. Optional on legacy records. */
  updatedAt?: number;
  /** Teacher-picked folder colour (D11); absent = neutral. */
  color?: LibraryFolderColor;
  /** PLCs this folder syncs with: items filed here later are shared too. */
  plcSync?: LibraryFolderPlcSync[];
}

/** One PLC a library folder syncs with; set by the folder's Share with PLC dialog. */
export interface LibraryFolderPlcSync {
  plcId: string;
  /** Epoch ms when the teacher turned Sync on. */
  since: number;
}

export type LibraryFolderColor =
  'red' | 'orange' | 'amber' | 'green' | 'teal' | 'blue' | 'pink' | 'gray';

/**
 * A Board collection (folder) stored at
 * `/users/{userId}/collections/{collectionId}`.
 *
 * Collections are nestable: `parentCollectionId === null` means root-level.
 * Sibling collections within a given parent are ordered by `order` ascending.
 *
 * `defaultBoardId` is the Board that loads when a teacher first enters this
 * Collection (before any per-Collection history is recorded). Only one Board
 * per Collection may be the default; the constraint is enforced in
 * `useCollections.setCollectionDefaultBoard`.
 */
export interface Collection {
  id: string;
  name: string;
  /** Parent collection id, or `null` for root-level collections. */
  parentCollectionId: string | null;
  /** Sort order among siblings (ascending). */
  order: number;
  /** Optional accent color (any CSS color string, e.g. '#ad2122'). */
  color?: string;
  /** Optional lucide-react icon name (e.g., 'BookOpen'). */
  icon?: string;
  /** Board id to load on first entry to this collection. */
  defaultBoardId?: string;
  /** Epoch ms at create. */
  createdAt: number;
  /** Epoch ms at last rename / move / reorder / metadata change. */
  updatedAt?: number;
  /** `/linked_collections/{id}` this collection mirrors (Synced / View-Only share). */
  linkedCollectionId?: string;
  /** This teacher's role in that link; `owner` is the host. */
  linkedCollectionRole?: DashboardShareRole;
  /** The link ended or this teacher left; the boards stay as their own copies. */
  linkedCollectionEnded?: boolean;
  /** `LinkedCollectionSection.id` this sub-collection mirrors inside a linked collection. */
  linkedSectionId?: string;
}

/** Mode of a live collection share; Make a copy stays on `/shared_collections`. */
export type LinkedCollectionMode = 'synced' | 'view-only';

/** One board in a linked collection; its content is the `/shared_boards/{shareId}` doc. */
export interface LinkedCollectionBoard {
  shareId: string;
  name: string;
  order: number;
  /** `LinkedCollectionSection.id`; absent for boards at the top level. */
  sectionId?: string;
}

/** A sub-collection inside a linked collection (D1). */
export interface LinkedCollectionSection {
  id: string;
  name: string;
  /** Parent section id, or `null` for a direct child of the shared collection. */
  parentId: string | null;
  order: number;
  color?: string;
}

export interface LinkedCollectionParticipant {
  role: Exclude<DashboardShareRole, 'owner'>;
  name?: string;
  joinedAt: number;
}

/** `/linked_collections/{linkId}`: a collection shared Synced or View-Only. */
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
  /** Section ids deleted or moved out, newest last (cap 200), so no member lists them again. */
  deletedSections?: string[];
  participants: Record<string, LinkedCollectionParticipant>;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  /** Set by the host's Stop sharing. */
  ended?: boolean;
}

/**
 * Mode applied to a shared-Collection import. NOT including 'synced' —
 * live-mirroring N boards is unbounded cost. Substitute is a frozen,
 * time-boxed view-only flavor used by the /subs portal.
 */
export type SharedCollectionImportMode = 'copy' | 'substitute';

/**
 * Frozen snapshot stored at `/shared_collections/{shareId}`. Each Board
 * in the Collection is stored as a separate doc under
 * `/shared_collections/{shareId}/boards/{boardId}` to dodge Firestore's
 * 1MB-per-doc limit. The parent doc stores Collection metadata + an
 * ordered `boardIds` list for the recipient flow.
 */
/**
 * Whether a share carries one Board or a whole Collection. New sub shares of a
 * single Board are written as a one-board Collection share so bundling, names,
 * update and end-now are built once (docs/plans/shipped/SUB_SHARE_COLLECTIONS.md A1).
 * Absent on shares written before that change: read as 'collection'.
 */
export type SharedCollectionKind = 'board' | 'collection';

/** One group in a sub share's board list — the root, then each sub-collection. */
export interface SharedCollectionSection {
  id: string;
  name: string;
  color?: string;
  /** Parent section id; absent on the root and on shares written before D1. */
  parentId?: string;
}

/** A shared Board's name, section and place in the walk order. */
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
  /** Frozen Collection metadata at share time (NOT the live Collection). */
  collection: {
    name: string;
    color?: string;
    icon?: string;
  };
  /** Ordered Board IDs — recipient reads from subcollection by these IDs. */
  boardIds: string[];
  /** ms epoch. */
  createdAt: number;
  /** Substitute-only: ms epoch when this share expires. */
  expiresAt?: number;
  /** Substitute-only: ms epoch the sub may open it from (start of the first day); absent means now. */
  availableFrom?: number;
  /** Substitute-only: ms epoch at the end of the last day the teacher picked, for display. */
  availableThrough?: number;
  /** Substitute-only: building id (config/buildings.ts) for /subs scoping. */
  buildingId?: string;
  /** Substitute-only: @orono.k12.mn.us emails granted Drive roster access. */
  subEmails?: string[];
  /**
   * Substitute-only: per-email/file Drive permission ids for revocation.
   * Mirrors `SubstituteShareFields.driveGrants` on single-board shares — the
   * grants are share-level (granted once per (roster file, sub email)), so
   * they live on the Collection parent doc rather than on each board sub-doc.
   * Swept by `useReconcileExpiredSubShares` / `expireSubShares` on expiry.
   */
  driveGrants?: SubstituteShareDriveGrant[];
  /** Substitute-only: mirrors `SubstituteShareFields.sharedRosters`. */
  sharedRosters?: SubstituteShareRoster[];
  /**
   * Substitute-only: the Drive file holding the student names scrubbed out of
   * the board snapshots, readable only by the named subs (plan §3.4). Trashed
   * with the grants by the expiry sweep.
   */
  namesFileId?: string;
  /** Substitute-only: personal calendar ids the host ticked, re-ticked on the next push. */
  calendarIds?: string[];
  /** Absent on pre-v2 shares; read as 'collection'. */
  kind?: SharedCollectionKind;
  /**
   * The Board or Collection this share was made from, so the share dialog can
   * offer "update the existing share" instead of making a second one, and the
   * Boards modal can badge what is currently shared. Pinned after create.
   */
  sourceId?: string;
  /** Root section first, then sub-collections in tree order. Absent pre-v2. */
  sections?: SharedCollectionSection[];
  /**
   * Board names, sections and walk order. Absent on pre-v2 shares, where /subs
   * falls back to `boardIds` and a "Board …" label.
   */
  boards?: SharedCollectionBoardEntry[];
  /** Board the sub lands on; falls back to the first board in walk order. */
  defaultBoardId?: string;
  /** Bumped by "Update sub share" so an open /subs session knows to reload. */
  contentVersion?: number;
  /** ms epoch of the last host update to this share. */
  updatedAt?: number;
}

/**
 * One Board snapshot inside a Collection share. Stored at
 * `/shared_collections/{shareId}/boards/{boardId}`. Mirrors the existing
 * `Dashboard` shape minus any `linkedShareId`/`linkedShareRole` fields
 * (a share-import is never itself a share host).
 */
export interface SharedCollectionBoardDoc {
  boardId: string;
  /** Frozen `Dashboard` at share time. */
  dashboard: Dashboard;
}

/**
 * What a widget's data is, when that data does not live on the board itself.
 * A Drawing's strokes, a notebook, a project: all read from the teacher's own
 * `users/` tree, none of it reachable by a substitute. A Next Up queue is a
 * list of student names, so it rides the per-share names file instead (§3.4).
 */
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

/**
 * A quiz as a substitute sees it: the teacher's own questions and their keys.
 * Bundled into `keys/`, not `content/`, because it is an answer key (A2).
 * Bank slots do not travel — the banks they draw from are the teacher's.
 */
export type SubShareQuizView = Pick<
  QuizData,
  | 'id'
  | 'title'
  | 'questions'
  | 'stimuli'
  | 'language'
  | 'createdAt'
  | 'updatedAt'
>;

export interface SubShareQuizPayload {
  quiz: SubShareQuizView;
}

/**
 * A video activity as a substitute sees it: the video plus the teacher's own
 * questions and their keys. Bundled into `keys/`, not `content/`, for the same
 * reason a quiz is (A2). The PLC sync linkage and folder do not travel.
 */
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

/** A step as a substitute sees it: no live-tour binding, no Storage paths. */
export type SubShareGuidedLearningStep = Omit<
  GuidedLearningStep,
  'tour' | 'web' | 'audioStoragePath' | 'videoStoragePath' | 'narration'
> & { narration?: GuidedLearningPublicNarration };

/**
 * A guided learning set as a substitute sees it: the whole activity, answers
 * included, which is what `keys/` exists to carry. The teacher's live-tour
 * bindings and prerequisites, the author's uid and every raw Storage path do
 * not travel — the tokenized URLs are what a sub can actually read.
 */
export type SubShareGuidedLearningView = Omit<
  GuidedLearningSet,
  'steps' | 'authorUid' | 'imagePaths' | 'driveFileIds' | 'tourSetup'
> & {
  steps: SubShareGuidedLearningStep[];
};

export interface SubShareGuidedLearningPayload {
  set: SubShareGuidedLearningView;
  /** A district building set: it has no teacher library copy, so a sub cannot start it. */
  building?: boolean;
}

/** A `content/{kind}_{itemId}` doc: what the sub sees in place of their own. */
export interface SubShareContentDoc<T = unknown> {
  kind: SubShareContentKind;
  /** Widget id, or the id of the library item the widget points at. */
  itemId: string;
  bundledAt: number;
  payload: T;
}

/** Strokes for one Drawing widget, page by page, as they were at share time. */
export interface SubShareDrawingPayload {
  pages: { pageId: string; objects: DrawableObject[] }[];
}

/** The teacher's notebook, as it was at share time. */
export interface SubShareNotebookPayload {
  notebook: NotebookItem;
}

/**
 * Only what the widget renders. `content/` is readable by any verified
 * district account holding the share, so the rest of the definition doc —
 * `betaUsers` above all, which is other teachers' emails — stays out.
 */
export type SubShareCustomWidgetView = Pick<
  CustomWidgetDoc,
  'id' | 'title' | 'mode' | 'updatedAt' | 'gridDefinition' | 'codeContent'
>;

/** A custom widget's definition, so a sub sees a beta-gated one too. */
export interface SubShareCustomWidgetPayload {
  doc: SubShareCustomWidgetView;
}

/** Only what the read-only tracker draws: no rubric or due date; class names feed the picker (D43). */
export type SubShareProjectRunView = Pick<
  ProjectRun,
  'id' | 'projectId' | 'title' | 'steps' | 'classNames'
>;

/**
 * Only the row the tracker draws. `memberUids` and `workLinks` stay out —
 * `content/` is readable by any verified district account holding the share,
 * and neither appears on that face.
 */
export type SubShareProjectGroupView = Pick<
  ProjectGroup,
  'id' | 'name' | 'classId' | 'order' | 'stepStates' | 'color'
>;

/** A project's tracker as it stood at share time. */
export interface SubShareProjectPayload {
  run: SubShareProjectRunView;
  groups: SubShareProjectGroupView[];
}

/**
 * Only what the read-only wall draws. Named field by field rather than
 * omitted: `content/` is readable by any verified district account holding
 * the share, so a new field on the entry must be let in deliberately. Class
 * and roster targeting are not on this list — a substitute launches nothing.
 */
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

/**
 * An Activity Wall's definition, with no student posts: a submission carries
 * the student's own words, their name and their uid, so the wall's contents
 * do not belong in `content/`.
 */
export interface SubShareActivityWallPayload {
  entry: SubShareActivityWallView;
  /** The wall's owner, so the derived session names the right teacher. */
  hostUid: string;
}

/**
 * A Calendar widget's personal events as they stood at share time. A
 * `CalendarEvent` is a title, a date and an optional time — the teacher's own
 * words, with no attendees, no guest list and no description, which is why it
 * can live in the broadly readable `content/`.
 */
export interface SubShareCalendarPayload {
  events: CalendarEvent[];
}

/**
 * Only what the player draws. Named field by field rather than omitted:
 * `content/` is readable by any verified district account holding the share,
 * so a new field on the set has to be let in deliberately. `publicShareId` is
 * deliberately out — it is a link anyone could then open.
 */
export type SubShareFlashcardSetView = Pick<
  FlashcardSet,
  | 'id'
  | 'title'
  | 'description'
  | 'termLanguage'
  | 'definitionLanguage'
  | 'cards'
>;

/** The set a Flashcards widget was presenting when the share was made. */
export interface SubShareFlashcardPayload {
  set: SubShareFlashcardSetView;
}

/**
 * Input to `shareSubstituteCollection()`. Mirrors `SubstituteShareInput`
 * for single Boards but operates on a whole Collection.
 */
export interface CollectionSubstituteShareInput {
  collectionId: string;
  expiresAt: number;
  /** Start of the first day the sub may open it; omitted means now. */
  availableFrom?: number;
  availableThrough?: number;
  buildingId: string;
  subEmails?: string[];
  /** Rosters whose Drive files are granted to `subEmails` (active roster first). */
  sharedRosters?: SubstituteShareRoster[];
}

/**
 * Admin-created short link, stored at `/short_links/{code}`. The doc id is
 * the public-facing code (e.g. `lesson-1`); the URL `${origin}/r/${code}`
 * resolves client-side via `ShortLinkRedirect` and bumps the `clicks`
 * counter atomically before redirecting the browser to `destination`.
 */
export interface ShortLink {
  /** Doc id and URL path segment. Lowercased, slug-safe, unique. */
  code: string;
  /** Absolute http(s) URL to redirect to. */
  destination: string;
  /** Creator uid (for table display + audit). */
  createdBy: string;
  /** Creator email at create time (snapshot — not kept in sync). */
  createdByEmail: string;
  /** Epoch ms at create. */
  createdAt: number;
  /** Epoch ms at last edit. */
  updatedAt: number;
  /** Total resolved clicks. Incremented atomically by the resolver. */
  clicks: number;
  /** Epoch ms of the most recent click, or null if never clicked. */
  lastClickedAt: number | null;
  /** Optional human-readable name shown in the admin table. */
  label?: string;
}

// Course and Agenda (docs/plans/COURSE_AND_AGENDA.md §4.1); the contract lives in utils/course/contract.ts so functions/ can copy it.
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
