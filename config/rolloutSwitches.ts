import type { GlobalFeature } from '@/types';
import {
  PAPER_ANSWER_SHEETS_SETTINGS_DOC,
  normalizePaperAnswerSheetsSettings,
} from '@/config/paperAnswerSheets';
import {
  ROSTER_GROUPS_INTEGRATION_SETTINGS_DOC,
  normalizeRosterGroupsIntegrationSettings,
} from '@/config/rosterGroupsIntegration';
import {
  QUIZ_DOCUMENT_IMPORT_SETTINGS_DOC,
  normalizeQuizDocumentImportSettings,
} from '@/config/quizDocumentImport';
import {
  CLAUDE_REVIEW_REMINDERS_SETTINGS_DOC,
  normalizeClaudeReviewRemindersSettings,
} from '@/config/claudeReviewReminders';
import {
  CLAUDE_CONNECTOR_CIMD_SETTINGS_DOC,
  normalizeClaudeConnectorCimdSettings,
} from '@/config/claudeConnectorCimd';
import {
  CLAUDE_MANAGED_AUTH_SETTINGS_DOC,
  normalizeClaudeManagedAuthSettings,
} from '@/config/claudeManagedAuth';
import {
  GRADEBOOK_INDEX_SETTINGS_DOC,
  normalizeGradebookIndexSettings,
} from '@/config/gradebookIndex';
import {
  SUB_LAUNCH_AS_TEACHER_SETTINGS_DOC,
  normalizeSubLaunchAsTeacherSettings,
} from '@/config/subLaunchAsTeacher';
import {
  QUIZ_RECORDING_NOTICE_SETTINGS_DOC,
  normalizeQuizRecordingNoticeSettings,
} from '@/config/quizRecordingNotice';
import {
  GROUP_REMINDER_EMAILS_SETTINGS_DOC,
  normalizeGroupReminderEmailsSettings,
} from '@/config/groupReminderEmails';
import {
  STUDENT_GRAMMARLY_SETTINGS_DOC,
  normalizeStudentGrammarlySettings,
} from '@/config/studentContextMenu';
import {
  FOCUS_SESSIONS_SETTINGS_DOC,
  normalizeFocusLiveSiteSettings,
  normalizeFocusStudentDevicesSettings,
} from '@/config/focusSessions';
import {
  VERIFIED_CLASSES_FILL_SETTINGS_DOC,
  normalizeClassTargetsEnforceSettings,
  normalizeVerifiedClassesFillSettings,
} from '@/config/verifiedClassesFill';
import {
  CLASSLINK_SYNC_SETTINGS_DOC,
  normalizeClassLinkSyncSettings,
} from '@/config/classlinkSync';
import {
  MINI_APP_SLIM_COPIES_SETTINGS_DOC,
  normalizeMiniAppSlimCopiesSettings,
} from '@/config/miniAppSlimCopies';
import {
  PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
  normalizePreviousQuizLibrarySettings,
} from '@/config/previousQuizLibrary';
import {
  WEB_TOUR_HEALTH_EMAILS_SETTINGS_DOC,
  normalizeWebTourHealthEmailsSettings,
} from '@/config/webTourHealthEmails';

export interface RolloutSwitch {
  docId: string;
  title: string;
  description: string;
  feature?: GlobalFeature;
  field?: string;
  superAdminOnly?: boolean;
  normalize: (raw: unknown) => { enabled: boolean };
}

export const rolloutSwitchKey = (sw: RolloutSwitch): string =>
  sw.field ? `${sw.docId}.${sw.field}` : sw.docId;

