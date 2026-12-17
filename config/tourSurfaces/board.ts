import type { TourSurfaceMap } from './types';

const MENU = 'sidebar.open-menu';
const DOCK = 'dock.open-tools';
const BOARDS_MENU = 'board-nav.select-board';
const GROUP_PAGE = [
  'roster-groups.edit:roster-groups',
  'roster-groups.new',
] as const;

export const SURFACES: TourSurfaceMap = {
  // Import's review step for an AI-made board; opened from Import once a target is picked.
  'board.import-board-review': {
    label: 'Import review for an AI-made board',
    kind: 'shared',
    files: ['components/import/conversion/'],
  },
  // Whole-course import from a Schoology export; opened from the Add to board window.
  'board.import-course': {
    label: 'Schoology course import checklist',
    kind: 'modal',
    files: ['components/import/course/'],
    opensWith: 'import-screen.course',
  },
  // Import's Reference material step; the Import screen that opens it lands separately.
  'import.reference': {
    label: 'Import: page refused to show in an Embed',
    kind: 'shared',
    files: ['components/import/reference/'],
  },
  board: {
    label: 'Board',
    kind: 'board',
    files: [
      'components/layout/DashboardView.tsx',
      'components/layout/BoardActionsFab.tsx',
      'components/layout/BoardNavFab.tsx',
      'components/layout/BoardBreadcrumb.tsx',
      'components/layout/Dock.tsx',
      'components/layout/sidebar/Sidebar.tsx',
      'components/layout/sidebar/SidebarGettingStarted.tsx',
      'components/share/ShareStatusBanner.tsx',
      'components/common/DriveOfflineGrantCard.tsx',
      'components/common/DriveDisconnectBanner.tsx',
      'components/layout/useClaudeBoardActivity.ts',
      'components/common/useWidgetRoster.ts',
      'context/DashboardContext.tsx',
      'components/layout/ImportInboxNotice.tsx',
      'components/connections/ConnectModeBar.tsx',
    ],
    inner: {
      'dashboard.group-cancel': 'widget.group-with',
      'dashboard.group-widgets': 'widget.group-with',
      'dashboard.connect-cancel': 'widget.connect',
      'dashboard.connect-done': 'widget.connect',
      'board-actions.zoom-slider': 'board-actions.zoom',
      'board-actions.zoom-preset': 'board-actions.zoom',
      'board-actions.zoom-panel-reset': 'board-actions.zoom',
      'board-nav.board-item': BOARDS_MENU,
      'board-nav.rename-board': BOARDS_MENU,
      'board-nav.move-board': BOARDS_MENU,
      'board-nav.new-board': BOARDS_MENU,
      'board-nav.manage-boards': BOARDS_MENU,
      'board-nav.name-input': BOARDS_MENU,
      'dock.live-session': DOCK,
      // The live popover sits behind dock.live-session too; inner holds one step.
      'dock.live-popover-end': DOCK,
      'dock.live-popover-close': DOCK,
      'dock.restore-custom': DOCK,
      'dock.more-widgets': DOCK,
      'sidebar.plcs': MENU,
      'sidebar.back': MENU,
      'sidebar.close-menu': MENU,
      'sidebar.boards': MENU,
      'sidebar.backgrounds': MENU,
      'sidebar.gradebook': MENU,
      'sidebar.library': MENU,
      'sidebar.analysis': MENU,
      'sidebar.caseload': MENU,
      'sidebar.professional-learning': MENU,
      'sidebar.student-supports': MENU,
      'sidebar.assignments': MENU,
      'sidebar.classes': MENU,
      'sidebar.profile-settings': MENU,
      'sidebar.quick-access': MENU,
      'sidebar.google-drive': MENU,
      'sidebar.whats-new': MENU,
      'sidebar.getting-started': MENU,
      'sidebar.sign-out': MENU,
      'share-status.close': 'share-status.chip',
      'share-status.stop': 'share-status.chip',
    },
  },
  'board.getting-started': {
    label:
      'Getting Started page (sidebar Getting Started; URL /getting-started)',
    kind: 'page',
    files: ['components/gettingStarted/'],
    opensWith: 'sidebar.getting-started',
  },
  // Opened from the Text toolbar link button or a To-Dos task's link button.
  'board.link-dialog': {
    label: 'Add link dialog for To-Dos and Text',
    kind: 'modal',
    files: ['components/common/links/'],
    opensWith: 'text-toolbar.link:text',
  },
  'board.backgrounds': {
    label: 'Backgrounds window',
    kind: 'modal',
    files: ['components/backgroundsModal/'],
    opensWith: 'sidebar.backgrounds',
    inner: {
      'backgrounds.custom-color': 'backgrounds.rail-section:backgrounds#colors',
      'backgrounds.custom-color-apply':
        'backgrounds.rail-section:backgrounds#colors',
      'backgrounds.gradient-start':
        'backgrounds.rail-section:backgrounds#gradients',
      'backgrounds.gradient-end':
        'backgrounds.rail-section:backgrounds#gradients',
      'backgrounds.gradient-direction':
        'backgrounds.rail-section:backgrounds#gradients',
      'backgrounds.gradient-apply':
        'backgrounds.rail-section:backgrounds#gradients',
      'backgrounds.upload': 'backgrounds.rail-section:backgrounds#uploads',
    },
  },
  'board.widget': {
    label: 'Widget window chrome',
    kind: 'widget',
    files: [
      'components/common/DraggableWindow.tsx',
      'components/common/WidgetAnnotateToolbar.tsx',
      'components/connections/WidgetConnectionControls.tsx',
    ],
    needs: ['widget-on-stage'],
    inner: {
      'widget.connect-menu.connection': 'widget.connect',
      'widget.connect-menu.new': 'widget.connect',
      'widget.connect-pick': 'widget.connect',
      'widget.connection-start': 'widget.connection-badge',
      'widget.connection-stop': 'widget.connection-badge',
      'widget.connection-next': 'widget.connection-badge',
      'widget.connection-edit': 'widget.connection-badge',
      'widget.close-confirm.cancel': 'widget.close',
      'widget.close-confirm.confirm': 'widget.close',
      'widget.annotate-toolbar.colors': 'widget.annotate',
      'widget.annotate-toolbar.eraser': 'widget.annotate',
      'widget.annotate-toolbar.undo': 'widget.annotate',
      'widget.annotate-toolbar.clear-all': 'widget.annotate',
      'widget.annotate-toolbar.done': 'widget.annotate',
      'widget.restore': 'widget.maximize',
      'widget.more-actions': 'widget.maximize',
      'widget.max-menu.screenshot': 'widget.more-actions',
      'widget.max-menu.annotate': 'widget.more-actions',
      'widget.max-menu.record': 'widget.more-actions',
      'widget.title-input': 'widget.title',
      'widget.snap-layout.option': 'widget.snap-layout',
      'widget.snap-layout.custom-grid': 'widget.snap-layout',
    },
  },
  'board.connections-editor': {
    label: 'Connection steps window',
    kind: 'modal',
    files: [
      'components/connections/ConnectionEditorModal.tsx',
      'components/connections/StepParamPicker.tsx',
    ],
    opensWith: 'dashboard.connect-done',
    alsoOpensWith: ['widget.connection-edit', 'widget.connect-menu.connection'],
    needs: ['widget-on-stage'],
  },
  'board.settings-drawer': {
    label: 'Widget settings drawer',
    kind: 'settings-drawer',
    files: ['components/settings/', 'components/help/WidgetHelpButton.tsx'],
    opensWith: 'widget.settings-opener',
    needs: ['widget-on-stage'],
    inner: {
      'settings.style-defaults-save': 'settings.tab-style',
      'settings.style-defaults-reset': 'settings.tab-style',
      'settings.window-background': 'settings.tab-style',
      'settings.window-font': 'settings.tab-style',
      'settings.window-text-size': 'settings.tab-style',
      'settings.window-transparency': 'settings.tab-style',
      'settings.help-menu.show-live': 'settings.help',
      'settings.help-menu.open-guides': 'settings.help',
    },
  },
  'board.shared-shells': {
    label: 'Shared modal shells',
    kind: 'shared',
    files: [
      'components/common/Modal.tsx',
      'components/common/EditorModalShell.tsx',
      'components/common/PenColorSwatches.tsx',
      'components/common/PopOutToggleButton.tsx',
      'components/common/PoppedOutNotice.tsx',
    ],
  },
  'board.shared-image-picker': {
    label: 'Shared image picker (Upload, Google Drive, Image link)',
    kind: 'shared',
    files: ['components/common/imagePicker/'],
  },
  'board.import': {
    label: 'Add to board window (a page sent from the browser or a board drop)',
    kind: 'modal',
    files: ['components/import/'],
    opensWith: 'import-notice.open',
  },
  'board.assignments-hub': {
    label: 'Assignments hub',
    kind: 'modal',
    files: ['components/assignmentsHub/'],
    opensWith: 'sidebar.assignments',
  },
  'board.assignment-detail': {
    label: 'Assignments hub detail pane',
    kind: 'panel',
    files: ['components/assignmentsHub/AssignmentDetailPane.tsx'],
    opensWith: 'assignments-hub.row:assignments-hub#row-1',
    parent: 'board.assignments-hub',
    needs: ['class'],
  },
  'board.library-page': {
    label: 'Library page (sidebar Library; URL /library)',
    kind: 'page',
    opensWith: 'sidebar.library',
    files: ['components/libraryPage/'],
    inner: {
      'library-page.folders-close': 'library-page.folders',
      'library-page.assignment-back':
        'assignments-hub.row:assignments-hub#row-1',
    },
  },
  'board.analysis': {
    label: 'Analysis page (sidebar Analysis; URL /analysis)',
    kind: 'page',
    opensWith: 'sidebar.analysis',
    needs: ['class', 'student-data'],
    files: ['components/analysis/'],
    inner: {
      'analysis.filter-assignments-search': 'analysis.filter-assignments',
      'analysis.filter-assignment': 'analysis.filter-assignments',
      'analysis.filter-students-search': 'gradebook.analysis.filter-group',
      'analysis.filter-student': 'gradebook.analysis.filter-group',
      'gradebook.analysis.filter-category': 'gradebook.analysis.filters',
      'gradebook.analysis.filter-flag': 'gradebook.analysis.filters',
      'gradebook.analysis.filter-accommodations': 'gradebook.analysis.filters',
      'analysis.card-move': 'analysis.customize',
      'analysis.card-hide': 'analysis.customize',
      'analysis.level-student': 'analysis.level-segment:analysis',
    },
  },
  'board.caseload': {
    label: 'Caseload page for support staff (sidebar Caseload; URL /caseload)',
    kind: 'page',
    opensWith: 'sidebar.caseload',
    needs: ['student-data'],
    files: [
      'components/supportStaff/caseload/',
      'components/supportStaff/SharedAccommodationsEditor.tsx',
    ],
    inner: {
      'caseload.note-connect': 'caseload.tab:caseload#notes',
      'caseload.note-text': 'caseload.tab:caseload#notes',
      'caseload.note-readers': 'caseload.tab:caseload#notes',
      'caseload.note-reader': 'caseload.tab:caseload#notes',
      'caseload.note-save': 'caseload.tab:caseload#notes',
      'caseload.note-reply': 'caseload.tab:caseload#notes',
      'caseload.note-reply-text': 'caseload.tab:caseload#notes',
      'caseload.note-reply-save': 'caseload.tab:caseload#notes',
      'caseload.note-reply-cancel': 'caseload.tab:caseload#notes',
      'caseload.note-thread': 'caseload.tab:caseload#notes',
      'caseload.note-edit': 'caseload.tab:caseload#notes',
      'caseload.note-delete': 'caseload.tab:caseload#notes',
      'caseload.note-edit-text': 'caseload.tab:caseload#notes',
      'caseload.note-edit-save': 'caseload.tab:caseload#notes',
      'caseload.note-edit-cancel': 'caseload.tab:caseload#notes',
      'caseload.back': 'caseload.tab:caseload#assignments',
      'caseload.status-bucket': 'caseload.tab:caseload#assignments',
      'caseload.result-row': 'caseload.tab:caseload#assignments',
      'caseload.answers-toggle': 'caseload.tab:caseload#assignments',
      'caseload.student-version': 'caseload.tab:caseload#assignments',
      'caseload.run-menu': 'caseload.tab:caseload#assignments',
      'caseload.run-action': 'caseload.run-menu',
      'caseload.run-minutes': 'caseload.run-action:caseload#add-time',
      'caseload.run-add-time': 'caseload.run-action:caseload#add-time',
      'caseload.run-cancel': 'caseload.run-action:caseload#add-time',
      'caseload.run-start': 'caseload.tab:caseload#assignments',
      'caseload.tab': 'caseload.student-row:caseload#row-0',
      'caseload.now-row': 'caseload.overview',
      'caseload.now-status': 'caseload.overview',
      'caseload.now-status-item': 'caseload.now-status:caseload#row-1',
      'caseload.now-class': 'caseload.overview',
      'caseload.now-class-item': 'caseload.now-class:caseload#row-1',
      'caseload.now-work': 'caseload.overview',
      'caseload.now-work-item': 'caseload.now-work:caseload#row-1',
      'caseload.now-time': 'caseload.overview',
      'caseload.now-filter': 'caseload.overview',
      'caseload.now-filter-item': 'caseload.now-filter:caseload#class',
      'caseload.accommodations-start-hold':
        'caseload.tab:caseload#accommodations',
      'caseload.accommodations-scope': 'caseload.tab:caseload#accommodations',
      'caseload.accommodations-class-settings':
        'caseload.tab:caseload#accommodations',
      'caseload.accommodations-save': 'caseload.tab:caseload#accommodations',
      'caseload.accommodations-retry': 'caseload.tab:caseload#accommodations',
    },
  },
  'board.student-supports': {
    label:
      'Student supports page for classroom teachers (sidebar Student supports; URL /student-supports)',
    kind: 'page',
    opensWith: 'sidebar.student-supports',
    needs: ['student-data'],
    files: ['components/supportStaff/studentSupports/'],
    inner: {
      'student-supports.note-connect':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-text':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-readers':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-reader':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-save':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-reply':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-reply-text':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-reply-save':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-reply-cancel':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-thread':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-edit':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-delete':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-edit-text':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-edit-save':
        'student-supports.notes-cell:student-supports',
      'student-supports.note-edit-cancel':
        'student-supports.notes-cell:student-supports',
      'student-supports.notes-close':
        'student-supports.notes-cell:student-supports',
      'student-supports.log-close':
        'student-supports.log-cell:student-supports',
      'student-supports.remove-staff':
        'student-supports.staff-cell:student-supports',
      'student-supports.edit-staff':
        'student-supports.staff-cell:student-supports',
      'student-supports.add-staff-class': 'student-supports.add-staff',
      'student-supports.accommodations-edit':
        'student-supports.accommodations-cell:student-supports',
      'student-supports.accommodations-step':
        'student-supports.accommodations-edit:student-supports',
      'student-supports.accommodations-class':
        'student-supports.accommodations-edit:student-supports',
      'student-supports.accommodations-continue':
        'student-supports.accommodations-edit:student-supports',
    },
  },
  // The substitute portal; subs see its tours from Help, admins record them there.
  'board.subs-portal': {
    label: 'Substitute portal building picker and teacher list (URL /subs)',
    kind: 'page',
    url: '/subs',
    files: [
      'components/subs/BuildingPickerScreen.tsx',
      'components/subs/TeacherDirectoryScreen.tsx',
      'components/subs/SubDirectoryCard.tsx',
      'components/subs/tours/SubsHelpButton.tsx',
    ],
  },
  'board.subs-help': {
    label: 'Help menu in the substitute portal',
    kind: 'menu',
    files: ['components/subs/tours/SubsHelpMenu.tsx'],
    opensWith: 'subs.help',
  },
  'board.subs-board': {
    label: "A teacher's board open in the substitute portal",
    kind: 'page',
    url: '/subs/s/{shareId}',
    files: [
      'components/subs/SubBoardScreen.tsx',
      'components/subs/SubCollectionBoardScreen.tsx',
      'components/subs/SubShareUpdateBanner.tsx',
      'components/subs/SubRosterPrompt.tsx',
      'components/subs/SubProfileToolbar.tsx',
      'components/subs/SubBoardNav.tsx',
    ],
    inner: {
      'subs.board-menu-reset': 'subs.board-menu',
      'subs.board-menu-directory': 'subs.board-menu',
      'subs.board-menu-building': 'subs.board-menu',
      'subs.board-menu-sign-out': 'subs.board-menu',
      'subs.nav-board': 'subs.nav-menu',
      'subs.load-classes-confirm': 'subs.load-classes',
      'subs.load-classes-later': 'subs.load-classes',
    },
  },
  // Rendered inside each kind's sub share widget on the substitute's board.
  'board.sub-launch': {
    label: 'Substitute start-as-teacher panel',
    kind: 'shared',
    files: ['components/subs/SubLaunchPanel.tsx'],
  },
  // Quiz, Video Activity and Guided Learning widgets open on a colleague's item.
  'board.shared-board-item': {
    label: "Colleague's item on a shared board",
    kind: 'shared',
    files: ['components/sharedBoard/SharedBoardItemGate.tsx'],
  },
  // Opens after importing a shared quiz assignment, so it has no single opener.
  'board.quiz-import-setup': {
    label: 'Set up imported assignment dialog',
    kind: 'shared',
    files: ['components/quiz/QuizAssignmentImportSetupModal.tsx'],
  },
  // Mounted by the quiz grader, the student's take review and student results.
  'board.whiteboard-replay': {
    label: 'Whiteboard answer replay',
    kind: 'shared',
    files: ['components/quiz/whiteboard/WhiteboardReplayView.tsx'],
  },
  // Mounted by the quiz grader for answers scanned from paper.
  'board.paper-scan-panel': {
    label: 'Paper scan panel in the Quiz grader',
    kind: 'modal',
    opensWith: 'quiz-grading.open:quiz',
    needs: ['student-data'],
    files: [
      'components/quiz/paper/PaperCropPanel.tsx',
      'components/quiz/paper/PaperScanPanel.tsx',
      'components/quiz/paper/PaperBubbleFix.tsx',
    ],
  },
  // Image markup on a handwritten answer, inside the paper scan panel behind paper-image-markup.
  'board.paper-markup': {
    label: 'Handwriting markup in the Quiz grader',
    kind: 'modal',
    opensWith: 'quiz-grading.open:quiz',
    needs: ['student-data'],
    files: ['components/quiz/paper/markup/'],
  },
  'board.tours': {
    label: 'Live tour runner',
    kind: 'shared',
    files: ['components/tours/'],
  },
  // The shared tour editor shell; Live opens it docked over the board.
  'board.tour-editor': {
    label:
      'Live tour editor (shared tour editor shell docked over the board: header, outline and step card)',
    kind: 'panel',
    files: ['components/tours/editor/'],
    openerMissing:
      'Edit tour in a Help Center item or the Guided Learning studio (requestEditTour)',
    needs: ['admin'],
    inner: { 'tour-editor.menu-item': 'tour-editor.menu' },
  },
  'board.professional-learning': {
    label:
      'Professional Learning page (sidebar Professional Learning; URL /learning)',
    kind: 'page',
    url: '/learning',
    files: [
      'components/professionalLearning/ProfessionalLearningPage.tsx',
      'components/professionalLearning/ProfessionalLearningGate.tsx',
      'components/professionalLearning/manage/',
      'components/professionalLearning/learn/',
    ],
  },
  'board.web-tours-page': {
    label:
      'Web tours page (list, search, fix issues and sharing; opened from Manage tours in the extension)',
    kind: 'page',
    url: '/web-tours',
    needs: ['admin'],
    files: [
      'components/tours/web/WebToursPage.tsx',
      'components/tours/web/WebToursGate.tsx',
      'components/tours/web/WebTourList.tsx',
    ],
    inner: {
      'web-tours.share-tour-url': 'web-tours.copy-link:web-tours',
      'web-tours.share-steps-url': 'web-tours.copy-link:web-tours',
      'web-tours.share-html-file': 'web-tours.copy-link:web-tours',
      'web-tours.share-freshservice': 'web-tours.copy-link:web-tours',
    },
  },
  'board.playground-page': {
    label:
      'Playground sketch page (canvas, frames, layers and inspector; opened from Admin Settings > Playground)',
    kind: 'page',
    url: '/playground/',
    needs: ['admin'],
    files: ['components/playground/'],
  },
  'board.web-tour-editor': {
    label:
      'Web tour editor (the shared tour editor shell beside a picture stage; New web tour or Edit on the Web tours page)',
    kind: 'editor',
    parent: 'board.web-tours-page',
    opensWith: 'web-tours.new',
    alsoOpensWith: ['web-tours.edit:web-tours'],
    needs: ['admin'],
    files: [
      'components/tours/web/WebTourEditor.tsx',
      'components/tours/web/WebTourWriting.tsx',
      'components/tours/web/WebPictureStage.tsx',
      'components/tours/web/WebStepCard.tsx',
      'components/tours/web/useWebPictureTools.tsx',
    ],
    inner: {
      'web-tour-editor.rewrite-all': 'web-tour-editor.menu',
      'web-tour-editor.copy-for-claude': 'web-tour-editor.menu',
      'web-tour-editor.copy-link': 'web-tour-editor.menu',
      'web-tour-editor.duplicate': 'web-tour-editor.menu',
      'web-tour-editor.delete': 'web-tour-editor.menu',
      'web-tour-editor.title': 'web-tour-editor.tab-settings',
      'web-tour-editor.start-page': 'web-tour-editor.tab-settings',
      'web-tour-editor.goal': 'web-tour-editor.tab-settings',
      'web-tour-editor.picture-blur': 'web-tour-editor.picture',
      'web-tour-editor.picture-crop': 'web-tour-editor.picture',
      'web-tour-editor.picture-markup': 'web-tour-editor.picture',
      'web-tour-editor.picture-retake': 'web-tour-editor.picture',
      'web-tour-editor.picture-replace': 'web-tour-editor.picture',
      'web-tour-editor.markup-arrow': 'web-tour-editor.picture-markup',
      'web-tour-editor.markup-box': 'web-tour-editor.picture-markup',
      'web-tour-editor.markup-number': 'web-tour-editor.picture-markup',
      'web-tour-editor.markup-delete': 'web-tour-editor.picture-markup',
      'web-tour-editor.markup-done': 'web-tour-editor.picture-markup',
      'web-tour-editor.picture-remove': 'web-tour-editor.picture',
    },
  },
  'board.absent-students': {
    label: 'Absent students dialog',
    kind: 'modal',
    files: ['components/common/AbsentStudentsModal.tsx'],
    opensWith: 'random.mark-absent',
    parent: 'widgets.random.face',
    needs: ['widget-on-stage', 'class'],
  },
  'board.annotation': {
    label: 'Screen annotation toolbar',
    kind: 'panel',
    files: ['components/layout/AnnotationOverlay.tsx'],
    opensWith: 'sidebar.annotate',
  },
  'board.whats-new': {
    label: "What's New",
    kind: 'modal',
    files: ['components/layout/WhatsNewModal.tsx'],
    opensWith: 'sidebar.whats-new',
    parent: 'board.sidebar',
  },

  'board.boards-menu': {
    label: 'Boards menu',
    kind: 'menu',
    // The boards menu is inline in BoardNavFab; its row parts stand in as its file.
    files: ['components/layout/boardNavMenuParts.tsx'],
    opensWith: 'board-nav.select-board',
  },
  'board.collection-switcher': {
    label: 'Collection picker menu',
    kind: 'menu',
    files: ['components/layout/CollectionSwitcherMenu.tsx'],
    opensWith: 'board-nav.select-collection',
  },
  'board.move-board-menu': {
    label: 'Move board menu',
    kind: 'menu',
    files: ['components/layout/MoveBoardMenu.tsx'],
    opensWith: 'board-nav.move-board:boards',
    parent: 'board.boards-menu',
  },

  'board.dock': {
    label: 'Expanded dock',
    kind: 'dock',
    files: ['components/layout/dock/'],
    opensWith: 'dock.open-tools',
    inner: {
      'dock.minimized-restore': 'dock.item',
      'dock.minimized-close': 'dock.item',
      'dock.minimized-create': 'dock.item',
      'dock.minimized-clear': 'dock.item',
      'dock.folder-rename': 'dock.folder-open:folders',
    },
  },
  'board.dock-folder': {
    label: 'Dock folder popover',
    kind: 'menu',
    files: ['components/layout/dock/SortableFolderWidget.tsx'],
    opensWith: 'dock.folder-open:folders',
  },
  'board.widget-library': {
    label: 'Widget library',
    kind: 'panel',
    files: ['components/layout/dock/WidgetLibrary.tsx'],
    opensWith: 'dock.more-widgets',
    parent: 'board.dock',
    inner: {
      'library.add-folder': 'library.edit',
      'library.done-editing': 'library.edit',
      'library.item-hide': 'library.edit',
    },
  },
  'board.rename-folder': {
    label: 'Rename dock folder',
    kind: 'modal',
    files: ['components/layout/dock/RenameFolderModal.tsx'],
    opensWith: 'dock.folder-rename:folders',
    parent: 'board.dock-folder',
  },
  'board.magic-layout': {
    label: 'Magic layout',
    kind: 'modal',
    files: ['components/layout/dock/MagicLayoutModal.tsx'],
    opensWith: 'dock.item:magic',
    parent: 'board.dock',
  },
  'board.remote-control-menu': {
    label: 'Remote control menu',
    kind: 'menu',
    files: ['components/layout/RemoteControlMenu.tsx'],
    opensWith: 'dock.item:remote',
    parent: 'board.dock',
  },
  // Opened by the Learning targets button in the Quiz, Video Activity and Guided Learning editors.
  'board.target-picker': {
    label: 'Learning target picker',
    kind: 'shared',
    files: [
      'components/quiz/targets/TargetPicker.tsx',
      'components/quiz/targets/TargetsField.tsx',
    ],
    needs: ['widget-on-stage'],
  },
  'board.schoology-push': {
    label: 'Push to Schoology dialog',
    kind: 'modal',
    needs: ['widget-on-stage', 'student-data'],
    files: ['components/schoology/ToolColumnPushDialog.tsx'],
    openerMissing:
      'Push to Schoology gradebook button in Quiz and Video Activity results (useSchoologyToolColumnPush)',
  },
  'board.schoology-nudge': {
    label: 'Schoology sections banner',
    kind: 'shared',
    files: ['components/classes/SchoologyLinkNudge.tsx'],
  },
  'board.spotify-premium-notice': {
    label: 'Spotify Premium notice',
    kind: 'modal',
    files: ['components/spotify/SpotifyPremiumDialog.tsx'],
    opensWith: 'widget-settings.music.spotify-connect',
    widgetType: 'music',
    needs: ['widget-on-stage'],
  },
  'board.flashcard-share': {
    label: 'Flashcard Share dialog',
    kind: 'modal',
    widgetType: 'flashcards',
    needs: ['widget-on-stage', 'library-item'],
    files: ['components/flashcards/FlashcardShareModal.tsx'],
    openerMissing: "Share item in a flashcard set's row menu (onShare)",
  },
  'board.flashcards-present': {
    label: 'Flashcards set presented on the board',
    kind: 'shared',
    widgetType: 'flashcards',
    needs: ['widget-on-stage', 'library-item'],
    files: [
      'components/flashcards/FlashcardsMode.tsx',
      'components/flashcards/FlashcardPlayer.tsx',
      'components/flashcards/SpeakMode.tsx',
    ],
    openerMissing: 'Present on a set row in the Flashcards library (onPresent)',
  },
  'board.smart-paste': {
    label: 'Smart paste picker',
    kind: 'modal',
    files: ['components/layout/dock/SmartPastePickerModal.tsx'],
    openerMissing:
      'Pasting text onto the board (paste handler in components/layout/Dock.tsx); no clickable control',
    parent: 'board',
  },
  'board.image-paste': {
    label: 'Image paste picker',
    kind: 'modal',
    files: ['components/layout/dock/ImagePastePickerModal.tsx'],
    openerMissing:
      'Pasting an image onto the board (paste handler in components/layout/Dock.tsx); no clickable control',
    parent: 'board',
  },
  'board.video-paste': {
    label: 'YouTube link paste picker',
    kind: 'modal',
    files: ['components/layout/dock/VideoPastePickerModal.tsx'],
    openerMissing:
      'Pasting a YouTube link onto the board (paste handler in components/layout/Dock.tsx); no clickable control',
    parent: 'board',
  },
  'board.url-paste': {
    label: 'Link paste picker',
    kind: 'modal',
    files: ['components/layout/dock/UrlPickerModal.tsx'],
    openerMissing:
      'Pasting a URL onto the board (paste handler in components/layout/Dock.tsx); no clickable control',
    parent: 'board',
  },

  'board.sidebar': {
    label: 'Sidebar menu',
    kind: 'sidebar',
    files: ['components/layout/sidebar/'],
    opensWith: 'sidebar.open-menu',
  },
  'board.sidebar-classes': {
    label: 'My Classes',
    kind: 'sidebar',
    files: [
      'components/layout/sidebar/SidebarClasses.tsx',
      'components/layout/sidebar/SidebarClassRow.tsx',
      'components/classes/course/',
    ],
    opensWith: 'sidebar.classes',
    parent: 'board.sidebar',
    inner: {
      'classes.classroom-unlink': 'classes.link-classroom:classes',
      'classes.classroom-cancel': 'classes.link-classroom:classes',
      'classes.classroom-confirm': 'classes.link-classroom:classes',
      'classes.classroom-retry': 'classes.link-classroom:classes',
      'classes.classroom-course-row': 'classes.link-classroom:classes',
      'classes.family-link-deck-private': 'classes.family-link-toggle',
      'classes.family-link-cancel': 'classes.family-link-toggle',
      'classes.family-link-confirm': 'classes.family-link-toggle',
    },
  },
  // Course and Agenda (thread B): the Agenda line under each class or Course, and its dialog.
  'board.course-agenda': {
    label: 'Agenda line in My Classes',
    kind: 'sidebar',
    files: ['components/classes/course/AgendaSetup.tsx'],
    opensWith: 'sidebar.classes',
    parent: 'board.sidebar',
    needs: ['class'],
  },
  'board.course-agenda-dialog': {
    label: 'Agenda dialog',
    kind: 'modal',
    files: ['components/classes/course/agenda/'],
    opensWith: 'classes.agenda-open',
    parent: 'board.course-agenda',
    needs: ['class'],
    inner: {
      'classes.agenda-link-title': 'classes.agenda-link-add',
      'classes.agenda-link-url': 'classes.agenda-link-add',
      'classes.agenda-link-cancel': 'classes.agenda-link-add',
      'classes.agenda-link-save': 'classes.agenda-link-add',
    },
  },
  'board.sidebar-plcs': {
    label: 'My Teams',
    kind: 'sidebar',
    files: ['components/layout/sidebar/SidebarPlcs.tsx'],
    opensWith: 'sidebar.plcs',
    parent: 'board.sidebar',
    inner: {
      'plcs.edit-plc': 'plcs.actions-menu:plcs',
      'plcs.delete-plc': 'plcs.actions-menu:plcs',
      'plcs.leave-plc': 'plcs.actions-menu:plcs',
    },
  },
  'board.sidebar-google-drive': {
    label: 'Google Drive',
    kind: 'sidebar',
    files: ['components/layout/sidebar/SidebarGoogleDrive.tsx'],
    opensWith: 'sidebar.google-drive',
    parent: 'board.sidebar',
  },
  'board.plc-edit': {
    label: 'New team dialog',
    kind: 'modal',
    files: ['components/layout/sidebar/PlcEditModal.tsx'],
    opensWith: 'plcs.new-plc',
  },
  'board.plc-invites': {
    label: 'Team invites',
    kind: 'modal',
    files: ['components/layout/sidebar/PlcInvitesModal.tsx'],
    opensWith: 'plcs.invites',
  },

  'board.roster-editor': {
    label: 'Roster editor',
    kind: 'modal',
    files: ['components/classes/', 'components/classes/RosterEditorModal.tsx'],
    opensWith: 'classes.edit-roster:classes',
    alsoOpensWith: ['classes.new-class', 'classes.new-class-empty'],
    needs: ['class'],
    inner: {
      'classes.restrictions-filter': 'classes.restrictions-trigger',
      'roster-accommodations.back':
        'roster-accommodations.edit:roster-accommodations',
      'roster-accommodations.done':
        'roster-accommodations.edit:roster-accommodations',
    },
  },
  'board.support-staff': {
    label: 'Support staff dialog',
    kind: 'modal',
    files: ['components/classes/SupportStaffModal.tsx'],
    opensWith: 'classes.support-staff:classes',
    needs: ['class'],
  },
  'board.roster-groups': {
    label: 'Roster editor Groups tab',
    kind: 'panel',
    files: [
      'components/classes/GroupReminderSections.tsx',
      'components/classes/RosterGroupsPanel.tsx',
      'components/classes/SplitClassFooter.tsx',
    ],
    opensWith: 'roster-editor.tab:roster-editor#groups',
    needs: ['class'],
    inner: {
      'roster-groups.split-count': 'roster-groups.split',
      'roster-groups.split-name': 'roster-groups.split',
      'roster-groups.split-cancel': 'roster-groups.split',
      'roster-groups.split-create': 'roster-groups.split',
      'roster-groups.back': GROUP_PAGE,
      'roster-groups.name': GROUP_PAGE,
      'roster-groups.delete': GROUP_PAGE,
      'roster-groups.search': GROUP_PAGE,
      'roster-groups.student': GROUP_PAGE,
      'roster-groups.select-all': GROUP_PAGE,
      'roster-groups.clear': GROUP_PAGE,
      'roster-groups.done': GROUP_PAGE,
      'roster-groups.show-in-widgets': GROUP_PAGE,
      'group-wizard.preview': GROUP_PAGE,
      'group-wizard.icon-search': GROUP_PAGE,
      'group-wizard.icon': GROUP_PAGE,
      'group-wizard.color': GROUP_PAGE,
      'group-wizard.on-board': GROUP_PAGE,
      'group-wizard.sound': GROUP_PAGE,
      'group-wizard.play-sound': GROUP_PAGE,
      'group-wizard.snooze': GROUP_PAGE,
      'group-wizard.show-name': GROUP_PAGE,
      'group-wizard.show-time': GROUP_PAGE,
      'group-wizard.show-message': GROUP_PAGE,
      'group-wizard.message': GROUP_PAGE,
      'group-wizard.email-alert': GROUP_PAGE,
      'group-wizard.email-message': GROUP_PAGE,
      'group-wizard.day': GROUP_PAGE,
      'group-wizard.alert-time': GROUP_PAGE,
      'group-wizard.alert-lead': GROUP_PAGE,
      'group-wizard.alert-remove': GROUP_PAGE,
      'group-wizard.add-alert': GROUP_PAGE,
      'group-wizard.repeat': GROUP_PAGE,
      'group-wizard.start-date': GROUP_PAGE,
    },
  },
  'board.classlink-import': {
    label: 'Import from ClassLink',
    kind: 'modal',
    files: ['components/classes/ClassLinkImportDialog.tsx'],
    opensWith: 'classes.import-classlink',
  },
  'board.schoology-link': {
    label: 'Link Schoology sections',
    kind: 'modal',
    files: [
      'components/classes/LinkSchoologyModal.tsx',
      'components/classes/SchoologyLinkedCourses.tsx',
      'components/classes/SchoologyFindCourses.tsx',
      'components/classes/SchoologyPasteLink.tsx',
    ],
    opensWith: 'classes.link-schoology',
  },

  'board.profile-settings': {
    label: 'Profile & Settings',
    kind: 'modal',
    files: [
      'components/settingsModal/',
      'components/settingsModal/SettingsModal.tsx',
      'components/settingsModal/sections/ProfileSection.tsx',
    ],
    opensWith: 'sidebar.profile-settings',
    parent: 'board.sidebar',
  },
  'board.profile-appearance': {
    label: 'Profile & Settings Appearance',
    kind: 'panel',
    files: ['components/settingsModal/sections/AppearanceSection.tsx'],
    opensWith: 'profile.tab-appearance',
  },
  'board.profile-dock': {
    label: 'Profile & Settings Dock',
    kind: 'panel',
    files: ['components/settingsModal/sections/DockSection.tsx'],
    opensWith: 'profile.tab-dock',
  },
  'board.profile-behavior': {
    label: 'Profile & Settings Behavior',
    kind: 'panel',
    files: ['components/settingsModal/sections/BehaviorSection.tsx'],
    opensWith: 'profile.tab-behavior',
  },
  'board.profile-widget-defaults': {
    label: 'Profile & Settings Widget defaults',
    kind: 'panel',
    files: ['components/settingsModal/sections/WidgetDefaultsSection.tsx'],
    opensWith: 'profile.tab-widget-defaults',
  },
  'board.profile-language': {
    label: 'Profile & Settings Language',
    kind: 'panel',
    files: ['components/settingsModal/sections/LanguageSection.tsx'],
    opensWith: 'profile.tab-language',
  },
  'board.profile-connected-apps': {
    label: 'Profile & Settings Connected apps',
    kind: 'panel',
    files: [
      'components/settingsModal/sections/ConnectedAppsSection.tsx',
      'components/settingsModal/sections/GoogleTasksSettings.tsx',
    ],
    opensWith: 'profile.tab-connected-apps',
  },
  'board.profile-previews': {
    label: 'Profile & Settings Previews',
    kind: 'panel',
    files: ['components/settingsModal/sections/PreviewsSection.tsx'],
    opensWith: 'profile.tab-previews',
  },
  'board.shared.preview-opt-ins': {
    label:
      'Switches to join a preview, in widget settings and Profile & Settings',
    kind: 'shared',
    files: ['components/common/PreviewOptInList.tsx'],
  },

  'board.quick-access-modal': {
    label: 'Quick Access',
    kind: 'modal',
    files: ['components/quickAccessModal/QuickAccessModal.tsx'],
    opensWith: 'sidebar.quick-access',
    parent: 'board.sidebar',
  },
  'board.boards-modal': {
    label: 'Boards & Collections',
    kind: 'modal',
    files: [
      'components/boardsModal/',
      'components/boardsModal/BoardsModal.tsx',
    ],
    opensWith: 'sidebar.boards',
    parent: 'board.sidebar',
    inner: {
      'boards-modal.clear-selection': 'boards-modal.board-select',
      'boards-modal.bulk-pin': 'boards-modal.board-select',
      'boards-modal.bulk-unpin': 'boards-modal.board-select',
      'boards-modal.bulk-move': 'boards-modal.board-select',
      'boards-modal.bulk-delete': 'boards-modal.board-select',
    },
  },
  'board.prompt-dialog': {
    label: 'Name prompt, "Are you sure?" and message dialogs',
    kind: 'shared',
    files: ['components/common/DialogContainer.tsx'],
  },
  'board.background-menu': {
    label: 'Board right-click menu',
    kind: 'menu',
    files: [
      'components/layout/BoardBackgroundMenu.tsx',
      'components/layout/BoardMenuHost.tsx',
    ],
    openerMissing: 'Right-click on the board background',
  },
  'board.boards-board-menu': {
    label: 'Board edit menu',
    kind: 'menu',
    files: ['components/boardsModal/BoardContextMenu.tsx'],
    opensWith: 'boards-modal.board-edit',
  },
  'board.boards-collection-menu': {
    label: 'Collection edit menu',
    kind: 'menu',
    files: ['components/boardsModal/CollectionContextMenu.tsx'],
    opensWith: 'boards-modal.collection-edit',
    needs: ['library-item'],
  },

  'board.boards-template': {
    label: 'Create board from template',
    kind: 'modal',
    files: ['components/boardsModal/CreateFromTemplateModal.tsx'],
    opensWith: 'boards-modal.create-from-template',
  },
  'board.share-link': {
    label: 'Share board',
    kind: 'modal',
    files: ['components/share/', 'components/share/ShareLinkCreatorModal.tsx'],
    opensWith: 'boards.share-board',
    inner: {
      'share-link.url': 'share-link.create',
      'share-link.copy': 'share-link.create',
      'share-link.done': 'share-link.create',
    },
  },
  'board.share-collection': {
    label: 'Share collection',
    kind: 'modal',
    files: ['components/share/ShareCollectionLinkCreatorModal.tsx'],
    opensWith: 'boards-modal.collection-share',
    needs: ['library-item'],
    inner: {
      'share-collection.url': 'share-collection.create',
      'share-collection.copy-link': 'share-collection.create',
      'share-collection.done': 'share-collection.create',
    },
  },
  'board.share-with-sub': {
    label: 'Share with a substitute',
    kind: 'modal',
    files: ['components/share/ShareWithSubModal.tsx'],
    opensWith: 'share-link.share-with-sub',
    inner: {
      'sub-share.url': 'sub-share.save',
      'sub-share.copy-link': 'sub-share.save',
      'sub-share.done': 'sub-share.save',
    },
  },
  'board.share-import': {
    label: 'Import shared board',
    kind: 'page',
    files: ['components/share/ImportShareModePicker.tsx'],
    url: '/share/{shareId}',
  },
  'board.share-collection-import': {
    label: 'Import shared collection',
    kind: 'page',
    files: ['components/share/ImportSharedCollectionModal.tsx'],
    url: '/share-collection/{shareId}',
  },
  'board.linked-collection-import': {
    label: 'Import synced or view-only collection',
    kind: 'page',
    files: ['components/share/ImportLinkedCollectionModal.tsx'],
    url: '/share/collection/{linkId}',
  },

  'board.help-center': {
    label: 'Help Center',
    kind: 'modal',
    files: ['components/help/', 'components/help/HelpCenterModal.tsx'],
    opensWith: 'board-actions.help',
  },
  'board.help-guides': {
    label: 'Help Center Guides tab',
    kind: 'panel',
    files: ['components/help/HelpGuidesTab.tsx'],
    opensWith: 'help-center.tab:help#guides',
  },
  'board.help-shortcuts': {
    label: 'Help Center Shortcuts tab',
    kind: 'panel',
    files: ['components/help/HelpShortcutsTab.tsx'],
    opensWith: 'help-center.tab:help#shortcuts',
  },
  'board.help-viewer': {
    label: 'Help guide viewer',
    kind: 'panel',
    files: ['components/help/HelpResourceViewer.tsx'],
    opensWith: 'help-center.guides.item:help',
  },
  'board.tour-steps-view': {
    label: 'Tour Steps view',
    kind: 'shared',
    files: ['components/tours/steps/'],
  },
  // The public-link switch sits in both tour editors' More actions menu; its confirm opens from it.
  'board.tour-public-link': {
    label: 'Tour public link switch and its confirm',
    kind: 'shared',
    files: ['components/tours/publicLink/'],
    inner: {
      'tour-public-link.acknowledge': 'tour-public-link.switch',
      'tour-public-link.confirm': 'tour-public-link.switch',
    },
  },
  'board.help-copy-link': {
    label: 'Help copy link button',
    kind: 'shared',
    files: ['components/help/HelpCopyLinkButton.tsx'],
  },
};
