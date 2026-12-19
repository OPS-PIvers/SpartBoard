import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_TOP_LEVEL_SECTIONS = [
  'backToMenu',
  'close',
  'tabs',
  'assignmentsSubTabs',
  'quizzesSubTabs',
  'videoActivitiesSubTabs',
  'assignmentsLibrary',
  'assignmentsInProgress',
  'meta',
  'members',
  'completedAssignments',
  'settings',
  'overview',
  'notes',
  'quizLibrary',
  'rubricLibrary',
] as const;

const REQUIRED_TABS_KEYS = [
  'overview',
  'quizzes',
  'videoActivities',
  'assessments',
  'notes',
  'sharedBoards',
  'settings',
  'home',
  'members',
  'meeting',
  'docs',
  'resources',
] as const;

const REQUIRED_QUIZ_LIBRARY_KEYS = [
  'addToMyLibrary',
  'reimport',
  'inLibrary',
  'alreadySynced',
  'unshareAction',
  'unshareTitle',
  'unshareConfirm',
  'unshared',
  'unshareFailed',
  'importedSync',
  'importedCopy',
  'importFailed',
  'editAction',
  'editAutoImported',
  'editSaved',
  'editConflict',
  'editFailed',
  'driveRequired',
  'driveRequiredForEdit',
  'shareCta',
] as const;

const REQUIRED_RUBRIC_LIBRARY_KEYS = [
  'heading',
  'count_one',
  'count_other',
  'loading',
  'loadError',
  'empty',
  'emptyHint',
  'bySharer',
  'unknownSharer',
  'criterionCount_one',
  'criterionCount_other',
  'maxPoints',
  'importAction',
  'importedToast',
  'importFailed',
  'shareCta',
  'sharedToast',
  'resharedToast',
  'alreadySharedToast',
  'shareFailed',
  'sharePickerTitle',
  'sharePickerEmpty',
  'pickerMeta',
  'unshareAction',
  'unshareLabel',
  'unshareTitle',
  'unshareConfirm',
  'unshareFailed',
] as const;

const REQUIRED_ASSESSMENTS_TYPES_KEYS = [
  'label',
  'quizzes',
  'videoActivities',
  'rubrics',
] as const;

const REQUIRED_NOTES_KEYS = [
  'heading',
  'newNote',
  'untitled',
  'empty',
  'emptyTitle',
  'titlePlaceholder',
  'bodyPlaceholder',
  'deleteNote',
  'confirmDelete',
  'confirmDeleteTitle',
  'lastEdited',
  'pickOrCreate',
  'pickToRead',
  'createFailed',
  'previewMarkdown',
  'editMarkdown',
  'emptyPreview',
  'conflictTitle',
  'conflictMessage',
  'conflictReload',
  'meeting.label',
  'meeting.newMeetingNote',
  'meeting.newMeetingNoteShort',
  'meeting.agenda',
  'meeting.discussionNotes',
  'meeting.actionItems',
  'actionItems.title',
  'actionItems.add',
  'actionItems.addPlaceholder',
  'actionItems.unassigned',
  'actionItems.dueDate',
  'actionItems.assignee',
  'actionItems.remove',
  'actionItems.markDone',
  'actionItems.markOpen',
  'actionItems.overdue',
  'actionItems.limitReached',
  'actionItems.openCount',
  'actionItems.noneOpen',
  'actionItems.view.sortLabel',
  'actionItems.view.sortManual',
  'actionItems.view.sortStatus',
  'actionItems.view.sortDue',
  'actionItems.view.sortAssignee',
  'actionItems.view.sortCreated',
  'actionItems.view.sortText',
  'actionItems.view.statusLabel',
  'actionItems.view.statusAll',
  'actionItems.view.statusOpen',
  'actionItems.view.statusDone',
  'actionItems.view.dueLabel',
  'actionItems.view.dueAll',
  'actionItems.view.dueOverdue',
  'actionItems.view.dueToday',
  'actionItems.view.dueWeek',
  'actionItems.view.dueNone',
  'actionItems.view.assigneeLabel',
  'actionItems.view.assigneeAll',
  'actionItems.view.showing',
  'actionItems.view.clear',
  'actionItems.view.noMatches',
  'actionItems.view.reorder',
  'actionItems.view.dragHint',
  'importTodos.banner',
  'importTodos.button',
  'importTodos.success',
  'importTodos.failed',
] as const;

