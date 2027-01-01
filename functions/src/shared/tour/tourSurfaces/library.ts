import type { TourSurfaceMap } from './types';

export const SURFACES: TourSurfaceMap = {
  'library.shell': {
    label: 'Library (tabs, toolbar, folders and item cards)',
    kind: 'shared',
    files: [
      'components/common/library/',
      'components/common/library/LibraryItemCard.tsx',
    ],
    inner: {
      'library-shell.new-menu-item': 'library-shell.new',
      'library-shell.secondary-menu-item': 'library-shell.secondary-action',
      'library-shell.card-menu-item': 'library-shell.card-menu',
      'library-shell.card-side-menu': 'library-shell.card-menu',
      'library-shell.card-side-menu-item': [
        'library-shell.card-side-menu',
        'quiz-library.card-share-menu:quiz',
      ],
      'library-shell.assigned-class-action': 'library-shell.assigned-classes',
      'library-shell.assigned-results': 'library-shell.assigned-classes',
      'library-shell.assigned-close-all': 'library-shell.assigned-status',
      'library-shell.assigned-status-option': 'library-shell.assigned-status',
      'library-shell.assigned-publish-option': 'library-shell.assigned-publish',
      'library-shell.assigned-menu-settings': 'library-shell.archive-menu',
      'library-shell.assigned-move-to-done': 'library-shell.archive-menu',
      'library-shell.assigned-schedule-later': 'library-shell.archive-menu',
      'library-shell.assigned-reopen': 'library-shell.assigned-status',
      'assigned-reopen.class': 'library-shell.assigned-reopen',
      'assigned-reopen.who': 'library-shell.assigned-reopen',
      'assigned-reopen.cancel': 'library-shell.assigned-reopen',
      'assigned-reopen.confirm': 'library-shell.assigned-reopen',
      'assigned-merge.pick': 'library-shell.assigned-bulk-action',
      'assigned-merge.cancel': 'library-shell.assigned-bulk-action',
      'assigned-merge.confirm': 'library-shell.assigned-bulk-action',
      'library-shell.folder-menu-rename': 'library-shell.folder-menu',
      'library-shell.folder-menu-new-subfolder': 'library-shell.folder-menu',
      'library-shell.folder-menu-move-to-root': 'library-shell.folder-menu',
      'library-shell.folder-menu-delete': 'library-shell.folder-menu',
      'library-shell.folder-menu-share-plc': 'library-shell.folder-menu',
      'library-shell.folder-menu-copy-link': 'library-shell.folder-menu',
      'library-shell.folder-rename-input': 'library-shell.folder-menu-rename',
      'library-shell.new-folder-input': 'library-shell.new-folder',
      'library-shell.folder-dialog-close': 'library-shell.folder-menu-delete',
      'library-shell.folder-dialog-move-contents':
        'library-shell.folder-menu-delete',
      'library-shell.folder-dialog-delete-all':
        'library-shell.folder-menu-delete',
      'library-shell.folder-dialog-cancel': 'library-shell.folder-menu-delete',
      'library-shell.folder-dialog-confirm': 'library-shell.folder-menu-delete',
    },
  },
  'library.assignments': {
    label: 'Assignment rows on a library In Progress or Archive tab',
    kind: 'shared',
    files: ['components/common/library/AssignmentArchiveCard.tsx'],
  },
  'library.import-wizard': {
    label: 'Import wizard (file, Google Sheet, JSON, AI draft)',
    kind: 'shared',
    files: ['components/common/library/importer/'],
  },
  'library.import-wall-review': {
    label: 'Import review for an AI-made Activity Wall',
    kind: 'shared',
    files: [
      'components/widgets/ActivityWall/adapters/ActivityWallImportReview.tsx',
    ],
  },
  'library.assign-modal': {
    label: 'Assign dialog (classes, targeting, availability)',
    kind: 'shared',
    files: [
      'components/common/library/AssignModal.tsx',
      'components/common/library/AssignTargetingSection.tsx',
      'components/common/library/AssignAvailabilitySection.tsx',
      'components/common/library/AssignPeriodAccessSection.tsx',
    ],
    inner: {
      'assign-targeting.clear': 'assign-targeting.open',
      'assign-targeting.collapse': 'assign-targeting.open',
    },
  },
  'library.assign-student-picker': {
    label: 'Choose students dialog (legacy targeting)',
    kind: 'modal',
    files: ['components/common/library/AssignStudentPicker.tsx'],
    opensWith: 'assign-targeting.choose-students',
    needs: ['class'],
  },
  'library.assign-behavior': {
    label: 'Quiz and video assignment behavior settings',
    kind: 'shared',
    files: [
      'components/common/library/QuizBehaviorSettingsPanel.tsx',
      'components/common/library/QuizTimeLimitRow.tsx',
      'components/common/library/TabWarningRows.tsx',
      'components/common/library/AssignmentSettingsToggleGroup.tsx',
    ],
  },
  'library.override-row': {
    label: 'Per-student modification row',
    kind: 'shared',
    files: ['components/common/library/OverrideEditorRow.tsx'],
  },
  'library.student-version': {
    label: 'Modify questions dialog',
    kind: 'modal',
    files: ['components/common/library/StudentVersionEditor.tsx'],
    opensWith: 'assign-mods.student-version:assign',
  },
  'library.publish-scores': {
    label: 'Publish scores dialog',
    kind: 'shared',
    files: [
      'components/common/library/PublishScoresModal.tsx',
      'components/common/library/PublishInProgressDialog.tsx',
      'components/common/library/ResultsProtectionFieldset.tsx',
    ],
  },
  'library.assignment-classes': {
    label: 'Edit classes dialog',
    kind: 'shared',
    files: ['components/common/library/AssignmentClassesModal.tsx'],
  },
  'library.view-only-share': {
    label: 'View-only share dialog',
    kind: 'shared',
    files: ['components/common/library/ViewOnlyShareModal.tsx'],
  },
  'library.assign-stepper': {
    label: 'Assign stepper (classes, when, rules, sharing steps)',
    kind: 'shared',
    files: ['components/common/library/assignStepper/'],
    inner: {
      'assign-when.mode': 'assign-step.when',
      'assign-when.mode-option': 'assign-step.when',
      'assign-when.scope': 'assign-step.when',
      'assign-when.student-scope': 'assign-step.when',
      'assign-when.allow-late': 'assign-step.when',
      'assign-when.due': 'assign-step.when',
      'sharing.plc-toggle': 'assign-step.sharing',
      'sharing.plc-select': 'assign-step.sharing',
      'assign-students.search': 'assign-students.trigger:assign',
      'assign-students.group': 'assign-students.trigger:assign',
      'assign-students.option': 'assign-students.trigger:assign',
      'assign-students.all': 'assign-students.trigger:assign',
      'assign-students.clear': 'assign-students.trigger:assign',
      'assign-students.done': 'assign-students.trigger:assign',
      'assign-mods.skip-student': 'assign-mods.open',
      'assign-mods.generate-translation': 'assign-mods.open',
      'assign-mods.remove': 'assign-mods.open',
      'assign-mods.add-student': 'assign-mods.open',
      'assign-mods.show-all': 'assign-mods.open',
      'assign-mods.back': 'assign-mods.open',
      'assign-mods.clear': 'assign-mods.open',
      'assign-mods.done': 'assign-mods.open',
      'assign-mods.students': 'assign-step.modifications',
      'assign-mods.students-search': 'assign-mods.students',
      'assign-mods.student': 'assign-mods.students',
      'assign-mods.class-group': 'assign-mods.students',
      'assign-mods.students-clear': 'assign-mods.students',
      'assign-mods.students-done': 'assign-mods.students',
      'assign-mods.skip': 'assign-step.modifications',
      'assign-mods.skip-search': 'assign-mods.skip',
      'assign-mods.skip-pick': 'assign-mods.skip',
      'assign-mods.skip-group': 'assign-mods.skip',
      'assign-mods.skip-clear': 'assign-mods.skip',
      'assign-mods.skip-done': 'assign-mods.skip',
      'assign-mods.questions': 'assign-step.modifications',
      'assign-mods.questions-count': 'assign-mods.questions',
      'assign-mods.questions-random': 'assign-mods.questions',
      'assign-mods.questions-search': 'assign-mods.questions',
      'assign-mods.question': 'assign-mods.questions',
      'assign-mods.questions-all': 'assign-mods.questions',
      'assign-mods.questions-done': 'assign-mods.questions',
      'assign-mods.questions-cancel': 'assign-mods.questions',
      'assign-mods.answer-choices': 'assign-step.modifications',
      'assign-mods.time': 'assign-step.modifications',
      'assign-mods.read-aloud': 'assign-step.modifications',
      'assign-mods.speech-to-text': 'assign-step.modifications',
      'assign-mods.any-browser': 'assign-step.modifications',
      'assign-mods.printed': 'assign-step.modifications',
      'assign-mods.language': 'assign-step.modifications',
      'assign-mods.group': 'assign-step.modifications',
      'assign-mods.add-group': 'assign-step.modifications',
      'assign-mods.supports-add': 'assign-step.modifications',
      'assign-mods.modified-questions': 'assign-step.modifications',
      'assign-mods.modification-level': 'assign-step.modifications',
      'assign-mods.supports-kind': 'assign-mods.supports-add',
      'assign-mods.support-title': 'assign-mods.supports-add',
      'assign-mods.support-body': 'assign-mods.supports-add',
      'assign-mods.support-save': 'assign-mods.supports-add',
      'assign-mods.support-cancel': 'assign-mods.supports-add',
      'assign-mods.support-file-choose':
        'assign-mods.supports-kind:assign#drive',
      'assign-mods.support-file-drive':
        'assign-mods.supports-kind:assign#drive',
      'assign-mods.support-file-url': 'assign-mods.supports-kind:assign#drive',
      'assign-mods.support-file-url-add':
        'assign-mods.supports-kind:assign#drive',
      'assign-mods.support-remove': 'assign-step.modifications',
      'assign-mods.remove-group': 'assign-step.modifications',
    },
  },
  'library.inline-assign': {
    label: 'Inline assign step bodies (Classroom add-on, LTI)',
    kind: 'shared',
    files: [
      'components/common/library/assignStepper/InlineAssignStepBodies.tsx',
    ],
  },

  'library.video-activity': {
    label: 'Video Activity library',
    kind: 'widget',
    widgetType: 'video-activity',
    needs: ['widget-on-stage'],
    files: [
      'components/widgets/VideoActivityWidget/',
      'components/widgets/VideoActivityWidget/components/VideoActivityManager.tsx',
    ],
    inner: {
      'library-shell.archive-primary-action':
        'library-shell.tab:video-activity#archive',
      'library-shell.archive-edit-classes':
        'library-shell.archive-menu:video-activity#row-1',
      'video-activity.card-share':
        'library-shell.card-menu:video-activity#row-1',
      'video-activity.card-share-menu':
        'library-shell.card-menu:video-activity#row-1',
      'video-activity.card-share-link':
        'video-activity.card-share-menu:video-activity',
    },
  },
  'library.video-activity.in-progress': {
    label: 'Video Activity In Progress tab',
    kind: 'panel',
    widgetType: 'video-activity',
    files: [
      'components/widgets/VideoActivityWidget/components/VideoActivityManager.tsx',
    ],
    opensWith: 'library-shell.tab:video-activity#active',
    parent: 'library.video-activity',
    needs: ['widget-on-stage'],
  },
  'library.video-activity.creator': {
    label: 'Video Activity import / create view',
    kind: 'editor',
    files: ['components/widgets/VideoActivityWidget/components/Creator.tsx'],
    opensWith: 'library-shell.secondary-action:video-activity#row-1',
    parent: 'library.video-activity',
  },
  'library.video-activity.editor': {
    label: 'Video Activity editor',
    kind: 'editor',
    files: [
      'components/widgets/VideoActivityWidget/components/VideoActivityEditorModal.tsx',
      'components/widgets/VideoActivityWidget/components/VideoActivityEditor.tsx',
      'components/widgets/VideoActivityWidget/components/Timeline.tsx',
      'components/widgets/VideoActivityWidget/components/VideoActivityQuizLayout.tsx',
      'components/widgets/VideoActivityWidget/components/VideoActivityClipFields.tsx',
    ],
    opensWith: 'library-shell.new:video-activity',
    parent: 'library.video-activity',
    inner: {
      'video-activity.editor-ai-close': 'video-activity.editor-draft-ai',
      'video-activity.editor-ai-generate': 'video-activity.editor-draft-ai',
      'video-activity.ai-count-decrement': 'video-activity.editor-draft-ai',
      'video-activity.ai-count-increment': 'video-activity.editor-draft-ai',
    },
  },
  'library.video-activity.assign': {
    label: 'Video Activity assign stepper',
    kind: 'modal',
    files: ['components/common/library/assignStepper/VideoAssignStepper.tsx'],
    opensWith: 'library-shell.card-primary-action:video-activity#row-1',
    parent: 'library.video-activity',
    needs: ['library-item', 'class'],
  },
  'library.video-activity.results': {
    label: 'Video Activity results',
    kind: 'panel',
    files: ['components/widgets/VideoActivityWidget/components/Results.tsx'],
    opensWith: 'library-shell.archive-primary-action:video-activity#row-1',
    parent: 'library.video-activity',
    needs: ['student-data'],
  },
  'library.video-activity.live': {
    label: 'Video Activity live monitor / teacher-paced player',
    kind: 'panel',
    files: [
      'components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor.tsx',
      'components/widgets/VideoActivityWidget/components/monitor/VideoActivityMonitor.tsx',
      'components/widgets/VideoActivityWidget/components/monitor/VaRosterList.tsx',
      'components/widgets/VideoActivityWidget/components/VideoActivityLivePlayer.tsx',
    ],
    opensWith: 'library-shell.archive-primary-action:video-activity#row-1',
    parent: 'library.video-activity.in-progress',
    needs: ['live-session'],
  },

  'library.flashcards': {
    label: 'Flashcards library',
    kind: 'widget',
    widgetType: 'flashcards',
    needs: ['widget-on-stage'],
    files: ['components/widgets/Flashcards/'],
    inner: {
      'library-shell.archive-primary-action':
        'library-shell.tab:flashcards#archive',
      'flashcards.card-share-menu': 'library-shell.card-menu:flashcards#row-1',
      'flashcards.card-share-copy': 'flashcards.card-share-menu:flashcards',
    },
  },
  'library.flashcards.editor': {
    label: 'Flashcard set editor',
    kind: 'editor',
    files: [
      'components/widgets/Flashcards/FlashcardSetEditorModal.tsx',
      'components/widgets/Flashcards/SortableCardRow.tsx',
      'components/widgets/Flashcards/AnswerRowFields.tsx',
      'components/widgets/Flashcards/CardImageControls.tsx',
      'components/widgets/Flashcards/FlashcardAiOverlay.tsx',
      'components/widgets/Flashcards/FlashcardLanguageField.tsx',
      'components/widgets/Flashcards/speak/SpeakCardStatus.tsx',
      'components/widgets/Flashcards/speak/SpeakReviewList.tsx',
    ],
    opensWith: 'library-shell.new:flashcards',
    parent: 'library.flashcards',
  },
  'library.flashcards.paste': {
    label: 'Flashcards paste import drawer',
    kind: 'panel',
    files: ['components/widgets/Flashcards/PasteImportDrawer.tsx'],
    opensWith: 'flashcards.editor-paste:flashcards',
  },
  'library.flashcards.assign': {
    label: 'Flashcards assign stepper',
    kind: 'modal',
    files: [
      'components/widgets/Flashcards/FlashcardAssignStepper.tsx',
      'components/common/library/assignStepper/FlashcardsCheckStep.tsx',
      'components/common/library/assignStepper/FlashcardsSpeakStep.tsx',
      'components/common/library/assignStepper/FlashcardsStudyStep.tsx',
      'components/common/library/assignStepper/FlashcardsSpeakRules.tsx',
      'components/common/library/assignStepper/FlashcardsCardsStep.tsx',
    ],
    opensWith: 'library-shell.card-primary-action:flashcards#row-1',
    parent: 'library.flashcards',
    needs: ['library-item', 'class'],
    inner: {
      'flashcards-check.mode': 'assign-step.check',
      'flashcards-check.show-first': 'assign-step.check',
      'flashcards-check.strict': 'assign-step.check',
      'flashcards-check.test-type': 'assign-step.check',
      'flashcards-check.mastery': 'assign-step.check',
      'flashcards-study.show-first': 'assign-step.study',
      'flashcards-study.shuffle': 'assign-step.study',
      'flashcards-study.strict': 'assign-step.study',
      'flashcards-study.test-type': 'assign-step.study',
      'flashcards-study.lock': 'assign-step.study',
      'flashcards-speak.show': 'assign-step.speak',
      'flashcards-speak.lock': 'assign-step.speak',
      'flashcards-speak.level': 'assign-step.speak',
      'flashcards-speak.attempts': 'assign-step.speak',
      'flashcards-speak.strict': 'assign-step.speak',
      'flashcards-speak.example': 'assign-step.speak',
      'flashcards-check.speak-level': 'assign-step.check',
      'flashcards-check.speak-attempts': 'assign-step.check',
      'flashcards-check.speak-strict': 'assign-step.check',
      'flashcards-check.speak-example': 'assign-step.check',
      'flashcards-cards.mode': 'assign-step.cards',
      'flashcards-cards.count': 'assign-step.cards',
      'flashcards-cards.search': 'assign-step.cards',
      'flashcards-cards.select-all': 'assign-step.cards',
      'flashcards-cards.clear': 'assign-step.cards',
      'flashcards-cards.list': 'assign-step.cards',
    },
  },
  'library.flashcards.results': {
    label: 'Flashcards assignment results',
    kind: 'panel',
    files: ['components/widgets/Flashcards/results/'],
    opensWith: 'library-shell.archive-primary-action:flashcards#row-1',
    parent: 'library.flashcards',
    needs: ['student-data'],
    inner: {
      'flashcards.results-bulk-show':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-bulk-hide':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-bulk-follow-class':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-bulk-copy-names':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-bulk-print':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-bulk-clear':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-menu':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-menu-item':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-show':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-hide':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-follow-class':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-show-level':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-show-expiry':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-show-cancel':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-show-confirm':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-students-select-all':
        'flashcards.results-drill:flashcards#students',
      'flashcards.results-student-select':
        'flashcards.results-drill:flashcards#students',
    },
  },
  'library.flashcards.assignment-settings': {
    label: 'Flashcards assignment Settings dialog',
    kind: 'modal',
    files: [
      'components/widgets/Flashcards/FlashcardAssignmentSettingsModal.tsx',
    ],
    opensWith: 'library-shell.archive-menu-item:flashcards#row-1-item-settings',
    parent: 'library.flashcards',
    needs: ['library-item'],
  },

  'library.activity-wall': {
    label: 'Activity Wall',
    kind: 'widget',
    widgetType: 'activity-wall',
    needs: ['widget-on-stage'],
    files: [
      'components/widgets/ActivityWall/',
      'components/activityWall/render/DatedTimelineLayout.tsx',
    ],
  },
  'library.activity-wall.assign': {
    label: 'Activity Wall assign stepper',
    kind: 'modal',
    files: ['components/widgets/ActivityWall/ActivityWallAssignStepper.tsx'],
    opensWith: 'library-shell.card-primary-action:activity-wall#row-1',
    parent: 'library.activity-wall',
    needs: ['library-item', 'class'],
  },
  'library.activity-wall.library': {
    label: 'Activity Wall library',
    kind: 'modal',
    files: ['components/widgets/ActivityWall/WallLibraryModal.tsx'],
    opensWith: 'activity-wall.empty-open-library',
  },
  'library.activity-wall.editor': {
    label: 'Activity Wall editor',
    kind: 'modal',
    files: ['components/widgets/ActivityWall/editor/'],
    opensWith: 'library-shell.new:activity-wall',
    parent: 'library.activity-wall.library',
    inner: {
      'activity-wall-editor.appearance':
        'activity-wall-editor.section:activity-wall#appearance',
      'activity-wall-editor.moderation':
        'activity-wall-editor.section:activity-wall#moderation',
      'activity-wall-editor.guests':
        'activity-wall-editor.section:activity-wall#moderation',
      'activity-wall-editor.show-names':
        'activity-wall-editor.section:activity-wall#moderation',
      'activity-wall-editor.student-view':
        'activity-wall-editor.section:activity-wall#moderation',
      'activity-wall-editor.target-classes':
        'activity-wall-editor.section:activity-wall#moderation',
      'activity-wall-editor.likes':
        'activity-wall-editor.section:activity-wall#engagement',
      'activity-wall-editor.comments':
        'activity-wall-editor.section:activity-wall#engagement',
      'activity-wall-editor.replies':
        'activity-wall-editor.section:activity-wall#engagement',
      'activity-wall-editor.max-posts':
        'activity-wall-editor.section:activity-wall#limits',
      'activity-wall-editor.max-posts-custom':
        'activity-wall-editor.section:activity-wall#limits',
      'activity-wall-editor.max-posts-custom-input':
        'activity-wall-editor.section:activity-wall#limits',
      'activity-wall-editor.allow-edit':
        'activity-wall-editor.section:activity-wall#limits',
      'activity-wall-editor.allow-delete':
        'activity-wall-editor.section:activity-wall#limits',
    },
  },
  'library.activity-wall.moderation': {
    label: 'Activity Wall moderation drawer',
    kind: 'panel',
    files: ['components/widgets/ActivityWall/ModerationDrawer.tsx'],
    opensWith: 'activity-wall.moderate',
    needs: ['library-item'],
    inner: {
      'activity-wall-moderation.edit-title':
        'activity-wall-moderation.edit-start:activity-wall',
      'activity-wall-moderation.edit-text':
        'activity-wall-moderation.edit-start:activity-wall',
      'activity-wall-moderation.edit-save':
        'activity-wall-moderation.edit-start:activity-wall',
    },
  },
  'library.activity-wall.share': {
    label: 'Activity Wall share dialog',
    kind: 'modal',
    files: ['components/widgets/ActivityWall/ShareModal.tsx'],
    opensWith: 'activity-wall.share',
    needs: ['library-item'],
    inner: {
      'activity-wall-link.expiration-toggle':
        'activity-wall-link.tab:activity-wall#gallery',
      'activity-wall-link.expiration-date':
        'activity-wall-link.tab:activity-wall#gallery',
      'activity-wall-link.create-gallery':
        'activity-wall-link.tab:activity-wall#gallery',
    },
  },

  'library.mini-app': {
    label: 'Mini App library',
    kind: 'widget',
    widgetType: 'miniApp',
    needs: ['widget-on-stage'],
    files: ['components/widgets/MiniApp/'],
    inner: {
      'library-shell.archive-edit-classes':
        'library-shell.archive-menu:miniApp#row-1',
      'mini-app.archive-publish-scores':
        'library-shell.assigned-publish:miniApp#row-1',
      'mini-app.archive-results': 'library-shell.archive-menu:miniApp#row-1',
    },
  },
  'library.mini-app.running': {
    label: 'Running mini app and its toolbar',
    kind: 'panel',
    files: [
      'components/widgets/MiniApp/Widget.tsx',
      'components/widgets/MiniApp/components/MiniAppAssignModal.tsx',
      'components/widgets/MiniApp/components/MiniAppRunningBar.tsx',
    ],
    opensWith: 'mini-app.card-run:miniApp',
    parent: 'library.mini-app',
    needs: ['library-item'],
    inner: {
      'mini-app.save-cancel': 'mini-app.toolbar-save:miniApp',
      'mini-app.save-title': 'mini-app.toolbar-save:miniApp',
      'mini-app.save-app': 'mini-app.toolbar-save:miniApp',
      'mini-app.dialog-close': 'mini-app.toolbar-student-link:miniApp',
      'mini-app.copy-link': 'mini-app.toolbar-student-link:miniApp',
      'mini-app.assign-confirm': 'mini-app.toolbar-student-link:miniApp',
    },
  },
  'library.mini-app.editor': {
    label: 'Mini App editor',
    kind: 'modal',
    files: ['components/widgets/MiniApp/components/MiniAppEditorModal.tsx'],
    opensWith: 'library-shell.new:miniApp',
    parent: 'library.mini-app',
    inner: {
      'mini-app.ai-close': 'mini-app.draft-with-ai:miniApp',
      'mini-app.ai-generate': 'mini-app.draft-with-ai:miniApp',
      'mini-app.ai-mode': 'mini-app.draft-with-ai:miniApp',
      'mini-app.ai-prompt': 'mini-app.draft-with-ai:miniApp',
      'mini-app.ai-attach-drive': 'mini-app.draft-with-ai:miniApp',
    },
  },
  'library.mini-app.assign': {
    label: 'Mini App assign stepper',
    kind: 'modal',
    files: [
      'components/widgets/MiniApp/components/MiniAppAssignStepper.tsx',
      'components/widgets/MiniApp/components/MiniAppResultsStep.tsx',
    ],
    opensWith: 'library-shell.card-primary-action:miniApp#row-1',
    parent: 'library.mini-app',
    needs: ['library-item', 'class'],
  },
  'library.mini-app.assignments': {
    label: 'Mini App assignments (sessions) dialog',
    kind: 'modal',
    files: ['components/widgets/MiniApp/components/AssignmentsModal.tsx'],
    opensWith: 'mini-app.toolbar-sessions:miniApp',
    inner: {
      'mini-app.session-rename-input': 'mini-app.session-rename:miniApp',
      'mini-app.session-rename-save': 'mini-app.session-rename:miniApp',
      'mini-app.session-end-confirm': 'mini-app.session-end:miniApp',
    },
  },
  'library.mini-app.submissions': {
    label: 'Mini App submissions dialog',
    kind: 'modal',
    files: [
      'components/widgets/MiniApp/components/SubmissionsModal.tsx',
      'components/widgets/MiniApp/components/MiniAppSubmissionsMonitor.tsx',
    ],
    opensWith: 'mini-app.session-submissions:miniApp',
    needs: ['student-data'],
    inner: {
      'assignment-monitor.student-delete-attempt':
        'assignment-monitor.row-actions:miniApp#row-1',
      'assignment-monitor.student-delete-attempt-pick':
        'assignment-monitor.student-delete-attempt:miniApp',
    },
  },
  'library.mini-app.save-as-widget': {
    label: 'Save mini app as widget dialog',
    kind: 'modal',
    files: ['components/widgets/MiniApp/components/SaveAsWidgetModal.tsx'],
    opensWith: 'mini-app.toolbar-save-as-widget:miniApp',
  },
};