export const ROLLOUT_SWITCHES: readonly RolloutSwitch[] = [
  {
    docId: PAPER_ANSWER_SHEETS_SETTINGS_DOC,
    feature: 'paper-answer-sheets',
    title: 'Paper response sheets',
    description: 'Print bubble sheets and import scans.',
    normalize: normalizePaperAnswerSheetsSettings,
  },
  {
    docId: ROSTER_GROUPS_INTEGRATION_SETTINGS_DOC,
    feature: 'roster-groups',
    title: 'Class groups in widgets',
    description: 'Target a class group from a widget.',
    normalize: normalizeRosterGroupsIntegrationSettings,
  },
  {
    docId: QUIZ_DOCUMENT_IMPORT_SETTINGS_DOC,
    feature: 'quiz-document-import',
    title: 'Build a quiz from a test document',
    description: 'Build a quiz from an uploaded test.',
    normalize: normalizeQuizDocumentImportSettings,
  },
  {
    docId: SUB_LAUNCH_AS_TEACHER_SETTINGS_DOC,
    title: 'Substitutes can start an activity',
    description: 'Subs can start activities. Results go to the teacher.',
    superAdminOnly: true,
    normalize: normalizeSubLaunchAsTeacherSettings,
  },
  {
    docId: CLAUDE_REVIEW_REMINDERS_SETTINGS_DOC,
    feature: 'claude-connector',
    title: 'Review reminders for Claude-made items',
    description:
      'Flag items Claude made or changed until the teacher opens them. On by default.',
    normalize: normalizeClaudeReviewRemindersSettings,
  },
  {
    docId: CLAUDE_CONNECTOR_CIMD_SETTINGS_DOC,
    title: 'Claude connects without registering',
    description:
      'Claude identifies itself with its published client document instead of registering a new client on each connection.',
    normalize: normalizeClaudeConnectorCimdSettings,
    superAdminOnly: true,
  },
  {
    docId: CLAUDE_MANAGED_AUTH_SETTINGS_DOC,
    title: 'Claude sign-in without Connect',
    description:
      'Staff connect Claude without the Connect step, once a SpartBoard admin sets the issuer in Organization > Overview.',
    normalize: normalizeClaudeManagedAuthSettings,
    superAdminOnly: true,
  },
  {
    docId: GRADEBOOK_INDEX_SETTINGS_DOC,
    feature: 'gradebook',
    title: 'Gradebook score index',
    description: 'Collect every score for the gradebook and Analysis.',
    normalize: normalizeGradebookIndexSettings,
  },
  {
    docId: GROUP_REMINDER_EMAILS_SETTINGS_DOC,
    feature: 'group-reminders',
    title: 'Group reminder emails',
    description: 'Emails teachers at their pull-out group alert times.',
    normalize: normalizeGroupReminderEmailsSettings,
  },
  {
    docId: QUIZ_RECORDING_NOTICE_SETTINGS_DOC,
    title: 'Recording notice in quizzes',
    description:
      'Students read and accept a notice before their first quiz recording. On by default.',
    normalize: normalizeQuizRecordingNoticeSettings,
  },
  {
    docId: STUDENT_GRAMMARLY_SETTINGS_DOC,
    title: 'Turn off Grammarly for students',
    description: 'Turns off Grammarly on student pages.',
    normalize: normalizeStudentGrammarlySettings,
  },
  {
    docId: FOCUS_SESSIONS_SETTINGS_DOC,
    field: 'showLiveSite',
    title: "Show each student's current site in Focus",
    description:
      'During a focus session, the roster shows the site each student is on.',
    superAdminOnly: true,
    normalize: normalizeFocusLiveSiteSettings,
  },
  {
    docId: FOCUS_SESSIONS_SETTINGS_DOC,
    field: 'studentDevices',
    title: 'Focus sessions on student devices',
    description:
      "Student devices follow a teacher's Focus session. When this is off, Focus doesn't redirect or lock student devices.",
    superAdminOnly: true,
    normalize: normalizeFocusStudentDevicesSettings,
  },
  {
    docId: VERIFIED_CLASSES_FILL_SETTINGS_DOC,
    title: 'Fill verified class lists',
    description:
      'Each night, records the classes ClassLink says each teacher teaches. Substitute launches and shared wall edits then check that list.',
    superAdminOnly: true,
    normalize: normalizeVerifiedClassesFillSettings,
  },
  {
    docId: VERIFIED_CLASSES_FILL_SETTINGS_DOC,
    field: 'enforce',
    title: 'Assign only to verified classes',
    description:
      'Teachers whose class list ClassLink has never confirmed can no longer assign to a class. Turn on once the fill has given every teacher a list.',
    superAdminOnly: true,
    normalize: normalizeClassTargetsEnforceSettings,
  },
  {
    docId: CLASSLINK_SYNC_SETTINGS_DOC,
    title: 'Nightly ClassLink roster sync',
    description:
      'Each night at 2:30 AM, students who changed ClassLink classes move to their new class. On by default.',
    superAdminOnly: true,
    normalize: normalizeClassLinkSyncSettings,
  },
  {
    docId: MINI_APP_SLIM_COPIES_SETTINGS_DOC,
    feature: 'mini-app-slim-copies',
    title: 'Smaller Mini App boards',
    description:
      'Boards link to library Mini Apps. Each app loads when its board opens.',
    normalize: normalizeMiniAppSlimCopiesSettings,
  },
  {
    docId: PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
    title: 'Previous Quiz library',
    description:
      'Opens the earlier version of the Quiz library. Turn on only if the Quiz library stops working.',
    normalize: normalizePreviousQuizLibrarySettings,
  },
  {
    docId: WEB_TOUR_HEALTH_EMAILS_SETTINGS_DOC,
    title: 'Web tour health emails',
    description: 'Emails tour authors when a published web tour stops working.',
    normalize: normalizeWebTourHealthEmailsSettings,
  },
];