const REQUIRED_NOTES_DOCS_KEYS = [
  'notesTab',
  'docsTab',
  'tablistLabel',
] as const;

const REQUIRED_SETTINGS_KEYS = [
  'heading',
  'description',
  'saveFailed',
] as const;

const REQUIRED_SETTINGS_DIGEST_KEYS = [
  'heading',
  'description',
  'title',
  'optInDescription',
  'saveFailed',
] as const;

const REQUIRED_TRASH_KEYS = [
  'heading',
  'description',
  'empty',
  'emptySubtitle',
  'restore',
  'restored',
  'restoreFailed',
  'restoreItem',
  'deletedWhen',
  'deletedToast',
  'undo',
  'loadError',
  'untitled',
] as const;

const REQUIRED_TRASH_TYPE_KEYS = [
  'note',
  'todo',
  'doc',
  'comment',
  'quiz',
  'videoActivity',
  'rubric',
] as const;

const REQUIRED_PRESENCE_KEYS = [
  'heading',
  'othersHere',
  'othersHere_plural',
  'inSection',
  'justYou',
  'youLabel',
  'includingYou',
  'overflow',
  'stripAria',
  'stripAria_plural',
  'meetingSection',
] as const;

const REQUIRED_ACTIVITY_KEYS = [
  'heading',
  'empty',
  'sinceLastVisit',
  'olderHeading',
  'caughtUp',
  'caughtUpSubtitle',
  'unreadBadge',
  'loadError',
  'feedHeading',
  'feedAria',
  'unknownActor',
  'untitled',
  'youMentioned',
  'mentionBadge',
  'justNow',
] as const;

const REQUIRED_ACTIVITY_EVENT_KEYS = [
  'member_joined',
  'member_left',
  'role_changed',
  'assessment_created',
  'assessment_shared',
  'assessment_results_ready',
  'meeting_held',
  'note_created',
  'comment_added',
  'item_deleted',
  'item_restored',
  'paper_printed',
] as const;

const REQUIRED_OVERVIEW_KEYS = [
  'heading',
  'editLayout',
  'doneEditing',
  'reset',
  'editHint',
  'confirmReset',
  'confirmResetTitle',
  'dragHandle',
  'hideTile',
  'unhideTile',
  'resizeTile',
  'hiddenTiles',
  'hiddenTilesHint',
  'tiles',
] as const;

const REQUIRED_MEMBERS_KEYS = [
  'heading',
  'you',
  'roles',
  'roleSelectAriaLabel',
  'confirmRole',
  'confirmRoleTitle',
  'confirmRoleAction',
  'makeLead',
  'makeLeadAriaLabel',
  'confirmTransfer',
  'confirmTransferTitle',
  'remove',
  'removeAriaLabel',
  'confirmRemove',
  'confirmRemoveTitle',
  'leave',
  'leavePlc',
  'confirmLeave',
  'confirmLeaveTitle',
  'inviteHeading',
  'invitePlaceholder',
  'invite',
  'sending',
  'invalidEmail',
  'alreadyMember',
  'inviteSent',
  'inviteError',
  'pendingHeading',
  'pendingSince',
  'revoke',
  'revokeAriaLabel',
  'notManager',
] as const;

const REQUIRED_MEMBERS_ROLES_KEYS = [
  'lead',
  'coLead',
  'member',
  'viewer',
] as const;

const REQUIRED_MEETING_KEYS = [
  'loading',
  'loadError',
  'createFailed',
  'saved',
  'saveFailed',
  'pickRequired',
  'untitledAssessment',
  'untitledQuestion',
  'common',
  'teamAverage',
  'teacherStudentCount',
  'weakestQuestions',
  'whoRanIt',
  'ranOf',
  'hasRun',
  'notRun',
  'noQuestions',
  'strongAcross',
  'updating',
  'updatingHint',
  'reviewCardLabel',
  'discussAssessment',
  'discussQuestion',
  'back',
  'next',
  'saveMeeting',
  'stepsLabel',
  'pastMeetings',
  'startOver',
  'startOverTitle',
  'startOverConfirm',
] as const;

const REQUIRED_MEETING_STEPS_KEYS = [
  'pick',
  'review',
  'decide',
  'act',
  'save',
] as const;

const REQUIRED_MEETING_PICK_KEYS = [
  'heading',
  'emptyTitle',
  'emptySubtitle',
  'cardMeta',
] as const;

const REQUIRED_MEETING_REVIEW_KEYS = ['heading', 'subtitle', 'none'] as const;

const REQUIRED_MEETING_DECIDE_KEYS = [
  'heading',
  'addLabel',
  'placeholder',
  'add',
  'empty',
  'remove',
  'linkedFallback',
  'linkedQuestion',
] as const;

const REQUIRED_MEETING_ACT_KEYS = [
  'heading',
  'addLabel',
  'placeholder',
  'assignee',
  'unassigned',
  'someone',
  'due',
  'add',
  'empty',
  'remove',
  'todoCreated',
] as const;

const REQUIRED_MEETING_SAVE_KEYS = [
  'heading',
  'reviewed',
  'decisions',
  'actions',
  'attendees',
  'whoAttended',
  'noAttendees',
  'viewerNote',
  'doneTitle',
  'viewRecord',
  'startNew',
] as const;

const REQUIRED_MEETING_EXPORT_KEYS = [
  'toSheet',
  'toPdf',
  'open',
  'sheetDone',
  'pdfDone',
  'noGoogle',
  'notReady',
  'failed',
] as const;

const REQUIRED_MEETING_RECORD_KEYS = [
  'title',
  'facilitatedBy',
  'backToLive',
  'notFound',
  'notFoundBody',
  'agenda',
  'attendees',
  'noAttendees',
  'reviewed',
  'noReviewed',
  'noData',
  'decisions',
  'noDecisions',
  'actions',
  'noActions',
  'notes',
] as const;

const REQUIRED_HOME_COMMON_ASSESSMENT_KEYS = [
  'loading',
  'emptyTitle',
  'emptySubtitle',
  'reviewData',
  'ranIt',
  'startMeeting',
  'resumeMeeting',
] as const;

const REQUIRED_HOME_COMMON_ASSESSMENT_PHASE_KEYS = [
  'planning',
  'running',
  'ready',
  'reviewing',
  'closed',
] as const;

const REQUIRED_HOME_ACTION_ITEMS_KEYS = [
  'heading',
  'empty',
  'loadError',
  'toggleFailed',
  'markDone',
  'openAll',
] as const;

const REQUIRED_HOME_QUICK_CREATE_KEYS = ['quiz', 'video', 'doc'] as const;

const REQUIRED_HOME_QUICK_CREATE_DOC_MODAL_KEYS = [
  'title',
  'subtitle',
  'titleLabel',
  'urlLabel',
  'add',
  'adding',
  'created',
  'failed',
] as const;

const REQUIRED_NEW_ASSIGNMENT_QUIZ_KEYS = [
  'ctaDisabledDrive',
  'ctaDisabledEmpty',
] as const;
const REQUIRED_NEW_ASSIGNMENT_VIDEO_KEYS = [
  'ctaDisabledDrive',
  'ctaDisabledEmpty',
] as const;

const REQUIRED_VERSIONS_KEYS = [
  'open',
  'openAriaLabel',
  'title',
  'ariaLabel',
  'close',
  'intro',
  'loading',
  'loadError',
  'retry',
  'emptyTitle',
  'emptySubtitle',
  'versionShort',
  'versionLabel',
  'savedByAt',
  'unknownAuthor',
  'restoreAction',
  'restoreAriaLabel',
  'restored',
  'restoreFailed',
  'conflict',
] as const;

const REQUIRED_SYNC_KEYS = [
  'autoPulled',
  'autoPullFailed',
  'conflictTitle',
  'conflictBody',
  'keepMine',
  'pullTheirs',
  'keptMine',
  'pulledTheirs',
  'resolveFailed',
] as const;

const REQUIRED_SEARCH_KEYS = [
  'ariaLabel',
  'placeholder',
  'clear',
  'searching',
  'resultsLabel',
  'resultCount_one',
  'resultCount_other',
  'noResults',
  'untitled',
  'groupAssessments',
  'groupDocs',
  'groupBoards',
] as const;

const REQUIRED_ASSESSMENT_LIST_FOLDERS_KEYS = [
  'sidebarLabel',
  'moveToFolder',
  'noFolder',
  'dragHandle',
  'movedToast',
  'movedToRootToast',
  'moveFailed',
  'suggestedTitle',
  'suggestedCreated',
  'emptyFolder',
] as const;

const REQUIRED_VIEWER_KEYS = [
  'badge',
  'badgeTooltip',
  'readOnly',
  'assessmentsNote',
  'notesNote',
  'meetingNote',
  'homeNote',
  'rubricsNote',
] as const;

type LocaleFile = typeof en;

function getNode(
  root: unknown,
  path: string
): Record<string, unknown> | undefined {
  let node: unknown = root;
  for (const segment of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return node != null && typeof node === 'object'
    ? (node as Record<string, unknown>)
    : undefined;
}

const WAVE3_KEY_GROUPS: ReadonlyArray<{
  path: string;
  keys: readonly string[];
}> = [
  { path: 'plcDashboard.meeting', keys: REQUIRED_MEETING_KEYS },
  { path: 'plcDashboard.meeting.steps', keys: REQUIRED_MEETING_STEPS_KEYS },
  { path: 'plcDashboard.meeting.pick', keys: REQUIRED_MEETING_PICK_KEYS },
  { path: 'plcDashboard.meeting.review', keys: REQUIRED_MEETING_REVIEW_KEYS },
  { path: 'plcDashboard.meeting.decide', keys: REQUIRED_MEETING_DECIDE_KEYS },
  { path: 'plcDashboard.meeting.act', keys: REQUIRED_MEETING_ACT_KEYS },
  { path: 'plcDashboard.meeting.save', keys: REQUIRED_MEETING_SAVE_KEYS },
  { path: 'plcDashboard.meeting.export', keys: REQUIRED_MEETING_EXPORT_KEYS },
  { path: 'plcDashboard.meeting.record', keys: REQUIRED_MEETING_RECORD_KEYS },
  {
    path: 'plcDashboard.home.commonAssessment',
    keys: REQUIRED_HOME_COMMON_ASSESSMENT_KEYS,
  },
  {
    path: 'plcDashboard.home.commonAssessment.phase',
    keys: REQUIRED_HOME_COMMON_ASSESSMENT_PHASE_KEYS,
  },
  {
    path: 'plcDashboard.home.actionItems',
    keys: REQUIRED_HOME_ACTION_ITEMS_KEYS,
  },
  {
    path: 'plcDashboard.home.quickCreate',
    keys: REQUIRED_HOME_QUICK_CREATE_KEYS,
  },
  {
    path: 'plcDashboard.home.quickCreate.docModal',
    keys: REQUIRED_HOME_QUICK_CREATE_DOC_MODAL_KEYS,
  },
  {
    path: 'plcDashboard.newAssignment.quiz',
    keys: REQUIRED_NEW_ASSIGNMENT_QUIZ_KEYS,
  },
  {
    path: 'plcDashboard.newAssignment.video',
    keys: REQUIRED_NEW_ASSIGNMENT_VIDEO_KEYS,
  },
  { path: 'plcDashboard.versions', keys: REQUIRED_VERSIONS_KEYS },
  { path: 'plcDashboard.sync', keys: REQUIRED_SYNC_KEYS },
  { path: 'plcDashboard.search', keys: REQUIRED_SEARCH_KEYS },
  { path: 'plcDashboard.viewer', keys: REQUIRED_VIEWER_KEYS },
  {
    path: 'plcDashboard.settings.digest',
    keys: REQUIRED_SETTINGS_DIGEST_KEYS,
  },
  { path: 'plcDashboard.rubricLibrary', keys: REQUIRED_RUBRIC_LIBRARY_KEYS },
  {
    path: 'plcDashboard.assessmentsTypes',
    keys: REQUIRED_ASSESSMENTS_TYPES_KEYS,
  },
  {
    path: 'plcDashboard.assessmentList.folders',
    keys: REQUIRED_ASSESSMENT_LIST_FOLDERS_KEYS,
  },
];

describe('EN locale — plcDashboard baseline', () => {
  it('has a plcDashboard section', () => {
    expect(en).toHaveProperty('plcDashboard');
  });

  it('has all required top-level sections', () => {
    for (const key of REQUIRED_TOP_LEVEL_SECTIONS) {
      expect(
        en.plcDashboard,
        `en.plcDashboard.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.tabs keys', () => {
    for (const key of REQUIRED_TABS_KEYS) {
      expect(
        en.plcDashboard.tabs,
        `en.plcDashboard.tabs.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.quizLibrary keys', () => {
    for (const key of REQUIRED_QUIZ_LIBRARY_KEYS) {
      expect(
        en.plcDashboard.quizLibrary,
        `en.plcDashboard.quizLibrary.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.notes keys', () => {
    for (const key of REQUIRED_NOTES_KEYS) {
      expect(
        en.plcDashboard.notes,
        `en.plcDashboard.notes.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.notesDocs keys', () => {
    const notesDocs = (en.plcDashboard as Record<string, unknown>).notesDocs as
      Record<string, unknown> | undefined;
    for (const key of REQUIRED_NOTES_DOCS_KEYS) {
      expect(
        notesDocs,
        `en.plcDashboard.notesDocs.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.members keys', () => {
    const members = (en.plcDashboard as Record<string, unknown>).members as
      Record<string, unknown> | undefined;
    for (const key of REQUIRED_MEMBERS_KEYS) {
      expect(
        members,
        `en.plcDashboard.members.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.members.roles keys', () => {
    const members = (en.plcDashboard as Record<string, unknown>).members as
      Record<string, unknown> | undefined;
    const roles = members?.roles as Record<string, unknown> | undefined;
    for (const key of REQUIRED_MEMBERS_ROLES_KEYS) {
      expect(
        roles,
        `en.plcDashboard.members.roles.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required plcDashboard.activity keys', () => {
    const activity = (en.plcDashboard as Record<string, unknown>).activity as
      Record<string, unknown> | undefined;
    for (const key of REQUIRED_ACTIVITY_KEYS) {
      expect(
        activity,
        `en.plcDashboard.activity.${key} is missing from EN`
      ).toHaveProperty(key);
    }
    const event = activity?.event as Record<string, unknown> | undefined;
    for (const key of REQUIRED_ACTIVITY_EVENT_KEYS) {
      expect(
        event,
        `en.plcDashboard.activity.event.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it.each(WAVE3_KEY_GROUPS)(
    'has all required $path keys (Wave-3)',
    ({ path, keys }) => {
      const node = getNode(en, path);
      for (const key of keys) {
        expect(node, `en.${path}.${key} is missing from EN`).toHaveProperty(
          key
        );
      }
    }
  );
});

describe.each([
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
])('$code locale — plcDashboard parity with EN', ({ code, locale }) => {
  it(`${code}: has a plcDashboard section`, () => {
    expect(
      locale,
      `${code}.plcDashboard section is entirely missing`
    ).toHaveProperty('plcDashboard');
  });

  it(`${code}: has all required top-level sections`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    for (const key of REQUIRED_TOP_LEVEL_SECTIONS) {
      expect(plc, `${code}.plcDashboard.${key} is missing`).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.tabs keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const tabs = plc?.tabs as Record<string, unknown> | undefined;
    for (const key of REQUIRED_TABS_KEYS) {
      expect(
        tabs,
        `${code}.plcDashboard.tabs.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.quizLibrary keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const ql = plc?.quizLibrary as Record<string, unknown> | undefined;
    for (const key of REQUIRED_QUIZ_LIBRARY_KEYS) {
      expect(
        ql,
        `${code}.plcDashboard.quizLibrary.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.notes keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const notes = plc?.notes as Record<string, unknown> | undefined;
    for (const key of REQUIRED_NOTES_KEYS) {
      expect(
        notes,
        `${code}.plcDashboard.notes.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.notesDocs keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const notesDocs = plc?.notesDocs as Record<string, unknown> | undefined;
    for (const key of REQUIRED_NOTES_DOCS_KEYS) {
      expect(
        notesDocs,
        `${code}.plcDashboard.notesDocs.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.settings keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const settings = plc?.settings as Record<string, unknown> | undefined;
    for (const key of REQUIRED_SETTINGS_KEYS) {
      expect(
        settings,
        `${code}.plcDashboard.settings.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.overview keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const overview = plc?.overview as Record<string, unknown> | undefined;
    for (const key of REQUIRED_OVERVIEW_KEYS) {
      expect(
        overview,
        `${code}.plcDashboard.overview.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.trash keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const trash = plc?.trash as Record<string, unknown> | undefined;
    for (const key of REQUIRED_TRASH_KEYS) {
      expect(
        trash,
        `${code}.plcDashboard.trash.${key} is missing`
      ).toHaveProperty(key);
    }
    const type = trash?.type as Record<string, unknown> | undefined;
    for (const key of REQUIRED_TRASH_TYPE_KEYS) {
      expect(
        type,
        `${code}.plcDashboard.trash.type.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.presence keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const presence = plc?.presence as Record<string, unknown> | undefined;
    for (const key of REQUIRED_PRESENCE_KEYS) {
      expect(
        presence,
        `${code}.plcDashboard.presence.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.activity keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const activity = plc?.activity as Record<string, unknown> | undefined;
    for (const key of REQUIRED_ACTIVITY_KEYS) {
      expect(
        activity,
        `${code}.plcDashboard.activity.${key} is missing`
      ).toHaveProperty(key);
    }
    const event = activity?.event as Record<string, unknown> | undefined;
    for (const key of REQUIRED_ACTIVITY_EVENT_KEYS) {
      expect(
        event,
        `${code}.plcDashboard.activity.event.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.members keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const members = plc?.members as Record<string, unknown> | undefined;
    for (const key of REQUIRED_MEMBERS_KEYS) {
      expect(
        members,
        `${code}.plcDashboard.members.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: has all required plcDashboard.members.roles keys`, () => {
    const plc = (locale as Record<string, unknown>).plcDashboard as
      Record<string, unknown> | undefined;
    const members = plc?.members as Record<string, unknown> | undefined;
    const roles = members?.roles as Record<string, unknown> | undefined;
    for (const key of REQUIRED_MEMBERS_ROLES_KEYS) {
      expect(
        roles,
        `${code}.plcDashboard.members.roles.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it.each(WAVE3_KEY_GROUPS)(
    `${code}: has all required $path keys (Wave-3)`,
    ({ path, keys }) => {
      const node = getNode(locale, path);
      for (const key of keys) {
        expect(node, `${code}.${path}.${key} is missing`).toHaveProperty(key);
      }
    }
  );
});
