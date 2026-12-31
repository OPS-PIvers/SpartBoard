import { parseTourAnchorRef } from './tourRefs.ts';

export interface TourAnchorDef {
  label: string;
  perWidget?: true;
  perWidgetType?: true;
  perField?: true;
  destructive?: true;
  persists?: true;
  sandboxed?: true;
  creates?: true;
  panel?: true;
  sideMenu?: true;
  requires?: TourAnchorPrerequisite;
  keyPattern?: string;
  keyHint?: string;
  cycles?: string;
  opensEmpty?: string;
  closes?: string;
  rows?: true;
  rowList?: string;
}

export const TOUR_ANCHOR_PREREQUISITES = [
  'dock-expanded',
  'widget-selected',
  'widget-restored',
  'in-view',
  'settings-open',
] as const;

export type TourAnchorPrerequisite = (typeof TOUR_ANCHOR_PREREQUISITES)[number];

export const TOUR_ANCHORS = {
  'dock.open-tools': { label: 'Open Tools button in the collapsed dock' },
  'dock.item': {
    label: 'Widget button in the dock',
    perWidgetType: true,
    panel: true,
    requires: 'dock-expanded',
  },
  'dock.more-widgets': {
    label: 'More button that opens the widget library',
    panel: true,
    requires: 'dock-expanded',
  },
  'library.root': { label: 'Widget library window', panel: true },
  'library.search': { label: 'Widget library search box', panel: true },
  'library.item': {
    label: 'Widget tile in the widget library',
    perWidgetType: true,
    panel: true,
    requires: 'in-view',
  },
  'library.edit': { label: 'Edit button in the widget library', panel: true },
  'library.close': {
    label: 'Close button in the widget library',
    panel: true,
    closes: 'board.widget-library',
  },

  'drive.grant-card': {
    label: '"Stay connected to Drive" card',
  },
  'drive.grant-approve': {
    label: 'Approve button on the "Stay connected to Drive" card',
    persists: true,
  },
  'drive.disconnect-banner': {
    label: '"Drive Disconnected" banner',
  },
  'drive.reconnect': {
    label: 'Connect button on the "Drive Disconnected" banner',
    persists: true,
  },
  'widget.window': {
    label: 'Widget window',
    perWidget: true,
    requires: 'widget-restored',
  },
  'widget.resize-handle': {
    label: "Resize handle on a widget's bottom-right corner",
    perWidget: true,
    requires: 'widget-restored',
  },
  'widget.toolbar': {
    label: 'Widget toolbar',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.title': {
    label: 'Widget title in the toolbar',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.settings-opener': {
    label: 'Widget settings button',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.pin': {
    label: 'Pin widget button',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.annotate': {
    label: 'Annotate widget button',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.duplicate': {
    label: 'Duplicate widget button',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.snap-layout': {
    label: 'Snap layout button',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.close': {
    label: 'Close widget button',
    perWidget: true,
    destructive: true,
    requires: 'widget-selected',
  },
  'widget.more-actions': {
    label: 'More actions button on a maximized widget',
    perWidget: true,
  },
  'widget.restore': {
    label: 'Restore button on a maximized widget',
    perWidget: true,
  },

  'settings.root': {
    label: 'Widget settings panel',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.help': {
    label: 'Widget help button in settings',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.close': {
    label: 'Close settings button',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
    closes: 'board.settings-drawer',
  },
  'settings.tab-settings': {
    label: 'Settings tab',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.tab-style': {
    label: 'Style tab',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.search': {
    label: 'Find a setting box',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.field': {
    label: 'A single settings field row, by widget type and field key',
    perField: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.toggle': {
    label:
      'The on/off switch of a settings field, by widget type and field key',
    perField: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.group': {
    label: 'A settings section heading, by widget type and group id',
    perField: true,
    panel: true,
    requires: 'settings-open',
  },

  'sidebar.open-menu': { label: 'Menu button in the top bar' },
  'sidebar.admin-settings': { label: 'Admin settings button in the top bar' },
  'sidebar.fullscreen': { label: 'Fullscreen button in the top bar' },
  'sidebar.annotate': { label: 'Annotate screen button in the top bar' },
  'sidebar.clear-board': {
    label: 'Clear board button in the top bar',
    destructive: true,
  },
  'sidebar.close-menu': {
    label: 'Close menu button',
    panel: true,
    closes: 'board.sidebar',
  },
  'sidebar.boards': { label: 'Boards item in the menu', panel: true },
  'sidebar.backgrounds': { label: 'Backgrounds item in the menu', panel: true },
  'sidebar.assignments': { label: 'Assignments item in the menu', panel: true },
  'backgrounds.close': {
    label: 'Close button in the Backgrounds window',
    panel: true,
    closes: 'own',
  },
  'backgrounds.rail-section': {
    label: 'Section in the Backgrounds window sidebar',
    perField: true,
    keyPattern:
      'backgrounds#(favorites|recent|colors|patterns|gradients|uploads|row-[1-9]\\d*)',
    keyHint:
      'backgrounds#colors; media categories are backgrounds#row-1, row-2',
    panel: true,
  },
  'backgrounds.search': {
    label: 'Search field in the Backgrounds window',
    panel: true,
  },
  'backgrounds.tile': {
    label: 'Background tile in the Backgrounds window, by position',
    perField: true,
    keyPattern: 'backgrounds#item-[1-9]\\d*',
    keyHint: 'backgrounds#item-1 is the first tile in the open section',
    persists: true,
    panel: true,
  },
  'schoology-link.paste-url': {
    label: 'Schoology course link field in Link to Schoology',
    panel: true,
  },
  'schoology-link.paste-check': {
    label: 'Check button for a pasted Schoology course link',
    panel: true,
  },
  'schoology-link.paste-class': {
    label: 'Class to link a pasted Schoology course to',
    panel: true,
  },
  'schoology-link.paste-link': {
    label: 'Link button for a pasted Schoology course',
    persists: true,
    panel: true,
  },
  'quick-access.close': {
    label: 'Close button in the Quick Access window',
    panel: true,
    closes: 'own',
  },
  'quick-access.search': {
    label: 'Search field in the Quick Access window',
    panel: true,
  },
  'quick-access.tool': {
    label: 'Widget tile in the Quick Access window',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'backgrounds.type-filter': {
    label: 'Type filter button in the Backgrounds window',
    perField: true,
    keyPattern: 'backgrounds#(all|still|video|color|pattern|gradient|upload)',
    keyHint: 'backgrounds#still for the Stills filter',
    panel: true,
  },
  'backgrounds.custom-color': {
    label: 'Custom color picker in the Backgrounds window',
    panel: true,
  },
  'backgrounds.custom-color-apply': {
    label: 'Apply button for the custom color in the Backgrounds window',
    panel: true,
  },
  'backgrounds.gradient-start': {
    label: 'Start color picker for the custom gradient',
    panel: true,
  },
  'backgrounds.gradient-end': {
    label: 'End color picker for the custom gradient',
    panel: true,
  },
  'backgrounds.gradient-direction': {
    label: 'Direction button for the custom gradient',
    perField: true,
    keyPattern: 'backgrounds#row-[1-4]',
    keyHint: 'backgrounds#row-1 for the first direction',
    panel: true,
  },
  'backgrounds.gradient-apply': {
    label: 'Apply button for the custom gradient',
    panel: true,
  },
  'backgrounds.upload': {
    label: 'Upload an image button in the Backgrounds window',
    panel: true,
  },
  'sidebar.classes': { label: 'My Classes item in the menu', panel: true },
  'sidebar.profile-settings': {
    label: 'Profile & Settings item in the menu',
    panel: true,
  },
  'sidebar.quick-access': {
    label: 'Quick Access item in the menu',
    panel: true,
  },
  'sidebar.whats-new': { label: "What's New item in the menu", panel: true },
  'sidebar.getting-started': {
    label: 'Getting Started item in the menu',
    panel: true,
  },
  'getting-started.close': {
    label: 'Back to board button on the Getting Started page',
  },
  'getting-started.more': {
    label: 'More options button on the Getting Started page',
  },
  'getting-started.resume': {
    label: 'Start or Resume button on the Getting Started page',
  },
  'getting-started.start-tour': {
    label: 'Start or Replay button on a Getting Started tour',
    perField: true,
  },
  'getting-started.copy-page-link': {
    label: 'Copy page link button on the Getting Started page',
  },
  'getting-started.restart': {
    label: 'Restart Getting Started button',
    destructive: true,
    persists: true,
  },
  'sidebar.plcs': { label: 'My Teams item in the menu', panel: true },

  'board-nav.select-board': { label: 'Board name button that opens boards' },
  'board-nav.previous': { label: 'Previous board button' },
  'board-nav.next': { label: 'Next board button' },
  'board-nav.select-collection': { label: 'Collection picker button' },
  'board-nav.new-board': {
    label: 'New Board item in the boards menu',
    destructive: true,
    panel: true,
  },
  'board-nav.manage-boards': { label: 'Manage all boards item', panel: true },

  'board.whole': { label: 'The whole board, for opening and closing steps' },
  'board-menu.paste': {
    label: 'Paste in the board right-click menu',
    panel: true,
  },
  'board-menu.undo': {
    label: 'Undo in the board right-click menu',
    panel: true,
  },
  'board-menu.redo': {
    label: 'Redo in the board right-click menu',
    panel: true,
  },
  'board-menu.tidy': {
    label: 'Tidy up in the board right-click menu',
    panel: true,
  },
  'board-menu.minimize-all': {
    label: 'Minimize all in the board right-click menu',
    panel: true,
  },
  'board-menu.restore-all': {
    label: 'Restore all in the board right-click menu',
    panel: true,
  },
  'board-menu.background': {
    label: 'Change background in the board right-click menu',
    panel: true,
  },
  'board-menu.draw': {
    label: 'Draw on board in the board right-click menu',
    panel: true,
  },
  'board-menu.copy-link': {
    label: 'Copy board link in the board right-click menu',
    panel: true,
  },
  'class.switch-others': {
    label: 'Switch the other widgets too button on the class-changed notice',
    panel: true,
  },
  'board.claude-editing-show': {
    label: 'Show button on the "Claude is editing" notice',
    panel: true,
  },
  'board.help-center-toast-open': {
    label: 'Open in Help Center button on the recorded-tour notice',
    panel: true,
  },
  'board.classlink-import-toast': {
    label: 'Import from ClassLink button on the not-your-class notice',
    panel: true,
  },
  'board-actions.zoom': { label: 'Zoom level button' },
  'board-actions.zoom-reset': { label: 'Reset zoom button' },
  'board-actions.help': { label: 'Help button' },

  'boards.share-board': {
    label: 'Share button on a board card',
    panel: true,
  },
  'boards.sub-share-copy-link': {
    label: 'Copy link button on an active sub share',
    panel: true,
  },
  'share-link.share-with-sub': {
    label: 'Share with a sub option in the share dialog',
    panel: true,
  },
  'sub-share.building': {
    label: 'Building picker in the sub share dialog',
    panel: true,
  },
  'sub-share.email-input': {
    label: 'Sub email box in the sub share dialog',
    panel: true,
  },
  'sub-share.add-email': {
    label: 'Add sub button in the sub share dialog',
    panel: true,
  },
  'sub-share.save': {
    label: 'Share button that creates or updates the sub share',
    persists: true,
    destructive: true,
    panel: true,
  },
  'sub-share.done': {
    label: 'Done button after the sub share is saved',
    panel: true,
  },

  'pdf.back-to-library': {
    label: 'Back to library button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.page-prev': {
    label: 'Previous page button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.page-next': {
    label: 'Next page button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.zoom-out': {
    label: 'Zoom out button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.zoom-in': {
    label: 'Zoom in button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.upload': {
    label: 'Upload button in PDF',
    perWidget: true,
    requires: 'widget-restored',
  },
  'pdf.open': {
    label: 'Open button on a saved PDF in the PDF library, keyed row-N',
    perField: true,
    keyPattern: 'pdf#row-[1-9]\\d*',
    keyHint: 'pdf#row-1 for the first saved PDF',
    rows: true,
    rowList: 'pdf-library',
  },
  'projects.board-grid': {
    label: 'Projects step grid',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.class-picker': {
    label: 'Projects class picker',
    perWidget: true,
    requires: 'widget-restored',
  },
  'profile.close': {
    label: 'Close button in Profile & Settings',
    panel: true,
    closes: 'board.profile-settings',
  },
  'profile.mobile-back': {
    label: 'Back button in Profile & Settings on phones',
    panel: true,
  },
  'profile.tab-profile': {
    label: 'Profile tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-appearance': {
    label: 'Appearance tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-dock': { label: 'Dock tab in Profile & Settings', panel: true },
  'profile.tab-behavior': {
    label: 'Behavior tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-widget-defaults': {
    label: 'Widget defaults tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-language': {
    label: 'Language tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-connected-apps': {
    label: 'Connected apps tab in Profile & Settings',
    panel: true,
  },
  'profile.tab-previews': {
    label: 'Previews tab in Profile & Settings',
    panel: true,
  },
  'profile.previews-list': {
    label: 'List of preview switches in Profile & Settings',
    panel: true,
  },
  'settings.previews': {
    label: 'Previews section at the foot of a widget Settings tab',
    perField: true,
    panel: true,
    requires: 'settings-open',
  },
  'previews.opt-in': {
    label: 'Switch to join a preview',
    perField: true,
    panel: true,
    persists: true,
  },
  'profile.buildings': {
    label: 'Building choices in the Profile tab',
    persists: true,
    panel: true,
  },
  'profile.reset-grades': {
    label: 'Reset grades to building default',
    persists: true,
    panel: true,
  },
  'profile.grades': {
    label: 'Grade choices in the Profile tab',
    persists: true,
    panel: true,
  },
  'profile.subjects': {
    label: 'Content area choices in the Profile tab',
    persists: true,
    panel: true,
  },
  'appearance.font-toggle': { label: 'Change font button', panel: true },
  'appearance.font-selector': { label: 'Font picker', panel: true },
  'appearance.font-list': {
    label: 'Font choices in the font picker',
    persists: true,
    panel: true,
  },
  'appearance.transparency-slider': {
    label: 'Window transparency slider',
    persists: true,
    panel: true,
  },
  'appearance.corners': {
    label: 'Window corner style choices',
    persists: true,
    panel: true,
  },
  'appearance.primary-color': {
    label: 'Primary color picker',
    persists: true,
    panel: true,
  },
  'appearance.accent-color': {
    label: 'Accent color picker',
    persists: true,
    panel: true,
  },
  'appearance.title-color': {
    label: 'Window title color picker',
    persists: true,
    panel: true,
  },
  'appearance.reset-all-colors': {
    label: 'Reset all colors to default',
    panel: true,
    destructive: true,
  },
  'dock.position': {
    label: 'Dock position choices',
    persists: true,
    panel: true,
  },
  'dock.transparency-slider': {
    label: 'Dock transparency slider',
    persists: true,
    panel: true,
  },
  'dock.corners': {
    label: 'Dock corner style choices',
    persists: true,
    panel: true,
  },
  'dock.text-color': {
    label: 'Dock text color picker',
    persists: true,
    panel: true,
  },
  'dock.text-shadow-toggle': {
    label: 'Dock text shadow button',
    persists: true,
    panel: true,
  },
  'behavior.close-warning-toggle': {
    label: 'Disable close warning switch',
    persists: true,
    panel: true,
  },
  'behavior.remote-control-toggle': {
    label: 'Remote control switch',
    persists: true,
    panel: true,
  },
  'behavior.alignment-guides-toggle': {
    label: 'Alignment guides switch',
    persists: true,
    panel: true,
  },
  'behavior.spell-check-toggle': {
    label: 'Spell check switch',
    persists: true,
    panel: true,
  },
  'behavior.sparty-toggle': {
    label: 'Show Sparty switch',
    persists: true,
    panel: true,
  },
  'language.options': {
    label: 'Language choices',
    persists: true,
    panel: true,
  },
  'widget-defaults.clear-type': {
    label: "Clear a widget's saved defaults",
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'widget-defaults.remove-key': {
    label: 'Remove one saved widget default',
    perField: true,
    panel: true,
    destructive: true,
  },
  'classes.new-class': {
    label: 'New Class button in My Classes',
    panel: true,
    opensEmpty: 'roster-editor',
  },
  'classes.import-classlink': {
    label: 'ClassLink import button in My Classes',
    panel: true,
  },
  'classes.link-schoology': {
    label: 'Link Schoology sections button in My Classes',
    panel: true,
  },
  'classes.roster-list': { label: 'Roster list in My Classes', panel: true },
  'classes.classroom-unlink': {
    label: 'Unlink button in the Link to Google Classroom modal',
    panel: true,
    destructive: true,
  },
  'classes.classroom-cancel': {
    label: 'Cancel button in the Link to Google Classroom modal',
    panel: true,
  },
  'classes.classroom-confirm': {
    label: 'Link Class confirm button in the Link to Google Classroom modal',
    persists: true,
    panel: true,
  },
  'classes.classroom-retry': {
    label: 'Try again button in the Link to Google Classroom modal',
    panel: true,
  },
  'plcs.new-plc': { label: 'New team button in My Teams', panel: true },
  'plcs.invites': { label: 'Invites button in My Teams', panel: true },
  'plcs.plc-list': { label: 'Team list in My Teams', panel: true },
  'plc-edit.name': {
    label: 'PLC name input in the PLC edit modal',
    panel: true,
  },
  'plc-edit.invite-email': {
    label: 'Invite email input in the PLC edit modal',
    panel: true,
  },
  'plc-edit.send-invite': {
    label: 'Invite button in the PLC edit modal',
    persists: true,
    panel: true,
  },
  'plc-edit.cancel': {
    label: 'Cancel button in the PLC edit modal',
    panel: true,
    closes: 'board.plc-edit',
  },
  'plc-edit.save': {
    label: 'Save/Create button in the PLC edit modal',
    persists: true,
    panel: true,
  },
  'connected-apps.google-tasks-sync': {
    label: 'Google Tasks sync switch in Connected apps',
    persists: true,
    panel: true,
  },
  'plc-notes.action-text': {
    label: 'New action item text box in PLC notes',
    panel: true,
  },
  'plc-notes.add-action': {
    label: 'Add action item button in PLC notes',
    panel: true,
  },
  'plc-notes.remove-completed': {
    label: 'Remove completed button in PLC note action items',
    panel: true,
  },
  'plc-notes.recently-completed': {
    label: 'Recently completed toggle in PLC note action items',
    panel: true,
  },
  'plc-notes.show-actions': {
    label: 'Show action items button in PLC notes',
    panel: true,
  },
  'plc-invites.list': {
    label: 'Pending invites list in the PLC invites modal',
    panel: true,
  },
  'breathing.start-pause': {
    label: 'Start or pause button in Breathing',
    perWidget: true,
  },
  'breathing.reset': {
    label: 'Reset button in Breathing',
    perWidget: true,
    destructive: true,
  },
  'concept-web.add-node': {
    label: 'Add Node button in Concept Web',
    perWidget: true,
  },
  'activity-wall.toggle-open': {
    label: 'Open/Closed toggle in Activity Wall',
    persists: true,
    sandboxed: true,
    perWidget: true,
  },
  'activity-wall.timeline-dates': {
    label: 'Hide or show dates button on an Activity Wall timeline',
    perWidget: true,
  },
  'activity-wall.moderate': {
    label: 'Moderate posts button in Activity Wall',
    perWidget: true,
  },
  'activity-wall.share': {
    label: 'Share button in Activity Wall',
    persists: true,
    perWidget: true,
  },
  'activity-wall.library': {
    label: 'Open wall library button in Activity Wall',
    perWidget: true,
  },
  'activity-wall.edit-shared': {
    label: "Edit wall button on a colleague's Activity Wall",
    perWidget: true,
  },
  'student.activity-wall.identity-name': {
    label: 'Your name box before a student posts on a wall',
  },
  'student.activity-wall.identity-pin': {
    label: 'Your PIN box before a student posts on a wall',
  },
  'student.activity-wall.identity-continue': {
    label: 'Continue button before a student posts on a wall',
  },
  'student.activity-wall.image-size': {
    label: 'Images size button in the student wall header',
  },
  'student.activity-wall.add-post': {
    label: 'Add post (or Add word) button on the student wall',
  },
  'student.activity-wall.like': {
    label: 'Like button on a post on the student wall',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.comment-name': {
    label: 'Your name box in a post comment form on the student wall',
    perField: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.comment-pin': {
    label: 'PIN box in a post comment form on the student wall',
    perField: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.comment-text': {
    label: 'Leave a comment box on a post on the student wall',
    perField: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.comment-send': {
    label: 'Send comment button on a post on the student wall',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.reply': {
    label: 'Reply button on a comment on the student wall',
    perField: true,
    rows: true,
  },
  'student.activity-wall.reply-name': {
    label: 'Your name box in a reply form on the student wall',
    perField: true,
    rows: true,
  },
  'student.activity-wall.reply-pin': {
    label: 'PIN box in a reply form on the student wall',
    perField: true,
    rows: true,
  },
  'student.activity-wall.reply-text': {
    label: 'Write a reply box on the student wall',
    perField: true,
    rows: true,
  },
  'student.activity-wall.reply-send': {
    label: 'Send reply button on the student wall',
    perField: true,
    persists: true,
    rows: true,
  },
  'student.activity-wall.post-edit': {
    label: "Edit button on the student's own post on the wall",
    perField: true,
    rows: true,
    rowList: 'student-wall-posts',
  },
  'student.activity-wall.post-delete': {
    label: "Delete button on the student's own post on the wall",
    perField: true,
    destructive: true,
  },
  'student.activity-wall.composer-close': {
    label: 'Close button in the wall post form',
    panel: true,
    closes: 'own',
  },
  'student.activity-wall.post-type': {
    label:
      'Post type button (Text, Photo, Link and more) in the wall post form',
    perField: true,
    keyPattern: 'student-wall#(text|photo|video|file|link)',
    keyHint: 'student-wall#photo for the Photo button',
    panel: true,
  },
  'student.activity-wall.word': {
    label: 'Your word or phrase box in the wall post form',
    panel: true,
  },
  'student.activity-wall.title': {
    label: 'Title box in the wall post form',
    panel: true,
  },
  'student.activity-wall.body': {
    label: 'Your response box in the wall post form',
    panel: true,
  },
  'student.activity-wall.link-url': {
    label: 'Link box in the wall post form',
    panel: true,
  },
  'student.activity-wall.link-title': {
    label: 'Say something about it box for a link in the wall post form',
    panel: true,
  },
  'student.activity-wall.file-pick': {
    label: 'Photo, video or file upload area in the wall post form',
    panel: true,
  },
  'student.activity-wall.file-remove': {
    label: 'Remove button for the picked file in the wall post form',
    panel: true,
  },
  'student.activity-wall.column': {
    label: 'Column picker in the wall post form',
    panel: true,
  },
  'student.activity-wall.table-row': {
    label: 'Row picker in the wall post form on a table wall',
    panel: true,
  },
  'student.activity-wall.table-column': {
    label: 'Column picker in the wall post form on a table wall',
    panel: true,
  },
  'student.activity-wall.group': {
    label: 'Group picker in the wall post form on a timeline',
    panel: true,
  },
  'student.activity-wall.date-year': {
    label: 'Year box for the start or end date in the wall post form',
    perField: true,
    keyPattern: 'student-wall#(start|end)',
    keyHint: 'student-wall#start for the start date',
    panel: true,
  },
  'student.activity-wall.date-era': {
    label: 'Era picker for the start or end date in the wall post form',
    perField: true,
    keyPattern: 'student-wall#(start|end)',
    keyHint: 'student-wall#start for the start date',
    panel: true,
  },
  'student.activity-wall.date-accuracy': {
    label: 'Accuracy picker for the date in the wall post form',
    perField: true,
    keyPattern: 'student-wall#start',
    keyHint: 'student-wall#start',
    panel: true,
  },
  'student.activity-wall.date-month': {
    label: 'Month picker for the start or end date in the wall post form',
    perField: true,
    keyPattern: 'student-wall#(start|end)',
    keyHint: 'student-wall#start for the start date',
    panel: true,
  },
  'student.activity-wall.date-day': {
    label: 'Day picker for the start or end date in the wall post form',
    perField: true,
    keyPattern: 'student-wall#(start|end)',
    keyHint: 'student-wall#start for the start date',
    panel: true,
  },
  'student.activity-wall.add-end-date': {
    label: 'Add end date button in the wall post form',
    panel: true,
  },
  'student.activity-wall.remove-end-date': {
    label: 'Remove end date button in the wall post form',
    panel: true,
  },
  'student.activity-wall.when-label': {
    label: 'When box in the wall post form on a timeline without dates',
    panel: true,
  },
  'student.activity-wall.pin-coordinates': {
    label: 'Enter coordinates button under the map in the wall post form',
    panel: true,
  },
  'student.activity-wall.pin-latitude': {
    label: 'Latitude box in the wall post form',
    panel: true,
  },
  'student.activity-wall.pin-longitude': {
    label: 'Longitude box in the wall post form',
    panel: true,
  },
  'student.activity-wall.pin-set': {
    label: 'Set pin button in the wall post form',
    panel: true,
  },
  'student.activity-wall.post-submit': {
    label: 'Post (or Save) button in the wall post form',
    panel: true,
    persists: true,
  },

  'student.assignments.class-menu': {
    label: 'Class name button that opens the class list on a phone',
  },
  'student.assignments.overview': {
    label: 'Overview row in the student class list',
  },
  'student.assignments.class': {
    label: 'A class in the student class list, keyed row-N',
    perField: true,
    keyPattern: 'student-assignments#row-[1-9]\\d*',
    keyHint: 'student-assignments#row-1 for the first class',
    rows: true,
  },
  'student.assignments.sign-out': {
    label: 'Sign out button on My Assignments',
    persists: true,
  },
  'student.assignments.tab': {
    label: 'Assignments, Resources and Completed tabs for a class',
    perField: true,
    keyPattern: 'student-assignments#(assignments|resources|completed)',
    keyHint: 'student-assignments#resources for the Resources tab',
  },
  'student.assignments.see-resources': {
    label: 'See resources link when a class has no work left',
  },
  'student.assignments.see-all': {
    label: 'See all assignments link on the Overview',
  },
  'student.assignments.see-all-resources': {
    label: 'See all resources link on the Overview',
  },
  'student.assignments.see-all-results': {
    label: 'See all results link on the Overview',
  },
  'student.assignments.live-join': {
    label: 'Join button on a live assignment banner',
    perField: true,
    rows: true,
  },
  'student.assignments.work-row': {
    label: 'An assignment row on My Assignments',
    perField: true,
    rows: true,
    rowList: 'student-work',
  },
  'student.assignments.resource-row': {
    label: 'A resource row on My Assignments',
    perField: true,
    rows: true,
    rowList: 'student-resources',
  },
  'student.assignments.view-results': {
    label: 'View results button on a row with attempts left',
    perField: true,
    rows: true,
    rowList: 'student-work',
  },
  'student.assignments.new-attempt': {
    label: 'New attempt button on a row that also shows View results',
    perField: true,
    rows: true,
    rowList: 'student-work',
  },
  'student.assignments.gallery': {
    label: 'Gallery link on an Activity Wall resource row',
    perField: true,
    rows: true,
    rowList: 'student-resources',
  },
  'student.assignments.agenda-open': {
    label: 'Open in Google Slides link under a class Agenda',
    perField: true,
    rows: true,
  },
  'student.assignments.class-link': {
    label: 'A pinned link on a class page, keyed row-N',
    perField: true,
    keyPattern: 'student-assignments#row-[1-9]\\d*',
    keyHint: 'student-assignments#row-1 for the first link',
    rows: true,
  },
  'student.assignments.done': {
    label: 'Done button in the student page header',
  },
  'time-tool.start-pause': {
    label: 'Start or pause button in Timer/Stopwatch',
    perWidget: true,
  },
  'time-tool.launch-music': {
    label: 'Button on the Timer that opens a linked Music widget',
    perWidget: true,
    persists: true,
  },
  'time-tool.reset': {
    label: 'Reset button in Timer/Stopwatch',
    perWidget: true,
    destructive: true,
  },
  'dice.roll': { label: 'Roll Dice button', perWidget: true },
  'dice.count-down': {
    label: 'Minus button that removes a die, coin, number or spinner section',
    perWidget: true,
  },
  'dice.count-up': {
    label: 'Plus button that adds a die, coin, number or spinner section',
    perWidget: true,
  },
  'dice.tally-clear': {
    label: 'Clear button on the Dice tally',
    perWidget: true,
    destructive: true,
  },
  'random.pick': {
    label: 'Randomize/Pick button in Random Picker',
    perWidget: true,
  },
  'random.mode': {
    label: 'Mode button in Random Picker (Pick One, Shuffle, Groups, Jigsaw)',
    perWidget: true,
    cycles: 'settings.field:random#mode',
  },
  'random.group-size': {
    label: 'Group size stepper (minus and plus) in Random Picker Groups mode',
    perWidget: true,
  },
  'random.class-context': {
    label: 'Active class button in the Randomizer header',
    perWidget: true,
  },
  'random.mark-absent': {
    label: 'Mark absent students item in the Randomizer class menu',
    panel: true,
  },
  'random.reset': {
    label: 'Reset student pool button in Random Picker',
    perWidget: true,
    destructive: true,
  },
  'random.group-color': {
    label: 'Color button on a Randomizer group header, by group number',
    perField: true,
  },
  'random.group-color-swatch': {
    label:
      'Swatch in the Randomizer group color picker, by color (e.g. indigo-500)',
    perField: true,
    panel: true,
  },
  'schedule.start-timer': {
    label:
      'Start timer button on a Schedule row, by row (active = the Now row)',
    perField: true,
    keyPattern: 'schedule#(active|row-[1-9]\\d*)',
    keyHint:
      'schedule#active for the Now row, schedule#row-1 for the first row',
  },
  'poll.next-question': {
    label: 'Next question button in Poll',
    perWidget: true,
  },
  'poll.previous-question': {
    label: 'Previous question button in Poll',
    perWidget: true,
  },
  'poll.reset': {
    label: 'Reset Poll button',
    perWidget: true,
    destructive: true,
  },
  'poll.reveal-results': {
    label: 'Show results button in Poll',
    perWidget: true,
    persists: true,
  },
  'poll.show-answer': {
    label: 'Show answer button in Poll',
    perWidget: true,
    persists: true,
  },
  'poll.lock-voting': {
    label: 'Lock voting button in Poll',
    perWidget: true,
    persists: true,
  },
  'poll.show-hidden': {
    label: 'Show hidden responses button on the Poll widget',
    perWidget: true,
  },
  'quiz-grader.show-quotes': {
    label: 'Show quotes toggle on a written response in the grader',
    panel: true,
  },
  'stations.shuffle': { label: 'Shuffle button in Stations', perWidget: true },
  'stations.rotate': { label: 'Rotate button in Stations', perWidget: true },
  'stations.reset-all': {
    label: 'Reset all button in Stations',
    perWidget: true,
    destructive: true,
  },
  'checklist.reset-checks': {
    label: 'Reset checked items button in Checklist',
    perWidget: true,
    destructive: true,
  },
  'calendar.start-timer': {
    label: 'Start countdown to event button in Calendar',
    perWidgetType: true,
  },
  'calendar.connect-google': {
    label: 'Connect Google Calendar button on the Calendar face',
    perWidgetType: true,
  },
  'arts-letters-agenda.reset-checks': {
    label: 'Reset checks button in Arts & Letters Agenda',
    perWidget: true,
    destructive: true,
  },
  'checklist.open-settings': {
    label: 'Add tasks button on an empty Checklist',
    perWidget: true,
  },
  'checklist.add-task': {
    label: 'Add task button on the Checklist face',
    perWidget: true,
  },
  'checklist.class-chip': {
    label: 'Class picker chip in the Checklist roster list',
    perWidget: true,
  },
  'checklist.select-class': {
    label: 'Select class button on a Checklist with no class',
    perWidget: true,
  },
  'checklist.remove-completed': {
    label: 'Remove completed items button in Checklist',
    perWidget: true,
    destructive: true,
  },
  'agenda.pick-course': {
    label: 'A course in the Agenda course list',
    perWidget: true,
  },
  'agenda.picker-back': {
    label: 'Back button in the Agenda course list',
    perWidget: true,
  },
  'agenda.change-course': {
    label: 'Change course button in Agenda',
    perWidget: true,
  },
  'agenda.reload': {
    label: 'Reload agenda button in Agenda',
    perWidget: true,
  },
  'agenda.open-slides': {
    label: 'Open in Google Slides button in Agenda',
    perWidget: true,
  },
  'agenda.set-up': {
    label: 'Set up in My Classes button in Agenda',
    perWidget: true,
  },
  'agenda.fix-sharing': {
    label: 'Fix in My Classes button on the Agenda sharing notice',
    perWidget: true,
  },
  'agenda.open-classes': {
    label: 'Open My Classes button in Agenda',
    perWidget: true,
  },
  'focus.class': {
    label: 'Class picker in Focus',
    perWidget: true,
  },
  'focus.open-classes': {
    label: 'Open Classes button in Focus',
    perWidget: true,
  },
  'focus.site-input': {
    label: 'Add a site box in Focus',
    perWidget: true,
  },
  'focus.add-site': {
    label: 'Add site button in Focus',
    perWidget: true,
  },
  'focus.remove-site': {
    label: 'Remove site button in the Focus site list',
    perWidget: true,
    destructive: true,
  },
  'focus.sites-from-board': {
    label: "Add sites from this board's Links and Embed widgets in Focus",
    perWidget: true,
  },
  'focus.saved-lists': {
    label: 'Saved lists button in Focus',
    perWidget: true,
  },
  'focus.save-list': {
    label: 'Save these sites button in Focus saved lists',
    perWidget: true,
    persists: true,
  },
  'focus.load-list': {
    label: 'Use button on a Focus saved list',
    perWidget: true,
  },
  'focus.delete-list': {
    label: 'Delete button on a Focus saved list',
    perWidget: true,
    destructive: true,
    persists: true,
  },
  'focus.level': {
    label: 'Level choice (Monitor, Redirect, Lock) in Focus',
    perWidget: true,
  },
  'focus.length': {
    label: 'Session length picker in Focus',
    perWidget: true,
  },
  'focus.start': {
    label: 'Start focus session button in Focus',
    perWidget: true,
    persists: true,
  },
  'focus.past-sessions': {
    label: 'Past sessions button in Focus',
    perWidget: true,
  },
  'focus.past-session': {
    label: 'A past session in the Focus past sessions list',
    perWidget: true,
  },
  'focus.past-back': {
    label: 'Back button in Focus past sessions',
    perWidget: true,
  },
  'focus.extend': {
    label: 'Add 10 minutes button in a running Focus session',
    perWidget: true,
    persists: true,
  },
  'focus.release-student': {
    label: 'Release one student button in the Focus roster',
    perWidget: true,
    persists: true,
  },
  'focus.release-class': {
    label: 'Release class button in a running Focus session',
    perWidget: true,
    persists: true,
  },
  'focus.open-add-site': {
    label: 'Add a site button in a running Focus session',
    perWidget: true,
  },
  'focus.live-site-input': {
    label: 'Add a site box in a running Focus session',
    perWidget: true,
  },
  'focus.live-add-site': {
    label: 'Add site button in a running Focus session',
    perWidget: true,
    persists: true,
  },
  'focus.end': {
    label: 'End session button in a running Focus session',
    perWidget: true,
    destructive: true,
    persists: true,
  },
  'focus.sub-check': {
    label: "Check again button in Focus on a substitute's board",
    perWidget: true,
  },
  'quiz.start': {
    label: 'Start quiz session button in Quiz',
    persists: true,
    perWidget: true,
  },
  'quiz.next-question': {
    label: 'Next/Finish question button in Quiz',
    persists: true,
    perWidget: true,
  },
  'quiz.pause-resume': {
    label: 'Pause or resume button in the Quiz monitor',
    persists: true,
    sandboxed: true,
    perWidget: true,
  },
  'quiz.end-quiz': {
    label: 'Close all button in the Quiz monitor',
    perWidget: true,
    destructive: true,
  },
  'quiz.more-actions': {
    label: 'More actions button in the Quiz monitor',
    perWidget: true,
  },
  'quiz.reveal-answer': {
    label: 'Reveal/hide answer to class item in the Quiz monitor menu',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'quiz.personal-targets': {
    label: 'My learning targets button in the Quiz library',
    perWidget: true,
  },
  'quiz.district-library': {
    label: 'District library button in the Quiz library',
    perWidget: true,
  },
  'quiz.district-library.add': {
    label: 'Add button for a District library item, by item',
    perField: true,
    persists: true,
    creates: true,
    panel: true,
  },
  'quiz.district-library.sources': {
    label: 'Sources toggle for a District library item, by item',
    perField: true,
    panel: true,
  },
  'quiz.district-library.search': {
    label: 'Search box in the District library dialog',
    panel: true,
  },
  'quiz.district-library.folder': {
    label: 'A folder in the District library folder list, by folder id',
    perField: true,
    panel: true,
  },
  'quiz.district-library.open-folder': {
    label: 'A folder row in the District library dialog, by folder id',
    perField: true,
    panel: true,
  },
  'quiz.district-library.crumb': {
    label: 'A step in the District library folder path, by folder id',
    perField: true,
    panel: true,
  },
  'quiz.district-library.back': {
    label: 'Back link in the District library dialog on a narrow screen',
    panel: true,
  },
  'quiz.district-library.add-all': {
    label: 'Add all button for a District library folder, by folder id',
    perField: true,
    persists: true,
    creates: true,
    panel: true,
  },
  'quiz.district-library.remove': {
    label: 'Remove a District library bank from your banks, by item',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'quiz.schoology-inbox': {
    label: 'From Schoology review button in the Quiz library',
    perWidget: true,
  },
  'quiz.select-mode': {
    label: 'Select mode toggle in the Quiz library',
    perWidget: true,
  },
  'targets.field': {
    label: 'Learning targets button in a question editor',
    panel: true,
  },
  'target-picker.close': {
    label: 'Close button in the learning target picker',
    panel: true,
    closes: 'board.target-picker',
  },
  'target-picker.search': {
    label: 'Search box in the learning target picker',
    panel: true,
  },
  'target-picker.source': {
    label: 'Source select in the learning target picker',
    panel: true,
  },
  'target-picker.grade': {
    label: 'Grade select in the learning target picker',
    panel: true,
  },
  'target-picker.subject': {
    label: 'Content area select in the learning target picker',
    panel: true,
  },
  'target-picker.cancel': {
    label: 'Cancel button in the learning target picker',
    panel: true,
    closes: 'board.target-picker',
  },
  'target-picker.replace': {
    label: 'Replace tags button in the learning target picker',
    panel: true,
    closes: 'board.target-picker',
  },
  'target-picker.apply': {
    label: 'Add tags or Apply button in the learning target picker',
    panel: true,
    closes: 'board.target-picker',
  },
  'schoology-push.cancel': {
    label: 'Cancel button in the Push to Schoology dialog',
    panel: true,
    closes: 'own',
  },
  'schoology-push.confirm': {
    label: 'Push button in the Push to Schoology dialog',
    panel: true,
    persists: true,
    closes: 'own',
  },
  'schoology-push.add-category': {
    label: 'Add category button in the Push to Schoology dialog',
    panel: true,
    perField: true,
    keyPattern: 'schoology-push#row-[1-9]\\d*',
    keyHint: 'schoology-push#row-1 for the first course shown',
    rows: true,
    rowList: 'schoology-push-courses',
  },
  'schoology-push.create-categories': {
    label: 'Create categories button in the Push to Schoology dialog',
    panel: true,
    perField: true,
    keyPattern: 'schoology-push#row-[1-9]\\d*',
    keyHint: 'schoology-push#row-1 for the first course shown',
    rows: true,
    rowList: 'schoology-push-courses',
    persists: true,
  },
  'schoology-push.due-date': {
    label: 'Due date field in the Push to Schoology dialog',
    panel: true,
  },
  'schoology-push.skip-course': {
    label: 'Skip this course button in the Push to Schoology dialog',
    panel: true,
    perField: true,
    keyPattern: 'schoology-push#row-[1-9]\\d*',
    keyHint: 'schoology-push#row-1 for the first course shown',
    rows: true,
    rowList: 'schoology-push-courses',
  },
  'assignment-monitor.student-pause': {
    label:
      'Pause button on a working student row in the Video Activity, Flashcards, Writing, Mini App or Guided Learning monitor',
    perField: true,
    persists: true,
  },
  'assignment-monitor.student-resume': {
    label:
      'Resume button on a paused student row in the Video Activity, Flashcards, Writing, Mini App or Guided Learning monitor',
    perField: true,
    persists: true,
  },
  'assignment-monitor.row-actions': {
    label:
      'More actions button on a student row in the Writing, Mini App or Guided Learning monitor',
    perField: true,
    persists: true,
  },
  'assignment-monitor.student-action': {
    label:
      'Unsubmit, Reopen or Let in now in a student row menu in the Writing, Mini App or Guided Learning monitor',
    perField: true,
    persists: true,
  },
  'assignment-monitor.student-delete-attempt': {
    label:
      'Delete attempt row in a student row menu in the Mini App monitor; opens the attempts side menu',
    perWidgetType: true,
    persists: true,
    panel: true,
    sideMenu: true,
  },
  'assignment-monitor.student-delete-attempt-pick': {
    label:
      'One attempt in the Delete attempt side menu of the Mini App monitor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'assign-step.classes': {
    label: 'Classes step header in the Assign dialog',
    panel: true,
  },
  'assign-step.modifications': {
    label: 'Modifications step header in the Assign dialog',
    panel: true,
  },
  'assign-step.when': {
    label: 'When step header in the Assign dialog',
    panel: true,
  },
  'assign-step.attempts': {
    label: 'Attempts step header in the Assign dialog',
    panel: true,
  },
  'assign-step.integrity': {
    label: 'Integrity step header in the Assign dialog',
    panel: true,
  },
  'assign-step.feedback': {
    label: 'Results or What students see step header in the Assign dialog',
    panel: true,
  },
  'assign-step.video': {
    label: 'Video step header in the Assign dialog',
    panel: true,
  },
  'assign-step.check': {
    label: 'Check step header in the Assign dialog',
    panel: true,
  },
  'assign-step.cards': {
    label: 'Cards step header in the Assign dialog',
    panel: true,
  },
  'assign-step.speak': {
    label: 'Speak step header in the Assign dialog',
    panel: true,
  },
  'assign-step.study': {
    label: 'Study settings step header in the Flashcards Assign dialog',
    panel: true,
  },
  'assign-step.sheets': {
    label: 'Response sheets step header in the Assign on paper dialog',
    panel: true,
  },
  'assign-step.written': {
    label: 'Written answers step header in the Quiz Assign dialog',
    panel: true,
  },
  'assign-step.writing': {
    label: 'Writing rules step header in the Writing Assign dialog',
    panel: true,
  },
  'assign-step.sharing': {
    label:
      'Sharing step header in the Assign dialog (Additional settings and sharing in Quiz)',
    panel: true,
  },
  'assign-step.continue': {
    label: 'Continue button on the open step in the Assign dialog',
    panel: true,
  },
  'assign-stepper.cancel': {
    label: 'Cancel button in the Assign dialog',
    panel: true,
    closes: 'library.assign-stepper',
  },
  'assign-stepper.submit': {
    label: 'Assign button at the bottom of the Assign dialog',
    persists: true,
    panel: true,
  },
  'assign-audience.switch': {
    label: 'Students or Staff switch in the Classes step of the Assign dialog',
    persists: true,
    panel: true,
  },
  'assign-top.pacing': {
    label: 'Pacing switch at the top of the Assign dialog',
    panel: true,
  },
  'flashcards-check.mode': {
    label: 'Mode switch in the Flashcards check step',
    panel: true,
  },
  'flashcards-check.show-first': {
    label: 'Show first switch in the Flashcards check step',
    panel: true,
  },
  'assign-when.mode-option': {
    label: 'Manual or Scheduled option in the Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.toggle': {
    label: 'Setting switch in the Assign dialog quiz steps',
    perField: true,
    panel: true,
  },
  'assign-rule.final-score': {
    label: 'Final score option in the Assign dialog quiz steps',
    perField: true,
    panel: true,
  },
  'assign-rule.written-where': {
    label:
      'Written answers option (on the device or on paper) in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.written-box-size': {
    label: 'Written box size select in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.written-box-style': {
    label: 'Written answer style select in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.written-box-image': {
    label: 'Written answer custom image select in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.written-box-pages': {
    label: 'Written box page count in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.written-box-lines': {
    label: 'Written box custom line count in the Quiz Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-rule.number': {
    label: 'Setting number box in the Assign dialog quiz steps',
    perField: true,
    panel: true,
  },
  'assign-settings.toggle': {
    label: 'Setting switch in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-quiz-behavior.toggle': {
    label: 'Setting switch in the Quiz assign settings',
    perField: true,
    panel: true,
  },
  'assign-quiz-time.toggle': {
    label: 'Time limit switch in the Quiz assign settings',
    panel: true,
  },
  'assign-when.mode': {
    label: 'Manual or Scheduled switch in the Assign dialog',
    panel: true,
  },
  'assign-when.scope': {
    label:
      'Same time or different time for each class button in the Assign dialog',
    panel: true,
  },
  'assign-when.student-scope': {
    label:
      'Same time or different time for each student button in the Assign dialog',
    panel: true,
  },
  'assign-when.allow-late': {
    label: 'Allow submissions after close switch in the Assign dialog',
    panel: true,
  },
  'assign-when.due': {
    label:
      'Due choice (When ended or Date and time) for Manual in the Assign dialog',
    panel: true,
  },
  'assign-when.window': {
    label: 'Schedule switch in the Assign dialog',
    panel: true,
  },
  'assign-classes.trigger': {
    label: 'Class list in the Assign dialog',
    panel: true,
  },
  'assign-classes.option': {
    label: 'Class checkbox in the Assign dialog class list',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
    rowList: 'assign-classes',
  },
  'assign-classes.course': {
    label: 'Course checkbox in the Assign dialog class list',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
    rowList: 'assign-classes',
  },
  'assign-classes.course-expand': {
    label: 'Show the sections in a Course in the Assign dialog class list',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
    rowList: 'assign-classes',
  },
  'assign-live.edit': {
    label: 'Edit button on a live class in the Already live alert',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first live class',
    panel: true,
    rows: true,
    rowList: 'assign-live-classes',
  },
  'assign-live.new-copy': {
    label: 'Assign a new copy button in the Already live alert',
    panel: true,
  },
  'assign-live.cancel': {
    label: 'Cancel button in the Already live alert',
    panel: true,
  },
  'assign-classes.add-to-open': {
    label: 'Add to the open assignment choice in the Assign dialog',
    panel: true,
  },
  'assign-classes.assign-separately': {
    label: 'Make a separate assignment choice in the Assign dialog',
    panel: true,
  },
  'assign-classes.select-all': {
    label: 'Select all button in the Assign dialog class list',
    panel: true,
  },
  'assign-classes.clear': {
    label: 'Clear button in the Assign dialog class list',
    panel: true,
  },
  'assign-students.trigger': {
    label: 'All students menu button for a class in the Assign dialog',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
  },
  'assign-students.search': {
    label: 'Search students box in the Assign dialog students menu',
    panel: true,
  },
  'assign-students.group': {
    label: 'Group button in the Assign dialog students menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assign-students-group',
  },
  'assign-password.toggle': {
    label: 'Require a password switch in the Assign dialog',
  },
  'assign-password.class': {
    label: 'Class password box in the Assign dialog',
  },
  'assign-password.students': {
    label: 'Students menu for a password row in the Assign dialog',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-password-students',
  },
  'assign-password.class-group': {
    label: 'Class group button in the Assign dialog password Students menu',
    perField: true,
    panel: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-password-class-groups',
  },
  'assign-password.students-clear': {
    label: 'Clear button in the Assign dialog password Students menu',
    panel: true,
  },
  'assign-password.students-done': {
    label: 'Done button that closes the Assign dialog password Students menu',
    panel: true,
  },
  'assign-password.student': {
    label: "A student group's password box in the Assign dialog",
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-password-students',
  },
  'assign-password.remove': {
    label: "Remove a student group's password in the Assign dialog",
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-password-remove',
  },
  'assign-password.add-group': {
    label: 'Add a student password row in the Assign dialog',
  },
  'assign-password.dialog-done': {
    label: 'Done button that closes the Student passwords dialog',
  },
  'assign-password.add-student': {
    label: 'Add a student password button in the Assign dialog',
  },
  'assign-password.search': {
    label: 'Search box in the Assign dialog password Students menu',
    panel: true,
  },
  'assign-password.pick': {
    label: 'Student checkbox in the Assign dialog password Students menu',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
    rowList: 'assign-password-pick',
  },
  'assign-students.option': {
    label: 'Student checkbox in the Assign dialog students menu',
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    panel: true,
    rows: true,
    rowList: 'assign-students-options',
  },
  'assign-students.all': {
    label: 'Select all button in the Assign dialog students menu',
    panel: true,
  },
  'assign-students.clear': {
    label:
      'Clear button in the Assign dialog students menu, shown once every student is checked',
    panel: true,
  },
  'assign-students.done': {
    label: 'Done button in the Assign dialog students menu',
    panel: true,
  },
  'sharing.plc-toggle': {
    label: 'Share results with a PLC switch in the Assign dialog',
    panel: true,
  },
  'sharing.plc-select': {
    label: 'PLC dropdown in the Assign dialog',
    panel: true,
  },
  'flashcards-check.strict': {
    label: 'Strict mode switch in the Assign dialog flashcards check step',
    panel: true,
  },
  'flashcards-check.test-type': {
    label: 'Question type switch in the Assign dialog flashcards check step',
    perField: true,
    panel: true,
  },
  'flashcards-check.mastery': {
    label:
      'Correct in a row to master box in the Assign dialog flashcards check step',
    panel: true,
  },
  'flashcards-study.show-first': {
    label:
      'Show first switch in the Flashcards Assign dialog Study settings step',
    panel: true,
  },
  'flashcards-study.shuffle': {
    label: 'Shuffle switch in the Flashcards Assign dialog Study settings step',
    panel: true,
  },
  'flashcards-study.strict': {
    label:
      'Strict mode switch in the Flashcards Assign dialog Study settings step',
    panel: true,
  },
  'flashcards-study.test-type': {
    label:
      'Test question type switch in the Flashcards Assign dialog Study settings step',
    perField: true,
    panel: true,
  },
  'flashcards-study.lock': {
    label: 'Lock study settings switch in the Flashcards Assign dialog',
    panel: true,
  },
  'flashcards-speak.show': {
    label: 'Let students practice aloud switch in the Assign dialog Speak step',
    panel: true,
  },
  'flashcards-speak.lock': {
    label: 'Lock Speak settings switch in the Assign dialog Speak step',
    panel: true,
  },
  'flashcards-speak.level': {
    label: 'Speak Level dropdown in the Flashcards Assign dialog',
    panel: true,
  },
  'flashcards-speak.attempts': {
    label: 'Speak Attempts per card dropdown in the Flashcards Assign dialog',
    panel: true,
  },
  'flashcards-speak.strict': {
    label: 'Speak Strict switch in the Flashcards Assign dialog',
    panel: true,
  },
  'flashcards-speak.example': {
    label: 'Speak Hear it button switch in the Flashcards Assign dialog',
    panel: true,
  },
  'flashcards-check.speak-level': {
    label: 'Speak Level dropdown in the Flashcards check step',
    panel: true,
  },
  'flashcards-check.speak-attempts': {
    label: 'Speak Attempts per card dropdown in the Flashcards check step',
    panel: true,
  },
  'flashcards-check.speak-strict': {
    label: 'Speak Strict switch in the Flashcards check step',
    panel: true,
  },
  'flashcards-check.speak-example': {
    label: 'Speak Hear it button switch in the Flashcards check step',
    panel: true,
  },
  'flashcards-cards.mode': {
    label:
      'All, random or chosen cards switch in the Flashcards assign Cards step',
    panel: true,
  },
  'flashcards-cards.count': {
    label: 'Number of cards box in the Flashcards assign Cards step',
    panel: true,
  },
  'flashcards-cards.search': {
    label: 'Search cards box in the Flashcards assign Cards step',
    panel: true,
  },
  'flashcards-cards.select-all': {
    label: 'Select all button in the Flashcards assign Cards step',
    panel: true,
  },
  'flashcards-cards.clear': {
    label: 'Clear button in the Flashcards assign Cards step',
    panel: true,
  },
  'flashcards-cards.list': {
    label: 'Card list in the Flashcards assign Cards step',
    panel: true,
  },
  'assign-mods.students': {
    label: 'Students menu for a modification group in the Assign dialog',
    panel: true,
  },
  'assign-mods.students-search': {
    label: 'Search box in the modification group Students menu',
    panel: true,
  },
  'assign-mods.student': {
    label: 'Student checkbox in the modification group Students menu',
    perField: true,
    panel: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-mods-students',
  },
  'assign-mods.students-clear': {
    label: 'Clear button in the modification group Students menu',
    panel: true,
  },
  'assign-mods.students-done': {
    label: 'Done button that closes the modification group Students menu',
    panel: true,
  },
  'assign-mods.skip': {
    label: 'Skip students menu in the Quiz Assign dialog',
    panel: true,
  },
  'assign-mods.skip-search': {
    label: 'Search box in the Skip students menu',
    panel: true,
  },
  'assign-mods.skip-pick': {
    label: 'Student checkbox in the Skip students menu',
    panel: true,
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-mods-skip',
  },
  'assign-mods.skip-group': {
    label: 'Class group button in the Skip students menu',
    panel: true,
    perField: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-mods-skip-groups',
  },
  'assign-mods.skip-clear': {
    label: 'Clear button in the Skip students menu',
    panel: true,
  },
  'assign-mods.skip-done': {
    label: 'Done button that closes the Skip students menu',
    panel: true,
  },
  'assign-mods.questions': {
    label:
      'Questions button that opens the question picker for a modification group',
    panel: true,
  },
  'assign-mods.questions-count': {
    label: 'Number of questions box in the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.questions-random': {
    label: 'Pick at random button in the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.questions-search': {
    label: 'Search box in the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.question': {
    label: 'Question checkbox in the modification group Questions dialog',
    perField: true,
    panel: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for question 1',
    rows: true,
    rowList: 'assign-mods-questions',
  },
  'assign-mods.questions-all': {
    label: 'Select all button in the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.questions-done': {
    label: 'Done button that saves the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.questions-cancel': {
    label: 'Cancel button in the modification group Questions dialog',
    panel: true,
  },
  'assign-mods.class-group': {
    label: 'Class group button in the modification group Students menu',
    perField: true,
    panel: true,
    keyPattern: 'assign#row-[1-9]\\d*',
    keyHint: 'assign#row-1 for the first row',
    rows: true,
    rowList: 'assign-mods-class-groups',
  },
  'assign-mods.answer-choices': {
    label: 'Answer choices rule for a modification group',
    panel: true,
  },
  'assign-mods.time': {
    label: 'Time limit rule for a modification group',
    panel: true,
  },
  'assign-mods.read-aloud': {
    label: 'Read aloud switch for a modification group',
    panel: true,
  },
  'assign-mods.speech-to-text': {
    label: 'Speech to text switch for a modification group',
    panel: true,
  },
  'assign-mods.any-browser': {
    label: 'Allow any browser switch for a modification group',
    panel: true,
  },
  'assign-mods.printed': {
    label: 'Printed version switch for a modification group',
    panel: true,
  },
  'assign-mods.language': {
    label: 'Language dropdown for a modification group',
    panel: true,
  },
  'assign-mods.group': {
    label: 'Closed modification group row in the Assign dialog',
    perField: true,
    panel: true,
  },
  'assign-mods.add-group': {
    label: 'Another group with different changes button in the Assign dialog',
    panel: true,
  },
  'assign-mods.modified-questions': {
    label: 'Modified questions switch for a modification group',
    panel: true,
  },
  'assign-mods.modification-level': {
    label:
      'Modified questions Off, Level 1 or Level 2 choice for a modification group',
    panel: true,
  },
  'assign-mods.supports-add': {
    label: 'Add support button for a modification group',
    panel: true,
  },
  'assign-mods.supports-kind': {
    label: 'Text, Link or File choice in the Add support menu',
    perField: true,
    panel: true,
  },
  'assign-mods.support-title': {
    label: 'Support title field for a modification group',
    panel: true,
  },
  'assign-mods.support-body': {
    label: 'Support text or link field for a modification group',
    panel: true,
  },
  'assign-mods.support-save': {
    label: 'Add button that saves a new support',
    panel: true,
  },
  'assign-mods.support-cancel': {
    label: 'Cancel button for a new support',
    panel: true,
  },
  'assign-mods.support-file-choose': {
    label: 'Choose file button for a file support',
    panel: true,
  },
  'assign-mods.support-file-drive': {
    label: 'Choose from Drive button for a file support',
    panel: true,
  },
  'assign-mods.support-file-url': {
    label: 'Paste a link field for a file support',
    panel: true,
  },
  'assign-mods.support-file-url-add': {
    label: 'Add button for a pasted file link',
    panel: true,
  },
  'assign-mods.support-remove': {
    label: 'Remove support button for a modification group',
    perField: true,
    destructive: true,
    panel: true,
  },
  'assign-mods.remove-group': {
    label: 'Remove group button in the Assign dialog Modifications step',
    destructive: true,
    panel: true,
  },
  'assign-mods.open': {
    label: 'Modifications link in the Assign dialog',
    panel: true,
  },
  'assign-mods.back': {
    label: 'Back button in the Assign dialog modifications view',
    panel: true,
  },
  'assign-mods.clear': {
    label:
      'Clear all modifications button in the Assign dialog modifications view',
    destructive: true,
    panel: true,
  },
  'assign-mods.done': {
    label: 'Done button in the Assign dialog modifications view',
    panel: true,
  },
  'assign-mods.show-all': {
    label:
      'Show more or fewer students button in the Assign dialog modifications view',
    panel: true,
  },
  'assign-mods.add-student': {
    label: 'Add a student dropdown in the Assign dialog modifications view',
    panel: true,
  },
  'assign-mods.student-version': {
    label:
      'Modify questions button on a student in the Assign dialog modifications view',
    perField: true,
    panel: true,
    rows: true,
  },
  'student-version.question': {
    label: 'Question menu in the Student versions dialog',
    panel: true,
  },
  'student-version.text': {
    label: 'Wording box in the Student versions dialog',
    panel: true,
  },
  'student-version.add-passage': {
    label: 'Add passage button in the Student versions dialog',
    panel: true,
  },
  'student-version.remove-stimulus': {
    label:
      'Remove button on a picture or passage in the Student versions dialog',
    panel: true,
  },
  'student-version.use': {
    label: 'Use this button that puts an older Student version back in use',
    panel: true,
  },
  'student-version.remove': {
    label: 'Remove button on a saved Student version',
    panel: true,
    destructive: true,
  },
  'student-version.cancel': {
    label: 'Cancel button in the Student versions dialog',
    panel: true,
  },
  'student-version.save': {
    label: 'Save button in the Student versions dialog',
    panel: true,
  },
  'assign-mods.skip-student': {
    label: 'Skip this student switch in the Assign dialog modifications view',
    perField: true,
    panel: true,
  },
  'assign-mods.remove': {
    label: 'Remove modification button in the Assign dialog modifications view',
    perField: true,
    destructive: true,
    panel: true,
  },
  'assign-mods.generate-translation': {
    label:
      'Generate translation button in the Assign dialog modifications view',
    perField: true,
    panel: true,
  },
  'assign-modal.cancel-header': {
    label: 'Cancel button at the top of the Assign window',
    panel: true,
  },
  'assign-modal.cancel': {
    label: 'Cancel button at the bottom of the Assign window',
    panel: true,
    closes: 'library.assign-modal',
  },
  'assign-modal.confirm': {
    label: 'Assign button at the bottom of the Assign window',
    persists: true,
    panel: true,
  },
  'assign-modal.name': {
    label: 'Assignment Name box in the Assign window',
    panel: true,
  },
  'assign-modal.mode': {
    label: 'Session mode card in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-students-legacy.close': {
    label: 'Close button in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.cancel': {
    label: 'Cancel button in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.confirm': {
    label: 'Add students button in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.generate-translation': {
    label: 'Generate translation button in the Choose students window',
    perField: true,
    panel: true,
  },
  'assign-students-legacy.remove-selected': {
    label: 'Remove student button in the Choose students window',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assign-students-legacy-remove-selected',
  },
  'assign-students-legacy.roster': {
    label: 'Class button in the Choose students window',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assign-students-legacy-rosters',
  },
  'assign-students-legacy.group': {
    label: 'Group button in the Choose students window',
    perField: true,
    panel: true,
    rowList: 'assign-students-legacy-rosters',
  },
  'assign-students-legacy.search': {
    label: 'Search students box in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.select-all': {
    label: 'Select all checkbox in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.student': {
    label: 'Student checkbox in the Choose students window',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assign-students-legacy-student',
  },
  'assign-students-legacy.switch-roster': {
    label: 'Choose another class button in the Choose students window',
    panel: true,
  },
  'assign-students-legacy.clear-search': {
    label: 'Clear search button in the Choose students window',
    panel: true,
  },
  'assign-targeting.open': {
    label: 'Edit or add modifications button in the Assign window',
    panel: true,
  },
  'assign-targeting.clear': {
    label: 'Clear all modifications button in the Assign window',
    destructive: true,
    panel: true,
  },
  'assign-targeting.collapse': {
    label: 'Done button in the Assign window modifications',
    panel: true,
  },
  'assign-targeting.revert': {
    label: 'Assign to whole class button in the Assign window',
    panel: true,
  },
  'assign-targeting.choose-students': {
    label: 'Choose students button in the Assign window',
    panel: true,
  },
  'assign-targeting.remove-student': {
    label: 'Remove student button in the Assign window',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'assign-targeting-remove-student',
  },
  'assign-availability.date': {
    label: 'Opens or Closes date box in the Assign window availability',
    perField: true,
    panel: true,
  },
  'assign-availability.time': {
    label: 'Opens or Closes time box in the Assign window availability',
    perField: true,
    panel: true,
  },
  'assign-availability.bell': {
    label: 'Start or end of class button in the Assign window availability',
    perField: true,
    panel: true,
  },
  'assign-availability.open-ended': {
    label:
      'Opens now or Available until manually ended choice in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-availability.scope': {
    label:
      'All classes or Each class dropdown in the Assign window availability',
    panel: true,
  },
  'assign-availability.work-kind': {
    label:
      'Submissions Enabled or Study Resource option in the Assign window availability',
    perField: true,
    panel: true,
  },
  'assign-availability.allow-late': {
    label:
      'Allow submissions after close switch in the Assign window availability',
    panel: true,
  },
  'assign-availability.no-end': {
    label: 'No end date switch in the Assign window availability',
    panel: true,
  },
  'assign-periods.tag-roster': {
    label: 'Which period is this class dropdown in the Assign window',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assign-periods-untagged',
  },
  'assign-settings.attempts': {
    label: 'Attempts allowed option in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-settings.section': {
    label:
      'Question Randomization or Answer Feedback section header in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-quiz-behavior.gamification': {
    label: 'Gamification section header in the Quiz assign settings',
    panel: true,
  },
  'assign-quiz-time.minutes': {
    label: 'Time limit minutes box in the Quiz assign settings',
    panel: true,
  },
  'assign-tab-warning.threshold-toggle': {
    label:
      'Auto-submit after repeated tab switches switch in the Assign window',
    panel: true,
  },
  'assign-tab-warning.threshold': {
    label: 'Warnings before auto-submit box in the Assign window',
    panel: true,
  },
  'assign-tab-warning.away-toggle': {
    label: 'Auto-submit if away too long switch in the Assign window',
    panel: true,
  },
  'assign-tab-warning.away-preset': {
    label: 'Time allowed away preset button in the Assign window',
    perField: true,
    panel: true,
  },
  'assign-tab-warning.away-less': {
    label: 'Less time button in the Assign window tab-away limit',
    panel: true,
  },
  'assign-tab-warning.away-more': {
    label: 'More time button in the Assign window tab-away limit',
    panel: true,
  },
  'assign-results-protection.watermark': {
    label: 'Watermark checkbox in the Publish scores window',
    panel: true,
  },
  'assign-results-protection.tab-warning': {
    label: 'Tab-switch warning checkbox in the Publish scores window',
    panel: true,
  },
  'assign-results-protection.threshold': {
    label: 'Warnings before lockout box in the Publish scores window',
    panel: true,
  },
  'assign-results-protection.fullscreen': {
    label: 'Require fullscreen checkbox in the Publish scores window',
    panel: true,
  },
  'view-only-share.close': {
    label: 'Close button in the Share link window',
    panel: true,
    closes: 'library.view-only-share',
  },
  'view-only-share.confirm': {
    label: 'Create Share Link button in the Share link window',
    persists: true,
    panel: true,
  },
  'view-only-share.copy': {
    label: 'Copy Link button in the Share link window',
    panel: true,
  },
  'view-only-share.open': {
    label: 'Open in New Tab link in the Share link window',
    panel: true,
  },
  'plc-video-assign.teacher-name': {
    label: 'Your Name box in the PLC Video Activity assign window',
    panel: true,
  },
  'plc-video-assign.sheet-url': {
    label:
      'Shared Google Sheet URL box in the PLC Video Activity assign window',
    panel: true,
  },
  'review-start.mode-paced': {
    label: 'Teacher-paced card in the Start review dialog',
    panel: true,
  },
  'review-start.mode-game': {
    label: 'Self-paced game card in the Start review dialog',
    panel: true,
  },
  'review-start.game-length': {
    label: 'Game length row in the Start review dialog',
    panel: true,
  },
  'review-start.custom-minutes': {
    label: 'Custom minutes box in the Start review dialog',
    panel: true,
  },
  'review-start.auto-advance': {
    label: 'Advance automatically toggle in the Start review dialog',
    panel: true,
  },
  'review-start.rank-limit': {
    label: 'Leaderboard on board picker in the Start review dialog',
    panel: true,
  },
  'review-start.confirm': {
    label: 'Start button in the Start review dialog',
    persists: true,
    panel: true,
  },
  'review-game.board': {
    label: 'Game board in the Review monitor',
    perWidget: true,
  },
  'review-game.start': {
    label: 'Start game button in the Review monitor',
    persists: true,
    perWidget: true,
  },
  'review-game.pause': {
    label: 'Pause or resume game button in the Review monitor',
    persists: true,
    perWidget: true,
  },
  'review-game.add-minute': {
    label: 'Add a minute button in the Review monitor',
    persists: true,
    perWidget: true,
  },
  'review-game.names': {
    label: 'Names on or off button in the Review monitor',
    persists: true,
    perWidget: true,
  },
  'editor.title': {
    label: 'Title box in an editor dialog',
    perWidgetType: true,
    panel: true,
  },
  'editor.close': {
    label: 'Close button or footer Cancel button in an editor dialog',
    perWidgetType: true,
    panel: true,
    closes: 'own',
  },
  'editor.back': {
    label: 'Back arrow on an editor opened as a page from the Library page',
    perWidgetType: true,
    panel: true,
    closes: 'own',
  },
  'quiz-editor.add-question': {
    label: 'Add question button in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.add-menu': {
    label: 'More ways to add arrow in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.passage-quote-add': {
    label: 'Quote paragraphs in the Quiz editor',
    panel: true,
  },
  'quiz-editor.passage-quote-from': {
    label: 'First quoted paragraph box in the Quiz editor',
    panel: true,
  },
  'quiz-editor.passage-quote-passage': {
    label: 'Quoted passage switch in the Quiz editor',
    panel: true,
  },
  'quiz-editor.passage-quote-remove': {
    label: 'Remove quoted paragraphs in the Quiz editor',
    panel: true,
  },
  'quiz-editor.passage-quote-to': {
    label: 'Last quoted paragraph box in the Quiz editor',
    panel: true,
  },
  'quiz-editor.prompt': {
    label: 'Question prompt box in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.type': {
    label: 'Question type list in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.option': {
    label: 'Answer option box in the Quiz editor, by letter',
    perField: true,
    panel: true,
    keyPattern: 'quiz#[a-l]',
    keyHint: 'quiz#a for option A, quiz#b for B; lowercase letters',
  },
  'quiz-editor.correct': {
    label: 'Mark-correct button beside an answer option, by letter',
    perField: true,
    panel: true,
    keyPattern: 'quiz#[a-l]',
    keyHint: 'quiz#a for option A, quiz#b for B; lowercase letters',
  },
  'quiz-editor.add-answer-key': {
    label: 'Add answer key in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'answer-key-fill.close': {
    label: 'Close button in the Fill answer key dialog',
    panel: true,
    closes: 'own',
  },
  'answer-key-fill.back': {
    label: 'Back button on the Fill answer key review step',
    panel: true,
  },
  'answer-key-fill.apply': {
    label: 'Fill answers button on the Fill answer key review step',
    persists: true,
    panel: true,
  },
  'answer-key-fill.cancel': {
    label: 'Cancel button in the Fill answer key dialog',
    panel: true,
    closes: 'own',
  },
  'quiz-editor.explanation': {
    label: 'Explanation box in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified': {
    label: 'Modified version row under Learning targets in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-text': {
    label: 'Modified version wording box in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-stimuli': {
    label: 'Modified version stimuli picker in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-question-toggle': {
    label: 'Modified question checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-stimuli-toggle': {
    label: 'Modified stimuli checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-level': {
    label: 'Level 1 or Level 2 switch in the Quiz editor modified version',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-level2-answer': {
    label: 'Level 2 answer box for a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.level2-rubric-attach': {
    label: 'Attach button for the Level 2 modified rubric in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.level2-rubric-edit': {
    label: 'Edit button for the Level 2 modified rubric in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.level2-rubric-detach': {
    label: 'Detach button for the Level 2 modified rubric in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-level2-write': {
    label: 'Write Level 2 button in the Quiz editor modified version',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.dok': {
    label: 'DOK level select beside Learning targets in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.group-by': {
    label: 'Group by Target or DOK switch in Quiz results',
    perWidgetType: true,
  },
  'quiz-bank-draw.dok': {
    label: 'DOK filter on a question bank draw',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-standards-undo': {
    label: 'Undo link after a standard is tagged from the question text',
    panel: true,
  },
  'quiz-editor.bank-notice-dismiss': {
    label: 'Dismiss bank notice (×) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.bulk-tag': {
    label: 'Tag (bulk, selected questions) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.bulk-save-bank': {
    label: 'Save to bank… (bulk) in the Quiz editor',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-editor.bulk-delete': {
    label: 'Delete (bulk) in the Quiz editor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.bulk-clear': {
    label: 'Clear (selection) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.draft-ai': {
    label: 'Draft with AI (list header) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.add-blank': {
    label: 'Add-menu item: Blank question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.add-teacher-scored': {
    label: 'Add-menu item: Teacher scored question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.add-section': {
    label: 'Add-menu item: Section in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.add-from-bank': {
    label: 'Add-menu item: From question bank… in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.question-row': {
    label: 'Question row (click to select; clickable div) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.question-drag': {
    label: 'Drag handle, question row in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.question-select': {
    label: 'Select question checkbox in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.question-duplicate': {
    label: 'Duplicate question in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.question-delete': {
    label: 'Delete question in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.prompt-blank': {
    label: 'Blank (insert ___ in FIB prompt) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.targets-edit': {
    label: 'Learning targets Add/Edit in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.time-limit': {
    label: 'Time limit input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.points': {
    label: 'Points input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.printed-number': {
    label: 'Printed number input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.partial-credit': {
    label:
      'Partial credit checkbox (matching, ordering, categorize) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ordering-credit': {
    label: 'How partial credit counts (ordering) select in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.part-add': {
    label: 'Add Part B button in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.part-needs-a': {
    label: 'Part A must be correct checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.part-unlink': {
    label: 'Unlink part button in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.placeholder': {
    label: 'Placeholder input (FRQ) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.rubric-edit': {
    label: 'Rubric: Edit in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.rubric-detach': {
    label: 'Rubric: Detach in the Quiz editor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.rubric-show-students': {
    label: 'Rubric: Show to students checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.rubric-attach': {
    label: 'Attach rubric in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-rubric-attach': {
    label: 'Modified rubric: Attach in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-rubric-edit': {
    label: 'Modified rubric: Edit in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.modified-rubric-detach': {
    label: 'Modified rubric: Detach in the Quiz editor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.fib-answer': {
    label: 'Correct answer input (FIB / short answer) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ai-prompt': {
    label: 'AI describe-your-quiz textarea in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ai-count-dec': {
    label: 'AI question count – in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.ai-count-inc': {
    label: 'AI question count + in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.bank-targets-add': {
    label: 'Bank targets: Add in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.tab-questions': {
    label: 'Questions editor tab in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.tab-stimuli': {
    label: 'Stimuli editor tab in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.tab-languages': {
    label: 'Languages editor tab in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.option-remove': {
    label: 'Remove option (×) in the Quiz editor',
    perField: true,
    panel: true,
    keyPattern: 'quiz#[a-l]',
    keyHint: 'quiz#a for option A, quiz#b for B; lowercase letters',
  },
  'quiz-editor.option-add': {
    label: 'Add option in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.multi-correct': {
    label: 'Multiple correct answers checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.choice-partial-credit': {
    label: 'Partial credit checkbox (multi-answer) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.select-count': {
    label: 'Limit number of selections checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.select-count-number': {
    label: 'Number of selections input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.choice-shuffle': {
    label: 'Allow shuffled answer options checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.fib-blank': {
    label: 'Blank N answer input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-alternate': {
    label: 'Also-accept input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-alternate-remove': {
    label: 'Remove also-accept (×) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-alternate-add': {
    label: 'Add also-accept in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-blank-type': {
    label: 'Blank type select (Typed, Dropdown, Drag) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.fib-choice': {
    label: 'Dropdown choice input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-choice-correct': {
    label: 'Dropdown right-choice radio in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-choice-remove': {
    label: 'Remove dropdown choice (×) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.fib-choice-add': {
    label: 'Add dropdown choice in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.word-bank-word': {
    label: 'Word bank word input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.word-bank-remove': {
    label: 'Remove word bank word (×) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.word-bank-add': {
    label: 'Add word to the word bank in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.word-bank-reuse': {
    label: 'Words can be used more than once checkbox in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.multi-answer-item': {
    label: 'Answer item input (shared, per index) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.multi-answer-remove': {
    label: 'Remove answer item in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.multi-answer-add': {
    label: 'Add answer item in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.category-name': {
    label: 'Category name input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.category-remove': {
    label: 'Remove category in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.category-add': {
    label: 'Add category in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.category-card': {
    label: 'Card input in a Categorize question in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.category-card-remove': {
    label: 'Remove card in a Categorize question in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.category-card-add': {
    label: 'Add card in a Categorize question in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.category-card-image': {
    label: 'Add image to a card in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.category-card-image-remove': {
    label: 'Remove card image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.match-drag': {
    label: 'Drag to reorder (matching pair) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-term': {
    label: 'Matching term input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-definition': {
    label: 'Matching definition input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-remove': {
    label: 'Remove pair in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.match-add': {
    label: 'Add pair in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.match-distractor': {
    label: 'Distractor input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-distractor-remove': {
    label: 'Remove distractor in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-distractor-add': {
    label: 'Add distractor in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.order-drag': {
    label: 'Drag to reorder (ordering item) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.order-item': {
    label: 'Ordering item input in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.order-up': {
    label: 'Move item up in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.order-down': {
    label: 'Move item down in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.order-remove': {
    label: 'Remove ordering item in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.option-image': {
    label: 'Add image to answer option in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.option-image-remove': {
    label: 'Remove answer option image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.option-explanation': {
    label: 'Show or hide an answer option explanation in the Quiz editor',
    perField: true,
    panel: true,
    keyPattern: 'quiz#[a-l]',
    keyHint: "quiz#a for option A's explanation button; lowercase letters",
  },
  'quiz-editor.option-explanation-text': {
    label: 'Answer option explanation in the Quiz editor',
    perField: true,
    panel: true,
    keyPattern: 'quiz#[a-l]',
    keyHint:
      "quiz#a for option A's explanation box (open it first); lowercase letters",
  },
  'quiz-editor.answer-image-description': {
    label:
      'Describe a picture-only answer for screen readers in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-term-image': {
    label: 'Add image to matching term in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-term-image-remove': {
    label: 'Remove matching term image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.match-definition-image': {
    label: 'Add image to matching answer in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-definition-image-remove': {
    label: 'Remove matching answer image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.match-distractor-image': {
    label: 'Add image to matching distractor in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.match-distractor-image-remove': {
    label: 'Remove matching distractor image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.order-image': {
    label: 'Add image to ordering item in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.order-image-remove': {
    label: 'Remove ordering item image in the Quiz editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-editor.order-add': {
    label: 'Add ordering item in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-prep': {
    label: 'Prep seconds input (spoken response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-limit': {
    label: 'Time limit seconds input (spoken response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-limit-clamp': {
    label: 'Clamp-to-ceiling link (shown when clamped) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-review': {
    label: 'Students review before submitting switch in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-attempts-info': {
    label: 'Attempts allowed info button (spoken response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.recording-expiry': {
    label: 'After planning time menu in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.response-format': {
    label:
      'Response format menu (typed, spoken, whiteboard) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-explain-aloud': {
    label:
      'Students explain out loud switch (whiteboard response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-starting-page': {
    label: 'Starting page menu (whiteboard response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-pattern-value': {
    label: 'Starting page range inputs (per field) in the Quiz editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.whiteboard-shape': {
    label: 'Starting page shape menu (whiteboard response) in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-image': {
    label:
      'Insert image button for the whiteboard starting page in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-image-choose': {
    label:
      'Choose file button in the whiteboard Insert image dialog in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-preview': {
    label: 'Preview button for the whiteboard starting page in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-image-remove': {
    label:
      'Remove image button for the whiteboard starting page in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-preview-tool': {
    label:
      'Move, Pen and Eraser tools (per tool) in the whiteboard starting page editor',
    perField: true,
    panel: true,
  },
  'quiz-editor.whiteboard-preview-clear-ink': {
    label: 'Clear ink button in the whiteboard starting page editor',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'quiz-editor.whiteboard-preview-remove-image': {
    label:
      'Remove image button for the selected image in the whiteboard starting page editor',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'quiz-editor.whiteboard-preview-cancel': {
    label: 'Cancel button in the whiteboard starting page editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.whiteboard-preview-save': {
    label: 'Save button in the whiteboard starting page editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.word-min': {
    label: 'Minimum words input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.word-max': {
    label: 'Maximum words input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.word-enforce': {
    label: 'Enforce limit toggle in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.spell-check': {
    label: 'Spell check toggle in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.answer-math': {
    label: 'Math answer switch in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.answer-accents': {
    label: 'Accents answer switch in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.answer-accent-language': {
    label: 'Accent language row for an answer in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-number': {
    label: 'Number link on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-new-numbers': {
    label: 'New numbers button on a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-from': {
    label: 'From field of a random number in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-to': {
    label: 'To field of a random number in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-decimals': {
    label: 'Decimals field of a random number in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-remove': {
    label: 'Remove button of a random number in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-formula': {
    label: 'Formula answer of a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-tolerance': {
    label: 'Accept within field of a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-tolerance-kind': {
    label:
      'Percent or plus-or-minus switch of a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-round': {
    label: 'Round to field of a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-unit': {
    label: 'Unit field of a random-number question in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.calc-modified-answer': {
    label:
      'Modified answer field of a random-number question whose modified version has typed numbers',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-equation': {
    label: 'Equation link on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-equation-cancel': {
    label: 'Cancel button in the prompt equation box in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-equation-save': {
    label:
      'Insert or Update button in the prompt equation box in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-math-preview': {
    label:
      'Drawn preview of a question prompt with equations in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-bold': {
    label: 'Bold button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-italic': {
    label: 'Italic button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-underline': {
    label: 'Underline button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-bullets': {
    label: 'Bulleted list button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-numbers': {
    label: 'Numbered list button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-record-audio': {
    label: 'Record audio button on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-audio-stop': {
    label:
      'Stop recording button in the question audio popover in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-audio-play': {
    label: 'Play button for the recorded question audio in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-audio-rerecord': {
    label: 'Record again button for the question audio in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-audio-replays': {
    label: 'Replays limit for the question audio in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-audio-remove': {
    label: 'Remove button for the question audio in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-accents': {
    label: 'Accents switch on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.prompt-accent-language': {
    label: 'Accent language row on the question prompt in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-drag': {
    label: 'Drag handle, section in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-title': {
    label: 'Section title input in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-directions': {
    label: 'Section directions textarea in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-choose-count': {
    label: '"Students answer … of these N" select in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-order': {
    label: '"Question order" menu, section in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-scoring': {
    label: '"Scoring" menu, section in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-award': {
    label:
      '"Points for everyone who submits" field, not-scored section in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-stop': {
    label: '"After this section" menu in the Quiz editor',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.section-remove': {
    label: 'Remove section in the Quiz editor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-banks.picker-remove-district': {
    label: 'Remove button for a District library bank in Quiz banks, by item',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
    rowList: 'quiz-banks-picker-rows',
  },
  'quiz-banks.picker-source': {
    label:
      'Bank source row (My banks or Shared with me) in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-picker-rows',
  },
  'quiz-banks.picker-mode': {
    label: 'Mode tabs - Pick questions or Random draw in Quiz banks, by item',
    perField: true,
    panel: true,
  },
  'quiz-banks.picker-back': {
    label: 'Back to banks in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-close': {
    label: 'Close in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-search': {
    label: 'Search banks input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-question-search': {
    label: 'Search questions input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-select-all': {
    label: 'Select all or Clear questions in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-question-check': {
    label: 'Question checkbox in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-picker-question-check',
  },
  'quiz-banks.picker-count': {
    label: 'Questions per attempt input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-points': {
    label: 'Points each input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-cancel': {
    label: 'Cancel in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.picker-submit': {
    label: 'Add questions or Add random draw in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.slot-select': {
    label:
      'Slot row click (selects slot; clickable div) in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-slot-rows',
  },
  'quiz-banks.slot-drag': {
    label: 'Drag handle in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-slot-rows',
  },
  'quiz-banks.slot-remove-icon': {
    label: 'Remove bank slot in Quiz banks, by item',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'quiz-banks-slot-rows',
  },
  'quiz-banks.slot-count': {
    label: 'Questions per attempt input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.slot-points': {
    label: 'Points input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.slot-dealing': {
    label: 'Draw (at random or evenly in each class) menu in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.slot-remove': {
    label: 'Remove slot in Quiz banks',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-banks.target-filter-tag': {
    label: 'Target filter tag chips in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-target-filter-tag',
  },
  'quiz-banks.target-filter-clear': {
    label: 'Clear target filter in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'import.reference.convert': {
    label: 'Convert instead button when a page refuses to show in an Embed',
    panel: true,
  },
  'import.reference.add-link': {
    label: 'Add as a link button when a page refuses to show in an Embed',
    panel: true,
  },
  'import.reference.cancel': {
    label: 'Cancel button when a page refuses to show in an Embed',
    panel: true,
    closes: 'own',
  },
  'quiz-import.cartridge-close': {
    label: 'Close in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-folder-name': {
    label: 'Folder name input in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-select-all': {
    label: 'Select all in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-select-none': {
    label: 'Select none in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-row-check': {
    label: 'Bank row checkbox in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-cartridge-row-rows',
  },
  'quiz-import.cartridge-row-expand': {
    label: 'Show or hide questions in a bank in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-cartridge-row-rows',
  },
  'quiz-import.cartridge-share-pictures': {
    label: 'Share pictures checkbox in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-cancel': {
    label: 'Cancel or Done in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.cartridge-import': {
    label: 'Import N in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.cartridge-retry': {
    label: 'Retry failed in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.setup-close': {
    label: 'Close in Set up imported work',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.setup-edit-all-settings': {
    label: 'Edit all settings in Set up imported work',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.setup-skip': {
    label: 'Skip for now in Set up imported work',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.setup-save': {
    label: 'Save in Set up imported work',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-import.schoology-close': {
    label: 'Close in From Schoology review',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.schoology-select-all': {
    label: 'Select all in From Schoology review',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.schoology-select-none': {
    label: 'Select none in From Schoology review',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.schoology-row-check': {
    label: 'Item checkbox in From Schoology review, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-schoology-row-rows',
  },
  'quiz-import.schoology-row-expand': {
    label: 'Show or hide questions in From Schoology review, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-schoology-row-rows',
  },
  'quiz-import.schoology-row-mode': {
    label: 'Update or keep both in From Schoology review, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-schoology-row-rows',
  },
  'quiz-import.schoology-row-discard': {
    label: 'Discard an item in From Schoology review, by item',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'quiz-import-schoology-row-rows',
  },
  'quiz-import.schoology-share-pictures': {
    label: 'Share pictures checkbox in From Schoology review',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.schoology-cancel': {
    label: 'Close or Done in From Schoology review',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.schoology-save': {
    label: 'Save N in From Schoology review',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.schoology-retry': {
    label: 'Retry failed in From Schoology review',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-close': {
    label: 'Close in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-batch': {
    label: 'Batch select in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-assignment': {
    label: 'Assignment select (new administration or existing) in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-resume': {
    label: 'Resume review in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-discard': {
    label: 'Discard it in Quiz import',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-import.paper-upload': {
    label: 'Upload scan in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-drive': {
    label: 'Pick scan from Drive in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-key-select': {
    label: 'Answer key select in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-paper-rows',
  },
  'quiz-import.paper-key-confirm': {
    label: 'Key confirmed checkbox in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-tag-all': {
    label: 'Tag all questions in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-tag-question': {
    label: 'Tag or Edit in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-paper-rows',
  },
  'quiz-import.paper-seat-student': {
    label: 'Student-for-seat select in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-answer-letter': {
    label: 'Answer letter buttons in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-answer-blank': {
    label: 'Blank answer in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-confirm-blank': {
    label: 'Confirm blank rows button in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-score': {
    label: 'Score field for a doubtful score row in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-score-ungraded': {
    label: 'Ungraded button for a doubtful score row in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-rubric-level': {
    label:
      'Level buttons for a doubtful rubric category in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-rubric-blank': {
    label:
      'Blank button for a doubtful rubric category in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-skip-page': {
    label: 'Pages to import select (all or skip one page) in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-retry-upload': {
    label: 'Retry failed uploads in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-keep-pages': {
    label: "Keep a copy of each student's pages switch in Quiz import",
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-retry-pages': {
    label: 'Retry failed page copies in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-replace-seat': {
    label: 'Replace seat checkbox in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-replace-submit': {
    label: 'Replace selected in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-back': {
    label: 'Back in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-import': {
    label: 'Import N sheets in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-done': {
    label: 'Done in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-close': {
    label: 'Close in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-upload': {
    label: 'Upload file dropzone in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-drive': {
    label: 'Pick from Drive in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-apply': {
    label: 'Apply-question checkbox in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-text-draft': {
    label: 'Question text textarea in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.paper-text-back': {
    label: 'Back (key-fill step) in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-save-key': {
    label: 'Save key fill in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-text-back-review': {
    label: 'Back (review step) in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.paper-text-apply-submit': {
    label: 'Apply to N questions in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-text-cancel': {
    label: 'Cancel in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.select-mode': {
    label: 'Select or Cancel selection-mode toggle in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.empty-new-bank': {
    label: 'New bank empty-state button in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.shared-preview': {
    label: 'Preview on a shared bank row in Quiz banks, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-shared',
  },
  'quiz-banks.district-preview': {
    label:
      'Preview on a District library bank row in the Quiz library, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-district',
  },
  'quiz-import.review-only-flagged': {
    label: 'Show only flagged rows in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.review-include': {
    label: 'Include question checkbox in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-review-rows',
  },
  'quiz-import.review-question-text': {
    label: 'Question text textarea in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-review-rows',
  },
  'quiz-import.review-choice-correct': {
    label: 'Correct-choice checkbox in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.review-answer-radio': {
    label: 'Correct-answer radio in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.review-remove-picture': {
    label: 'Remove linked picture in Quiz import, by item',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-import.review-link-picture': {
    label: 'Link picture select in Quiz import, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-review-rows',
  },
  'quiz-import.versions-quiz-create': {
    label: 'Create quiz checkbox in Quiz import versions, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.versions-quiz-name': {
    label: 'Quiz name input in Quiz import versions, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.versions-quiz-kind': {
    label: 'How versions are used select in Quiz import versions, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.versions-version-quiz': {
    label: 'Quiz for a version select in Quiz import versions, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.versions-rubric': {
    label: 'Rubric for a version select in Quiz import versions, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.versions-picture-link': {
    label: 'Unlink or link a shared picture in Quiz import versions, by item',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-versions-picture-link',
  },
  'quiz-import.key-standards-add-all': {
    label: 'Add N standards (all key standards) in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.key-standard-add': {
    label: 'Add standard in Quiz import, by item',
    perField: true,
    panel: true,
  },
  'quiz-import.targets-add-all': {
    label: 'Add all suggested targets in Quiz import',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.targets-destination': {
    label: 'New targets go in destination select in Quiz import',
    perWidgetType: true,
    panel: true,
  },
  'quiz-import.targets-add-one': {
    label: 'Add or Create target in Quiz import, by item',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'quiz-import-targets-add-one',
  },
  'quiz-banks.save-close': {
    label: 'Close in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.save-target': {
    label: 'Target bank select in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.save-title': {
    label: 'New bank title input in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.save-cancel': {
    label: 'Cancel in Quiz banks',
    perWidgetType: true,
    panel: true,
  },
  'quiz-banks.save-submit': {
    label: 'Save to bank in Quiz banks',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-library.back-translate': {
    label: 'Back-translate in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.empty-import': {
    label: 'Empty-state Import (No quizzes yet) in the Quiz widget',
    perWidgetType: true,
  },
  'quiz-library.language-generate': {
    label: 'Generate translations in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.language-locale': {
    label: 'Locale chip in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.language-question': {
    label: 'Question selector in translation list in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.language-read-aloud-select': {
    label: 'Read-aloud language select in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.language-regenerate-stale': {
    label: 'Regenerate stale in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.language-reviewed': {
    label: 'Reviewed checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.language-save': {
    label: 'Save translations in the Quiz widget',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-library.language-tag-input': {
    label: 'Other language tag input in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.language-translated-text': {
    label: 'Translated text textarea in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.preview-back': {
    label: 'Back arrow (header) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-blank-input': {
    label: 'Fill-in-the-blank input in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.preview-check-answer': {
    label: 'Check Answer (multi-answer) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-dot': {
    label: 'Question dot navigation, per question in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.preview-go-back': {
    label: 'Go Back (empty state) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-mc-option': {
    label: 'Multiple-choice option in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.preview-multi-option': {
    label: 'Multi-answer option (checkbox role) in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-library.preview-next': {
    label: 'NEXT in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-prev': {
    label: 'PREV in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-reset': {
    label: 'Reset question in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-reveal-fib': {
    label: 'Reveal Correct Answer (fill-in) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.preview-reveal-sequence': {
    label: 'Reveal Sequence in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.cancel': {
    label: 'Print sheets Cancel in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-reprint.cancel': {
    label: 'Print response sheets again Cancel in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-reprint.print': {
    label: 'Print response sheets again Print button in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-reprint.group': {
    label: 'Group checkbox when printing paper copies again',
    perField: true,
    panel: true,
  },
  'quiz-reprint.student': {
    label: 'Student checkbox when printing response sheets again',
    perField: true,
    panel: true,
  },
  'quiz-print.close': {
    label: 'Print sheets close (×) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.pdf-page-add': {
    label: 'PDF page Add page in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.pdf-page-cancel': {
    label: 'PDF page picker Cancel in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.pdf-page-number': {
    label: 'PDF page number input in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.print': {
    label: 'Print response sheets in the Quiz widget',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-print.results-cancel': {
    label: 'Print results Cancel in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.results-close': {
    label: 'Print results close (×) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.results-key-mode': {
    label: 'Show the key radios in the Quiz widget',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-print.results-layout': {
    label: 'Layout radios in the Quiz widget',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-print.results-option-toggle': {
    label: 'Option toggles from TOGGLES map in the Quiz widget',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-print.results-preset': {
    label: 'Preset chips (radio group) in the Quiz widget',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-print.results-print': {
    label: 'Print results Print in the Quiz widget',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-print.results-report-choice': {
    label: 'Report choice cards (radio group) in the Quiz widget',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-print.results-every-attempt': {
    label: 'Every attempt switch in the results print in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.results-select-all': {
    label: 'Select all / Select none in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.results-student-select': {
    label: 'Per-student checkbox in the Quiz widget',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-results-student-select',
  },
  'quiz-print.results-tab': {
    label: 'Settings and Students tabs in the Quiz print results',
    perField: true,
    panel: true,
  },
  'quiz-print.results-clear': {
    label: 'Clear the student picks in the Quiz print results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.results-course': {
    label: 'Course checkbox in the Quiz print results student list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-results-groups',
  },
  'quiz-print.results-course-expand': {
    label: 'Show the sections in a Course in the Quiz print results',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-results-groups',
  },
  'quiz-print.results-section': {
    label: 'Class checkbox in the Quiz print results student list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-results-groups',
  },
  'quiz-print.results-section-expand': {
    label: 'Show the students in a class in the Quiz print results',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-results-groups',
  },
  'quiz-print.results-written-mode': {
    label: 'Written answers mode radios in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.share-and-print': {
    label: 'Share and print in the Quiz widget',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-print.share-print-only': {
    label: 'Print without sharing in the Quiz widget',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-drive': {
    label: 'Drive image (icon) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-from-quiz': {
    label: 'From this quiz picker toggle in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-quiz-image': {
    label: 'Quiz image choice in picker in the Quiz widget',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-print-sheet-stimuli-quiz-image',
  },
  'quiz-print.sheet-stimuli-template': {
    label: 'Template picker toggle in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-template-choice': {
    label: 'Template choice in picker in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-toggle': {
    label: 'Section disclosure in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimuli-upload': {
    label: 'Upload image (icon) in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-caption': {
    label: 'Caption input in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-move-down': {
    label: 'Move stimulus down in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-move-up': {
    label: 'Move stimulus up in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-number': {
    label: 'Template number field (Lowest/Highest) in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-pages': {
    label: 'Pages select in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-quadrants': {
    label: 'Quadrants select in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-remove': {
    label: 'Remove stimulus in the Quiz widget',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-print.sheet-stimulus-template-field': {
    label: 'Template field checkbox-or-number input in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.preview-zoom': {
    label: 'Preview size select in the Quiz widget print',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.print-what': {
    label:
      'Questions & Responses or Responses only choice in the Quiz widget print',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.blank-copies': {
    label: 'Print blank copies switch in the Quiz widget print',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.specific-students': {
    label: 'Print for specific students switch in the Quiz widget print',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.spare-count': {
    label: 'Spare sheets count input in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-print.written-box-size': {
    label: 'Written box size select in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.written-box-style': {
    label: 'Written answer style select in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.written-box-image': {
    label: 'Written answer custom image select in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.written-box-pages': {
    label: 'Written box page count in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-print.written-box-lines': {
    label: 'Written box custom line count in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.add-calculator': {
    label: 'Add a calculator in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.add-word-bank': {
    label: 'Add a word bank in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.add-passage': {
    label: 'Add text in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.attach-all-questions': {
    label: 'All questions attach checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.attach-bank-slot': {
    label: 'Per-bank-slot attach checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.attach-calculator': {
    label: 'Attach section Calculator in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.attach-passage': {
    label: 'Add a stimulus Text button in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.attach-word-bank': {
    label: 'Add a stimulus Word bank button in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.attach-preview': {
    label: 'Per-stimulus preview button in the Quiz widget attach list',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.attach-question': {
    label: 'Per-question attach checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.attach-stimulus': {
    label: 'Per-stimulus attach checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-add-heading': {
    label: 'Add subheading in the passage editor',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-add-image': {
    label: 'Add image in the passage editor',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-add-paragraph': {
    label: 'Add paragraph in the passage editor',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-block': {
    label: 'Passage paragraph or subheading box in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-byline': {
    label: 'Passage Byline box in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-delete-block': {
    label: 'Delete passage block in the Quiz widget',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-stimuli.passage-image-alt': {
    label: 'Passage image description box in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-move-down': {
    label: 'Move passage block down in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-move-up': {
    label: 'Move passage block up in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-numbered': {
    label: 'Number paragraphs checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-plain': {
    label: 'Switch to plain text in the passage editor',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-read-aloud': {
    label: 'Include passage in read aloud checkbox in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-structure': {
    label: 'Make a numbered passage in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.passage-title': {
    label: 'Passage Title box in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.picker-add': {
    label: 'Add a stimulus row in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.paper-placement': {
    label: 'On paper switch for a stimulus in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-text': {
    label: 'Text or word bank text box in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-name': {
    label: 'Stimulus name box in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-word-bank-columns': {
    label: 'Word bank Columns switch in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-calculator-kind': {
    label: 'Calculator Type switch in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-calculator-switch': {
    label:
      'Students can change the type checkbox in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.picker-close': {
    label: 'Back to quiz button in the Quiz widget stimulus picker',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.attach-toggle': {
    label: 'Attach section Stimuli disclosure in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.card-delete': {
    label: 'Delete stimulus in the Quiz widget',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-stimuli.card-expand': {
    label: 'Stimulus card expand/collapse in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.card-label': {
    label: 'Stimulus label input in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.choose-drive': {
    label: 'Choose from Drive in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.choose-file': {
    label: 'Choose file in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.passage-text': {
    label: 'Text box in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.word-bank-columns': {
    label: 'Word bank Columns in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.calculator-kind': {
    label: 'Calculator Type in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.calculator-switch': {
    label: 'Calculator Students can change the type in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.word-bank-text': {
    label: 'Word bank textarea in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.play-limit': {
    label: 'Play limit input in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.image-alt': {
    label: 'Image description box on a stimulus in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.tab-label': {
    label: 'Stimulus tab name input in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.placement': {
    label: 'Picture Show select (beside or in the question) in the Quiz widget',
    perField: true,
    panel: true,
  },
  'quiz-stimuli.read-aloud-clear': {
    label: 'Read-aloud Clear in the Quiz widget',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-stimuli.read-aloud-extract': {
    label: 'Extract text in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.read-aloud-text': {
    label: 'Read-aloud text textarea in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.read-aloud-toggle': {
    label: 'Read-aloud text disclosure in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.url-add': {
    label: 'URL Add in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-stimuli.url-input': {
    label: 'Paste a link input in the Quiz widget',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.back': {
    label: 'Back button in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.print': {
    label: 'Print results button in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.hide-names': {
    label: 'Hide student names toggle in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.sheet-recovery': {
    label: 'Export to my own sheet button in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.period-filter': {
    label: 'Period filter chip in Quiz results, by period',
    perField: true,
  },
  'quiz-results.final-score': {
    label:
      'Final score dropdown (latest, highest or average attempt) in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.drill-questions': {
    label: 'Questions drill row in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.drill-targets': {
    label: 'Targets drill row in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.drill-students': {
    label: 'Students drill row in Quiz results',
    perWidgetType: true,
  },
  'quiz-grading.open': {
    label: 'Grade button in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.push-grades': {
    label: 'Push Grades in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.publish': {
    label: 'Publish results in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.push-schoology': {
    label: 'Push to Schoology in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.scoreboard': {
    label: 'Send to Scoreboard in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.sheet-refresh': {
    label: 'Refresh linked sheet in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.export-sheets': {
    label: 'Export to Sheets in Quiz results',
    perWidgetType: true,
    persists: true,
  },
  'quiz-results.scoreboard-names': {
    label: 'Student Names option in the Scoreboard prompt in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.scoreboard-pins': {
    label: 'PINs Only option in the Scoreboard prompt in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.select-students': {
    label: 'Select these students button in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.outcome-row': {
    label: 'Distribution row toggle in Quiz results, by position',
    perField: true,
  },
  'quiz-results.ordering-item-row': {
    label: 'Ordering item out-of-order toggle in Quiz results, by position',
    perField: true,
  },
  'quiz-results.question-sort': {
    label: 'Question sort chip in Quiz results, by option',
    perField: true,
  },
  'quiz-results.question-toggle': {
    label: 'Question row expand toggle in Quiz results, by position',
    perField: true,
    keyPattern: 'quiz#\\d+',
    keyHint: 'quiz#0 for the first question',
  },
  'quiz-results.student-print-answers': {
    label:
      'Include correct answers checkbox in a student report in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.student-attempt': {
    label: 'Attempt picker in a student report in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.student-print': {
    label: 'Print report button in a student report in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.students-select-all': {
    label: 'Select all students checkbox in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.students-sort': {
    label: 'Sort students option in Quiz results, by option',
    perField: true,
  },
  'quiz-results.students-score-display': {
    label: 'Show scores as option in Quiz results, by option',
    perField: true,
  },
  'quiz-results.students-levels': {
    label: 'Mod button (level tags) in Quiz results Students',
    perWidgetType: true,
  },
  'quiz-results.student-delete-confirm': {
    label: 'Yes button in the delete submission confirm in Quiz results',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-results.student-delete-cancel': {
    label: 'Cancel button in the delete submission confirm in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.student-select': {
    label: 'Select student row checkbox in Quiz results, by position',
    perField: true,
    keyPattern: 'quiz#\\d+',
    keyHint: 'quiz#0 for the first student row',
  },
  'quiz-results.student-toggle': {
    label: 'Student row expand button in Quiz results, by row',
    perField: true,
    rows: true,
    rowList: 'quiz-results-students',
  },
  'quiz-results.student-unlock': {
    label: 'Unlock results in Quiz results, by position',
    perField: true,
    persists: true,
    keyPattern: 'quiz#\\d+',
    keyHint: 'quiz#0 for the first student row',
  },
  'quiz-results.student-delete': {
    label: 'Delete this submission in Quiz results, by position',
    perField: true,
    destructive: true,
    keyPattern: 'quiz#\\d+',
    keyHint: 'quiz#0 for the first student row',
  },
  'quiz-results.student-results-menu': {
    label: 'Results options menu button in Quiz results, by student',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'quiz-results-students',
  },
  'quiz-results.student-show': {
    label: 'Show results button for a student in Quiz results, by student',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'quiz-results-students',
  },
  'quiz-results.student-hide': {
    label: 'Hide button for a student in Quiz results, by student',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'quiz-results-students',
  },
  'quiz-results.student-follow-class': {
    label: 'Follow class button for a student in Quiz results, by student',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'quiz-results-students',
  },
  'quiz-results.bulk-show': {
    label: 'Show results… in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.bulk-hide': {
    label: 'Hide results in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.bulk-follow-class': {
    label: 'Follow class in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.bulk-copy-names': {
    label: 'Copy names in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.bulk-print': {
    label: 'Print selected in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.bulk-reopen': {
    label: 'Reopen in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.bulk-submit': {
    label: 'Submit for students in Quiz results',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-results.bulk-clear': {
    label: 'Clear selection in Quiz results',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.show-results-level': {
    label: 'What they see option in the Show results dialog, by level',
    perField: true,
    panel: true,
  },
  'quiz-results.show-results-expiry': {
    label: 'Stop showing option in the Show results dialog, by option',
    perField: true,
    panel: true,
  },
  'quiz-results.show-results-cancel': {
    label: 'Cancel button in the Show results dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.show-results-confirm': {
    label: 'Show results button in the Show results dialog',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.answer-grade': {
    label:
      'Grade button beside a question in a student report in Quiz results, by question',
    perField: true,
  },
  'quiz-grading.count-instead': {
    label: 'Count this instead button in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-results.counted-answers': {
    label: 'Answers that count menu in Quiz results, by section',
    perField: true,
    rows: true,
    rowList: 'quiz-results-counted-answers',
  },
  'quiz-results.accept-answer': {
    label:
      'Accept button beside a missed fill-in-the-blank answer in a student report in Quiz results, by question',
    perField: true,
    persists: true,
  },
  'quiz-results.upload-audio': {
    label:
      'Upload audio button beside a recording question in a student report in Quiz results or in the grader, by question',
    perField: true,
    persists: true,
  },
  'quiz-results.teacher-score': {
    label:
      'Score field beside a student on a teacher-scored question in Quiz results, by student',
    perField: true,
    rows: true,
    rowList: 'quiz-results-teacher-score',
  },
  'quiz-results.teacher-score-rubric': {
    label:
      'Rubric button beside a student on a teacher-scored question in Quiz results, by student',
    perField: true,
    rows: true,
    rowList: 'quiz-results-teacher-score',
  },
  'quiz-results.teacher-score-retry': {
    label:
      'Try again button for unsaved teacher-scored questions in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.count-instead': {
    label:
      'Count this instead button beside a question in a student report in Quiz results, by question',
    perField: true,
    persists: true,
  },
  'quiz-results.drilldown-open-student': {
    label: 'Student name button in Quiz results, by student',
    perField: true,
  },
  'quiz-results.target-row-toggle': {
    label: 'Target mastery row expand in Quiz results, by target',
    perField: true,
    rows: true,
    rowList: 'quiz-results-target-row-toggle',
  },
  'quiz-results.targets-export-csv': {
    label: 'Export CSV in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.targets-sort-student': {
    label: 'Sort by Student in Quiz results',
    perWidgetType: true,
  },
  'quiz-results.targets-sort-target': {
    label: 'Sort by target column in Quiz results, by column',
    perField: true,
    rows: true,
    rowList: 'quiz-results-targets-sort-target',
  },
  'quiz-grading.annotate-text': {
    label: 'Annotatable response text in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.annotate-color': {
    label: 'Highlight colour swatch in the Quiz grader, by colour',
    perField: true,
    panel: true,
  },
  'quiz-grading.annotate-delete': {
    label: 'Delete annotation in the Quiz grader',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.annotate-edit': {
    label: 'Edit on a saved annotation note in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.annotate-copy': {
    label: 'Copy selected or highlighted text in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.annotate-close': {
    label: 'Close annotation editor in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.annotate-comment': {
    label: 'Note box on an annotation in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-retry': {
    label: 'Retry load in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-whiteboard.replay-play': {
    label: 'Play / pause a whiteboard answer replay',
    perWidgetType: true,
    panel: true,
  },
  'quiz-whiteboard.replay-scrubber': {
    label: 'Whiteboard answer replay timeline',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-play': {
    label: 'Play / pause in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-skip-silence': {
    label: 'Skip to speech in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-scrubber': {
    label: 'Recording scrubber in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-add-comment': {
    label: 'Add comment at playhead in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.whiteboard-add-comment': {
    label: 'Add comment at replay position in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.audio-note-seek': {
    label: 'Seek to timestamp in the Quiz grader, by comment',
    perField: true,
    panel: true,
  },
  'quiz-grading.audio-note-remove': {
    label: 'Remove comment in the Quiz grader, by comment',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.audio-note-comment': {
    label: 'Comment textarea in the Quiz grader, by comment',
    perField: true,
    panel: true,
  },
  'quiz-grading.paper-retry': {
    label: 'Retry scan reading in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.paper-transcribe-blank': {
    label: 'Transcribe a scan marked blank in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.paper-use-new-scan': {
    label: 'Use new scan in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.paper-edit-transcript': {
    label: 'Edit transcript in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.paper-transcript': {
    label: 'Transcript textarea in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.paper-save': {
    label: 'Save transcript in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.paper-cancel': {
    label: 'Cancel transcript edit in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.paper-connect-drive': {
    label: 'Connect Drive for the paper scan in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.markup-toolbar': {
    label: 'Markup toolbar on a handwritten answer in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-select': {
    label: 'Select and move tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-highlight': {
    label: 'Highlighter tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-box': {
    label: 'Box tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-circle': {
    label: 'Circle tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-stamp': {
    label: 'Stamp tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-stamp-menu': {
    label: 'Choose stamp menu on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-pin': {
    label: 'Comment pin tool on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-color': {
    label: 'Mark color menu on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-undo': {
    label: 'Undo a mark on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-redo': {
    label: 'Redo a mark on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-delete': {
    label: 'Delete the selected mark on the handwriting markup toolbar',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.markup-canvas': {
    label: 'Handwriting image you draw marks on in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-add-comment': {
    label: 'Add or edit a comment on the selected mark in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-selection-delete': {
    label: 'Delete button beside the selected mark in the Quiz grader',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.markup-comment': {
    label: 'Mark comment textarea in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-snippet': {
    label: 'Saved comment picker in the mark comment box',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-comment-cancel': {
    label: 'Cancel a mark comment in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-comment-save': {
    label: 'Save a mark comment in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-comment-row': {
    label: 'Numbered comment under the marked handwriting in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-pin-menu': {
    label: 'Saved comments menu on the handwriting markup toolbar',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-save-comment': {
    label: 'Save a mark comment for reuse in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-earlier-scan': {
    label: 'Notice that marks were made on an earlier scan in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-earlier-scan-keep': {
    label: 'Keep the marks made on an earlier scan in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.markup-earlier-scan-clear': {
    label: 'Clear the marks made on an earlier scan in the Quiz grader',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.empty-close': {
    label: 'Close button in the empty Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.retry-save': {
    label: 'Retry failed saves in the Quiz grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.mode-toggle': {
    label: 'Question / Student mode toggle in the Quiz grader, by position',
    perField: true,
    panel: true,
  },
  'quiz-grading.attempt': {
    label: 'Attempt picker for a student in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.auto-advance': {
    label: 'Auto-advance switch in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.advance-prev': {
    label: 'Previous response in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.advance-next': {
    label: 'Next response in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.paper-bubble': {
    label:
      'Bubble letter buttons for a paper answer in the Quiz grader, by item',
    perField: true,
    panel: true,
  },
  'quiz-grading.paper-bubble-blank': {
    label: 'Blank for a paper answer in the Quiz grader, by item',
    perField: true,
    panel: true,
  },
  'quiz-grading.rail-expand': {
    label: 'Expand student list in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rail-collapse': {
    label: 'Collapse student list in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.score-collapse': {
    label: 'Hide grading panel in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.score-expand': {
    label: 'Show grading panel in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.class-filter': {
    label: 'Class filter in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.student-select': {
    label: 'Student row in queue in the Quiz grader, by student',
    perField: true,
    panel: true,
  },
  'quiz-grading.question-prev': {
    label: 'Previous question in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.question-next': {
    label: 'Next question in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.slot-tab': {
    label: 'Media slot tab in the Quiz grader, by slot',
    perField: true,
    panel: true,
  },
  'quiz-grading.unavailable-choice': {
    label: 'Unavailable recording choice in the Quiz grader, by choice',
    perField: true,
    panel: true,
  },
  'quiz-grading.points': {
    label: 'Points input in the Quiz grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.copy-response': {
    label: 'Copy the whole student response in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.writing-playback': {
    label: 'Replay how the student wrote their answer in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.comment': {
    label: 'Teacher comment box in the Quiz grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.excuse': {
    label: 'Excuse button in the grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.undo-excuse': {
    label: 'Undo excuse in the Quiz grader',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.attach-rubric': {
    label: 'Attach rubric in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.clear-paper-override': {
    label: 'Clear override of a paper score in the Quiz grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.reset-to-auto': {
    label: 'Reset to auto in the Quiz grader',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.highlight-select': {
    label: 'Highlight list item in the Quiz grader, by position',
    perField: true,
    panel: true,
    keyPattern: 'quiz#\\d+',
    keyHint: 'quiz#0 for the first highlight',
  },
  'quiz-grading.rubric-jump-tagged': {
    label: 'Tagged-count jump in the Quiz grader, by criterion',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-rubric-rows',
  },
  'quiz-grading.rubric-note-toggle': {
    label: 'Add / hide note toggle in the Quiz grader, by criterion',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-rubric-rows',
  },
  'quiz-grading.rubric-level': {
    label: 'Rubric level radio in the Quiz grader, by level',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-order': {
    label:
      'Rubric level order (highest or lowest first) in the grader rubric settings',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.rubric-settings': {
    label: 'Rubric settings button in the grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-auto-advance': {
    label: 'Auto-advance to next category switch in the grader rubric settings',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.rubric-open-next': {
    label: 'Auto-open next category switch in the grader rubric settings',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.rubric-expand-all': {
    label: 'Expand or collapse all criteria in the grader rubric',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-view-full': {
    label: 'View rubric button in the grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-close': {
    label: 'Close button on the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-order': {
    label: 'Level order switch on the full rubric table',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.rubric-table-print': {
    label: 'Print button on the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-back': {
    label: 'Back button on a rubric opened as a page',
    perWidgetType: true,
  },
  'quiz-grading.rubric-table-edit': {
    label: 'Edit button on the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-save': {
    label: 'Save button when editing the full rubric table',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-grading.rubric-table-cancel': {
    label: 'Cancel button when editing the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-x': {
    label: 'Close (X) on the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-add-criterion': {
    label: 'Add criterion when editing the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-add-level': {
    label: 'Add level when editing the full rubric table, by criterion',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-remove-criterion': {
    label: 'Remove criterion when editing the full rubric table, by criterion',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.rubric-table-template': {
    label: 'Levels or Scoring guide switch when editing the full rubric table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.rubric-table-guide-guidelines': {
    label: 'Scoring guidelines when editing the full rubric table, by part',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-guide-example': {
    label: 'Example response when editing the full rubric table, by example',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-guide-example-add': {
    label: 'Add example response when editing the full rubric table, by part',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-guide-example-remove': {
    label:
      'Remove example response when editing the full rubric table, by example',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-guide-points': {
    label: 'Point max when editing the full rubric table, by part',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-table-remove-level': {
    label: 'Remove level when editing the full rubric table, by level',
    perField: true,
    destructive: true,
    panel: true,
  },
  'quiz-grading.rubric-table-field': {
    label: 'Text or points field when editing the full rubric table, by field',
    perField: true,
    panel: true,
  },
  'quiz-grading.rubric-criterion-toggle': {
    label: 'Criterion open / close toggle in the grader, by criterion',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-rubric-rows',
  },
  'quiz-grading.rubric-note': {
    label: 'Criterion note textarea in the Quiz grader, by position',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-rubric-rows',
  },
  'quiz-grading.strand-chip': {
    label: 'Strand tag chip in the Quiz grader, by criterion',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-strand-chip',
  },
  'quiz-grading.bank-picker': {
    label: 'Comment bank list on a highlight note in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-toggle': {
    label:
      'Comment bank show or hide under a highlight note in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-search': {
    label: 'Search box in the Comment bank picker in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-starter': {
    label: 'Add starter comments button in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.bank-save': {
    label:
      'Save to Comment bank button under a highlight note in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-save-name': {
    label: 'Name field when saving to the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-save-group': {
    label: 'Group select when saving to the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-group-new': {
    label:
      'New group beside a Group select of the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-group-edit': {
    label:
      'Edit group (pencil) beside a Group select of the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-group-name': {
    label:
      'Group name field when adding or editing a Comment bank group in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-group-save': {
    label:
      'Save group when adding or editing a Comment bank group in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-group-delete': {
    label: 'Delete group when editing a Comment bank group in the Quiz grader',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'quiz-grading.bank-save-cancel': {
    label: 'Cancel when saving to the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
  },
  'quiz-grading.bank-save-confirm': {
    label: 'Save when saving to the Comment bank in the Quiz grader',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.bank-edit': {
    label:
      'Edit (pencil) on a comment in the Comment bank picker in the Quiz grader, by comment',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-bank-items',
  },
  'quiz-grading.bank-edit-name': {
    label:
      'Name field of a comment being edited in the Comment bank picker in the Quiz grader',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-bank-items',
    persists: true,
  },
  'quiz-grading.bank-edit-text': {
    label:
      'Comment field of a comment being edited in the Comment bank picker in the Quiz grader',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-bank-items',
    persists: true,
  },
  'quiz-grading.bank-edit-color': {
    label:
      'Highlight color of a comment being edited in the Comment bank picker in the Quiz grader, by color',
    perField: true,
    panel: true,
    persists: true,
  },
  'quiz-grading.bank-edit-group': {
    label:
      'Group select of a comment being edited in the Comment bank picker in the Quiz grader',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-bank-items',
    persists: true,
  },
  'quiz-grading.bank-edit-delete': {
    label:
      'Delete on a comment being edited in the Comment bank picker in the Quiz grader',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'quiz-grading.bank-edit-done': {
    label:
      'Done on a comment being edited in the Comment bank picker in the Quiz grader',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-bank-items',
  },
  'quiz-grading.bank-insert': {
    label: 'Comment bank select above the feedback box in the Quiz grader',
    perWidgetType: true,
  },
  'quiz-grading.bank-count': {
    label: 'Comment bank count button in the Quiz grader, by item',
    perField: true,
    rows: true,
    rowList: 'quiz-grading-bank-count',
  },
  'quiz-grading.strand-chip-orphan': {
    label: 'Orphaned strand chip in the Quiz grader, by criterion',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-grading-strand-chip-orphan',
  },
  'quiz-rubric.builder-library': {
    label: 'Rubric title menu on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.builder-library-row': {
    label:
      'Rubric row in the rubric menu on the Quiz rubric builder, by position',
    perField: true,
    panel: true,
  },
  'quiz-rubric.builder-rename': {
    label: 'Rename rubric pencil on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.builder-import': {
    label: 'Import button above the Quiz rubric builder table',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.builder-share': {
    label:
      'Share menu (Export CSV, Get link, Share with PLC) on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.builder-settings': {
    label:
      'Settings menu (Print, Make a copy, Highest first) on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.builder-actions': {
    label: 'Rubric actions menu on the Quiz rubric builder on phones',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.csv-export': {
    label: 'Export CSV on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.share': {
    label: 'Get link in the Quiz rubric builder Share menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-rubric.share-plc': {
    label: 'Share with PLC in the Quiz rubric builder Share menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-rubric.duplicate': {
    label: 'Make a copy in the Quiz rubric builder Settings menu',
    perWidgetType: true,
    creates: true,
    panel: true,
  },
  'quiz-rubric.share-link': {
    label: 'Rubric share link field on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.share-copy': {
    label: 'Copy rubric share link on the Quiz rubric builder',
    perWidgetType: true,
    panel: true,
  },
  'quiz-rubric.save-library': {
    label: 'Save to library on the Quiz rubric builder',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-rubric.attach': {
    label: 'Attach rubric to question on the Quiz rubric builder',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-rubric.detach': {
    label: 'Detach rubric on the Quiz rubric builder',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-monitor.back': {
    label: 'Back button in the Quiz monitor',
    perWidget: true,
  },
  'quiz-monitor.period-filter': {
    label: 'Class filter chip in the Quiz monitor',
    perField: true,
  },
  'quiz-monitor.menu-present': {
    label: 'Present to class item in the Quiz monitor menu',
    perWidget: true,
    panel: true,
  },
  'quiz-monitor.menu-mute-sounds': {
    label: 'Mute or unmute sounds item in the Quiz monitor menu',
    perWidget: true,
    panel: true,
  },
  'quiz-monitor.menu-show-join-code': {
    label: 'Join code button in the Quiz monitor',
    perWidget: true,
  },
  'quiz-monitor.menu-question-results': {
    label: 'Question results button in the Quiz monitor',
    perWidget: true,
  },
  'quiz-monitor.grade': {
    label: 'Grade button in the Quiz monitor',
    perWidget: true,
  },
  'quiz-monitor.menu-settings': {
    label: 'Quiz settings button in the Quiz monitor',
    perWidget: true,
  },
  'quiz-monitor.roster-row-actions': {
    label: 'Student actions button in the Quiz monitor roster',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-open-part': {
    label: 'Open Part item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.open-part': {
    label: 'Open Part button in the Quiz monitor',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.open-part-period': {
    label: 'Class choice in the Quiz monitor Open Part menu',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'quiz-monitor-open-part-period',
  },
  'quiz-monitor.student-start': {
    label:
      'Start item in the Quiz monitor student menu, for a student who waits for an adult',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-let-in': {
    label: 'Let in now item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-set-time': {
    label: 'Schedule for later item in the Quiz monitor student menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-monitor.student-schedule': {
    label: 'Schedule button on an absent student, in the Quiz monitor roster',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-mark-absent': {
    label:
      'Absent button on a student who has not joined, in the Quiz monitor roster',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-unlock-attempt': {
    label: 'Unlock attempt item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-reopen': {
    label: 'Reopen item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-submit': {
    label: 'Submit for student item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-release-paper': {
    label: 'Let student rejoin item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-allow-any-browser': {
    label: 'Allow any browser item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-unlock-results': {
    label: 'Unlock results item in the Quiz monitor student menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.student-print-copy': {
    label: 'Print paper copy item in the Quiz monitor student menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-monitor.student-pause': {
    label: 'Pause button on a working student in the Quiz monitor roster',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-resume': {
    label: 'Resume button on a paused student in the Quiz monitor roster',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-delete-attempt': {
    label:
      'Delete attempt row in the Quiz monitor student menu; opens the attempts side menu',
    perWidgetType: true,
    persists: true,
    panel: true,
    sideMenu: true,
  },
  'quiz-monitor.student-delete-attempt-pick': {
    label: 'One attempt in the Delete attempt side menu of the Quiz monitor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-monitor.student-remove': {
    label: 'Remove student item in the Quiz monitor student menu',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'quiz-monitor.roster-sort': {
    label: 'Sort students select in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.roster-filter': {
    label: 'Filter students select in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.live-view': {
    label: 'Live view button on a student in the Quiz monitor roster',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-monitor.student-name': {
    label: 'Student name in the Quiz monitor roster, which opens Live view',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'quiz-monitor-roster',
  },
  'quiz-live-view.previous': {
    label: 'Previous student button in Quiz Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-live-view.next': {
    label: 'Next student button in Quiz Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-live-view.close': {
    label: 'Close button in Quiz Live view',
    perWidgetType: true,
    panel: true,
  },
  'quiz-live-view.tell-student': {
    label: 'Notify student when viewing switch in Quiz Live view',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-live-view.nudge-note': {
    label: 'Nudge note select in Quiz Live view',
    perWidgetType: true,
    panel: true,
  },
  'quiz-live-view.nudge': {
    label: 'Nudge button in Quiz Live view',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-live-view.screenshot': {
    label: 'Screenshot button in Quiz Live view',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.clear-hand': {
    label: 'Clear raised hand button in the Quiz monitor roster',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-clear-hand',
  },
  'quiz-monitor.period-class-picker': {
    label: 'Class picker select in the Quiz monitor',
    perWidgetType: true,
  },
  'quiz-monitor.period-more-time': {
    label: 'More time button in the Quiz monitor',
    perWidgetType: true,
  },
  'quiz-monitor.period-chip': {
    label: 'Class start or pause chip in the Quiz monitor',
    perField: true,
    persists: true,
  },
  'quiz-monitor.period-time-left': {
    label: 'Class time-left button in the Quiz monitor',
    perField: true,
  },
  'quiz-monitor.period-extend-option': {
    label: 'Extend time option in the Quiz monitor class menu',
    perField: true,
    persists: true,
    panel: true,
  },
  'quiz-monitor.settings-scoreboard-display': {
    label: 'Scoreboard display select in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-scoreboard-scoring': {
    label: 'Scoreboard scoring select in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.status-bucket': {
    label: 'Student status bucket button in the Quiz monitor',
    perField: true,
  },
  'quiz-monitor.question-result': {
    label: 'Question result row in the Quiz monitor',
    perField: true,
    rows: true,
    rowList: 'quiz-monitor-question-result',
  },
  'quiz-monitor.copy-join-link': {
    label: 'Copy join link button in the Quiz monitor',
    perWidgetType: true,
  },
  'quiz-monitor.open-join-link': {
    label: 'Preview join link in the Quiz monitor',
    perWidgetType: true,
  },
  'quiz-present.names': {
    label: 'Names toggle in the Quiz presentation controls',
    perWidgetType: true,
  },
  'quiz-present.play-media': {
    label: 'Play media button in the Quiz presentation controls',
    perWidgetType: true,
  },
  'quiz-present.pause-media': {
    label: 'Pause media button in the Quiz presentation controls',
    perWidgetType: true,
  },
  'quiz-present.close': {
    label: 'Close presentation button in the Quiz presentation controls',
    perWidgetType: true,
  },
  'quiz-present.pause-message': {
    label: 'Pause message input in the Quiz presentation controls',
    perWidgetType: true,
  },
  'quiz-monitor.roster-scores': {
    label: 'Scores toggle chip in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.roster-tab-warnings': {
    label: 'Tab warnings toggle chip in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.roster-board-view': {
    label: 'Board view toggle chip in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.roster-proficiency': {
    label: 'Proficiency colors toggle chip in the Quiz monitor roster',
    perWidgetType: true,
  },
  'quiz-monitor.settings-board-view': {
    label: 'Board view switch in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-tab-warnings': {
    label: 'Tab warnings switch in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-podium': {
    label: 'Podium between questions switch in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-answer-reveal': {
    label: 'Answer reveal on board switch in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-scoreboard-sync': {
    label: 'Sync to scoreboard widget switch in the Quiz monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.settings-scoreboard-edit-connection': {
    label:
      'Edit connection button for the connected Scoreboard in the Review monitor settings',
    perWidgetType: true,
  },
  'quiz-monitor.period-start': {
    label: 'Start button for the picked class in the Quiz monitor',
    perWidgetType: true,
    persists: true,
  },
  'quiz-monitor.period-pause': {
    label: 'Pause button for the picked class in the Quiz monitor',
    perWidgetType: true,
    persists: true,
  },
  'quiz-monitor.class-resume': {
    label: 'Resume button for the picked class in the Quiz monitor',
    perWidgetType: true,
    persists: true,
  },
  'quiz-monitor.class-close': {
    label: 'Close button for the picked class in the Quiz monitor',
    perWidgetType: true,
    persists: true,
  },
  'quiz-monitor.class-reopen': {
    label: 'Reopen button for the picked class in the Quiz monitor',
    perWidgetType: true,
    persists: true,
  },
  'quiz-monitor.period-extend': {
    label: 'Extend time option in the Quiz monitor More time menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'review-start.gamification': {
    label: 'Gamification section header in the Start review dialog',
    panel: true,
  },
  'quiz-library.bulk-merge': {
    label: 'Merge button in the Quiz library bulk action bar',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
  },
  'quiz-library.bulk-share-plc': {
    label: 'Share with PLC button in the Quiz library bulk action bar',
    perWidgetType: true,
    persists: true,
  },
  'quiz-banks.bulk-share-plc': {
    label: 'Share with PLC button in the Quiz banks bulk action bar',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-import.paper-text-retry-with-ai': {
    label: 'Try again with AI link in the Quiz paper question text dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-results.student-view-as': {
    label: 'View as student button on a student row in the Quiz results',
    perField: true,
  },
  'quiz-library.language-preview-voice': {
    label: 'Preview voice button in the Quiz language settings',
    perWidgetType: true,
    panel: true,
  },
  'quiz-settings.focus-mode': {
    label: 'Focus mode toggle in the Quiz assignment settings',
    perWidgetType: true,
    panel: true,
  },
  'quiz-settings.block-copy-paste': {
    label: 'Block copy and paste toggle in the Quiz assignment settings',
    perWidgetType: true,
    panel: true,
  },
  'quiz-settings.shuffle-questions': {
    label: 'Shuffle questions toggle in the Quiz assignment settings',
    perWidgetType: true,
    panel: true,
  },
  'quiz-settings.shuffle-answers': {
    label: 'Shuffle answer options toggle in the Quiz assignment settings',
    perWidgetType: true,
    panel: true,
  },
  'widget-settings.calendar.building-sync': {
    label: 'Building sync toggle in Calendar settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.calendar.instructions': {
    label: 'Instructions help button in Calendar settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.calendar.connect-google': {
    label: 'Connect Google button in Calendar settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.calendar.add-calendar': {
    label: 'Add calendar button in Calendar settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.calendar.calendar-id': {
    label: 'Calendar ID box in Calendar settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.checklist.paste': {
    label: 'Add pasted tasks button in Checklist settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.checklist.import-routine': {
    label: 'Import routine button in Checklist settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.checklist.import-text': {
    label: 'Import text button in Checklist settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.concept-web.clear-all': {
    label: 'Clear all button in Concept Web settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.custom-widget.save-settings': {
    label: 'Save settings button in Custom Widget settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.expectations.sound-sync': {
    label: 'Sync with Sound widget toggle in Expectations settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.graphic-organizer.template': {
    label: 'Template selector in Graphic Organizer settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.guided-learning.library': {
    label: 'Go to library button in Guided Learning settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.hotspot-image.upload': {
    label: 'Upload/replace image button in Hotspot Image settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.hotspot-image.save-library': {
    label: 'Save to library button in Hotspot Image settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.instructional-routines.switch-routine': {
    label: 'Switch routine button in Instructional Routines settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.title': {
    label: 'Title input in Materials settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.add-material': {
    label: 'Add material button in Materials settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.toggle-all': {
    label: 'Select/deselect all button in Materials settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.show-hidden': {
    label: 'Show hidden materials button in Materials settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.form-name': {
    label: 'Name input in the Materials new or edit material form',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.form-icon-search': {
    label: 'Icon search box in the Materials new or edit material form',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.form-save': {
    label: 'Save button in the Materials new or edit material form',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.form-cancel': {
    label: 'Cancel button in the Materials new or edit material form',
    perWidget: true,
    panel: true,
  },
  'widget-settings.materials.form-delete': {
    label: 'Delete button in the Materials custom material form',
    perWidget: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'widget-settings.music.sync-time-tool': {
    label: 'Sync with Time Tool toggle in Music settings',
    perWidget: true,
    panel: true,
  },
  'scoreboard.add-point': {
    label: 'Add a point for a team in Scoreboard',
    perField: true,
  },
  'scoreboard.remove-point': {
    label: 'Remove a point for a team in Scoreboard',
    perField: true,
  },
  'scoreboard.team-name': {
    label: 'Team name in Scoreboard, renames the team',
    perField: true,
  },
  'scoreboard.more-amounts': {
    label: 'Team score in Scoreboard, opens more amounts',
    perField: true,
  },
  'scoreboard.add-point-amount': {
    label: 'Second or third point button for a team in Scoreboard',
    perField: true,
  },
  'scoreboard.undo': {
    label: 'Undo button in Scoreboard',
    perWidget: true,
  },
  'scoreboard.history': {
    label: 'History button in Scoreboard',
    perWidget: true,
  },
  'widget-settings.pdf.switch-document': {
    label: 'Switch document button in PDF settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.projects.library': {
    label: 'Go to library button in Projects settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.qr.url': {
    label: 'Destination URL input in QR settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.qr.sync-text': {
    label: 'Sync with Text widget toggle in QR settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.recess-gear.linked-weather': {
    label: 'Linked Weather widget select in Recess Gear settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.import-roster': {
    label: 'Import from roster button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.import-class': {
    label: 'Class to import from in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.ai-draft': {
    label: 'AI draft section in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.delete-question': {
    label: 'Delete question button in Poll settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.poll.add-question': {
    label: 'Add question button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.select-question': {
    label: 'Question chip list in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.question-text': {
    label: 'Question text input in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.add-option': {
    label: 'Add option button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.reset': {
    label: 'Reset poll button in Poll settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.poll.question-type': {
    label: 'Question type menu in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.scale-size': {
    label: 'Rating scale size menu in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.hide-results': {
    label: 'Hide results until revealed switch in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.export-csv': {
    label: 'Export CSV button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.save-poll': {
    label: 'Save poll button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.saved-polls': {
    label: 'Saved polls list in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.copy-link': {
    label: 'Copy link button in Poll settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.stop-voting': {
    label: 'Stop voting button in Poll settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.start-voting': {
    label: 'Start voting button in Poll settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.resume': {
    label: 'Resume voting button in Poll settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.start-fresh': {
    label: 'Start fresh button in Poll settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.poll.resume-cancel': {
    label: 'Cancel link on the Poll resume prompt',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.save-drive': {
    label: 'Save to Drive button in Reveal Grid settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.share': {
    label: 'Share URL button in Reveal Grid settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.load-set': {
    label: 'Load existing set select in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.paste': {
    label: 'Paste from sheet button in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.upload-csv': {
    label: 'Upload CSV button in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.generator': {
    label: 'Generator button in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.paste-data': {
    label: 'Paste box in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'reveal-grid.add-cards': {
    label: 'Add cards button on an empty Reveal Grid',
    perWidget: true,
  },
  'reveal-grid.start-over': {
    label: 'Start over button in Reveal Grid memory mode',
    perWidget: true,
    destructive: true,
    requires: 'widget-restored',
  },
  'widget-settings.reveal-grid.add-pasted': {
    label: 'Add pasted cards button in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.reveal-grid.add-card': {
    label: 'Add card button in Reveal Grid settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.import-calendar': {
    label: "Import today's events button in Schedule settings",
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.add-schedule': {
    label: 'Add schedule button in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.select-schedule': {
    label: 'Schedule tab list in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.schedule-name': {
    label: 'Schedule name input in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.new-schedule': {
    label: 'New schedule button in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.delete-schedule': {
    label: 'Delete schedule button in Schedule settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.schedule.select-day': {
    label: 'Day picker in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.sort-events': {
    label: 'Sort events button in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.add-event': {
    label: 'Add event button in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.add-event-today': {
    label: 'Add today-only event button in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.schedule.building-schedules': {
    label: 'Building schedules toggle in Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.confirm-reset': {
    label: 'Yes button on the Scoreboard reset prompt',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.scoreboard.cancel-reset': {
    label: 'No button on the Scoreboard reset prompt',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.import-random-groups': {
    label: 'Import random groups button in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.edit-connection': {
    label: 'Edit connection button in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.use-group-names': {
    label: 'Use group names checkbox in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.import-class-groups': {
    label: 'Import class groups button in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.import-class': {
    label: 'Class to import groups from in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.resync-members': {
    label: 'Resync members button in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.add-team': {
    label: 'Add team button in Scoreboard settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.scoreboard.reset-scores': {
    label: 'Reset all scores button in Scoreboard settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'sound.summary': {
    label: 'Summary button on the Sound widget',
    perWidget: true,
  },
  'sound.clear-summary': {
    label: 'Clear summary button in the Sound widget summary',
    perWidget: true,
    destructive: true,
  },
  'sound.close-summary': {
    label: 'Close summary button in the Sound widget summary',
    perWidget: true,
  },
  'sound.restart-goal': {
    label: 'Restart quiet time goal button on the Sound widget',
    perWidget: true,
    destructive: true,
  },
  'widget-settings.sound.goal-team': {
    label: 'Scoreboard team menu for the quiet time goal in Sound settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.sound.calibrate': {
    label: 'Calibrate button in Sound settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.sound.reset-calibration': {
    label: 'Reset calibration button in Sound settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.specialist-schedule.cancel-edit': {
    label: 'Cancel edit button in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.activity-input': {
    label: 'Activity text input in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.start-time': {
    label: 'Start time input in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.end-time': {
    label: 'End time input in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.warn-minutes': {
    label: 'Warn before the end choice in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.warn-sound': {
    label: 'Warning sound choice in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.save-item': {
    label: 'Save item button in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.add-daily': {
    label: 'Add daily item button in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.add-weekly': {
    label: 'Add weekly item button in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.add-item': {
    label: 'Add item button in Specialist Schedule settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.starter-pack.pack-name': {
    label: 'Pack name input in Starter Pack settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.starter-pack.save-personal': {
    label: 'Save personal pack button in Starter Pack settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.starter-pack.save-global': {
    label: 'Save global pack button in Starter Pack settings',
    persists: true,
    perWidget: true,
    panel: true,
  },
  'widget-settings.stations.add-station': {
    label: 'Add station button in Stations settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.stations.import-class-groups': {
    label: 'Import class groups button in Stations settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.syntax-framer.content': {
    label: 'Content textarea in Syntax Framer settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.time-tool.mode': {
    label: 'Timer/stopwatch mode picker in Time Tool settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.time-tool.voice-level': {
    label: 'Voice level picker in Time Tool settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.time-tool.traffic-color': {
    label: 'Traffic color picker in Time Tool settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.time-tool.start-minutes': {
    label: 'Starting length minutes in Time Tool settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.time-tool.start-seconds': {
    label: 'Starting length seconds in Time Tool settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.time-tool.start-clear': {
    label: 'Use school default button for the timer starting length',
    perWidget: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'widget-settings.weather.show-feels-like': {
    label: 'Show feels-like toggle in Weather settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.weather.sync-station': {
    label: 'Sync station button in Weather settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.weather.sync-city': {
    label: 'Sync city button in Weather settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.random.group-count': {
    label: 'Group count slider in Random Picker settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.random.import-class': {
    label: 'Import class button in Random Picker settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.random.clear-names': {
    label: 'Clear names button in Random Picker settings',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.random.save-as-groups': {
    label: 'Save as class groups button in Random Picker settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.random.send-stations': {
    label: 'Send to Stations button in Random Picker settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.random.names-connection': {
    label:
      'Edit connection button where Random Picker names come from Stations',
    perWidget: true,
    panel: true,
  },
  'widget-settings.random.send-projects': {
    label: 'Send to Projects button in Random Picker settings',
    perWidget: true,
    panel: true,
  },
  'annotate.pen-color': {
    label: 'Pen color preset swatch in the pen color picker',
    perField: true,
    panel: true,
  },
  'roster-editor.name': {
    label: 'Class name input in the roster editor',
    panel: true,
  },
  'roster-editor.add-student': {
    label: 'Add Student button in the roster editor',
    panel: true,
  },
  'roster-editor.save': {
    label:
      'Save button in the roster editor (an existing class shows its Saved status here instead)',
    persists: true,
    panel: true,
  },
  'roster-editor.row': {
    label: 'A student row in the roster editor',
    perField: true,
    panel: true,
  },
  'roster-editor.remove-student': {
    label: 'Remove student button on a roster editor row',
    perField: true,
    panel: true,
    destructive: true,
  },
  'roster-editor.tab': {
    label: 'Students, Groups or Accommodations tab in the roster editor',
    perField: true,
    panel: true,
  },
  'roster-groups.list': {
    label: 'List of groups on the Groups tab',
    panel: true,
  },
  'roster-groups.row': {
    label: 'A group row on the Groups tab',
    perField: true,
    panel: true,
  },
  'roster-groups.edit': {
    label: 'Edit button on a group row',
    perField: true,
    panel: true,
  },
  'roster-groups.remove': {
    label: 'Remove group button on a group row',
    perField: true,
    panel: true,
    destructive: true,
  },
  'roster-groups.new': {
    label: 'New group button on the Groups tab',
    panel: true,
  },
  'roster-groups.split': {
    label: 'Split class button at the bottom of the Groups tab',
    panel: true,
  },
  'roster-groups.print': {
    label: 'Print schedule button at the bottom of the Groups tab',
    panel: true,
  },
  'roster-groups.split-count': {
    label: 'Number of groups box in the Split class form',
    panel: true,
  },
  'roster-groups.split-name': {
    label: 'Group name box in the Split class form',
    panel: true,
  },
  'roster-groups.split-cancel': {
    label: 'Cancel button in the Split class form',
    panel: true,
  },
  'roster-groups.split-create': {
    label: 'Create groups button in the Split class form',
    panel: true,
  },
  'roster-groups.back': {
    label: 'All groups button at the top of a group page',
    panel: true,
  },
  'roster-groups.name': {
    label: 'Group name box on a group page',
    panel: true,
  },
  'roster-groups.delete': {
    label: 'Delete group button on a group page',
    panel: true,
    destructive: true,
  },
  'roster-groups.search': {
    label: 'Search students box on a group page',
    panel: true,
  },
  'roster-groups.student': {
    label: 'Student checkbox on a group page',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'roster-groups-student',
  },
  'roster-groups.select-all': {
    label: 'Select all students button on a group page',
    panel: true,
  },
  'roster-groups.clear': {
    label: 'Clear students button on a group page',
    panel: true,
  },
  'roster-groups.show-in-widgets': {
    label: 'Show in widgets switch on a group page',
    panel: true,
  },
  'roster-groups.done': {
    label: 'Done button at the bottom of a group page',
    panel: true,
  },
  'roster-accommodations.list': {
    label: 'List of students on the Accommodations tab',
    panel: true,
  },
  'roster-accommodations.edit': {
    label: 'Edit button on a student row on the Accommodations tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'roster-accommodations-edit',
  },
  'roster-accommodations.back': {
    label: 'All students button at the top of a student accommodations page',
    panel: true,
  },
  'roster-accommodations.done': {
    label: 'Done button at the bottom of a student accommodations page',
    panel: true,
  },
  'group-wizard.icon-search': {
    label: 'Search icons box on a group page',
    panel: true,
  },
  'group-wizard.icon': {
    label: 'Icon button on a group page',
    perField: true,
    panel: true,
  },
  'group-wizard.color': {
    label: 'Color swatch on a group page',
    perField: true,
    panel: true,
  },
  'group-wizard.preview': {
    label: 'Reminder preview on a group page',
    panel: true,
  },
  'group-wizard.day': {
    label: 'Weekday button in a group page Schedule section',
    perField: true,
    panel: true,
  },
  'group-wizard.alert-time': {
    label: 'Alert time box on a group page',
    perField: true,
    panel: true,
  },
  'group-wizard.alert-lead': {
    label: 'Pops up dropdown on a group page',
    perField: true,
    panel: true,
  },
  'group-wizard.alert-remove': {
    label: 'Remove time button on a group page',
    perField: true,
    panel: true,
  },
  'group-wizard.add-alert': {
    label: 'Add another time button on a group page',
    panel: true,
  },
  'group-wizard.repeat': {
    label: 'Repeats dropdown on a group page',
    panel: true,
  },
  'group-wizard.start-date': {
    label: 'Starting date box on a group page',
    panel: true,
  },
  'group-wizard.on-board': {
    label: 'Reminder on the board switch on a group page',
    panel: true,
  },
  'group-wizard.sound': {
    label: 'Sound dropdown on a group page',
    panel: true,
  },
  'group-wizard.play-sound': {
    label: 'Play sound button on a group page',
    panel: true,
  },
  'group-wizard.snooze': {
    label: 'Snooze dropdown on a group page',
    panel: true,
  },
  'group-wizard.show-name': {
    label: 'Show group name switch on a group page',
    panel: true,
  },
  'group-wizard.show-time': {
    label: 'Show time switch on a group page',
    panel: true,
  },
  'group-wizard.show-message': {
    label: 'Show a message switch on a group page',
    panel: true,
  },
  'group-wizard.message': {
    label: 'Message box on a group page',
    panel: true,
  },
  'group-wizard.email-alert': {
    label: 'Email alert switch on a group page',
    panel: true,
  },
  'group-wizard.email-message': {
    label: 'Email message box on a group page',
    panel: true,
  },
  'classlink-import.class-row': {
    label: 'A ClassLink class row in the ClassLink import dialog',
    perField: true,
    panel: true,
  },
  'classlink-import.import': {
    label: 'Import/Merge button on a ClassLink class row',
    persists: true,
    perField: true,
    panel: true,
  },
  'schoology-link.section-row': {
    label: 'A Schoology section row in the Link Schoology dialog',
    perField: true,
    panel: true,
  },
  'schoology-link.link': {
    label: 'Link button on a Schoology section row',
    persists: true,
    perField: true,
    panel: true,
  },
  'schoology-link.find': {
    label: 'Find my Schoology courses button in the Link Schoology dialog',
    panel: true,
  },
  'schoology-link.found-row': {
    label: 'Checkbox on a found Schoology course row',
    perField: true,
    panel: true,
  },
  'schoology-link.link-selected': {
    label: 'Link selected button for found Schoology courses',
    persists: true,
    panel: true,
  },
  'schoology-link.unlink': {
    label: 'Unlink button on a linked Schoology course',
    perField: true,
    panel: true,
  },
  'schoology-link.cancel': {
    label: 'Done/close button in the Link Schoology dialog',
    panel: true,
  },
  'widget-settings.poll.scale-label': {
    label: 'Rating scale end label in Poll settings',
    perField: true,
    panel: true,
  },
  'widget-settings.poll.correct-option': {
    label: 'Mark an option as the correct answer in Poll settings',
    perField: true,
    panel: true,
  },
  'widget-settings.poll.delete-option': {
    label: 'Delete an option in Poll settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.reveal-grid.toggle-card': {
    label: 'Expand/collapse a card row in Reveal Grid settings',
    perField: true,
    panel: true,
  },
  'widget-settings.reveal-grid.delete-card': {
    label: 'Delete a card in Reveal Grid settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.reveal-grid.front': {
    label: 'Front content input for a card in Reveal Grid settings',
    perField: true,
    panel: true,
  },
  'widget-settings.reveal-grid.back': {
    label: 'Back content input for a card in Reveal Grid settings',
    perField: true,
    panel: true,
  },
  'widget-settings.schedule.copy-building-schedule': {
    label: 'Copy a building schedule to my schedules in Schedule settings',
    perField: true,
    panel: true,
  },
  'widget-settings.schedule.delete-event': {
    label: 'Delete an event row in Schedule settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.scoreboard.team-name': {
    label: 'Team name input in Scoreboard settings',
    perField: true,
    panel: true,
  },
  'widget-settings.scoreboard.delete-team': {
    label: 'Delete a team in Scoreboard settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.specialist-schedule.select-activity': {
    label: 'Preset activity chip in Specialist Schedule settings',
    perField: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.select-cycle-day': {
    label: 'Cycle day picker button in Specialist Schedule settings',
    perField: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.edit-item': {
    label: 'Edit an item row in Specialist Schedule settings',
    perField: true,
    panel: true,
  },
  'widget-settings.specialist-schedule.delete-item': {
    label: 'Delete an item row in Specialist Schedule settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.stations.move-up': {
    label: 'Move a station up in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.move-down': {
    label: 'Move a station down in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.edit-station': {
    label: 'Expand/collapse a station editor in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.delete-station': {
    label: 'Delete a station in Stations settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.stations.load-preset': {
    label: 'Load a saved station preset in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.toggle-lock-group': {
    label: 'Keep a class group together checkbox in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.title': {
    label: 'Station title box in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.description': {
    label: 'Station description box in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.max-students': {
    label: 'Station max students box in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.custom-color': {
    label: 'Station custom color picker in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.icon-tab': {
    label: 'Icon tab of a station in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.image-tab': {
    label: 'Image tab of a station in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.icon-search': {
    label: 'Icon search box of a station in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.upload-image': {
    label: 'Upload image button of a station in Stations settings',
    perField: true,
    panel: true,
  },
  'widget-settings.stations.remove-image': {
    label: 'Remove image button of a station in Stations settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.stations.clear-icon': {
    label: 'Clear icon button of a station in Stations settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.stations.save-preset': {
    label: 'Save current preset button in Stations settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.stations.delete-preset': {
    label: 'Delete a saved station preset in Stations settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.stations.use-group-names': {
    label: 'Use group names as titles checkbox in Stations settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.stations.send-to-random': {
    label: 'Send to Random Picker button in Stations settings',
    perWidget: true,
    panel: true,
  },
  'stations.reset-station': {
    label: 'Reset students in one station button in Stations',
    perField: true,
    destructive: true,
  },
  'widget-settings.weather.source': {
    label: 'Weather source button in Weather settings',
    perField: true,
    panel: true,
  },
  'widget-settings.weather.city': {
    label: 'City or ZIP box in Weather settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.weather.use-location': {
    label: 'Use my location button in Weather settings',
    perWidget: true,
    panel: true,
  },
  'webcam.download-photo': {
    label: 'Download a photo button in the Webcam gallery',
    perField: true,
  },
  'webcam.delete-photo': {
    label: 'Delete a photo button in the Webcam gallery',
    perField: true,
    destructive: true,
  },
  'widget-settings.soundboard.toggle-sound': {
    label: 'Toggle a sound on or off in Soundboard settings',
    perField: true,
    panel: true,
  },
  'activity-wall-editor.layout-picker': {
    label: 'Layout picker in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.submission-types': {
    label: 'Submission types group in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.appearance': {
    label: 'Appearance picker in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.moderation': {
    label: 'Require moderation toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.guests': {
    label: 'Allow guests toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.show-names': {
    label: 'Show names toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.student-view': {
    label: 'Students can see posts toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.likes': {
    label: 'Allow likes toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.comments': {
    label: 'Allow comments toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.replies': {
    label: 'Allow comment replies toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.max-posts': {
    label: 'Max posts per student group in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.allow-edit': {
    label: 'Students may edit their posts toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.allow-delete': {
    label: 'Students may delete their posts toggle in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.save': {
    label: 'Save wall button in the Activity Wall editor',
    persists: true,
    sandboxed: true,
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.cancel': {
    label: 'Cancel button in the Activity Wall editor',
    perWidget: true,
    panel: true,
    closes: 'library.activity-wall.editor',
  },
  'activity-wall-editor.back': {
    label: 'Back button on the Activity Wall editor page in the Library page',
    panel: true,
    closes: 'library.activity-wall.editor',
  },
  'library-shell.new': {
    label: 'Primary create/import button in a library shell header',
    perWidgetType: true,
  },
  'library-shell.secondary-action': {
    label: 'Secondary header action button in a library shell',
    perField: true,
  },
  'library-shell.search': {
    label: 'Search box in a library toolbar',
    perWidgetType: true,
  },
  'library-shell.sort': {
    label: 'Sort select in a library toolbar',
    perWidgetType: true,
  },
  'library-shell.filter': {
    label: 'Filter dropdown in a library toolbar',
    perField: true,
  },
  'library-shell.card-open': {
    label: 'Library item card body (open)',
    perField: true,
    rows: true,
    rowList: 'library-cards',
  },
  'library-shell.card-primary-action': {
    label: 'Primary action button on a library item card',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'library-cards',
  },
  'library-shell.card-secondary-action': {
    label: 'Secondary primary action button on a library item card',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'library-cards',
  },
  'library-shell.card-icon-action': {
    label: 'Icon-only quick action button on a library item card',
    persists: true,
    perField: true,
    rowList: 'library-cards',
  },
  'library-shell.card-menu': {
    label: 'Kebab menu button on a library item card',
    perField: true,
    rows: true,
    rowList: 'library-cards',
  },
  'library-shell.card-menu-item': {
    label: 'Item inside a library item card kebab menu',
    persists: true,
    perField: true,
    panel: true,
    rowList: 'library-cards',
  },
  'library-shell.card-side-menu': {
    label: 'Row in a library item card menu that opens a side menu',
    perField: true,
    panel: true,
    sideMenu: true,
    rowList: 'library-cards',
  },
  'library-shell.card-side-menu-item': {
    label: 'Item in a side menu of a library item card menu',
    persists: true,
    perField: true,
    panel: true,
    rowList: 'library-cards',
  },
  'library-shell.archive-primary-action': {
    label:
      'Primary action button on an assignment row (In Progress or Archive tab)',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.archive-open': {
    label: 'Assignment name on an assignment row (In Progress or Archive tab)',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.archive-menu': {
    label:
      'Kebab menu button on an assignment row (In Progress or Archive tab)',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.archive-menu-item': {
    label: 'Item inside an assignment row kebab menu',
    persists: true,
    perField: true,
    panel: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-classes': {
    label: 'Details arrow on an Assigned tab row; shows each class',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-class-action': {
    label:
      'Open, Pause, Resume, Close or Reopen for one class in an expanded Assigned row',
    persists: true,
    perField: true,
    panel: true,
    keyPattern: '[a-z-]+#(open|pause|resume|close|reopen|monitor)-[1-9]\\d*',
    keyHint: 'quiz#open-2 is Open for the second class in the open row',
  },
  'library-shell.assigned-done-section': {
    label: 'Finished section header on the Assigned tab',
    perField: true,
  },
  'library-shell.assigned-left-open-close': {
    label: 'Close on a class left open flag at the top of the Assigned tab',
    persists: true,
    perField: true,
    rows: true,
  },
  'library-shell.assigned-left-open-leave': {
    label:
      'Leave open on a class left open flag at the top of the Assigned tab',
    persists: true,
    perField: true,
    rows: true,
  },
  'library-shell.assigned-close-all': {
    label: 'Closed, in an Assigned row status menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-menu-settings': {
    label: 'Settings, in an Assigned row menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-move-to-done': {
    label: 'Move to Finished, in an Assigned row menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-schedule-later': {
    label: 'Schedule for later, in a closed Assigned row menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-reopen': {
    label: 'Reopen, in an Assigned row status menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-status': {
    label: 'Status chip on an Assigned tab row; opens Open, Paused and Closed',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-status-option': {
    label: 'Open, Paused or Closed in an Assigned row status menu',
    persists: true,
    perField: true,
    panel: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-publish': {
    label:
      'Scores chip on an Assigned tab row; publishes or unpublishes scores',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-publish-option': {
    label: 'Published or Not published in an Assigned row scores menu',
    persists: true,
    perField: true,
    panel: true,
    rowList: 'assignment-rows',
  },
  'assigned-reopen.class': {
    label: 'Class picker in the Reopen dialog of an Assigned row',
    panel: true,
  },
  'assigned-reopen.who': {
    label: 'Everyone or only chosen students, in the Reopen dialog',
    panel: true,
  },
  'assigned-reopen.cancel': {
    label: 'Cancel button in the Reopen dialog of an Assigned row',
    panel: true,
  },
  'assigned-reopen.confirm': {
    label: 'Reopen button in the Reopen dialog of an Assigned row',
    panel: true,
    persists: true,
  },
  'library-shell.assigned-merge': {
    label:
      'Merge in an Assigned row menu, for finished assignments of the same quiz',
    panel: true,
  },
  'assigned-merge.pick': {
    label:
      'A result to keep for one student, in the Merge dialog of the Assigned tab',
    perField: true,
    panel: true,
  },
  'assigned-merge.cancel': {
    label: 'Cancel or Close button in the Merge dialog of the Assigned tab',
    panel: true,
  },
  'assigned-merge.confirm': {
    label: 'Merge button in the Merge dialog of the Assigned tab',
    panel: true,
    persists: true,
  },
  'library-shell.assigned-results': {
    label: 'Results in an expanded Assigned row',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assignment-rows',
  },

  'library-shell.assigned-open-page': {
    label: 'Assignment on the Assigned tab; opens its classes',
    perField: true,
    rows: true,
  },
  'library-shell.assigned-back': {
    label: 'Back button on an assignment in the Assigned tab',
  },
  'library-shell.assigned-see-results': {
    label: 'Results item in an assignment’s More actions menu',
    panel: true,
  },
  'library-shell.assigned-schedule-students': {
    label: 'Schedule item in an assignment’s More actions menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-pause-class': {
    label: 'Pause item in an assignment’s More actions menu',
    persists: true,
    panel: true,
  },
  'library-shell.monitor-class-close': {
    label: 'Close button for the picked class in a monitor',
    persists: true,
  },
  'library-shell.assigned-class-main': {
    label: 'Monitor, Grade or Publish scores button on an assignment',
    persists: true,
    perField: true,
    rows: true,
  },
  'library-shell.assigned-class-start': {
    label: 'Open or Resume button on one class of an assignment',
    persists: true,
    perField: true,
    rows: true,
  },
  'library-shell.assigned-class-close': {
    label: 'Close item in an assignment’s More actions menu',
    persists: true,
    panel: true,
  },
  'library-shell.assigned-quiz-menu': {
    label: 'More actions menu for the quiz picked on the Assigned tab',
  },
  'library-shell.assigned-held-toggle': {
    label: 'Scheduled for later count on an Assigned row; shows their times',
    perField: true,
    rows: true,
    rowList: 'assignment-rows',
  },

  'library-shell.assigned-library-link': {
    label: 'Link on an assigned Library item that opens its assignment page',
    perField: true,
    rows: true,
    rowList: 'library-cards',
  },
  'library-shell.assigned-search': {
    label: 'Search box above the Assigned tab list',
  },
  'library-shell.assigned-filter-class': {
    label: 'Class filter above the Assigned tab list',
  },
  'library-shell.assigned-filter-status': {
    label: 'Status filter above the Assigned tab list',
  },
  'library-shell.assigned-filter-clear': {
    label: 'Clear, beside the Assigned tab filters',
  },
  'library-shell.assigned-select': {
    label: 'Select on the Assigned tab; starts picking several assignments',
  },
  'library-shell.assigned-select-row': {
    label: 'Checkbox on an Assigned row while picking several assignments',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'assignment-rows',
  },
  'library-shell.assigned-select-all': {
    label: 'Select all box in the Assigned tab selection bar',
    panel: true,
  },
  'library-shell.assigned-bulk-action': {
    label:
      'Close, Move to Finished or Delete in the Assigned tab selection bar',
    persists: true,
    destructive: true,
    perField: true,
    panel: true,
    keyPattern: '[a-z-]+#(close|move-to-done|publish|merge|delete)',
    keyHint: 'quiz#delete is Delete for the picked quizzes',
  },
  'library-shell.assigned-select-cancel': {
    label: 'Cancel in the Assigned tab selection bar',
    panel: true,
  },
  'widget-settings.calendar.remove-calendar': {
    label: 'Remove a personal calendar in Calendar settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.hotspot-image.load-library-item': {
    label: 'Load a saved hotspot set from the library',
    perField: true,
    panel: true,
  },
  'widget-settings.hotspot-image.delete-library-item': {
    label: 'Delete a saved hotspot set from the library',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.hotspot-image.delete-hotspot': {
    label: 'Delete a hotspot pin in Hotspot Image settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.hotspot-image.pin-title': {
    label: 'Pin title input for a hotspot in Hotspot Image settings',
    perField: true,
    panel: true,
  },
  'widget-settings.hotspot-image.detail-text': {
    label: 'Detail text input for a hotspot in Hotspot Image settings',
    perField: true,
    panel: true,
  },
  'widget-settings.hotspot-image.icon': {
    label: 'Icon radio group for a hotspot in Hotspot Image settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.title-font': {
    label: 'Title font option in Materials settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.select-item': {
    label: 'Select a material in Materials settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.edit-item': {
    label: 'Edit a teacher-created material in Materials settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.hide-item': {
    label: 'Hide a material in Materials settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.unhide-item': {
    label: 'Show a hidden material again in Materials settings',
    perField: true,
    panel: true,
  },
  'widget-settings.materials.form-icon': {
    label: 'Icon choice in the Materials new or edit material form',
    perField: true,
    panel: true,
    keyPattern: 'materials#[A-Z][A-Za-z0-9]*',
    keyHint: 'materials#Folder; the Lucide icon name as its tooltip shows it',
  },
  'widget-settings.materials.form-color': {
    label: 'Color swatch in the Materials new or edit material form',
    perField: true,
    panel: true,
    keyPattern: 'materials#row-([1-9]|10)',
    keyHint: 'materials#row-1 for the first swatch, left to right',
  },
  'materials.tray-item': {
    label:
      'Material tile in the tray of a selected Materials widget, which shows it on the board',
    perField: true,
    keyPattern: 'materials#row-[1-9]\\d*',
    keyHint:
      'materials#row-1 for the first tile; tiles follow the checked order in settings',
  },
  'widget-settings.music.source': {
    label: 'Source option (curated or Spotify) in Music settings',
    perField: true,
    panel: true,
  },
  'widget-settings.music.station': {
    label: 'Station choice in Music settings',
    perField: true,
    panel: true,
  },
  'widget-settings.music.my-song': {
    label: "One of the teacher's own songs in Music settings",
    perField: true,
    panel: true,
  },
  'widget-settings.music.my-song-remove': {
    label: "Remove button on one of the teacher's own songs in Music settings",
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'widget-settings.music.my-song-link': {
    label: 'YouTube link field for adding a song in Music settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.music.my-song-add': {
    label: 'Add button for a YouTube song in Music settings',
    perWidget: true,
    persists: true,
    panel: true,
  },
  'widget-settings.custom-widget.definition-input': {
    label: 'One admin-defined setting input in Custom Widget settings',
    perField: true,
    panel: true,
  },
  'widget-settings.random.locked-group': {
    label: 'Locked-group checkbox in Random Picker settings',
    perField: true,
    panel: true,
  },
  'classes.course-expand': {
    label: 'Show the classes in a linked Course in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.agenda-open': {
    label: 'Open the Agenda dialog for a class or Course in My Classes',
    panel: true,
  },
  'classes.agenda-done': {
    label: 'Done button in the Agenda dialog in My Classes',
    panel: true,
    closes: 'own',
  },
  'classes.agenda-change': {
    label: 'Change the Agenda deck in the Agenda dialog',
    panel: true,
  },
  'classes.agenda-paste': {
    label: 'Paste a Google Slides link for the Agenda deck',
    panel: true,
  },
  'classes.agenda-paste-use': {
    label: 'Use the pasted Google Slides link as the Agenda deck',
    persists: true,
    panel: true,
  },
  'classes.agenda-pick': {
    label: 'Select or change the Agenda Google Slides deck in My Classes',
    persists: true,
    panel: true,
  },
  'classes.agenda-open-deck': {
    label: 'Open the Agenda deck in Google Slides from My Classes',
    panel: true,
  },
  'classes.agenda-remove': {
    label: 'Remove the Agenda deck in My Classes',
    destructive: true,
    persists: true,
    panel: true,
  },
  'classes.agenda-fix-sharing': {
    label: 'Fix who can open the Agenda deck in My Classes',
    persists: true,
    panel: true,
  },
  'classes.agenda-copy-link': {
    label: 'Copy Class page link button in My Classes',
    panel: true,
  },
  'classes.agenda-link-add': {
    label: 'Add link button for a Course in My Classes',
    panel: true,
  },
  'classes.agenda-link-title': {
    label: 'Link title field for a Course in My Classes',
    panel: true,
  },
  'classes.agenda-link-url': {
    label: 'Link address field for a Course in My Classes',
    panel: true,
  },
  'classes.agenda-link-cancel': {
    label: 'Cancel adding a Course link in My Classes',
    panel: true,
  },
  'classes.agenda-link-save': {
    label: 'Save a new Course link in My Classes',
    persists: true,
    panel: true,
  },
  'classes.agenda-link-remove': {
    label: 'Remove a Course link in My Classes',
    destructive: true,
    persists: true,
    panel: true,
  },
  'classes.course-edit': {
    label: 'Edit Course button on a linked Course in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.course-actions': {
    label: 'Course actions menu on a linked Course in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.course-sync-classlink': {
    label: 'Sync with ClassLink for a whole Course in My Classes',
    persists: true,
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.course-view-student-page': {
    label: 'View Student Page for a Course in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.link-classes': {
    label: 'Link classes button in My Classes',
    panel: true,
  },
  'classes.course-suggestion-link': {
    label: 'Link button on a suggested Course in My Classes',
    persists: true,
    perField: true,
    panel: true,
    rows: true,
  },
  'classes.course-suggestion-dismiss': {
    label: 'Not now button on a suggested Course in My Classes',
    perField: true,
    panel: true,
    rows: true,
  },
  'classes.course-name': {
    label: 'Course name field when linking classes in My Classes',
    panel: true,
  },
  'classes.course-class': {
    label: 'Class checkbox when linking classes in My Classes',
    perField: true,
    panel: true,
    rows: true,
  },
  'classes.course-save': {
    label: 'Link or Save button when linking classes in My Classes',
    persists: true,
    panel: true,
  },
  'classes.course-cancel': {
    label: 'Cancel button when linking classes in My Classes',
    panel: true,
  },
  'classes.family-link-toggle': {
    label: 'Family link switch for a Course in My Classes',
    persists: true,
    panel: true,
  },
  'classes.family-link-copy': {
    label: 'Copy family link button for a Course in My Classes',
    panel: true,
  },
  'classes.family-link-deck-private': {
    label:
      'Stop sharing the deck outside Orono checkbox when turning off a family link',
    panel: true,
  },
  'classes.family-link-cancel': {
    label: 'Cancel button in the family link confirm',
    panel: true,
  },
  'classes.family-link-confirm': {
    label: 'Turn on or off button in the family link confirm',
    persists: true,
    panel: true,
  },
  'classes.edit-roster': {
    label: 'Edit class button in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.sync-classlink': {
    label: 'Sync with ClassLink button in My Classes',
    persists: true,
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.link-classroom': {
    label: 'Link to Google Classroom button in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.view-student-page': {
    label: 'View Student Page button in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.support-staff': {
    label: 'Support staff button in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.support-staff-note': {
    label: 'Support staff waiting or new line on a class in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'support-staff.staff-email': {
    label: 'Staff email box in the Support staff dialog',
    panel: true,
  },
  'support-staff.search': {
    label: 'Search students box in the Support staff dialog',
    panel: true,
  },
  'support-staff.add-staff': {
    label: 'Add support staff button in the Support staff dialog',
    panel: true,
  },
  'support-staff.cancel-add': {
    label: 'Cancel button for adding support staff in the Support staff dialog',
    panel: true,
  },
  'support-staff.change-staff': {
    label: 'Change staff member button in the Support staff dialog',
    panel: true,
  },
  'support-staff.student': {
    label: 'Student checkbox in the Support staff dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'support-staff-student',
  },
  'support-staff.save': {
    label: 'Add or Save button in the Support staff dialog',
    persists: true,
    panel: true,
  },
  'support-staff.cancel-edit': {
    label: 'Cancel button for editing students in the Support staff dialog',
    panel: true,
  },
  'support-staff.edit': {
    label: 'Edit students button on a staff row in the Support staff dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'support-staff',
  },
  'support-staff.remove': {
    label: 'Remove button on a staff row in the Support staff dialog',
    perField: true,
    panel: true,
    destructive: true,
    persists: true,
  },
  'support-staff.approve': {
    label: 'Approve button on a waiting staff row in the Support staff dialog',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'support-staff-waiting',
  },
  'support-staff.decline': {
    label: 'Decline button on a waiting staff row in the Support staff dialog',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'support-staff-waiting',
  },
  'support-staff.history': {
    label: 'Show history button in the Support staff dialog',
    panel: true,
  },
  'support-staff.done': {
    label: 'Done button in the Support staff dialog',
    panel: true,
    closes: 'own',
  },
  'classes.delete-roster': {
    label: 'Delete class button in My Classes',
    perField: true,
    panel: true,
    destructive: true,
  },
  'classes.row-actions': {
    label: 'Class actions menu in My Classes',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'classes',
  },
  'classes.classroom-course-row': {
    label: 'Course row in the Link to Google Classroom modal',
    perField: true,
    panel: true,
    rows: true,
  },
  'plcs.open-plc': {
    label: 'Open a team card in My Teams',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plcs',
  },
  'plcs.actions-menu': {
    label: 'Team actions kebab in My Teams',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plcs',
  },
  'plcs.edit-plc': {
    label: 'Edit/View PLC action in the PLC actions menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plcs',
  },
  'plcs.delete-plc': {
    label: 'Delete PLC action in the PLC actions menu',
    perField: true,
    panel: true,
    destructive: true,
  },
  'plcs.leave-plc': {
    label: 'Leave PLC action in the PLC actions menu',
    perField: true,
    panel: true,
    destructive: true,
  },
  'plc-edit.remove-member': {
    label: 'Remove member button in the PLC edit modal',
    perField: true,
    panel: true,
    destructive: true,
  },
  'plc-edit.revoke-invite': {
    label: 'Revoke invite button in the PLC edit modal',
    perField: true,
    panel: true,
    destructive: true,
  },
  'plc-invites.accept': {
    label: 'Accept button in the PLC invites modal',
    persists: true,
    perField: true,
    panel: true,
  },
  'plc-invites.decline': {
    label: 'Decline button in the PLC invites modal',
    perField: true,
    panel: true,
    destructive: true,
  },
  'plc-settings.gradebook-classes': {
    label: 'Use in my gradebook classes select in the PLC settings tab',
    persists: true,
  },
  'plc-members.invite-email': {
    label: 'Invite email field in the PLC members tab',
  },
  'plc-goals.close': {
    label: 'Close button in the PLC goal editor',
    panel: true,
  },
  'plc-notes.action-drag': {
    label: 'Drag handle button for an action item in PLC notes',
    perField: true,
    rows: true,
    rowList: 'plc-notes-action-rows',
  },
  'plc-notes.header-show-actions': {
    label: 'Show action items button in the PLC notes header',
  },
  'plc-assessments.drag': {
    label: 'Drag handle button for an assessment in the PLC assessments tab',
    perField: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'admin-plc.group-new': {
    label: 'Group new button in the PLC admin tools',
    persists: true,
  },
  'admin-plc.group-field': {
    label: 'Group field field in the PLC admin tools',
    perField: true,
    panel: true,
  },
  'admin-plc.group-reset': {
    label: 'Group reset button in the PLC admin tools',
    panel: true,
    destructive: true,
  },
  'admin-plc.group-create': {
    label: 'Group create button in the PLC admin tools',
    persists: true,
    panel: true,
  },
  'admin-plc.group-rename-input': {
    label: 'Group rename input field in the PLC admin tools',
    perField: true,
    panel: true,
  },
  'admin-plc.group-rename-save': {
    label: 'Group rename save button in the PLC admin tools',
    persists: true,
    perField: true,
    panel: true,
  },
  'admin-plc.group-rename-cancel': {
    label: 'Group rename cancel button in the PLC admin tools',
    perField: true,
    panel: true,
  },
  'admin-plc.group-auto-roster': {
    label: 'Group auto roster field in the PLC admin tools',
    persists: true,
    perField: true,
  },
  'admin-plc.group-sync': {
    label: 'Group sync button in the PLC admin tools',
    persists: true,
    perField: true,
  },
  'admin-plc.group-rename': {
    label: 'Group rename button in the PLC admin tools',
    persists: true,
    perField: true,
  },
  'admin-plc.group-members': {
    label: 'Group members button in the PLC admin tools',
    perField: true,
  },
  'admin-plc.group-delete': {
    label: 'Group delete button in the PLC admin tools',
    perField: true,
    destructive: true,
  },
  'admin-plc.member-role': {
    label: 'Member role select in the PLC admin tools',
    persists: true,
    perField: true,
  },
  'admin-plc.member-remove': {
    label: 'Member remove button in the PLC admin tools',
    perField: true,
    destructive: true,
  },
  'admin-plc.member-add-person': {
    label: 'Member add person select in the PLC admin tools',
  },
  'admin-plc.member-add-role': {
    label: 'Member add role select in the PLC admin tools',
    persists: true,
  },
  'admin-plc.member-add': {
    label: 'Member add button in the PLC admin tools',
    persists: true,
  },
  'admin-plc.recovery-members': {
    label: 'Recovery members button in the PLC admin tools',
    perField: true,
  },
  'admin-plc.recovery-reassign': {
    label: 'Recovery reassign button in the PLC admin tools',
    perField: true,
    rows: true,
  },
  'admin-plc.recovery-dissolve': {
    label: 'Recovery dissolve button in the PLC admin tools',
    perField: true,
    destructive: true,
  },
  'admin-plc.recovery-new-lead': {
    label: 'Recovery new lead select in the PLC admin tools',
    panel: true,
  },
  'admin-plc.recovery-reassign-confirm': {
    label: 'Recovery reassign confirm button in the PLC admin tools',
    persists: true,
    panel: true,
  },
  'admin-plc.recovery-reassign-cancel': {
    label: 'Recovery reassign cancel button in the PLC admin tools',
    panel: true,
  },
  'admin-plc.resource-new': {
    label: 'Resource new button in the PLC admin tools',
    persists: true,
  },
  'admin-plc.resource-close': {
    label: 'Resource close button in the PLC admin tools',
    panel: true,
  },
  'admin-plc.resource-field': {
    label: 'Resource field field in the PLC admin tools',
    perField: true,
    panel: true,
  },
  'admin-plc.resource-save': {
    label: 'Resource save button in the PLC admin tools',
    persists: true,
    panel: true,
  },
  'admin-plc.resource-cancel': {
    label: 'Resource cancel button in the PLC admin tools',
    panel: true,
  },
  'admin-plc.resource-edit': {
    label: 'Resource edit button in the PLC admin tools',
    perField: true,
  },
  'admin-plc.resource-delete': {
    label: 'Resource delete button in the PLC admin tools',
    perField: true,
    destructive: true,
  },
  'admin-plc.target-scope': {
    label: 'Target scope field in the PLC admin tools',
    perField: true,
  },
  'admin-plc.target-plc': {
    label: 'Target plc checkbox in the PLC admin tools',
    perField: true,
  },
  'help-center.guides.copy-link': {
    label: 'Copy link button on a Help Center guide row',
  },
  'help-center.viewer.copy-link': {
    label: 'Copy link button in the Help Center guide viewer',
  },
  'plc-edit.group-type': {
    label: 'Group type select in the PLC edit modal',
  },
  'plcs.empty-create': {
    label: 'Create team button in the empty My Teams list',
    persists: true,
  },
  'plc-import.close': {
    label: 'Close button in the PLC import dialog',
    panel: true,
  },
  'plc-dashboard.section-tab': {
    label: 'Section tab button in the PLC dashboard',
    perField: true,
  },
  'plc-import.mode': {
    label: 'Mode button in the PLC import dialog',
    persists: true,
    perField: true,
    panel: true,
  },
  'plc-index.close': {
    label: 'Close button in the PLC list page',
  },
  'plc-index.open-plc': {
    label: 'Open plc button in the PLC list page',
    perField: true,
    rows: true,
    rowList: 'plc-index-open-plc',
  },
  'plc-dashboard.home': {
    label: 'Home button in the PLC dashboard',
  },
  'plc-share.close': {
    label: 'Close button in the PLC share dialog',
    panel: true,
  },
  'plc-share.search': {
    label: 'Search field in the PLC share dialog',
    panel: true,
  },
  'plc-share.pick-item': {
    label: 'Pick item button in the PLC share dialog',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'plc-share-pick-item',
  },
  'plc-share.target': {
    label: 'Target field in the PLC share dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-share-target',
  },
  'plc-share.cancel': {
    label: 'Cancel button in the PLC share dialog',
    panel: true,
  },
  'plc-share.submit': {
    label: 'Submit button in the PLC share dialog',
    persists: true,
    panel: true,
  },
  'plc-share.folder-copy': {
    label: 'Copy option when sharing a folder with a PLC',
    panel: true,
  },
  'plc-share.folder-sync': {
    label: 'Sync option when sharing a folder with a PLC',
    persists: true,
    panel: true,
  },
  'plc-share.stop-sync': {
    label: 'Stop syncing button in the PLC share dialog',
    persists: true,
    panel: true,
  },
  'plc-print.teammate': {
    label: 'Teammate button in the teammate print dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-print-teammate',
  },
  'plc-print.roster-checkbox': {
    label: 'Roster checkbox checkbox in the teammate print dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-print-rosters',
  },
  'plc-print.roster-expand': {
    label: 'Roster expand button in the teammate print dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-print-rosters',
  },
  'plc-print.student-checkbox': {
    label: 'Student checkbox checkbox in the teammate print dialog',
    perField: true,
    panel: true,
    rowList: 'plc-print-rosters',
  },
  'plc-print.print-what': {
    label:
      'Questions & Responses or Responses only choice in the teammate print dialog',
    panel: true,
  },
  'plc-print.spares': {
    label: 'Spares field in the teammate print dialog',
    panel: true,
  },
  'plc-print.withdraw': {
    label: 'Withdraw button in the teammate print dialog',
    panel: true,
    destructive: true,
  },
  'plc-print.close': {
    label: 'Close button in the teammate print dialog',
    panel: true,
  },

  'plc-print.back': {
    label: 'Back button in the teammate print dialog',
    panel: true,
  },
  'plc-print.print': {
    label: 'Print button in the teammate print dialog',
    persists: true,
    panel: true,
  },
  'plc-assessments.detail-expand': {
    label: 'Detail expand button in the PLC assessments tab',
    perField: true,
  },
  'plc-assessments.detail-back': {
    label: 'Detail back button in the PLC assessments tab',
  },
  'plc-assessments.detail-group-by': {
    label: 'Group by Target or DOK switch on a PLC assessment',
  },
  'plc-assessments.detail-sort': {
    label: 'Detail sort button in the PLC assessments tab',
    perField: true,
  },
  'plc-assessments.open': {
    label: 'Open button in the PLC assessments tab',
    perField: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.status': {
    label: 'Status chip on a PLC assessment row',
    perField: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.in-library': {
    label: 'In your library chip on a PLC assessment row',
    perField: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.assign': {
    label: 'Assign button in the PLC assessments tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.menu': {
    label: 'Menu button in the PLC assessments tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.menu-item': {
    label: 'Menu item button in the PLC assessments tab',
    perField: true,
    panel: true,
  },
  'plc-assessments.menu-folder': {
    label: 'Menu folder button in the PLC assessments tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-assessments-menu-folder',
  },
  'plc-assessments.menu-archive': {
    label: 'Menu archive button in the PLC assessments tab',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'plc-assessments-rows',
  },
  'plc-assessments.share': {
    label: 'Share button in the PLC assessments tab',
    persists: true,
  },
  'plc-assessments.library-assign': {
    label: 'Library assign button in the PLC assessments tab',
    persists: true,
  },
  'plc-assessments.filter': {
    label: 'Filter button in the PLC assessments tab',
    perField: true,
  },
  'plc-assessments.search': {
    label: 'Search field in the PLC assessments tab',
  },
  'plc-assessments.target-filter': {
    label: 'Target filter select in the PLC assessments tab',
  },
  'plc-assessments.suggested-folder': {
    label: 'Suggested folder button in the PLC assessments tab',
    perField: true,
  },
  'plc-members.role': {
    label: 'Role select in the PLC members tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-members-role',
  },
  'plc-members.transfer-lead': {
    label: 'Transfer lead button in the PLC members tab',
    perField: true,
    destructive: true,
    rowList: 'plc-members-rows',
  },
  'plc-members.remove': {
    label: 'Remove button in the PLC members tab',
    perField: true,
    destructive: true,
    rowList: 'plc-members-rows',
  },
  'plc-members.send-invite': {
    label: 'Send invite button in the PLC members tab',
    persists: true,
  },
  'plc-members.revoke-invite': {
    label: 'Revoke invite button in the PLC members tab',
    perField: true,
    destructive: true,
    rowList: 'plc-members-revoke-invite',
  },
  'plc-members.leave': {
    label: 'Leave button in the PLC members tab',
    destructive: true,
  },
  'plc-notes.new-note': {
    label: 'New note button in the PLC notes tab',
    persists: true,
    perField: true,
  },
  'plc-notes.new-menu': {
    label: 'New menu button in the PLC notes tab',
  },
  'plc-notes.new-menu-item': {
    label: 'New menu item button in the PLC notes tab',
    perField: true,
    panel: true,
  },
  'plc-notes.doc-select': {
    label: 'Doc select button in the PLC notes tab',
    perField: true,
    rows: true,
    rowList: 'plc-notes-doc-select',
  },
  'plc-notes.note-select': {
    label: 'Note select button in the PLC notes tab',
    perField: true,
    rows: true,
    rowList: 'plc-notes-note-select',
  },
  'plc-notes.open-in-docs': {
    label: 'Open in docs button in the PLC notes tab',
    persists: true,
  },
  'plc-notes.doc-link': {
    label: 'Doc link link in the PLC notes tab',
  },
  'plc-notes.doc-delete': {
    label: 'Doc delete button in the PLC notes tab',
    destructive: true,
  },
  'plc-notes.title': {
    label: 'Title field in the PLC notes tab',
  },
  'plc-notes.note-delete': {
    label: 'Note delete button in the PLC notes tab',
    destructive: true,
  },
  'plc-notes.rollup-toggle': {
    label: 'Rollup toggle button in the PLC notes tab',
  },
  'plc-notes.docs-import': {
    label: 'Docs import button in the PLC notes tab',
  },
  'plc-assessments.tab': {
    label: 'Tab button in the PLC assessments tab',
    perField: true,
  },
  'plc-flashcards.set-expand': {
    label: 'Set expand button in the PLC flashcards tab',
  },
  'plc-flashcards.import': {
    label: 'Import button in the PLC flashcards tab',
    persists: true,
  },
  'plc-flashcards.unshare': {
    label: 'Unshare button in the PLC flashcards tab',
    persists: true,
    destructive: true,
  },
  'plc-flashcards.share': {
    label: 'Share button in the PLC flashcards tab',
    persists: true,
  },
  'plc-notes.rich-tool': {
    label: 'Rich tool button in the PLC notes tab',
    perField: true,
  },
  'plc-notes.text-style': {
    label: 'Text size menu in the PLC notes formatting toolbar',
  },
  'plc-notes.text-style-option': {
    label: 'Text size option in the PLC notes formatting toolbar',
    perField: true,
  },
  'plc-banks.share': {
    label: 'Share button in the PLC question banks tab',
    persists: true,
  },
  'plc-banks.import': {
    label: 'Import button in the PLC question banks tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-banks-rows',
  },
  'plc-banks.unshare': {
    label: 'Unshare button in the PLC question banks tab',
    persists: true,
    perField: true,
    destructive: true,
    rowList: 'plc-banks-rows',
  },
  'plc-rubrics.share': {
    label: 'Share button in the PLC rubrics tab',
    persists: true,
  },
  'plc-rubrics.import': {
    label: 'Import button in the PLC rubrics tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-rubrics-rows',
  },
  'plc-rubrics.unshare': {
    label: 'Unshare button in the PLC rubrics tab',
    persists: true,
    perField: true,
    destructive: true,
    rowList: 'plc-rubrics-rows',
  },
  'plc-boards.open-board': {
    label: 'Open board link in the PLC shared boards tab',
    perField: true,
    rows: true,
    rowList: 'plc-boards-open-board',
  },
  'plc-video.share': {
    label: 'Share button in the PLC video activities tab',
    persists: true,
  },
  'plc-video.import': {
    label: 'Import button in the PLC video activities tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-video-rows',
  },
  'plc-video.edit': {
    label: 'Edit button in the PLC video activities tab',
    perField: true,
    rows: true,
    rowList: 'plc-video-rows',
  },
  'plc-video.version-history': {
    label: 'Version history button in the PLC video activities tab',
    perField: true,
    rows: true,
    rowList: 'plc-video-rows',
  },
  'plc-video.unshare': {
    label: 'Unshare button in the PLC video activities tab',
    persists: true,
    perField: true,
    destructive: true,
    rowList: 'plc-video-rows',
  },
  'plc-video.tab': {
    label: 'Tab button in the PLC video activities tab',
    perField: true,
  },
  'plc-video.cta': {
    label: 'Cta button in the PLC video activities tab',
    persists: true,
  },
  'plc-comments.delete': {
    label: 'Delete button in the PLC comments thread',
    perField: true,
    destructive: true,
    rowList: 'plc-comments-delete',
  },
  'plc-comments.input': {
    label: 'Input text box in the PLC comments thread',
  },
  'plc-comments.post': {
    label: 'Post button in the PLC comments thread',
    persists: true,
  },
  'plc-comments.mention': {
    label: 'Mention button in the PLC comments thread',
    perField: true,
    rows: true,
    rowList: 'plc-comments-mention',
  },
  'plc-docs.add-close': {
    label: 'Add close button in the PLC docs tab',
    panel: true,
  },
  'plc-docs.add-title': {
    label: 'Add title field in the PLC docs tab',
    panel: true,
  },
  'plc-docs.add-url': {
    label: 'Add url field in the PLC docs tab',
    panel: true,
  },
  'plc-docs.add-cancel': {
    label: 'Add cancel button in the PLC docs tab',
    panel: true,
  },
  'plc-docs.add-submit': {
    label: 'Add submit button in the PLC docs tab',
    persists: true,
    panel: true,
  },
  'plc-goals.delete': {
    label: 'Delete button in the PLC goal editor',
    panel: true,
    destructive: true,
  },
  'plc-goals.cancel': {
    label: 'Cancel button in the PLC goal editor',
    panel: true,
  },
  'plc-goals.save': {
    label: 'Save button in the PLC goal editor',
    persists: true,
    panel: true,
  },
  'plc-goals.kind': {
    label: 'SMART or custom goal switch in the PLC goal editor',
    panel: true,
  },
  'plc-goals.plain-text': {
    label: 'Custom goal text field in the PLC goal editor',
    panel: true,
  },
  'plc-goals.field': {
    label: 'Field field in the PLC goal editor',
    perField: true,
    panel: true,
  },
  'plc-goals.practice-text': {
    label: 'Practice text field in the PLC goal editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-goals-practice-rows',
  },
  'plc-goals.practice-remove': {
    label: 'Practice remove button in the PLC goal editor',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'plc-goals-practice-rows',
  },
  'plc-goals.practice-add': {
    label: 'Practice add button in the PLC goal editor',
    persists: true,
    panel: true,
  },
  'plc-goals.routine-select': {
    label: 'Routine select select in the PLC goal editor',
    panel: true,
  },
  'plc-goals.routine-grades': {
    label: 'Routine grades select in the PLC goal editor',
    panel: true,
  },
  'plc-home.members-avatars': {
    label:
      'Members avatars button in the PLC home (or Members in the side menu)',
  },
  'plc-meeting.export': {
    label: 'Export button in the PLC meeting mode',
    persists: true,
    perField: true,
  },
  'plc-norming.flag-toggle': {
    label: 'Flag toggle button in the PLC norming controls',
  },
  'plc-norming.flag-level': {
    label: 'Flag level button in the PLC norming controls',
    persists: true,
    perField: true,
  },
  'plc-norming.level-label': {
    label: 'Level label field in the PLC norming controls',
    perField: true,
  },
  'plc-norming.levels-save': {
    label: 'Levels save button in the PLC norming controls',
    persists: true,
  },
  'plc-norming.levels-reset': {
    label: 'Levels reset button in the PLC norming controls',
    destructive: true,
  },
  'plc-norming.load': {
    label: 'Load button in the PLC norming controls',
    persists: true,
  },
  'plc-norming.remove': {
    label: 'Remove button in the PLC norming controls',
    destructive: true,
  },
  'plc-notes.action-due-open': {
    label: 'Action due open button in the PLC notes tab',
    panel: true,
  },
  'plc-notes.action-check': {
    label: 'Action check checkbox in the PLC notes tab',
    persists: true,
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-notes-action-rows',
  },
  'plc-notes.action-edit': {
    label: 'Action edit field in the PLC notes tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-notes-action-rows',
  },
  'plc-notes.action-owner': {
    label: 'Action assignee select in the PLC notes tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-notes-action-rows',
  },
  'plc-notes.action-remove': {
    label: 'Action remove button in the PLC notes tab',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'plc-notes-action-rows',
  },
  'plc-notes.toolbar-menu': {
    label: 'Toolbar menu button in the PLC notes tab',
    perField: true,
  },
  'plc-notes.toolbar-option': {
    label: 'Toolbar option button in the PLC notes tab',
    perField: true,
    panel: true,
  },
  'plc-notes.toolbar-reset': {
    label: 'Toolbar reset button in the PLC notes tab',
    persists: true,
    destructive: true,
  },
  'plc-notes.panel-open': {
    label: 'Panel open button in the PLC notes tab',
  },
  'plc-notes.panel-select': {
    label: 'Panel select button in the PLC notes tab',
    perField: true,
  },
  'plc-notes.panel-close': {
    label: 'Panel close button in the PLC notes tab',
  },
  'plc-notes.review-insert': {
    label: 'Review insert button in the PLC notes tab',
    persists: true,
    panel: true,
  },
  'plc-notes.review-replace': {
    label: 'Review replace button in the PLC notes tab',
    panel: true,
    destructive: true,
  },
  'plc-notes.review-regenerate': {
    label: 'Review regenerate button in the PLC notes tab',
    persists: true,
    panel: true,
  },
  'plc-notes.review-dismiss': {
    label: 'Review dismiss button in the PLC notes tab',
    panel: true,
    destructive: true,
  },
  'plc-notes.review-owner': {
    label: 'Review owner select in the PLC notes tab',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-notes-review-owner',
  },
  'plc-notes.review-open': {
    label: 'Review open button in the PLC notes tab',
    panel: true,
  },
  'plc-notes.request-notes': {
    label: 'Request notes button in the PLC notes tab',
    persists: true,
  },
  'plc-notes.transcript-toggle': {
    label: 'Transcript toggle button in the PLC notes tab',
  },
  'plc-recording.resume': {
    label: 'Resume button in the PLC recording controls',
  },
  'plc-recording.pause': {
    label: 'Pause button in the PLC recording controls',
    persists: true,
  },
  'plc-recording.stop': {
    label: 'Stop button in the PLC recording controls',
    persists: true,
  },
  'plc-recording.start': {
    label: 'Start button in the PLC recording controls',
    persists: true,
  },
  'plc-recording.mic-menu': {
    label: 'Mic menu button in the PLC recording controls',
  },
  'plc-recording.mic-device': {
    label: 'Mic device button in the PLC recording controls',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'plc-recording-mic-device',
  },
  'plc-recording.play': {
    label: 'Play button in the PLC recording controls',
  },
  'plc-recording.seek': {
    label: 'Seek field in the PLC recording controls',
  },
  'plc-recording.download': {
    label: 'Download button in the PLC recording controls',
    persists: true,
  },
  'plc-recording.delete': {
    label: 'Delete button in the PLC recording controls',
    destructive: true,
  },
  'plc-resources.add-link': {
    label: 'Add link button in the PLC resources tab',
  },
  'plc-resources.link-field': {
    label: 'Link field field in the PLC resources tab',
    perField: true,
    panel: true,
  },
  'plc-resources.link-cancel': {
    label: 'Link cancel button in the PLC resources tab',
    panel: true,
  },
  'plc-resources.link-save': {
    label: 'Link save button in the PLC resources tab',
    persists: true,
    panel: true,
  },
  'plc-resources.link-open': {
    label: 'Link open link in the PLC resources tab',
    perField: true,
    rows: true,
    rowList: 'plc-resources-link-rows',
  },
  'plc-resources.link-remove': {
    label: 'Link remove button in the PLC resources tab',
    perField: true,
    destructive: true,
    rowList: 'plc-resources-link-rows',
  },
  'plc-resources.use': {
    label: 'Use button in the PLC resources tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-resources-use',
  },
  'plc-search.input': {
    label: 'Input field in the PLC search box',
  },
  'plc-search.clear': {
    label: 'Clear button in the PLC search box',
    destructive: true,
  },
  'plc-search.result': {
    label: 'Result button in the PLC search box',
    perField: true,
    rows: true,
    rowList: 'plc-search-result',
  },
  'plc-settings.target-chip-remove': {
    label: 'Target chip remove button in the PLC settings tab',
    perField: true,
    destructive: true,
    rowList: 'plc-settings-target-chip-remove',
  },
  'plc-settings.target-picker-open': {
    label: 'Target picker open button in the PLC settings tab',
  },
  'plc-settings.target-restore': {
    label: 'Target restore button in the PLC settings tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-settings-target-restore',
  },
  'plc-settings.target-archived-toggle': {
    label: 'Target archived toggle button in the PLC settings tab',
  },
  'plc-settings.target-archive': {
    label: 'Target archive button in the PLC settings tab',
    perField: true,
    destructive: true,
    rowList: 'plc-settings-target-archive',
  },
  'plc-settings.target-add-panel': {
    label: 'Target add panel button in the PLC settings tab',
  },
  'plc-settings.target-paste-panel': {
    label: 'Target paste panel button in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-csv-panel': {
    label: 'Target csv panel button in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-code': {
    label: 'Target code field in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-label': {
    label: 'Target label field in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-grade': {
    label: 'Target grade button in the PLC settings tab',
    perField: true,
    panel: true,
  },
  'plc-settings.target-subject': {
    label: 'Target subject select in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-add-save': {
    label: 'Target add save button in the PLC settings tab',
    persists: true,
    panel: true,
  },
  'plc-settings.target-paste-text': {
    label: 'Target paste text text box in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-paste-import': {
    label: 'Target paste import button in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-csv-template': {
    label: 'Target csv template button in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-csv-file': {
    label: 'Target csv file field in the PLC settings tab',
    panel: true,
  },
  'plc-settings.target-csv-import': {
    label: 'Target csv import button in the PLC settings tab',
    panel: true,
  },
  'plc-settings.cutoff-input': {
    label: 'Cutoff input field in the PLC settings tab',
    perField: true,
    panel: true,
  },
  'plc-settings.cutoff-save': {
    label: 'Cutoff save button in the PLC settings tab',
    persists: true,
    panel: true,
  },
  'plc-settings.gradebook-stop-sharing': {
    label: 'Gradebook stop sharing button in the PLC settings tab',
    destructive: true,
  },
  'plc-settings.gradebook-stop-confirm': {
    label: 'Gradebook stop confirm button in the PLC settings tab',
    destructive: true,
  },
  'plc-settings.gradebook-stop-cancel': {
    label: 'Gradebook stop cancel button in the PLC settings tab',
  },
  'plc-settings.gradebook-share': {
    label: 'Gradebook share button in the PLC settings tab',
    persists: true,
  },
  'plc-settings.cadence-frequency': {
    label: 'Cadence frequency select in the PLC settings tab',
  },
  'plc-settings.cadence-nth': {
    label: 'Cadence nth select in the PLC settings tab',
  },
  'plc-settings.cadence-weekday': {
    label: 'Cadence weekday select in the PLC settings tab',
  },
  'plc-settings.cadence-time': {
    label: 'Cadence time field in the PLC settings tab',
  },
  'plc-settings.cadence-anchor-date': {
    label: 'Cadence anchor date field in the PLC settings tab',
  },
  'plc-settings.cadence-agenda': {
    label: 'Cadence agenda text box in the PLC settings tab',
  },
  'plc-settings.cadence-save': {
    label: 'Cadence save button in the PLC settings tab',
    persists: true,
  },
  'plc-settings.cadence-clear': {
    label: 'Cadence clear button in the PLC settings tab',
    destructive: true,
  },
  'plc-settings.trash-restore': {
    label: 'Trash restore button in the PLC settings tab',
    persists: true,
    perField: true,
    rows: true,
    rowList: 'plc-settings-trash-restore',
  },
  'plc-sync.keep-mine': {
    label: 'Keep mine button in the PLC sync conflict prompt',
    persists: true,
    panel: true,
  },
  'plc-sync.pull-theirs': {
    label: 'Pull theirs button in the PLC sync conflict prompt',
    persists: true,
    panel: true,
  },
  'plc-assign.row-monitor': {
    label: 'Row monitor button in the PLC assignments list',
  },
  'plc-assign.row-results': {
    label: 'Row results button in the PLC assignments list',
  },
  'plc-assign.row-assign': {
    label: 'Row assign button in the PLC assignments list',
    persists: true,
  },
  'plc-assign.row-sheet': {
    label: 'Row sheet link in the PLC assignments list',
  },
  'plc-settings.feature-switch': {
    label: 'Feature switch checkbox in the PLC settings tab',
    persists: true,
    perField: true,
  },
  'plc-settings.digest': {
    label: 'Digest button in the PLC settings tab',
    persists: true,
  },
  'plc-settings.trash-toggle': {
    label: 'Trash toggle button in the PLC settings tab',
  },
  'plc-versions.close': {
    label: 'Close button in the PLC version history panel',
    panel: true,
  },
  'plc-versions.reload': {
    label: 'Reload button in the PLC version history panel',
    persists: true,
    panel: true,
  },
  'plc-versions.restore': {
    label: 'Restore button in the PLC version history panel',
    persists: true,
    perField: true,
    panel: true,
  },
  'teams.add-doc.close': {
    label: 'Close button in the Add a doc dialog header',
    panel: true,
  },
  'teams.admin-defaults.move-down': {
    label: 'Move down button in the team type defaults',
    perField: true,
  },
  'teams.admin-defaults.move-up': {
    label: 'Move up button in the team type defaults',
    perField: true,
  },
  'teams.admin-defaults.team-type': {
    label: 'Team type switch in the team type defaults',
  },
  'teams.admin-defaults.toggle': {
    label: 'On by default switch in the team type defaults',
    perField: true,
  },
  'teams.check-in.close': {
    label: 'Close button in the check-in dialog header',
    panel: true,
  },
  'teams.data.sort-questions': {
    label: 'Sort questions menu in the item analysis',
  },
  'teams.data.table-toggle': {
    label: 'Table or Chart button beside a data chart',
    perField: true,
  },
  'teams.drawer.tab': {
    label: "Tab button in the team What's new and My items drawer",
    perField: true,
    panel: true,
  },
  'teams.layout.hero-mode': {
    label: 'First thing the team sees switch in the team layout editor',
    panel: true,
  },
  'teams.layout.move-down': {
    label: 'Move down button in the team layout editor',
    perField: true,
    panel: true,
  },
  'teams.layout.move-up': {
    label: 'Move up button in the team layout editor',
    perField: true,
    panel: true,
  },
  'teams.layout.toggle': {
    label: 'Show switch in the team layout editor',
    perField: true,
    panel: true,
  },
  'teams.mentoring.resource': {
    label: 'Resource link in the mentoring Resources list',
    perField: true,
    rows: true,
    rowList: 'teams-mentoring-resource',
  },
  'teams.post-task.close': {
    label: 'Close button in the Post a task dialog header',
    panel: true,
  },
  'teams.resources.filter': {
    label: 'Filter menu in the team Resources page',
  },
  'teams.targets.assessment': {
    label: 'Assessment menu in the Learning targets dialog',
    panel: true,
  },
  'teams.targets.close': {
    label: 'Close button in the Learning targets dialog header',
    panel: true,
  },
  'teams.template.close': {
    label: 'Close button in the note template dialog header',
    panel: true,
  },
  'teams.tracker.filter': {
    label: 'Filter pairs menu in the mentoring tracker',
  },
  'teams.updates.filter': {
    label: 'Filter updates menu in the team Updates page',
  },
  'teams.actions.add': {
    label: 'Add action item box in a note',
  },
  'teams.actions.check': {
    label: 'Complete circle for a note action item',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-actions-rows',
  },
  'teams.actions.due-date': {
    label: 'Due date button for a note action item',
    perField: true,
    rows: true,
    rowList: 'teams-actions-due-date',
  },
  'teams.actions.owner': {
    label: 'Owner select for a note action item',
    perField: true,
    rows: true,
    rowList: 'teams-actions-rows',
  },
  'teams.actions.remove': {
    label: 'Remove button for a note action item',
    perField: true,
    destructive: true,
    rowList: 'teams-actions-rows',
  },
  'teams.actions.text': {
    label: 'Text box for a note action item',
    perField: true,
    rows: true,
    rowList: 'teams-actions-rows',
  },
  'teams.add-doc.cancel': {
    label: 'Cancel button in the Add a doc dialog',
    panel: true,
  },
  'teams.add-doc.link': {
    label: 'Link box in the Add a doc dialog',
    panel: true,
  },
  'teams.add-doc.save': {
    label: 'Save button in the Add a doc dialog',
    panel: true,
    persists: true,
  },
  'teams.add-doc.title': {
    label: 'Title box in the Add a doc dialog',
    panel: true,
  },
  'teams.admin-defaults.add-category': {
    label: 'Add category button in the team type defaults',
  },
  'teams.admin-defaults.add-criterion': {
    label: 'Add criterion button in the goal coach rubric defaults',
  },
  'teams.admin-defaults.add-section': {
    label: 'Add section button in the team type defaults template',
  },
  'teams.admin-defaults.category': {
    label: 'Category name box in the team type defaults',
    perField: true,
  },
  'teams.admin-defaults.criterion': {
    label: 'Criterion box in the goal coach rubric defaults',
    perField: true,
  },
  'teams.admin-defaults.discard': {
    label: 'Discard changes button in the team type defaults',
    destructive: true,
  },
  'teams.admin-defaults.hero-rule': {
    label: 'Hero default select in the team type defaults',
  },
  'teams.admin-defaults.remove-category': {
    label: 'Remove category button in the team type defaults',
    perField: true,
    destructive: true,
  },
  'teams.admin-defaults.remove-criterion': {
    label: 'Remove criterion button in the goal coach rubric defaults',
    perField: true,
    destructive: true,
  },
  'teams.admin-defaults.remove-section': {
    label: 'Remove section button in the team type defaults template',
    perField: true,
    destructive: true,
  },
  'teams.admin-defaults.restore-rubric': {
    label: 'Restore default button in the goal coach rubric defaults',
    destructive: true,
  },
  'teams.admin-defaults.save': {
    label: 'Save defaults button in the team type defaults',
    persists: true,
  },
  'teams.admin-defaults.section-heading': {
    label: 'Section heading box in the team type defaults template',
    perField: true,
  },
  'teams.admin-defaults.section-kind': {
    label: 'Block type select in the team type defaults template',
    perField: true,
  },
  'teams.building.add-goal': {
    label: 'Add goal button in the Building Hub goals',
  },
  'teams.building.edit-goal': {
    label: 'Edit goal button in the Building Hub goals',
    perField: true,
    rows: true,
    rowList: 'teams-building-edit-goal',
  },
  'teams.building.all-resources': {
    label: 'All resources button in the team Resources card',
  },
  'teams.building.edit-links': {
    label: 'Edit links button in the team landing page',
  },
  'teams.building.open-calendar': {
    label: 'Google Calendar button in the team calendar',
  },
  'teams.building.quick-link': {
    label: 'Quick link in the team landing page',
    perField: true,
    rows: true,
    rowList: 'teams-building-quick-link',
  },
  'teams.building.resource': {
    label: 'Resource link in the team Resources card',
    perField: true,
    rows: true,
    rowList: 'teams-building-resource',
  },
  'teams.calendar-settings.remove': {
    label: 'Remove button in the team calendar settings',
    destructive: true,
  },
  'teams.calendar-settings.save': {
    label: 'Save button in the team calendar settings',
    persists: true,
  },
  'teams.calendar-settings.url': {
    label: 'Google Calendar link box in the team settings',
  },
  'teams.check-in.body': {
    label: 'Note text box in the check-in dialog',
    panel: true,
  },
  'teams.check-in.cancel': {
    label: 'Cancel button in the check-in dialog',
    panel: true,
  },
  'teams.check-in.save': {
    label: 'Save button in the check-in dialog',
    panel: true,
    persists: true,
  },
  'teams.check-in.title': {
    label: 'Title box in the check-in dialog',
    panel: true,
  },
  'teams.data.all-assessments': {
    label: 'All assessments button in the team data recent assessments',
  },
  'teams.data.manage-targets': {
    label: 'Manage targets button in the team data mastery card',
  },
  'teams.data.open-next-note': {
    label: 'Open note button in the team data meeting strip',
  },
  'teams.data.open-results': {
    label: 'Open results button in the team data hero',
  },
  'teams.data.recent-assessment': {
    label: 'Assessment title button in the team data recent assessments',
    perField: true,
    rows: true,
    rowList: 'teams-data-recent-assessment',
  },
  'teams.data.show-all-questions': {
    label: 'Show all questions button in the team data item analysis',
  },
  'teams.data.tag-questions': {
    label: 'Tag questions button in the team data overview',
  },
  'teams.data.view-open-items': {
    label: 'View button for open items in the team data meeting strip',
  },
  'teams.home.latest-assessment': {
    label: 'Latest assessment title on the team Home page',
  },
  'teams.home.see-item-analysis': {
    label: 'See item analysis link on the team Home page',
  },
  'teams.home.tool': {
    label: 'Team tool link on the team Home page',
    perField: true,
  },
  'teams.department.agenda-add': {
    label: 'Add button for agenda items in the department hub',
    persists: true,
  },
  'teams.department.agenda-text': {
    label: 'Agenda item box in the department hub',
  },
  'teams.department.all-notes': {
    label: 'Notes & Docs button in the department hub',
  },
  'teams.department.all-resources': {
    label: 'Resources button in the department hub',
  },
  'teams.department.decision-open': {
    label: 'Open decision row in the department hub',
    perField: true,
    rows: true,
    rowList: 'teams-department-decisions',
  },
  'teams.department.doc-open': {
    label: 'Recent doc row in the department hub',
    perField: true,
    rows: true,
    rowList: 'teams-department-docs',
  },
  'teams.department.item-check': {
    label: 'Complete circle for an open item in the department hub',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-department-item-rows',
  },
  'teams.department.item-open': {
    label: 'Open item button in the department hub',
    perField: true,
    rows: true,
    rowList: 'teams-department-item-rows',
  },
  'teams.department.material-copy': {
    label: 'Copy to my library button in the department hub',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-department-material-rows',
  },
  'teams.department.material-open': {
    label: 'Shared material row in the department hub',
    perField: true,
    rows: true,
    rowList: 'teams-department-material-rows',
  },
  'teams.department.new-meeting-note': {
    label: 'New meeting note button in the department hub',
  },
  'teams.department.open-hero-doc': {
    label: 'Open in Docs link in the department hub',
  },
  'teams.department.open-meeting-note': {
    label: 'Open note button in the department hub meeting',
  },
  'teams.doc-embed.close': {
    label: 'Close button in the working doc dialog',
    panel: true,
  },
  'teams.doc-embed.open-docs': {
    label: 'Open in Docs link in the working doc dialog',
    panel: true,
  },
  'teams.drawer.close': {
    label: "Close button in the team What's new drawer",
    panel: true,
  },
  'teams.drawer.mark-all-seen': {
    label: "Mark all seen button in the team What's new drawer",
    panel: true,
    persists: true,
  },
  'teams.goal.add': {
    label: 'Add goal item in the goal options menu',
    panel: true,
  },
  'teams.goal.check': {
    label: 'Check this goal button in the team goal card',
  },
  'teams.goal.edit': {
    label: 'Edit item in the goal options menu',
    panel: true,
  },
  'teams.goal.options': {
    label: 'Goal options button in the team goal card',
  },
  'teams.hero.change': {
    label: 'Change button in a team hero',
  },
  'teams.hero.keep-pinned': {
    label: 'Keep pinned button under a pinned team hero',
  },
  'teams.hero.open-note': {
    label: 'Open note button in the team note hero',
  },
  'teams.hero.show-latest': {
    label: 'Show latest button under a pinned team hero',
    persists: true,
  },
  'teams.layout.cancel': {
    label: 'Cancel button in the team layout editor',
    panel: true,
  },
  'teams.layout.close': {
    label: 'Close button in the team layout editor',
    panel: true,
  },
  'teams.layout.follow-latest': {
    label: 'Follow latest button in the team layout editor',
    panel: true,
  },
  'teams.layout.landing-select': {
    label: 'Landing page select in the team layout editor',
    panel: true,
  },
  'teams.layout.pinned-item-select': {
    label: 'Pinned item select in the team layout editor',
    panel: true,
  },
  'teams.layout.reset-cancel': {
    label: 'Cancel button in the team layout reset confirm',
    panel: true,
  },
  'teams.layout.reset-confirm': {
    label: 'Reset button in the team layout reset confirm',
    panel: true,
    destructive: true,
  },
  'teams.layout.reset-to-default': {
    label: 'Reset to district default button in the team layout editor',
    panel: true,
  },
  'teams.layout.save': {
    label: 'Save button in the team layout editor',
    panel: true,
    persists: true,
  },
  'teams.members.manage': {
    label:
      'Manage button in the team members popover (or Members in the side menu)',
    panel: true,
  },
  'teams.mentoring.open-tracker': {
    label: 'Open tracker button in the mentoring program',
  },
  'teams.mentoring.open-workspace': {
    label: 'Open in workspace button in the mentoring program',
  },
  'teams.mentoring.post-task': {
    label: 'Post a task button in the mentoring program',
  },
  'teams.menu.edit-layout': {
    label: 'Edit layout item in the team menu',
    panel: true,
  },
  'teams.menu.members': {
    label: 'Members item in the team menu',
    panel: true,
  },
  'teams.menu.settings': {
    label: 'Settings item in the team menu',
    panel: true,
  },
  'teams.my-items.check': {
    label: 'Complete circle for an item in the team My items drawer',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'teams-my-items-check',
  },
  'teams.note-block.assessment-picker': {
    label: 'Assessment select in a note data block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows-2',
  },
  'teams.note-block.clear-revisit': {
    label: 'Clear revisit date button in a note decision block',
    perField: true,
    destructive: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.decision-status': {
    label: 'Mark decided button in a note decision block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.decision-text': {
    label: 'Decision text box in a note decision block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.link-picker': {
    label: 'Link select in a note decision block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows-2',
  },
  'teams.note-block.open-data': {
    label: 'Open in Data overview button in a note data block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.open-link': {
    label: 'Linked item button in a note decision block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.remove-agenda': {
    label: 'Remove agenda item button in a note',
    perField: true,
    destructive: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.remove-data': {
    label: 'Remove block button in a note data block',
    perField: true,
    destructive: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.remove-decision': {
    label: 'Remove block button in a note decision block',
    perField: true,
    destructive: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.note-block.revisit-date': {
    label: 'Revisit date button in a note decision block',
    perField: true,
    rows: true,
    rowList: 'teams-note-block-rows',
  },
  'teams.notes.add-block': {
    label: 'Add block button in the open note',
  },
  'teams.notes.add-block-item': {
    label: 'Menu item in the Add block menu',
    perField: true,
    panel: true,
  },
  'teams.notes.delete-note': {
    label: 'Delete note item in the note options menu',
    panel: true,
    destructive: true,
  },
  'teams.notes.doc-open': {
    label: 'Open in Docs link in the Google Doc view',
  },
  'teams.notes.doc-remove': {
    label: 'Remove doc button in the Google Doc view',
    destructive: true,
  },
  'teams.notes.list-entry': {
    label: 'Note or doc entry in the Notes & Docs list',
    perField: true,
    rows: true,
    rowList: 'teams-notes-list-entry',
  },
  'teams.notes.new-meeting-note': {
    label: 'New meeting note button in the Notes & Docs list',
    persists: true,
  },
  'teams.notes.new-menu': {
    label: 'Other new items button in the Notes & Docs list',
  },
  'teams.notes.new-menu-item': {
    label: 'Menu item in the Other new items menu',
    perField: true,
    panel: true,
    persists: true,
  },
  'teams.notes.open-in-docs': {
    label: 'Open in Docs item in the note options menu',
    panel: true,
    persists: true,
  },
  'teams.notes.options': {
    label: 'Note options button in the open note',
  },
  'teams.notes.section-body': {
    label: 'Section text box in the open note',
    perField: true,
  },
  'teams.notes.title': {
    label: 'Note title box in the open note',
  },
  'teams.pairing.add': {
    label: 'Add pair button in the mentoring pairings settings',
    persists: true,
  },
  'teams.pairing.member-role': {
    label: 'Role select for a member in the mentoring pairings settings',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-pairing-member-role',
  },
  'teams.pairing.mentee-select': {
    label: 'Mentee select in the mentoring pairings settings',
  },
  'teams.pairing.mentor-select': {
    label: 'Mentor select in the mentoring pairings settings',
  },
  'teams.pairing.remove': {
    label: 'Remove button for a pair in the mentoring pairings settings',
    perField: true,
    destructive: true,
    rowList: 'teams-pairing-remove',
  },
  'teams.post-task.cancel': {
    label: 'Cancel button in the Post a task dialog',
    panel: true,
  },
  'teams.post-task.choose-template': {
    label: 'Choose from Drive button in the Post a task dialog',
    panel: true,
  },
  'teams.post-task.due-date': {
    label: 'Due date box in the Post a task dialog',
    panel: true,
  },
  'teams.post-task.instructions': {
    label: 'Instructions box in the Post a task dialog',
    panel: true,
  },
  'teams.post-task.post': {
    label: 'Post button in the Post a task dialog',
    panel: true,
    persists: true,
  },
  'teams.post-task.remove-template': {
    label: 'Remove template button in the Post a task dialog',
    panel: true,
    destructive: true,
  },
  'teams.post-task.submitter': {
    label: 'Submits select in the Post a task dialog',
    panel: true,
  },
  'teams.post-task.title': {
    label: 'Title box in the Post a task dialog',
    panel: true,
  },
  'teams.shell.close': {
    label: 'Back button in the team header',
  },
  'teams.shell.my-items': {
    label: 'My items button in the team header',
  },
  'teams.shell.search': {
    label: 'Search button in the team header',
  },
  'teams.shell.team-menu': {
    label: 'Team menu button in the team header',
  },
  'teams.shell.whats-new': {
    label: "What's new button in the team header",
  },
  'teams.targets.add': {
    label: 'Add button in the Manage targets dialog',
    panel: true,
  },
  'teams.targets.add-target': {
    label: 'Add target button in the Manage targets dialog',
    panel: true,
  },
  'teams.targets.archive': {
    label: 'Remove target button in the Manage targets dialog',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'teams-targets-archive',
  },
  'teams.targets.cancel': {
    label: 'Cancel button in the Manage targets dialog',
    panel: true,
  },
  'teams.targets.code': {
    label: 'Code box in the Manage targets dialog',
    panel: true,
  },
  'teams.targets.cutoff': {
    label: 'Cutoff percent box in the Manage targets dialog',
    perField: true,
    panel: true,
  },
  'teams.targets.label': {
    label: 'Target box in the Manage targets dialog',
    panel: true,
  },
  'teams.targets.save': {
    label: 'Save button in the Manage targets dialog',
    panel: true,
    persists: true,
  },
  'teams.targets.show-all': {
    label: 'Show all button in the Manage targets dialog',
    panel: true,
  },
  'teams.template.add': {
    label: 'Add section button in the meeting-note template editor',
    panel: true,
  },
  'teams.template.cancel': {
    label: 'Cancel button in the meeting-note template editor',
    panel: true,
  },
  'teams.template.heading': {
    label: 'Section heading box in the meeting-note template editor',
    perField: true,
    panel: true,
  },
  'teams.template.kind': {
    label: 'Block type select in the meeting-note template editor',
    perField: true,
    panel: true,
  },
  'teams.template.remove': {
    label: 'Remove section button in the meeting-note template editor',
    perField: true,
    panel: true,
    destructive: true,
  },
  'teams.template.restore': {
    label: 'Restore default button in the meeting-note template editor',
    panel: true,
    destructive: true,
  },
  'teams.template.save': {
    label: 'Save button in the meeting-note template editor',
    panel: true,
    persists: true,
  },
  'teams.tracker.open-submission': {
    label: 'Open submission button in the mentoring task tracker',
    perField: true,
    rows: true,
    rowList: 'teams-tracker-open-rows',
  },
  'teams.tracker.open-workspace': {
    label: 'Open workspace button in the mentoring task tracker',
    perField: true,
    rows: true,
    rowList: 'teams-tracker-open-rows',
  },
  'teams.tracker.task': {
    label: 'Task select in the mentoring task tracker',
  },
  'teams.update-composer.add-link': {
    label: 'Add a link button in the update composer',
  },
  'teams.update-composer.attach': {
    label: 'Attach a file button in the update composer',
  },
  'teams.update-composer.cancel': {
    label: 'Cancel button in the update composer',
  },
  'teams.update-composer.link-input': {
    label: 'Link box in the update composer',
  },
  'teams.update-composer.remove-attachment': {
    label: 'Remove attachment button in the update composer',
    destructive: true,
  },
  'teams.update-composer.require-ack': {
    label: 'Require acknowledgement toggle in the update composer',
  },
  'teams.update-composer.submit': {
    label: 'Post button in the update composer',
    persists: true,
  },
  'teams.update-composer.text': {
    label: 'Update text box in the update composer',
  },
  'teams.update-composer.weekly-email': {
    label: 'Include in weekly email toggle in the update composer',
  },
  'teams.update.acknowledge': {
    label: 'Acknowledge button on a team update',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-update-rows-2',
  },
  'teams.update.delete': {
    label: 'Delete item in the update options menu',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'teams-update-rows',
  },
  'teams.update.edit': {
    label: 'Edit item in the update options menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'teams-update-rows',
  },
  'teams.update.open-attachment': {
    label: 'Attachment link in a team update',
    perField: true,
    rows: true,
    rowList: 'teams-update-open-rows',
  },
  'teams.update.open-link': {
    label: 'Link in a team update',
    perField: true,
    rows: true,
    rowList: 'teams-update-open-rows',
  },
  'teams.update.options': {
    label: 'Update options button on a team update',
    perField: true,
    rows: true,
    rowList: 'teams-update-rows',
  },
  'teams.update.pin': {
    label: 'Pin item in the update options menu',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'teams-update-rows',
  },
  'teams.update.react': {
    label: 'Reaction button on a team update',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-update-react',
  },
  'teams.update.roster-show-all': {
    label: 'Show all button in an update acknowledgement list',
    perField: true,
    rows: true,
    rowList: 'teams-update-roster-show-all',
  },
  'teams.update.see-who': {
    label: 'See who button on a team update',
    perField: true,
    rows: true,
    rowList: 'teams-update-rows-2',
  },
  'teams.updates.all-updates': {
    label: 'All updates button in the Latest updates card',
  },
  'teams.updates.latest-item': {
    label: 'Update title button in the Latest updates card',
    perField: true,
    rows: true,
    rowList: 'teams-updates-latest-item',
  },
  'teams.workspace.action-check': {
    label: 'Complete circle for an action item in a mentoring workspace',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-workspace-action-check',
  },
  'teams.workspace.action-due': {
    label: 'Due date box for an action item in a mentoring workspace',
  },
  'teams.workspace.action-owner': {
    label: 'Owner select for an action item in a mentoring workspace',
  },
  'teams.workspace.action-submit': {
    label: 'Add button for a new action item in a mentoring workspace',
    persists: true,
  },
  'teams.workspace.action-text': {
    label: 'Action item box in a mentoring workspace',
  },
  'teams.workspace.add-action-item': {
    label: 'Add button for action items in a mentoring workspace',
  },
  'teams.workspace.add-doc': {
    label: 'Add a doc button in a mentoring workspace',
  },
  'teams.workspace.back': {
    label: 'Workspaces back button in a mentoring workspace',
  },
  'teams.workspace.new-check-in': {
    label: 'New check-in button in a mentoring workspace',
  },
  'teams.workspace.open-check-in': {
    label: 'Check-in row in a mentoring workspace',
    perField: true,
    rows: true,
    rowList: 'teams-workspace-open-check-in',
  },
  'teams.workspace.open-doc': {
    label: 'Working doc row in a mentoring workspace',
    perField: true,
    rows: true,
    rowList: 'teams-workspace-open-doc',
  },
  'teams.workspace.open-task-doc': {
    label: 'Open doc button for a task in a mentoring workspace',
    perField: true,
    rows: true,
    rowList: 'teams-workspace-rows',
  },
  'teams.workspace.submit-task': {
    label: 'Submit button for a task in a mentoring workspace',
    perField: true,
    persists: true,
    rows: true,
    rowList: 'teams-workspace-rows',
  },
  'teams.workspace.view-submission': {
    label: 'View button for a task in a mentoring workspace',
    perField: true,
    rows: true,
    rowList: 'teams-workspace-rows',
  },
  'widget.close-confirm.cancel': {
    label: 'Cancel button in the close-widget confirm',
    perWidget: true,
    panel: true,
  },
  'widget.close-confirm.confirm': {
    label: 'Close button in the close-widget confirm',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget.annotate-toolbar.colors': {
    label: 'Pen colors in the widget annotate toolbar',
    perWidget: true,
    panel: true,
  },

  'widget.annotate-toolbar.eraser': {
    label: 'Eraser button in the widget annotate toolbar',
    perWidget: true,
    panel: true,
  },
  'widget.annotate-toolbar.undo': {
    label: 'Undo button in the widget annotate toolbar',
    perWidget: true,
    panel: true,
  },
  'widget.annotate-toolbar.clear-all': {
    label: 'Clear all button in the widget annotate toolbar',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'widget.annotate-toolbar.done': {
    label: 'Done button in the widget annotate toolbar',
    perWidget: true,
    panel: true,
  },
  'widget.max-menu.screenshot': {
    label: 'Screenshot button in the maximized widget menu',
    perWidget: true,
    panel: true,
  },
  'widget.max-menu.annotate': {
    label: 'Annotate button in the maximized widget menu',
    perWidget: true,
    panel: true,
  },
  'widget.max-menu.record': {
    label: 'Record screen button in the maximized widget menu',
    perWidget: true,
    panel: true,
  },
  'widget.title-input': { label: 'Widget title rename input', perWidget: true },
  'widget.screenshot': {
    label: 'Screenshot button in the widget toolbar',
    perWidget: true,
  },
  'widget.ungroup': {
    label: 'Ungroup button in the widget toolbar',
    perWidget: true,
  },
  'widget.group-with': {
    label: 'Group with button in the widget toolbar',
    perWidget: true,
  },
  'widget.connect': {
    label: 'Connect button in the widget toolbar',
    perWidget: true,
    requires: 'widget-selected',
  },
  'widget.connect-menu.connection': {
    label: 'A connection row in the Connect button menu',
    perWidget: true,
    panel: true,
  },
  'widget.connect-menu.new': {
    label: 'New connection item in the Connect button menu',
    perWidget: true,
    panel: true,
  },
  'widget.connect-pick': {
    label: 'Tap target on a widget while picking widgets to connect',
    perWidget: true,
    panel: true,
  },
  'widget.connection-badge': {
    label: 'Step number badge on a connected widget',
    perWidget: true,
  },
  'widget.connection-start': {
    label: "Start from step 1 in a connected widget's badge menu",
    perWidget: true,
    panel: true,
  },
  'widget.connection-stop': {
    label: "Stop in a connected widget's badge menu",
    perWidget: true,
    panel: true,
  },
  'widget.connection-next': {
    label: "Next in a connected widget's badge menu",
    perWidget: true,
    panel: true,
  },
  'widget.connection-edit': {
    label: "Edit steps in a connected widget's badge menu",
    perWidget: true,
    panel: true,
  },
  'widget.snap-layout.option': {
    label: 'Snap zone option in the widget snap layout popover',
    perField: true,
    panel: true,
  },
  'widget.snap-layout.custom-grid': {
    label: 'Custom-size drag grid in the widget snap layout popover',
    perWidget: true,
    panel: true,
  },
  'widget.maximize': {
    label: 'Maximize/restore button in the widget toolbar',
    perWidget: true,
  },
  'widget.minimize': {
    label: 'Minimize button in the widget toolbar',
    perWidget: true,
  },
  'link-dialog.text': {
    label: 'Text field in the Add link dialog',
    panel: true,
  },
  'link-dialog.mode-url': {
    label: 'Web address choice in the Add link dialog',
    panel: true,
  },
  'link-dialog.mode-widget': {
    label: 'Widget choice in the Add link dialog',
    panel: true,
  },
  'link-dialog.url': {
    label: 'Web address field in the Add link dialog',
    panel: true,
  },
  'link-dialog.widget': {
    label: 'Widget picker in the Add link dialog',
    panel: true,
  },
  'link-dialog.item': {
    label: 'Library item picker in the Add link dialog',
    panel: true,
  },
  'link-dialog.save': {
    label: 'Save button in the Add link dialog',
    panel: true,
  },
  'link-dialog.cancel': {
    label: 'Cancel button in the Add link dialog',
    panel: true,
  },
  'link-dialog.remove': {
    label: 'Remove link button in the Edit link dialog',
    panel: true,
  },
  'modal.close': { label: 'Close button in a dialog header', panel: true },
  'modal.pop-out': {
    label: 'Open in new window button in a dialog header',
    panel: true,
  },
  'modal.popped-out-return': {
    label: 'Move back here button left on the page by a popped-out dialog',
  },
  'library-shell.tab': {
    label:
      'Library header tab: library (Library), active (In Progress), archive (Archive, Completed in Quiz), banks',
    perField: true,
    panel: true,
  },
  'library-shell.secondary-menu-item': {
    label: 'Item in a library shell secondary button menu',
    perField: true,
    panel: true,
  },
  'library-shell.new-menu-item': {
    label: 'Item in the library shell primary button menu',
    perField: true,
    panel: true,
  },
  'settings.help-menu.show-live': {
    label: 'Show me live in the widget help menu',
    perWidget: true,
    panel: true,
  },
  'settings.help-menu.open-guides': {
    label: 'Open guides in the widget help menu',
    perWidget: true,
    panel: true,
  },
  'help-center.search': { label: 'Search box in the Help Center', panel: true },
  'help-center.close': {
    label: 'Close button in the Help Center',
    panel: true,
  },
  'help-center.web-tours-link': {
    label: 'Web tours link in the Help Center',
    panel: true,
  },
  'help-center.tab': {
    label: 'Shortcuts/Guides tab in the Help Center',
    perField: true,
    panel: true,
  },
  'help-center.tab-select': {
    label: 'Mobile tab select in the Help Center',
    panel: true,
  },
  'help-center.guides.category': {
    label: 'Category button in the Guides tab',
    perField: true,
    panel: true,
  },
  'help-center.guides.category-select': {
    label: 'Category select (mobile) in the Guides tab',
    panel: true,
  },
  'help-center.guides.kind-filter': {
    label: 'Kind filter chip in the Guides tab',
    perField: true,
    panel: true,
  },
  'help-center.guides.clear-widget-filter': {
    label: 'Clear widget filter button in the Guides tab',
    panel: true,
  },
  'help-center.guides.item': {
    label: 'Guide card in the Guides tab',
    perField: true,
    panel: true,
  },
  'help-center.shortcuts.gestures': {
    label: 'Touchscreen gestures heading in the Shortcuts tab',
    panel: true,
  },
  'help-center.viewer.show-live': {
    label: 'Show me live button in the resource viewer',
    panel: true,
  },
  'help-center.viewer.back': {
    label: 'Back button in the resource viewer',
    panel: true,
  },
  'help-center.viewer.start-live-tour': {
    label: 'Start Live Tour button at the top of a tour in the resource viewer',
    panel: true,
  },
  'steps-view.mode-steps': {
    label: 'Steps button in a tour Steps view',
    panel: true,
  },
  'steps-view.mode-walkthrough': {
    label: 'Walk through button in a tour Steps view',
    panel: true,
  },
  'steps-view.print': {
    label: 'Print button in a tour Steps view',
    panel: true,
  },
  'tour-public-link.switch': {
    label:
      'Anyone with the link switch at the foot of the tour editor More actions menu',
    panel: true,
  },
  'tour-public-link.review': {
    label:
      'Review button under the public link switch after a picture change turned the link off',
    panel: true,
  },
  'tour-public-link.copy': {
    label: 'Copy public link button under the public link switch',
    panel: true,
  },
  'tour-public-link.acknowledge': {
    label:
      "Checkbox in the make-public confirm acknowledging a public link can't be taken back",
    panel: true,
  },
  'tour-public-link.confirm': {
    label: 'Make public button in the make-public confirm',
    panel: true,
  },
  'help-center.viewer.fullscreen': {
    label: 'Fullscreen toggle button in the resource viewer',
    panel: true,
  },
  'admin.settings.tab': {
    label: 'Section tab in Admin Settings',
    perField: true,
    panel: true,
  },
  'admin.settings.mobile-back': {
    label: 'Back to menu button in Admin Settings (phone)',
    panel: true,
  },
  'admin.settings.close': {
    label: 'Close button in Admin Settings',
    panel: true,
  },
  'admin.help-center.add-item': {
    label: 'New button in Help Center admin',
    panel: true,
  },
  'admin.help-center.item-toggle': {
    label: 'Publish or Hide button on the selected Help Center item',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.help-center.item-edit': {
    label: 'Edit button on the selected Help Center item',
    perField: true,
    panel: true,
  },
  'admin.help-center.item-delete': {
    label: 'Delete button on the selected Help Center item',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.help-center.search': {
    label: 'Search box in Help Center admin',
    panel: true,
  },
  'admin.help-center.show': {
    label: 'Show select in Help Center admin',
    panel: true,
  },
  'admin.help-center.categories': {
    label: 'Categories button in Help Center admin',
    panel: true,
  },
  'admin.help-center.web-tours-link': {
    label: 'Web tours link in Help Center admin',
    panel: true,
  },
  'admin.help-center.new-record-tour': {
    label: 'Record a Live tour in the Help Center New menu',
    panel: true,
  },
  'admin.help-center.new-record-subs-tour': {
    label: 'Record a Live tour for subs in the Help Center New menu',
    panel: true,
  },
  'admin.help-center.new-record-students-tour': {
    label: 'Record a Live tour for students in the Help Center New menu',
    panel: true,
  },
  'admin.help-center.new-move': {
    label: 'Move from library in the Help Center New menu',
    panel: true,
  },
  'admin.help-center.new-picture-guide': {
    label: 'New Picture guide in the Help Center New menu',
    creates: true,
    panel: true,
  },
  'admin.help-center.item-row': {
    label: 'Item row in the Help Center admin list',
    perField: true,
    panel: true,
  },
  'admin.help-center.item-drag': {
    label: 'Drag handle on a Help Center admin item',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-back': {
    label: 'Back button on the Help Center item detail (phone)',
    panel: true,
  },
  'admin.help-center.copy-for-claude': {
    label: 'Copy for Claude button on the selected Live tour',
    panel: true,
  },
  'admin.help-center.generate-details': {
    label: 'Generate with AI button on the selected Live tour',
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-title': {
    label: 'Title box on the selected Help Center item',
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-description': {
    label: 'Description box on the selected Help Center item',
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-category': {
    label: 'Category select on the selected Help Center item',
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-audience': {
    label:
      'Audience select (Teachers, Substitutes or Students) on a selected live tour',
    persists: true,
    panel: true,
  },
  'admin.help-center.detail-scope': {
    label: 'Scope select on the selected Help Center item',
    persists: true,
    panel: true,
  },
  'admin.help-center.view-steps': {
    label: 'View steps button on the selected Live tour',
    panel: true,
  },
  'admin.help-center.send-freshservice': {
    label: 'FreshService button on the selected Live tour',
    persists: true,
    panel: true,
  },
  'admin.help-center.copy-to-library': {
    label: 'Copy to my library button on the selected Picture guide',
    persists: true,
    creates: true,
    panel: true,
  },
  'admin.help-center.move-search': {
    label: 'Search box in Move from library',
    panel: true,
  },
  'admin.help-center.move-type': {
    label: 'Type select in Move from library',
    panel: true,
  },
  'admin.help-center.move-owner': {
    label: 'Owner select in Move from library',
    panel: true,
  },
  'admin.help-center.move-pick': {
    label: 'Checkbox on a guide in Move from library',
    perField: true,
    panel: true,
  },
  'admin.help-center.move-cancel': {
    label: 'Cancel button in Move from library',
    panel: true,
  },
  'admin.help-center.move-confirm': {
    label: 'Move button in Move from library',
    persists: true,
    panel: true,
  },
  'admin.help-center.category-reorder': {
    label: 'Drag handle on a Help Center category',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.help-center.category-rename': {
    label: 'Name box on a Help Center category',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.help-center.category-name': {
    label: 'New category name box in Help Center admin',
    panel: true,
  },
  'admin.help-center.category-add': {
    label: 'Add category button in Help Center admin',
    persists: true,
    panel: true,
  },
  'admin.help-center.category-delete': {
    label: 'Delete button on a Help Center admin category',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.help-center.check-live': {
    label: "Check live button in a Live tour's Help Center health",
    panel: true,
  },
  'admin.help-center.edit-step': {
    label: "Edit button on a step in a Live tour's Help Center health",
    perField: true,
    panel: true,
  },
  'admin.help-center.unmapped-copy': {
    label: 'Copy all button for unmapped anchors',
    panel: true,
  },
  'admin.help-center.unmapped-rebind': {
    label: 'Rebind button for an unmapped anchor',
    persists: true,
    panel: true,
  },
  'admin.help-center.unmapped-dismiss': {
    label: 'Dismiss button for a needs-a-person unmapped anchor',
    persists: true,
    panel: true,
  },
  'admin.features.filter-enabled': {
    label: 'Enabled filter button in Features',
    perField: true,
    panel: true,
  },
  'admin.features.filter-availability': {
    label: 'Availability filter button in Features',
    perField: true,
    panel: true,
  },
  'admin.features.filter-building': {
    label: 'Building filter button in Features',
    perField: true,
    panel: true,
  },
  'admin.features.filter-toggle': {
    label: 'Filters button in Features (phone)',
    panel: true,
  },
  'admin.features.daily-limit-toggle': {
    label: 'Daily limit switch on a feature row',
    perField: true,
    panel: true,
  },
  'admin.features.daily-limit-number': {
    label: 'Uses per day box on a feature row',
    perField: true,
    panel: true,
  },
  'admin.features.input-sign-toggle': {
    label: 'Unusual input sign switch',
    perField: true,
    panel: true,
  },
  'admin.features.input-sign-text': {
    label: 'Unusual input sign "Could also be" box',
    perField: true,
    panel: true,
  },
  'admin.features.model-tier': {
    label: 'Model select on a feature row',
    perField: true,
    panel: true,
  },
  'admin.features.monthly-cap-number': {
    label: 'Monthly limit box on a feature row',
    perField: true,
    panel: true,
  },
  'admin.features.transcribe-mode': {
    label: 'Transcription mode select on the AI transcription row',
    perField: true,
    panel: true,
  },
  'admin.access.expand': {
    label: 'Row expand button in Features, Widgets and Previews',
    perField: true,
    panel: true,
  },
  'admin.access.enabled': {
    label: 'Enabled switch on an access row',
    perField: true,
    panel: true,
  },
  'admin.access.opt-in': {
    label: 'Let teachers opt in switch on a preview row',
    perField: true,
    panel: true,
  },
  'admin.access.rollout': {
    label: 'Rollout percent picker on a public preview row',
    perField: true,
    panel: true,
  },
  'admin.access.level': {
    label: 'Who can use it picker on an access row',
    perField: true,
    panel: true,
  },
  'admin.access.save': {
    label: 'Save button on an access row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.access.min-tier': {
    label: 'Minimum tier select on an access row',
    panel: true,
  },
  'admin.widget-config.field': {
    label: 'Setting in a widget admin configuration panel',
    perField: true,
    panel: true,
  },
  'admin.widget-config.save': {
    label: 'Save button in a widget admin configuration panel',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'admin.widget-config.close': {
    label: 'Close button in a widget admin configuration panel',
    perWidgetType: true,
    panel: true,
  },
  'admin.widget-config.add': {
    label: 'Add button in a widget admin configuration panel',
    perWidgetType: true,
    panel: true,
  },
  'admin.widget-config.remove': {
    label: 'Remove button in a widget admin configuration panel',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'admin.access.search': {
    label: 'Search box on an Access tab',
    perField: true,
    panel: true,
  },
  'admin.access.search-elsewhere': {
    label: 'Found on another tab button in Access search',
    perField: true,
    panel: true,
  },
  'admin.gemini.model': {
    label: 'Gemini model select',
    perField: true,
    panel: true,
  },
  'admin.ai.input-limit': {
    label: 'AI feature input limit',
    perField: true,
    panel: true,
  },
  'admin.ai.output-limit': {
    label: 'AI feature output limit',
    perField: true,
    panel: true,
  },
  'admin.gemini.save': {
    label: 'Save Gemini models button',
    persists: true,
    panel: true,
  },
  'admin.announcements.activation-type': {
    label: 'Activation type option in the announcement form',
    perField: true,
    panel: true,
  },
  'admin.announcements.auto-deactivate': {
    label: 'Auto-deactivate switch in the announcement form',
    persists: true,
    panel: true,
  },
  'admin.announcements.delete': {
    label: 'Delete button on an announcement row',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'admin-announcements',
  },
  'admin.announcements.remove-cancel': {
    label: 'Cancel delete button on an announcement row',
    perField: true,
    panel: true,
  },
  'admin.announcements.delete-confirm': {
    label: 'Confirm delete button on an announcement row',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.announcements.dismissal-duration': {
    label: 'Dismissal duration field in the announcement form',
    panel: true,
  },
  'admin.announcements.dismissal-time': {
    label: 'Dismissal time field in the announcement form',
    panel: true,
  },
  'admin.announcements.dismissal-type': {
    label: 'Dismissal type option in the announcement form',
    perField: true,
    panel: true,
  },
  'admin.announcements.dismissal-unit': {
    label: 'Dismissal duration unit select in the announcement form',
    panel: true,
  },
  'admin.announcements.duplicate': {
    label: 'Duplicate button on an announcement row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.announcements.edit': {
    label: 'Edit button on an announcement row',
    perField: true,
    panel: true,
  },
  'admin.announcements.embed-autoplay': {
    label: 'Auto-play video switch in the announcement embed editor',
    persists: true,
    panel: true,
  },
  'admin.announcements.embed-copy-url': {
    label: 'Copy embed URL button in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-html': {
    label: 'Custom embed code field in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-live-url': {
    label: 'YouTube Live URL field in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-record-again': {
    label: 'Record again button in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-start-minutes': {
    label: 'Start-at minutes field in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-start-recording': {
    label: 'Start screen recording button in the announcement embed editor',
    persists: true,
    panel: true,
  },
  'admin.announcements.embed-start-seconds': {
    label: 'Start-at seconds field in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-stop-recording': {
    label: 'Stop and upload recording button in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-tab': {
    label: 'Embed source tab in the announcement embed editor',
    perField: true,
    panel: true,
  },
  'admin.announcements.embed-url': {
    label: 'Embed URL field in the announcement embed editor',
    panel: true,
  },
  'admin.announcements.embed-video-upload': {
    label: 'Video upload input in the announcement embed editor',
    persists: true,
    panel: true,
  },
  'admin.announcements.end-date': {
    label: 'End date field in the announcement form',
    panel: true,
  },
  'admin.announcements.end-time': {
    label: 'End time field in the announcement form',
    panel: true,
  },
  'admin.announcements.form-cancel': {
    label: 'Cancel button on the announcement form',
    panel: true,
  },
  'admin.announcements.form-close': {
    label: 'Close button on the announcement form',
    panel: true,
  },
  'admin.announcements.form-save': {
    label: 'Save or create button on the announcement form',
    persists: true,
    panel: true,
  },
  'admin.announcements.height': {
    label: 'Height field in the announcement form',
    panel: true,
  },
  'admin.announcements.interaction-mode': {
    label: 'Interaction mode select in the announcement expectations editor',
    panel: true,
  },
  'admin.announcements.json-config': {
    label: 'Widget config JSON field in the announcement form',
    panel: true,
  },
  'admin.announcements.json-reset': {
    label: 'Reset to defaults button in the announcement JSON config editor',
    panel: true,
  },
  'admin.announcements.maximize': {
    label: 'Maximize switch in the announcement form',
    persists: true,
    panel: true,
  },
  'admin.announcements.name': {
    label: 'Announcement name field',
    panel: true,
  },
  'admin.announcements.new': {
    label: 'New announcement button in Announcements',
    panel: true,
  },
  'admin.announcements.poll-export-csv': {
    label: 'Export CSV button on the poll results panel',
    panel: true,
  },
  'admin.announcements.poll-results': {
    label: 'View poll results button on an announcement row',
    perField: true,
    panel: true,
    rows: true,
  },
  'admin.announcements.poll-results-close': {
    label: 'Close button on the poll results panel',
    panel: true,
  },
  'admin.announcements.qr-url': {
    label: 'QR code URL field in the announcement form',
    panel: true,
  },
  'admin.announcements.section-toggle': {
    label: 'Collapsible section header in the announcement form',
    perField: true,
    panel: true,
  },
  'admin.announcements.start-date': {
    label: 'Start date field in the announcement form',
    panel: true,
  },
  'admin.announcements.start-time': {
    label: 'Start time field in the announcement form',
    panel: true,
  },
  'admin.announcements.target-add': {
    label: 'Add target user button in the announcement form',
    panel: true,
  },
  'admin.announcements.target-building': {
    label: 'Target building switch in the announcement form',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.announcements.target-email': {
    label: 'Target user email field in the announcement form',
    panel: true,
  },
  'admin.announcements.target-remove': {
    label: 'Remove target user button in the announcement form',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.announcements.text-bg-color': {
    label: 'Background color picker in the text announcement editor',
    panel: true,
  },
  'admin.announcements.text-content': {
    label: 'Message content field in the text announcement editor',
    panel: true,
  },
  'admin.announcements.text-font-size': {
    label: 'Font size field in the text announcement editor',
    panel: true,
  },
  'admin.announcements.toggle-active': {
    label: 'Activate or deactivate button on an announcement row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.announcements.voice-level': {
    label: 'Voice level button in the announcement expectations editor',
    perField: true,
    panel: true,
  },
  'admin.announcements.widget-type': {
    label: 'Widget type select in the announcement form',
    panel: true,
  },
  'admin.announcements.width': {
    label: 'Width field in the announcement form',
    panel: true,
  },
  'admin.announcements.work-mode': {
    label: 'Work mode select in the announcement expectations editor',
    panel: true,
  },
  'admin.backgrounds.access-level': {
    label: 'Access level button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.active-toggle': {
    label: 'Active switch on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.beta-user-add': {
    label: 'Add beta user button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.beta-user-input': {
    label: 'Beta user email field on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.beta-user-remove': {
    label: 'Remove beta user button on a background',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.building-toggle': {
    label: 'Building assignment button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.category-cancel': {
    label: 'Cancel category button on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.category-edit': {
    label: 'Edit category button on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.category-input': {
    label: 'Category field on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.category-name-input': {
    label: 'New category name field in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.category-note': {
    label: 'Note category button in Backgrounds',
    persists: true,
    panel: true,
  },
  'admin.backgrounds.category-save': {
    label: 'Save category button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.delete-preset': {
    label: 'Delete button on a background',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.backgrounds.featured-toggle': {
    label: 'Featured star button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.filter-active': {
    label: 'Active filter button in Backgrounds',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.filter-availability': {
    label: 'Availability filter button in Backgrounds',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.filter-building': {
    label: 'Building filter button in Backgrounds',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.filter-category': {
    label: 'Category filter button in Backgrounds',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.filters-toggle': {
    label: 'Mobile filters toggle in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.google-drive': {
    label: 'Google Drive button in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.manage-categories': {
    label: 'Manage categories button in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.media-type': {
    label: 'Media type button in Backgrounds',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.rename-cancel': {
    label: 'Cancel rename button on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.rename-edit': {
    label: 'Rename button on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.rename-input': {
    label: 'Rename field on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.rename-save': {
    label: 'Save name button on a background',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.restore-defaults': {
    label: 'Restore defaults button in Backgrounds',
    persists: true,
    panel: true,
  },
  'admin.backgrounds.stock-load-more': {
    label: 'Load more button in the stock photo picker',
    panel: true,
  },
  'admin.backgrounds.stock-photo': {
    label: 'Stock photo result in the stock photo picker',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.backgrounds.stock-photos': {
    label: 'Stock photos button in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.stock-search': {
    label: 'Stock photo search field in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.tag-input': {
    label: 'Tag field on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.tag-remove': {
    label: 'Remove tag button on a background',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.backgrounds.tag-suggestion': {
    label: 'Suggested tag button on a background',
    perField: true,
    panel: true,
  },
  'admin.backgrounds.upload': {
    label: 'Upload new button in Backgrounds',
    persists: true,
    panel: true,
  },
  'admin.backgrounds.view-grid': {
    label: 'Grid view button in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.view-list': {
    label: 'List view button in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.youtube-add': {
    label: 'Add video button in Backgrounds',
    persists: true,
    panel: true,
  },
  'admin.backgrounds.youtube-label': {
    label: 'YouTube video label field in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.youtube-url': {
    label: 'YouTube URL field in Backgrounds',
    panel: true,
  },
  'admin.backgrounds.default-district': {
    label: 'District default background for new boards',
    persists: true,
    panel: true,
  },
  'admin.backgrounds.default-building': {
    label: "A building's default background for new boards",
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.district.switch': {
    label:
      "Switch on a row of another district's District Widgets or Features tab",
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.district.search': {
    label: "Search box on another district's District Widgets or Features tab",
    perField: true,
    panel: true,
  },
  'admin.previews.district-switch': {
    label: 'District switch on a Previews row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.import-source': {
    label: 'An import kind in What each import offers (opens its widget list)',
    perField: true,
    panel: true,
  },
  'admin.previews.import-source-switch': {
    label: 'On/off switch for an import kind in What each import offers',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.import-widget': {
    label: 'Widget checkbox under an import kind in What each import offers',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.import-ai-switch': {
    label: 'With AI switch for a widget in What each import offers',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.import-ai-limit': {
    label: 'Daily limit field for a widget with AI in What each import offers',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.focus-hours-start': {
    label: 'Start time field in Focus session hours',
    panel: true,
  },
  'admin.previews.focus-hours-end': {
    label: 'End time field in Focus session hours',
    panel: true,
  },
  'admin.previews.focus-hours-day': {
    label: 'Day button in Focus session hours',
    perField: true,
    panel: true,
  },
  'admin.previews.focus-hours-save': {
    label: 'Save button in Focus session hours',
    persists: true,
    panel: true,
  },
  'admin.previews.graduate': {
    label: 'Graduate button on a Previews row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.previews.wrap-up': {
    label: 'Finish menu button on a Previews row (opens Graduate and Retire)',
    perField: true,
    panel: true,
  },
  'admin.previews.retire': {
    label: 'Retire button on a Previews row (opens a GitHub issue)',
    perField: true,
    panel: true,
  },
  'admin.analytics.active-students-search': {
    label: 'Search field in the active students list',
    panel: true,
  },
  'admin.analytics.building-filter': {
    label: 'Building filter dropdown in Analytics',
    panel: true,
  },
  'admin.analytics.user-building-filter': {
    label: 'Building filter dropdown in the Analytics user list',
    panel: true,
  },
  'admin.analytics.cohort-group': {
    label: 'Season or month buttons in Analytics retention chart',
    perField: true,
    panel: true,
  },
  'admin.analytics.domain-filter': {
    label: 'Domain filter dropdown in Analytics',
    panel: true,
  },
  'admin.analytics.group': {
    label: 'Group by buttons in Analytics overview',
    perField: true,
    panel: true,
  },
  'admin.analytics.kpi-card': {
    label: 'KPI cards in Analytics overview',
    perField: true,
    panel: true,
  },
  'admin.analytics.range': {
    label: 'Time range buttons in Analytics overview',
    perField: true,
    panel: true,
  },
  'admin.analytics.tab': {
    label: 'Analytics tabs',
    perField: true,
    panel: true,
  },
  'admin.analytics.active-group': {
    label: 'Staff or students buttons on the active users chart',
    perField: true,
    panel: true,
  },
  'admin.analytics.recency': {
    label: 'Rows in the last active chart, open the names',
    perField: true,
    panel: true,
  },
  'admin.analytics.insight': {
    label: 'Rows in the needs attention list in Analytics',
    perField: true,
    panel: true,
  },
  'admin.analytics.section-select': {
    label: 'Section dropdown in Analytics on a phone',
    panel: true,
  },
  'admin.analytics.grade-filter': {
    label: 'Grade filter dropdown in the Analytics staff section',
    panel: true,
  },
  'admin.analytics.subject-filter': {
    label: 'Subject filter dropdown in the Analytics staff section',
    panel: true,
  },
  'admin.analytics.copy-emails': {
    label: 'Copy emails button in an Analytics name list',
    panel: true,
  },
  'admin.analytics.message-group': {
    label: 'Message group button in an Analytics name list',
    panel: true,
  },
  'admin.analytics.message-title': {
    label: 'Title field in an Analytics group message',
    panel: true,
  },
  'admin.analytics.message-text': {
    label: 'Message field in an Analytics group message',
    panel: true,
  },
  'admin.analytics.message-until': {
    label: 'Show until date in an Analytics group message',
    panel: true,
  },
  'admin.analytics.message-send': {
    label: 'Send button in an Analytics group message',
    panel: true,
  },
  'admin.analytics.message-back': {
    label: 'Button back to the name list in an Analytics group message',
    panel: true,
  },
  'admin.analytics.download-names': {
    label: 'Download button in an Analytics name list',
    panel: true,
  },
  'admin.analytics.building-widget': {
    label: 'Widget gaps listed for a building in Analytics',
    perField: true,
    panel: true,
  },
  'admin.analytics.widget-view': {
    label: 'Activity or By building buttons in the widget table',
    perField: true,
    panel: true,
  },
  'admin.analytics.widget-filter': {
    label: 'All, Growing and Falling buttons in the widget table',
    perField: true,
    panel: true,
  },
  'admin.analytics.ai-range': {
    label: 'Time range buttons for AI requests by feature',
    perField: true,
    panel: true,
  },
  'admin.analytics.spend-range': {
    label: 'Time range buttons for estimated AI spend',
    perField: true,
    panel: true,
  },
  'admin.analytics.user-search': {
    label: 'Email search field in the users table',
    panel: true,
  },
  'admin.analytics.user-sort': {
    label: 'Sortable column headers in the users table',
    perField: true,
    panel: true,
  },
  'admin.analytics.widget-search': {
    label: 'Search field in the widget usage table',
    panel: true,
  },
  'admin.analytics.widget-sort': {
    label: 'Sortable column buttons in the widget usage table',
    perField: true,
    panel: true,
  },
  'admin.analytics.widget-users-building': {
    label: 'Building filter in a widget users list',
    panel: true,
  },
  'admin.analytics.widget-users-search': {
    label: 'Email search field in a widget users list',
    panel: true,
  },
  'admin.analytics.widget-users-sort': {
    label: 'Sortable column headers in a widget users list',
    perField: true,
    panel: true,
  },
  'admin.analytics.widget-users-toggle': {
    label: 'Widget name in the widget usage table, opens its users',
    perField: true,
    panel: true,
  },
  'admin.dock-defaults.building': {
    label: 'Dock by default switch for a building',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.add-period': {
    label: 'Add period button in Gradebook settings',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.cancel-remove-configuration': {
    label: 'Cancel delete configuration button in Gradebook settings',
    panel: true,
  },
  'admin.gradebook-settings.cancel-remove-period-set': {
    label: 'Cancel delete period set button in Gradebook settings',
    panel: true,
  },
  'admin.gradebook-settings.configuration-name': {
    label: 'Configuration name field in Gradebook settings',
    panel: true,
  },
  'admin.gradebook-settings.configuration-select': {
    label: 'Configuration dropdown in Gradebook settings',
    panel: true,
  },
  'admin.gradebook-settings.confirm-delete-configuration': {
    label: 'Confirm delete configuration button in Gradebook settings',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.confirm-delete-period-set': {
    label: 'Confirm delete period set button in Gradebook settings',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.default-configuration': {
    label: 'Default configuration switch in Gradebook settings',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.delete-configuration': {
    label: 'Delete configuration button in Gradebook settings',
    destructive: true,
    panel: true,
  },
  'admin.gradebook-settings.delete-period-set': {
    label: 'Delete period set button in Gradebook settings',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.gradebook-settings.duplicate-configuration': {
    label: 'Duplicate configuration button in Gradebook settings',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.new-configuration': {
    label: 'New configuration button in Gradebook settings',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.new-period-set': {
    label: 'New period set button in Gradebook settings',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.period-date': {
    label: 'Period start and end date fields in Gradebook settings',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.period-name': {
    label: 'Period name field in Gradebook settings',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.period-preset': {
    label: 'Quarters and semesters preset buttons in Gradebook settings',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.period-set-name': {
    label: 'Period set name field in Gradebook settings',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.remove-period': {
    label: 'Remove period button in Gradebook settings',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.gradebook-settings.rename-configuration': {
    label: 'Rename configuration button in Gradebook settings',
    panel: true,
  },
  'admin.links.copy': {
    label: 'Copy short URL button in a short link row',
    perField: true,
    panel: true,
  },
  'admin.links.copy-created': {
    label: 'Copy button for the newly created short link',
    panel: true,
  },
  'admin.links.create': {
    label: 'Create short link button',
    persists: true,
    panel: true,
  },
  'admin.links.delete': {
    label: 'Delete button in a short link row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.links.destination': {
    label: 'Destination URL field in the short link form',
    panel: true,
  },
  'admin.links.edit': {
    label: 'Edit button in a short link row',
    perField: true,
    panel: true,
    rows: true,
  },
  'admin.links.edit-cancel': {
    label: 'Cancel button in the edit short link dialog',
    panel: true,
  },
  'admin.links.edit-destination': {
    label: 'Destination field in the edit short link dialog',
    panel: true,
  },
  'admin.links.edit-label': {
    label: 'Label field in the edit short link dialog',
    panel: true,
  },
  'admin.links.edit-save': {
    label: 'Save button in the edit short link dialog',
    persists: true,
    panel: true,
  },
  'admin.links.label': {
    label: 'Label field in the short link form',
    panel: true,
  },
  'admin.links.modal-close': {
    label: 'Close button in the edit short link dialog',
    panel: true,
  },
  'admin.links.search': {
    label: 'Search field in the short links list',
    panel: true,
  },
  'admin.links.shorten-url': {
    label: 'Shorten URL button',
    persists: true,
    panel: true,
  },
  'admin.links.slug': {
    label: 'Custom slug field in the short link form',
    panel: true,
  },
  'admin.mini-app-library.building': {
    label: 'Building buttons in the mini app editor',
    perField: true,
    panel: true,
  },
  'admin.mini-app-library.cancel': {
    label: 'Cancel button in the mini app editor',
    panel: true,
  },
  'admin.mini-app-library.delete': {
    label: 'Delete button in a mini app row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.mini-app-library.edit': {
    label: 'Edit button in a mini app row',
    perField: true,
    panel: true,
  },
  'admin.mini-app-library.html-code': {
    label: 'HTML code field in the mini app editor',
    panel: true,
  },
  'admin.mini-app-library.modal-close': {
    label: 'Close button in the mini app library',
    panel: true,
  },
  'admin.mini-app-library.move-up': {
    label: 'Move up button in a mini app row',
    perField: true,
    panel: true,
  },
  'admin.mini-app-library.new-app': {
    label: 'New app button in the mini app library',
    panel: true,
  },
  'admin.mini-app-library.save': {
    label: 'Save button in the mini app editor',
    persists: true,
    panel: true,
  },
  'admin.mini-app-library.title': {
    label: 'Title field in the mini app editor',
    panel: true,
  },
  'admin.music.add-station': {
    label: 'Add station button in Music manager',
    panel: true,
  },
  'admin.music.building': {
    label: 'Building buttons in the station editor',
    perField: true,
    panel: true,
  },
  'admin.music.cancel': {
    label: 'Cancel button in the station editor',
    panel: true,
  },
  'admin.music.channel': {
    label: 'Channel field in the station editor',
    panel: true,
  },
  'admin.music.delete': {
    label: 'Delete button in a station row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.music.edit': {
    label: 'Edit button in a station row',
    perField: true,
    panel: true,
  },
  'admin.music.genre': {
    label: 'Genre dropdown in the station editor',
    panel: true,
  },
  'admin.music.modal-close': {
    label: 'Close button in the music library dialog',
    panel: true,
  },
  'admin.music.modal-done': {
    label: 'Close footer button in the music library dialog',
    panel: true,
  },
  'admin.music.save': {
    label: 'Save station button in the station editor',
    persists: true,
    panel: true,
  },
  'admin.music.thumbnail-browse': {
    label: 'Browse thumbnail button in the station editor',
    panel: true,
  },
  'admin.music.thumbnail-remove': {
    label: 'Remove thumbnail button in the station editor',
    destructive: true,
    panel: true,
  },
  'admin.music.thumbnail-url': {
    label: 'Thumbnail image URL field in the station editor',
    panel: true,
  },
  'admin.music.title': {
    label: 'Title field in the station editor',
    panel: true,
  },
  'admin.music.url': {
    label: 'URL field in the station editor',
    panel: true,
  },
  'admin.pdf-library.building': {
    label: 'Building buttons in the PDF editor',
    perField: true,
    panel: true,
  },
  'admin.pdf-library.cancel': {
    label: 'Cancel button in the PDF editor',
    panel: true,
  },
  'admin.pdf-library.delete': {
    label: 'Delete button in a PDF row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.pdf-library.edit': {
    label: 'Edit button in a PDF row',
    perField: true,
    panel: true,
  },
  'admin.pdf-library.modal-close': {
    label: 'Close button in the PDF library',
    panel: true,
  },
  'admin.pdf-library.move-up': {
    label: 'Move up button in a PDF row',
    perField: true,
    panel: true,
  },
  'admin.pdf-library.new-pdf': {
    label: 'New PDF button in the PDF library',
    panel: true,
  },
  'admin.pdf-library.save': {
    label: 'Save button in the PDF editor',
    persists: true,
    panel: true,
  },
  'admin.pdf-library.save-settings': {
    label: 'Save settings button in the PDF library',
    persists: true,
    panel: true,
  },
  'admin.pdf-library.tab-library': {
    label: 'Library tab in the PDF library',
    panel: true,
  },
  'admin.pdf-library.tab-settings': {
    label: 'Settings tab in the PDF library',
    panel: true,
  },
  'admin.pdf-library.title': {
    label: 'Title field in the PDF editor',
    panel: true,
  },
  'admin.pdf-library.upload-pdf': {
    label: 'Upload PDF button in the PDF editor',
    persists: true,
    panel: true,
  },
  'admin.routines.close': {
    label: 'Close button in Instructional routines manager',
    panel: true,
  },
  'admin.routines.delete': {
    label: 'Delete button in a routine row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.routines.edit': {
    label: 'Edit button in a routine row',
    perField: true,
    panel: true,
  },
  'admin.routines.new-routine': {
    label: 'New routine button in Instructional routines manager',
    panel: true,
  },
  'admin.save-template.building': {
    label: 'Building buttons in Save as template',
    perField: true,
    panel: true,
  },
  'admin.save-template.existing-template': {
    label: 'Existing template dropdown in Save as template',
    panel: true,
  },
  'admin.save-template.new-name': {
    label: 'New template name field in Save as template',
    panel: true,
  },
  'admin.save-template.save-new': {
    label: 'Save as new template button',
    persists: true,
    panel: true,
  },
  'admin.save-template.update-existing': {
    label: 'Update template button in Save as template',
    persists: true,
    panel: true,
  },
  'admin.schoology.add-category': {
    label: 'Add category button in Schoology categories',
    panel: true,
  },
  'admin.schoology.category-name': {
    label: 'Category name field in Schoology categories',
    perField: true,
    panel: true,
  },
  'admin.schoology.category-weight': {
    label: 'Category weight field in Schoology categories',
    perField: true,
    panel: true,
  },
  'admin.schoology.remove-category': {
    label: 'Remove category button in Schoology categories',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.schoology.save': {
    label: 'Save button in Schoology categories',
    persists: true,
    panel: true,
  },
  'admin.standards.seed': {
    label: 'Seed standards button',
    persists: true,
    panel: true,
  },
  'admin.stickers.grade-level': {
    label: 'Grade level buttons on a sticker',
    perField: true,
    panel: true,
  },
  'admin.stickers.modal-close': {
    label: 'Close button in the sticker library',
    panel: true,
  },
  'admin.stickers.remove': {
    label: 'Remove button on a sticker',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.stickers.save': {
    label: 'Save button in the sticker library',
    persists: true,
    panel: true,
  },
  'admin.stickers.upload': {
    label: 'Upload area in the sticker library',
    persists: true,
    panel: true,
  },
  'admin.support-staff.notice': {
    label: 'When an admin adds support staff switch in Admin Settings',
    persists: true,
    panel: true,
  },
  'admin.org.edit-user-position': {
    label: 'Position picker in the Edit user dialog in Admin Settings',
    panel: true,
  },
  'learning.back': {
    label: 'Back to board button on the Professional Learning page',
  },
  'learning.tab-required': {
    label: 'Required tab on the Professional Learning page',
  },
  'learning.tab-catalog': {
    label: 'Catalog tab on the Professional Learning page',
  },
  'learning.tab-completed': {
    label: 'Completed tab on the Professional Learning page',
  },
  'admin.learning.role-email': {
    label:
      'Staff email box for Authors and managers in Admin Settings > Professional Learning',
    panel: true,
  },
  'admin.learning.role-new': {
    label:
      'Role picker for a new Author or Manager in Admin Settings > Professional Learning',
    panel: true,
  },
  'admin.learning.role-add': {
    label:
      'Add button for Authors and managers in Admin Settings > Professional Learning',
    panel: true,
    persists: true,
  },
  'admin.learning.role': {
    label: "A person's role in Admin Settings > Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'admin.learning.role-remove': {
    label:
      'Remove button on an Author or Manager in Admin Settings > Professional Learning',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'admin.learning.position-name': {
    label: 'New position box in Admin Settings > Professional Learning',
    panel: true,
  },
  'admin.learning.position-add': {
    label: 'Add position button in Admin Settings > Professional Learning',
    panel: true,
    persists: true,
  },
  'admin.learning.position': {
    label: "A position's name in Admin Settings > Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'admin.learning.position-remove': {
    label: 'Remove position button in Admin Settings > Professional Learning',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'admin.learning.positions-csv': {
    label:
      'Email and position list box in Admin Settings > Professional Learning',
    panel: true,
  },
  'admin.learning.positions-apply': {
    label: 'Set positions button in Admin Settings > Professional Learning',
    panel: true,
    persists: true,
  },
  'admin.learning.tag-name': {
    label: 'New tag box in Admin Settings > Professional Learning',
    panel: true,
  },
  'admin.learning.tag-add': {
    label: 'Add tag button in Admin Settings > Professional Learning',
    panel: true,
    persists: true,
  },
  'admin.learning.tag-remove': {
    label: 'Remove button on a tag in Admin Settings > Professional Learning',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'learning.tab-manage': {
    label:
      'Modules tab on the Professional Learning page, for Authors and Managers',
  },
  'learning.tab-paths': {
    label:
      'Paths tab on the Professional Learning page, for Authors and Managers',
  },
  'learning.tab-reports': {
    label:
      'Reports tab on Professional Learning, for Managers, with the district report',
  },
  'learning.module-new': {
    label: 'New module button on the Modules tab of Professional Learning',
    panel: true,
    creates: true,
  },
  'learning.module-edit': {
    label: 'A module in the list on the Modules tab of Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.module-delete': {
    label:
      'Delete button on a module on the Modules tab of Professional Learning',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'learning.module-save': {
    label: 'Save button in the module editor on Professional Learning',
    panel: true,
    persists: true,
    creates: true,
  },
  'learning.module-title': {
    label: 'Title box in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-objective': {
    label: 'Objective box in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-hours': {
    label: 'Hours box in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-min-minutes': {
    label: 'Minimum time box in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-format': {
    label: 'Format picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-category': {
    label: 'Category picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-topics': {
    label:
      'Mandatory topics picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-positions': {
    label: 'Positions picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-levels': {
    label:
      'Building levels picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-tags': {
    label: 'Tags picker in the module editor on Professional Learning',
    panel: true,
  },
  'learning.part-add': {
    label: 'Add part button in the module editor on Professional Learning',
    panel: true,
  },
  'learning.part-item': {
    label:
      "A Part's activity picker in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-title': {
    label: "A Part's title box in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-url': {
    label:
      "A link Part's address box in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-prompt': {
    label: "A Part's prompt box in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-requirement': {
    label:
      "A Part's requirement picker in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-min-score': {
    label:
      "A Part's lowest passing score box in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.report-grant-email': {
    label:
      'Email box for giving another attempt on a module report on Professional Learning, shown when someone is out of attempts',
    panel: true,
  },
  'learning.report-grant-attempt': {
    label:
      'Give another attempt button on a module report on Professional Learning, shown when someone is out of attempts',
    panel: true,
    persists: true,
  },
  'learning.licensure-add': {
    label:
      'Add license details button on the Completed tab of Professional Learning',
    panel: true,
  },
  'learning.licensure-edit': {
    label:
      'Edit button on the License renewal card on the Completed tab of Professional Learning',
    panel: true,
  },
  'learning.licensure-tier': {
    label:
      'License tier select in the license details form on Professional Learning',
    panel: true,
  },
  'learning.licensure-renewal': {
    label:
      'Renewal date box in the license details form on Professional Learning',
    panel: true,
  },
  'learning.licensure-hours': {
    label:
      'Approved hours box in the license details form on Professional Learning',
    panel: true,
  },
  'learning.licensure-topics': {
    label:
      'Mandatory topics finished menu in the license details form on Professional Learning',
    panel: true,
  },
  'learning.licensure-save': {
    label: 'Save button in the license details form on Professional Learning',
    panel: true,
    persists: true,
  },
  'learning.licensure-cancel': {
    label: 'Cancel button in the license details form on Professional Learning',
    panel: true,
  },
  'learning.licensure-remove': {
    label:
      'Remove license details button in the license details form on Professional Learning',
    panel: true,
    destructive: true,
  },
  'learning.report-remind': {
    label:
      'Email a reminder button on a module report on Professional Learning, shown when assigned staff have not finished',
    panel: true,
    persists: true,
  },
  'learning.assign-repeat': {
    label: 'Repeat select for a new module assignment on Professional Learning',
    panel: true,
  },
  'learning.assign-reopens': {
    label:
      'Reopens on date for a new assignment that repeats every year, on Professional Learning',
    panel: true,
  },
  'learning.part-attempts': {
    label:
      "A Part's attempts select, shown with a lowest passing score, in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-wait': {
    label:
      "A Part's wait after a missed score select in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-up': {
    label:
      "A Part's move up button in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-down': {
    label:
      "A Part's move down button in the module editor on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-remove': {
    label:
      "A Part's remove button in the module editor on Professional Learning",
    perField: true,
    panel: true,
    destructive: true,
  },
  'learning.module-status': {
    label: 'Status menu in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-catalog': {
    label:
      'Show in the Catalog box in the module editor on Professional Learning',
    panel: true,
  },
  'learning.module-assign': {
    label:
      'Assign button on a published module on the Modules tab of Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.module-report': {
    label:
      'Report button on a published module on the Modules tab of Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.module-event-codes': {
    label:
      'Event codes button on a published module with an Event Part on the Modules tab of Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.event-codes-part': {
    label:
      'Event select on the Event codes screen, for a module with more than one Event Part',
    panel: true,
  },
  'learning.event-codes-stage': {
    label:
      'Check-in and Check-out switch on the Event codes screen on Professional Learning',
    panel: true,
  },
  'learning.event-codes-new': {
    label:
      'New codes button on the Event codes screen on Professional Learning',
    panel: true,
    persists: true,
  },
  'learning.path-report': {
    label:
      'Report button on a published path on the Paths tab of Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.report-export': {
    label:
      'Export to Sheets button on a module or path report on Professional Learning',
    panel: true,
    creates: true,
  },
  'learning.report-year': {
    label: 'School year select on the district report on Professional Learning',
    panel: true,
  },
  'learning.report-required': {
    label:
      'Required training row on the district report on Professional Learning, which opens its counts by building and position',
    perField: true,
    panel: true,
  },
  'learning.report-open': {
    label:
      'Open sheet link on a module or path report on Professional Learning',
    panel: true,
  },
  'learning.assign-positions': {
    label: 'Positions menu in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-buildings': {
    label: 'Buildings menu in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-person': {
    label: 'Add a person box in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-person-add': {
    label: 'Add person button in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-person-remove': {
    label:
      'Remove button on a person in the Assign view on Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.assign-due': {
    label: 'Due date box in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-save': {
    label: 'Assign button in the Assign view on Professional Learning',
    panel: true,
    persists: true,
    creates: true,
  },
  'learning.assign-remove': {
    label:
      'Remove button on an assignment in the Assign view on Professional Learning',
    perField: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'learning.path-new': {
    label: 'New path button on the Paths tab of Professional Learning',
    panel: true,
    creates: true,
  },
  'learning.path-edit': {
    label: 'A path in the list on the Paths tab of Professional Learning',
    panel: true,
    perField: true,
  },
  'learning.path-assign': {
    label:
      'Assign button on a published path on the Paths tab of Professional Learning',
    panel: true,
    perField: true,
  },
  'learning.path-delete': {
    label: 'Delete button on a path on the Paths tab of Professional Learning',
    panel: true,
    perField: true,
    persists: true,
    destructive: true,
  },
  'learning.path-save': {
    label: 'Save button in the path editor on Professional Learning',
    panel: true,
    persists: true,
    creates: true,
  },
  'learning.path-status': {
    label: 'Status menu in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-catalog': {
    label:
      'Show in the Catalog box in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-title': {
    label: 'Title box in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-objective': {
    label: 'Objective box in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-hours': {
    label: 'Hours box in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-format': {
    label: 'Format picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-category': {
    label: 'Category picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-topics': {
    label:
      'Mandatory topics picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-positions': {
    label: 'Positions picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-levels': {
    label: 'Building levels picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-tags': {
    label: 'Tags picker in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-module-add': {
    label: 'Add module button in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-tab-map': {
    label: 'Map tab in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-tab-details': {
    label: 'Details tab in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-node': {
    label:
      "A module's card on the map in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-module': {
    label: "A module's picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-next': {
    label:
      "A module's After this module picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-to': {
    label:
      "A module's Goes to picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-module-keep': {
    label:
      'A route to keep when removing a split module in the path editor on Professional Learning',
    panel: true,
    perField: true,
    destructive: true,
  },
  'learning.path-insert': {
    label:
      'Add module button on a line of the map in the path editor on Professional Learning',
    panel: true,
    perField: true,
  },
  'learning.path-undo': {
    label: 'Undo button in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-redo': {
    label: 'Redo button in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-notice-undo': {
    label:
      'Undo button on the removed modules notice in the path editor on Professional Learning',
    panel: true,
  },
  'learning.path-module-remove': {
    label:
      "A module's remove button in the path editor on Professional Learning",
    panel: true,
    perField: true,
    destructive: true,
  },
  'learning.path-score-part': {
    label:
      "A score route's Part picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-score-min': {
    label:
      "A score route's lowest score box in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-pass': {
    label:
      "A score route's or more Goes to picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-otherwise': {
    label:
      "A split's under the score or Everyone else Goes to picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-branch-ids': {
    label:
      "A route's positions or building levels picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-branch-to': {
    label:
      "A route's Goes to picker in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.path-branch-remove': {
    label:
      "A route's remove button in the path editor on Professional Learning",
    panel: true,
    perField: true,
    destructive: true,
  },
  'learning.path-branch-add': {
    label:
      "A module's Add route button in the path editor on Professional Learning",
    panel: true,
    perField: true,
  },
  'learning.required-search': {
    label: 'Search box on the Required tab of Professional Learning',
  },
  'learning.required-search-clear': {
    label: 'Clear search button on the Required tab of Professional Learning',
  },
  'learning.required-status': {
    label: 'Status filter on the Required tab of Professional Learning',
  },
  'learning.completed-search': {
    label: 'Search box on the Completed tab of Professional Learning',
  },
  'learning.completed-search-clear': {
    label: 'Clear search button on the Completed tab of Professional Learning',
  },
  'learning.catalog-type': {
    label:
      'Modules or paths filter on the Catalog tab of Professional Learning',
  },
  'learning.completed-type': {
    label:
      'Modules or paths filter on the Completed tab of Professional Learning',
  },
  'learning.completed-category': {
    label: 'Category filter on the Completed tab of Professional Learning',
  },
  'learning.manage-search': {
    label: 'Search box on the Modules and Paths tabs of Professional Learning',
    panel: true,
  },
  'learning.manage-search-clear': {
    label:
      'Clear search button on the Modules and Paths tabs of Professional Learning',
    panel: true,
  },
  'learning.manage-status': {
    label:
      'Drafts or published filter on the Modules and Paths tabs of Professional Learning',
    panel: true,
  },
  'learning.manage-author': {
    label:
      'Author filter on the Modules and Paths tabs of Professional Learning',
    panel: true,
  },
  'learning.assign-search': {
    label:
      'Search box over the Assigned list in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.assign-search-clear': {
    label:
      'Clear search button over the Assigned list in the Assign view on Professional Learning',
    panel: true,
  },
  'learning.report-required-search': {
    label:
      'Search box over Required training on the district report on Professional Learning',
    panel: true,
  },
  'learning.report-required-search-clear': {
    label:
      'Clear search button over Required training on the district report on Professional Learning',
    panel: true,
  },
  'learning.report-required-type': {
    label:
      'Modules or paths filter over Required training on the district report on Professional Learning',
    panel: true,
  },
  'learning.catalog-search': {
    label: 'Search box on the Catalog tab of Professional Learning',
  },
  'learning.catalog-search-clear': {
    label: 'Clear search button on the Catalog tab of Professional Learning',
  },
  'learning.catalog-category': {
    label: 'Category filter on the Catalog tab of Professional Learning',
  },
  'learning.catalog-topic': {
    label: 'Mandatory topic filter on the Catalog tab of Professional Learning',
  },
  'learning.catalog-tag': {
    label: 'Tag filter on the Catalog tab of Professional Learning',
  },
  'learning.catalog-sort': {
    label: 'Sort menu on the Catalog tab of Professional Learning',
  },
  'learning.module-open': {
    label:
      'A module in a Required, Catalog or Completed list on Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.module-copy-link': {
    label: 'Copy link button on a published module row in the Modules tab',
    panel: true,
  },
  'learning.path-copy-link': {
    label: 'Copy link button on a published path row in the Paths tab',
    panel: true,
  },
  'learning.path-open': {
    label:
      'A path in a Required, Catalog or Completed list on Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.path-open-next': {
    label:
      'Open button for the next module on an open path on Professional Learning',
    panel: true,
  },
  'learning.path-map-module': {
    label:
      "A module's card on the map of an open path on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.path-retry': {
    label:
      'Try again button when a finished path record fails on Professional Learning',
    panel: true,
    persists: true,
  },
  'learning.part-open-link': {
    label:
      "A Link Part's Open link button in an open module on Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-upload': {
    label:
      "An Upload Part's Upload file button in an open module on Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-connect-drive': {
    label:
      "An Upload Part's Connect Google Drive button in an open module on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-upload-retry': {
    label:
      "An Upload Part's Try again button, shown when the uploaded file was not saved to the module",
    perField: true,
    panel: true,
  },
  'learning.part-uploaded-file': {
    label:
      'The uploaded file link on a finished Upload Part in Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.part-event-code': {
    label:
      "An Event Part's check-in or check-out code box in an open module on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-event-submit': {
    label:
      "An Event Part's Check in or Check out button in an open module on Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-reflection': {
    label:
      "A Reflection Part's text box in an open module on Professional Learning",
    perField: true,
    panel: true,
  },
  'learning.part-submit': {
    label:
      "A Reflection Part's Submit button in an open module on Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-activity': {
    label:
      'An activity Part playing inside the module page on Professional Learning',
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-requirement-line': {
    label:
      "The line under a Part's title saying what finishes it, in an open module on Professional Learning",
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-select': {
    label:
      'A Part in the list beside an open module on Professional Learning (0 is the Overview)',
    perField: true,
    panel: true,
    persists: true,
  },
  'learning.part-next': {
    label:
      'Next part button on a finished Part in an open module on Professional Learning',
    panel: true,
  },
  'learning.module-start': {
    label:
      "Start or Continue button on an open module's Overview on Professional Learning",
    panel: true,
  },
  'learning.module-finish-select': {
    label:
      'Finish item at the end of the Parts list in an open module on Professional Learning',
    panel: true,
    persists: true,
  },
  'learning.module-finish-continue': {
    label:
      'Continue button on the finish screen of a completed module on Professional Learning',
    panel: true,
  },
  'learning.module-wait-continue': {
    label:
      'Continue button on the finish screen of a module waiting for its minimum time on Professional Learning',
    panel: true,
  },
  'learning.record-certificate': {
    label:
      'Certificate button on a completed module in the Completed tab on Professional Learning',
    perField: true,
    panel: true,
  },
  'learning.record-copy': {
    label:
      'Copy for Keep Certified button on a completed module in the Completed tab on Professional Learning',
    perField: true,
    panel: true,
  },
  'admin.support-staff.staff-email': {
    label: 'Staff member box in Admin Settings > Support staff',
    panel: true,
  },
  'admin.support-staff.student-search': {
    label: 'Student search box in Admin Settings > Support staff',
    panel: true,
  },
  'admin.support-staff.student': {
    label: 'Student result row in Admin Settings > Support staff',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'admin-support-staff-student',
  },
  'admin.support-staff.edit-students': {
    label:
      'Edit students button on a staff row in the add list in Admin Settings > Support staff',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'admin-support-staff-pending',
  },
  'admin.support-staff.drop-staff': {
    label:
      'Take off the list button on a staff row in the add list in Admin Settings > Support staff',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'admin-support-staff-pending',
  },
  'admin.support-staff.pick': {
    label: 'Student checkbox in the add list in Admin Settings > Support staff',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'admin-support-staff-pick',
  },
  'admin.support-staff.select-all': {
    label:
      'Select all checkbox in the add list in Admin Settings > Support staff',
    panel: true,
  },
  'admin.support-staff.add': {
    label: 'Add button in Admin Settings > Support staff',
    persists: true,
    panel: true,
  },
  'admin.support-staff.filter': {
    label:
      'Search box for staff, students and classes in Admin Settings > Support staff',
    panel: true,
  },
  'admin.support-staff.staff-row': {
    label:
      'Support staff row that opens their students in Admin Settings > Support staff',
    perField: true,
    panel: true,
  },
  'admin.support-staff.edit': {
    label:
      'Edit and Done button for the staff list in Admin Settings > Support staff',
    panel: true,
  },
  'admin.support-staff.select-student': {
    label: 'Student checkbox in Edit mode in Admin Settings > Support staff',
    perField: true,
    panel: true,
  },
  'admin.support-staff.remove': {
    label:
      'Remove button for selected students in Admin Settings > Support staff',
    panel: true,
    destructive: true,
    persists: true,
  },
  'admin.sub-presets.add-email': {
    label: 'Add email button in Preset sub emails',
    panel: true,
  },
  'admin.sub-presets.building': {
    label: 'Building dropdown in Preset sub emails',
    panel: true,
  },
  'admin.sub-presets.email': {
    label: 'Email field in Preset sub emails',
    panel: true,
  },
  'admin.sub-presets.remove-email': {
    label: 'Remove email button in Preset sub emails',
    destructive: true,
    panel: true,
  },
  'admin.sub-presets.save': {
    label: 'Save button in Preset sub emails',
    persists: true,
    panel: true,
  },
  'admin.getting-started.pick-tour': {
    label: 'Tour to add in Getting Started settings',
    panel: true,
  },
  'admin.getting-started.add': {
    label: 'Add button in Getting Started settings',
    persists: true,
    panel: true,
  },
  'admin.getting-started.tier': {
    label: 'Tier select on a Getting Started tour',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.getting-started.done-when': {
    label: 'Checks off select on a Getting Started tour',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.getting-started.move-up': {
    label: 'Move up button on a Getting Started tour',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.getting-started.move-down': {
    label: 'Move down button on a Getting Started tour',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.getting-started.remove': {
    label: 'Remove button on a Getting Started tour',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.import-block-list.add': {
    label: 'Add button in Import block list',
    persists: true,
    panel: true,
  },
  'admin.district-library.upload': {
    label: 'Upload package file button in District library',
    panel: true,
  },
  'admin.district-library.confirm-upload': {
    label: 'Add to library button after reviewing a package file',
    persists: true,
    creates: true,
    panel: true,
  },
  'admin.district-library.cancel-upload': {
    label: 'Cancel button after reviewing a package file',
    panel: true,
  },
  'admin.district-library.publish': {
    label: 'Publish or Unpublish button in a District library row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.district-library.targeting': {
    label: 'Access button in a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.replace': {
    label: 'Replace button in a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.delete': {
    label: 'Delete button in a District library row',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.district-library.everyone': {
    label:
      'Every teacher in the district checkbox in District library targeting',
    perField: true,
    panel: true,
  },
  'admin.district-library.building': {
    label: 'Building checkbox in District library targeting, by building id',
    perField: true,
    panel: true,
  },
  'admin.district-library.grade': {
    label: 'Grade checkbox in District library targeting, by grade',
    perField: true,
    panel: true,
  },
  'admin.district-library.teachers': {
    label: 'Teachers email box in District library targeting',
    perField: true,
    panel: true,
  },
  'admin.district-library.save-targeting': {
    label: 'Save button in District library targeting',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.district-library.cancel-targeting': {
    label: 'Cancel button in District library targeting',
    perField: true,
    panel: true,
  },
  'admin.district-library.upload-folder': {
    label: 'Put new items in folder menu after reviewing a package file',
    panel: true,
  },
  'admin.district-library.new-folder': {
    label: 'New folder button in District library folders',
    panel: true,
  },
  'admin.district-library.folder-name': {
    label: 'Folder name field in District library folders',
    persists: true,
    creates: true,
    panel: true,
  },
  'admin.district-library.all-items': {
    label: 'All items in District library folders',
    panel: true,
  },
  'admin.district-library.drafts': {
    label: 'Drafts in District library folders',
    panel: true,
  },
  'admin.district-library.folder': {
    label: 'A folder in the District library folder list, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-expand': {
    label:
      'Expand or collapse arrow on a District library folder, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.open-folder': {
    label: 'A folder row in the open District library folder, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-targeting': {
    label: 'Folder Access button, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-menu': {
    label:
      'More actions menu for the open District library folder, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-rename': {
    label: 'Rename in a District library folder menu, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-new-inside': {
    label: 'New folder inside in a District library folder menu, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-move': {
    label: 'Move to folder in a District library folder menu, by folder id',
    perField: true,
    panel: true,
  },
  'admin.district-library.folder-delete': {
    label: 'Delete in a District library folder menu, by folder id',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.district-library.row-menu': {
    label: 'More actions menu in a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.select': {
    label: 'Select button for District library bulk actions',
    panel: true,
  },
  'admin.district-library.select-all': {
    label: 'Select all in District library selection',
    panel: true,
  },
  'admin.district-library.select-row': {
    label: 'Checkbox on a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.bulk-move': {
    label: 'Move button for selected District library items',
    panel: true,
  },
  'admin.district-library.repair-access': {
    label: 'Try again button on the District library access banner',
    panel: true,
  },
  'admin.district-library.repair-access-more': {
    label: 'More or Show less toggle on the District library access banner',
    panel: true,
  },
  'admin.district-library.move': {
    label: 'Move to folder in a District library row menu',
    perField: true,
    panel: true,
  },
  'admin.district-library.move-target': {
    label:
      'A folder in the District library Move to folder picker, by folder id',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.district-library.same-as-folder': {
    label: 'Same as folder choice in a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.own-audience': {
    label: 'Choose for this item choice in a District library row',
    perField: true,
    panel: true,
  },
  'admin.district-library.save-same-as-folder': {
    label: 'Save button for Same as folder in a District library row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.import-block-list.new-pattern': {
    label: 'New blocked address field in Import block list',
    panel: true,
  },
  'admin.import-block-list.remove': {
    label: 'Remove button in an Import block list row',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.import-block-list.restore-defaults': {
    label: 'Restore defaults button in Import block list',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.playground.new': {
    label: 'New sketch button in Admin Settings > Playground',
    persists: true,
    creates: true,
    panel: true,
  },
  'admin.playground.filter': {
    label: 'Open or Built switch in Admin Settings > Playground',
    panel: true,
  },
  'admin.playground.open': {
    label: 'Open button on a Playground sketch row',
    perField: true,
    panel: true,
  },
  'admin.playground.duplicate': {
    label: 'Duplicate button on a Playground sketch row',
    perField: true,
    persists: true,
    creates: true,
    panel: true,
  },
  'admin.playground.delete': {
    label: 'Delete button on a Playground sketch row',
    perField: true,
    persists: true,
    destructive: true,
    panel: true,
  },
  'playground.exit': {
    label: 'Admin Settings back link on the Playground page',
  },
  'playground.title': {
    label: 'Sketch name field on the Playground page',
  },
  'playground.undo': {
    label: 'Undo button on the Playground page',
  },
  'playground.redo': {
    label: 'Redo button on the Playground page',
  },
  'playground.conflict-reload': {
    label: 'Reload button on the changed sketch warning',
  },
  'playground.conflict-keep': {
    label: 'Keep mine button on the changed sketch warning',
  },
  'playground.add-frame': {
    label: 'Add frame menu on the Playground page',
  },
  'playground.tell-claude': {
    label: 'Tell Claude menu on the Playground page',
  },
  'playground.snap': {
    label: 'Smart guides switch on the Playground page',
  },
  'playground.grid': {
    label: 'Grid switch on the Playground page',
  },
  'playground.rulers': {
    label: 'Rulers switch on the Playground page',
  },
  'playground.connectors': {
    label: 'Connectors switch on the Playground page',
  },
  'playground.phone-add': {
    label: 'Add button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-layers': {
    label: 'Layers button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-category': {
    label: 'Category list in the Add sheet of the Playground page on a phone',
  },
  'playground.phone-sheet-close': {
    label:
      'Close button on the Add and Layers sheets of the Playground page on a phone',
  },
  'playground.phone-format': {
    label: 'Format button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-select-more': {
    label:
      'Select button that adds taps to the selection in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-duplicate': {
    label:
      'Duplicate button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-copy': {
    label: 'Copy button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-paste': {
    label: 'Paste button in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-delete': {
    label: 'Delete button in the bottom bar of the Playground page on a phone',
    destructive: true,
  },
  'playground.phone-paste-idle': {
    label:
      'Paste button with nothing selected in the bottom bar of the Playground page on a phone',
  },
  'playground.phone-done': {
    label: 'Done button under a selection on the Playground page on a phone',
  },
  'playground.view-menu': {
    label:
      'View menu (guides, grid, rulers, connectors) on the Playground page at phone width',
  },
  'playground.zoom-out': {
    label: 'Zoom out button on the Playground page',
  },
  'playground.zoom-in': {
    label: 'Zoom in button on the Playground page',
  },
  'playground.fit': {
    label: 'Fit button on the Playground page',
  },
  'playground.format-more': {
    label: 'More button at the end of the Playground format row',
  },
  'playground.piece-settings': {
    label: 'Settings button for the selected piece on the Playground page',
  },
  'playground.piece-edit-pieces': {
    label: 'Edit pieces button for a selected component on the Playground page',
  },
  'playground.piece-style': {
    label: 'Style button for the selected piece on the Playground page',
  },
  'playground.piece-layout-menu': {
    label: 'Layout button for the selected box on the Playground page',
  },
  'playground.piece-link-menu': {
    label: 'Link button for the selected piece on the Playground page',
  },
  'playground.piece-position': {
    label: 'Position button for the selected piece on the Playground page',
  },
  'playground.align-menu': {
    label: 'Align menu for the selected piece on the Playground page',
  },
  'playground.gallery-resize': {
    label: 'Drag edge that resizes the piece gallery on the Playground page',
  },
  'playground.zoom-menu': {
    label: 'Zoom percent menu on the Playground page',
  },
  'playground.add-piece': {
    label: 'A piece in the Playground add gallery',
    perField: true,
  },
  'playground.add-component': {
    label: 'A saved component in the Playground My components gallery',
    perField: true,
  },
  'playground.add-widget-part': {
    label: 'A component of the selected widget in the Playground add panel',
    perField: true,
  },
  'playground.widget-parts-show': {
    label:
      "Components or Elements switch for the selected widget's parts in the Playground add panel",
  },
  'playground.widget-parts-retry': {
    label:
      "Try again button when a widget's components can't load in the Playground add panel",
  },
  'playground.component-delete': {
    label: 'Delete button on a saved Playground component',
    perField: true,
    destructive: true,
  },
  'playground.component-delete-confirm': {
    label: 'Delete button that confirms removing a saved Playground component',
    perField: true,
    panel: true,
    destructive: true,
  },
  'playground.save-component': {
    label: 'Save as component button for the selected Playground layers',
    panel: true,
  },
  'playground.save-component-name': {
    label: 'Name field for a new Playground component',
    panel: true,
  },
  'playground.save-component-confirm': {
    label: 'Save button for a new Playground component',
    panel: true,
  },
  'playground.add-category': {
    label: 'A category of pieces in the Playground add panel',
    perField: true,
  },
  'playground.context-menu': {
    label: 'An action in the right-click menu on the Playground canvas',
    perField: true,
  },
  'playground.replace-cancel': {
    label:
      'Cancel button that stops replacing a piece in the Playground gallery',
  },
  'playground.panel-left': {
    label: 'Hide panel button on the Playground add panel',
  },
  'playground.frame-name': {
    label: 'Frame name field on the Playground canvas',
    panel: true,
  },
  'playground.frame-shell': {
    label: 'Shell select for a Playground frame',
    panel: true,
  },
  'playground.frame-view': {
    label: 'Assignment view select for a Playground frame',
    panel: true,
  },
  'playground.frame-widget': {
    label: 'Widget select for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-fixture': {
    label: 'Sample data select for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-previews': {
    label: 'Previews menu for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-window': {
    label: 'Window toggle for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-settings': {
    label: 'Settings panel toggle for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-toolbar': {
    label: 'Toolbar toggle for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-widget-view': {
    label: 'View select for a working widget Playground frame',
    panel: true,
  },
  'playground.frame-unpack': {
    label: 'Preview or Edit control for a Playground frame',
    panel: true,
  },
  'playground.frame-reset': {
    label: 'Reset to live widget button for an edited Playground widget frame',
    panel: true,
  },
  'playground.frame-color': {
    label: 'Fill or window color swatches for a Playground frame',
    panel: true,
  },
  'playground.frame-chosen': {
    label: 'Mark as chosen button for a Playground frame',
    panel: true,
  },
  'playground.frame-preset': {
    label: 'Size preset select for a Playground frame',
    panel: true,
  },
  'playground.frame-size': {
    label: 'Width or height field for a Playground frame',
    perField: true,
    panel: true,
  },
  'playground.frame-duplicate': {
    label: 'Duplicate button for a Playground frame',
    panel: true,
  },
  'playground.frame-copy-image': {
    label: 'Copy image button for a Playground frame',
    panel: true,
  },
  'playground.copy-image-option': {
    label:
      'Copy image menu row (image only, with a list of changes, or with labeled changes) for a Playground frame or layer',
    perField: true,
  },
  'playground.frame-delete': {
    label: 'Delete button for a Playground frame',
    panel: true,
    destructive: true,
  },
  'playground.piece-name': {
    label: 'Layer name field in the Playground inspector',
    panel: true,
  },
  'playground.piece-link': {
    label: 'On click frame select for a Playground layer link',
    panel: true,
  },
  'playground.piece-link-open': {
    label: 'Opens as View, Menu or Dialog control for a Playground layer link',
    panel: true,
  },
  'playground.piece-text': {
    label: 'Text field for a Playground text layer',
    panel: true,
  },
  'playground.piece-icon': {
    label: 'Change icon button for a Playground icon layer',
    panel: true,
  },
  'playground.piece-shape': {
    label: 'Shape select for a Playground shape layer',
    panel: true,
  },
  'playground.piece-direction': {
    label: 'Direction select for a Playground line or arrow',
    panel: true,
  },
  'playground.piece-thickness': {
    label: 'Thickness field for a Playground shape layer',
    panel: true,
  },
  'playground.piece-rect': {
    label: 'Position or size field for a Playground layer',
    perField: true,
    panel: true,
  },
  'playground.piece-pin': {
    label: 'Pin to edge button for a Playground layer',
    perField: true,
    panel: true,
  },
  'playground.piece-variant': {
    label: 'Variant previews for a Playground button layer',
    panel: true,
  },
  'playground.style': {
    label: 'Style select for a Playground layer',
    perField: true,
    panel: true,
  },
  'playground.piece-layout': {
    label: 'Free, Row or Column switch for a Playground box',
    panel: true,
  },
  'playground.piece-gap': {
    label: 'Gap select for a Playground box',
    panel: true,
  },
  'playground.piece-align-items': {
    label: 'Align select for a Playground box',
    panel: true,
  },
  'playground.piece-justify': {
    label: 'Spread select for a Playground box',
    panel: true,
  },
  'playground.align': {
    label: 'Align button for Playground layers',
    perField: true,
    panel: true,
  },
  'playground.distribute': {
    label: 'Space evenly button for Playground layers',
    perField: true,
    panel: true,
  },
  'playground.piece-forward': {
    label: 'Bring forward button for a Playground layer',
    panel: true,
  },
  'playground.piece-backward': {
    label: 'Send backward button for a Playground layer',
    panel: true,
  },
  'playground.piece-duplicate': {
    label: 'Duplicate button for a Playground layer',
    panel: true,
  },
  'playground.piece-copy-image': {
    label: 'Copy image button for a Playground layer',
    panel: true,
  },
  'playground.copy-image': {
    label: 'Copy image button on a Playground gallery tile',
    perField: true,
  },
  'playground.piece-delete': {
    label: 'Delete button for Playground layers',
    panel: true,
    destructive: true,
  },
  'playground.frames-delete': {
    label: 'Delete button for several selected Playground frames',
    panel: true,
    destructive: true,
  },
  'playground.instruction-color': {
    label: 'Color swatches for a Playground note or arrow for Claude',
    panel: true,
  },
  'playground.instruction-delete': {
    label: 'Delete button for a Playground note or arrow for Claude',
    panel: true,
    destructive: true,
  },
  'admin.import-block-list.test-url': {
    label: 'Test an address field in Import block list',
    panel: true,
  },
  'admin.subjects.add': {
    label: 'Add content area button in Subjects',
    persists: true,
    panel: true,
  },
  'admin.subjects.archive': {
    label: 'Archive or restore button in a subject row',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.subjects.new-label': {
    label: 'New content area field in Subjects',
    panel: true,
  },
  'admin.subjects.rename': {
    label: 'Rename button in a subject row',
    perField: true,
    panel: true,
  },
  'admin.subjects.rename-input': {
    label: 'Rename field in a subject row',
    perField: true,
    panel: true,
  },
  'admin.templates.access-level': {
    label: 'Access level buttons in a template row',
    perField: true,
    panel: true,
  },
  'admin.templates.all-buildings': {
    label: 'All buildings button in a template row',
    perField: true,
    panel: true,
  },
  'admin.templates.building': {
    label: 'Building buttons in a template row',
    perField: true,
    panel: true,
  },
  'admin.templates.cancel': {
    label: 'Cancel button in the new template form',
    panel: true,
  },
  'admin.templates.create': {
    label: 'Create button in the new template form',
    persists: true,
    panel: true,
  },
  'admin.templates.delete': {
    label: 'Delete button in a template row',
    perField: true,
    destructive: true,
    panel: true,
  },
  'admin.templates.description': {
    label: 'Template description field in a template row',
    perField: true,
    panel: true,
  },
  'admin.templates.enabled': {
    label: 'Enabled switch in a template row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.templates.name': {
    label: 'Template name field in a template row',
    perField: true,
    panel: true,
  },
  'admin.templates.new-description': {
    label: 'Description field in the new template form',
    panel: true,
  },
  'admin.templates.new-name': {
    label: 'Name field in the new template form',
    panel: true,
  },
  'admin.templates.new-template': {
    label: 'New template button in Dashboard templates',
    panel: true,
  },
  'admin.templates.starter-preview': {
    label: 'Preview starter board button in Dashboard templates',
    panel: true,
  },
  'admin.templates.save': {
    label: 'Save button in a template row',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.templates.type-filter': {
    label: 'Template type filter buttons',
    perField: true,
    panel: true,
  },
  'admin.view-as-log.filter': {
    label: 'Filter dropdown in the View as log',
    panel: true,
  },
  'admin.view-as-log.filter-admin': {
    label: 'Admin filter button in a View as log entry',
    panel: true,
  },
  'admin.view-as-log.filter-teacher': {
    label: 'Teacher filter button in a View as log entry',
    panel: true,
  },
  'admin.view-as-log.keep-current': {
    label: 'Keep current button in the revert confirmation',
    panel: true,
  },
  'admin.view-as-log.load-more': {
    label: 'Load more button in the View as log',
    panel: true,
  },
  'admin.view-as-log.revert': {
    label: 'Revert button in a View as log entry',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.view-as-log.revert-anyway': {
    label: 'Revert anyway button in the revert confirmation',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.view-as-log.toggle-changes': {
    label: 'Show or hide changes button in a View as log entry',
    panel: true,
  },
  'admin.widgets.configure': {
    label: 'Configure button on a widget access row',
    perField: true,
    panel: true,
  },
  'admin.widgets.display-name': {
    label: 'Display name box on a widget access row',
    perField: true,
    panel: true,
  },
  'admin.widgets.grade-level': {
    label: 'Grade level button on a widget access row',
    perField: true,
    panel: true,
  },
  'admin.beta.email': {
    label: 'Add beta user email box',
    panel: true,
  },
  'admin.beta.add': {
    label: 'Add beta user button',
    panel: true,
  },
  'admin.beta.remove': {
    label: 'Remove beta user button',
    perField: true,
    panel: true,
  },
  'admin.excluded.email': {
    label: 'Add excluded user email box',
    panel: true,
  },
  'admin.excluded.add': {
    label: 'Add excluded user button',
    panel: true,
  },
  'admin.excluded.remove': {
    label: 'Remove excluded user button',
    perField: true,
    panel: true,
  },
  'admin.org.add-building': {
    label: 'Add building button in Organization buildings',
    panel: true,
  },
  'admin.org.add-domain': {
    label: 'Add domain button in Organization sign-in domains',
    panel: true,
  },
  'admin.org.add-domain-cancel': {
    label: 'Cancel button in Organization add domain dialog',
    panel: true,
  },
  'admin.org.add-domain-method': {
    label: 'Auth method dropdown in Organization add domain dialog',
    panel: true,
  },
  'admin.org.add-domain-name': {
    label: 'Domain field in Organization add domain dialog',
    panel: true,
  },
  'admin.org.add-domain-saml-url': {
    label: 'IdP metadata URL field in Organization add domain dialog',
    panel: true,
  },
  'admin.org.add-domain-submit': {
    label: 'Add domain button in Organization add domain dialog',
    persists: true,
    panel: true,
  },
  'admin.org.all-organizations': {
    label: 'Back to all organizations button in Organization sidebar',
    panel: true,
  },
  'admin.org.archive-org': {
    label: 'Archive organization button in Organization overview',
    destructive: true,
    panel: true,
  },
  'admin.org.mode-submissions': {
    label:
      'Submissions mode button for an assignment type in Admin Settings Features',
    perField: true,
    panel: true,
  },
  'admin.org.mode-view-only': {
    label:
      'View only mode button for an assignment type in Admin Settings Features',
    perField: true,
    panel: true,
  },
  'admin.org.assignment-modes-save': {
    label: 'Save button for assignment modes in Admin Settings Features',
    persists: true,
    panel: true,
  },
  'admin.org.building-address': {
    label: 'Address field in Organization building dialog',
    panel: true,
  },
  'admin.org.building-cancel': {
    label: 'Cancel button in Organization building dialog',
    panel: true,
  },
  'admin.org.building-grades': {
    label: 'Grades served field in Organization building dialog',
    panel: true,
  },
  'admin.org.building-name': {
    label: 'Building name field in Organization building dialog',
    panel: true,
  },
  'admin.org.building-save': {
    label: 'Save button in Organization building dialog',
    persists: true,
    panel: true,
  },
  'admin.org.building-type': {
    label: 'Building type dropdown in Organization building dialog',
    panel: true,
  },
  'admin.org.bulk-building-cancel': {
    label: 'Cancel button in Organization move to building dialog',
    panel: true,
  },
  'admin.org.bulk-building-continue': {
    label: 'Continue button in Organization move to building dialog',
    panel: true,
  },
  'admin.org.bulk-building-option': {
    label: 'Building checkbox in Organization move to building dialog',
    perField: true,
    panel: true,
  },
  'admin.org.bulk-change-role': {
    label: 'Change role bulk action in Organization users',
    panel: true,
  },
  'admin.org.bulk-clear': {
    label: 'Clear selection button in Organization users',
    panel: true,
  },
  'admin.org.bulk-deactivate': {
    label: 'Deactivate bulk action in Organization users',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.org.bulk-import': {
    label: 'Bulk import button in Organization users',
    panel: true,
  },
  'admin.org.bulk-move-building': {
    label: 'Move to building bulk action in Organization users',
    panel: true,
  },
  'admin.org.bulk-remove': {
    label: 'Remove from org bulk action in Organization users',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.org.bulk-resend-invite': {
    label: 'Resend invite bulk action in Organization users',
    persists: true,
    panel: true,
  },
  'admin.org.bulk-role-apply': {
    label: 'Apply button in Organization change role dialog',
    persists: true,
    panel: true,
  },
  'admin.org.bulk-role-cancel': {
    label: 'Cancel button in Organization change role dialog',
    panel: true,
  },
  'admin.org.clone-role': {
    label: 'Clone to customize button on a role card in Organization roles',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.org.confirm-cancel': {
    label: 'Cancel button in Organization confirm dialogs',
    panel: true,
  },
  'admin.org.confirm-ok': {
    label: 'Confirm button in Organization confirm dialogs',
    persists: true,
    panel: true,
  },
  'admin.org.confirm-typing': {
    label: 'Type-to-confirm input in Organization confirm dialogs',
    panel: true,
  },
  'admin.org.edit-user-building': {
    label: 'Building checkbox in Organization edit user dialog',
    perField: true,
    panel: true,
  },
  'admin.org.edit-user-cancel': {
    label: 'Cancel button in Organization edit user dialog',
    panel: true,
  },
  'admin.org.edit-user-name': {
    label: 'Name field in Organization edit user dialog',
    panel: true,
  },
  'admin.org.edit-user-role': {
    label: 'Role dropdown in Organization edit user dialog',
    panel: true,
  },
  'admin.org.edit-user-save': {
    label: 'Save changes button in Organization edit user dialog',
    persists: true,
    panel: true,
  },
  'admin.org.export-orgs': {
    label: 'Export list button in Organization organizations list',
    panel: true,
  },
  'admin.org.import-cancel': {
    label: 'Cancel button in Organization bulk import dialog',
    panel: true,
  },
  'admin.org.import-choose-file': {
    label: 'Choose CSV file button in Organization bulk import dialog',
    panel: true,
  },
  'admin.org.import-clear': {
    label: 'Clear button in Organization bulk import dialog',
    panel: true,
  },
  'admin.org.import-csv': {
    label: 'CSV text field in Organization bulk import dialog',
    panel: true,
  },
  'admin.org.import-send': {
    label: 'Send invites button in Organization bulk import dialog',
    persists: true,
    panel: true,
  },
  'admin.org.invite-building': {
    label: 'Building checkbox in Organization invite users dialog',
    perField: true,
    panel: true,
  },
  'admin.org.invite-cancel': {
    label: 'Cancel button in Organization invite users dialog',
    panel: true,
  },
  'admin.org.invite-emails': {
    label: 'Emails field in Organization invite users dialog',
    panel: true,
  },
  'admin.org.invite-message': {
    label: 'Custom message field in Organization invite users dialog',
    panel: true,
  },
  'admin.org.invite-role': {
    label: 'Role dropdown in Organization invite users dialog',
    panel: true,
  },
  'admin.org.invite-send': {
    label: 'Send invites button in Organization invite users dialog',
    persists: true,
    panel: true,
  },
  'admin.org.invite-users': {
    label: 'Invite users button in Organization users',
    panel: true,
  },
  'admin.org.media-after-date': {
    label: 'After date field in Organization media review',
    panel: true,
  },
  'admin.org.media-before-date': {
    label: 'Before date field in Organization media review',
    panel: true,
  },
  'admin.org.media-clear-filters': {
    label: 'Clear filters button in Organization media review',
    panel: true,
  },
  'admin.org.media-remove-cancel': {
    label: 'Cancel button in Organization media delete dialog',
    panel: true,
  },
  'admin.org.media-delete-confirm': {
    label: 'Delete button in Organization media delete dialog',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.org.media-delete-selected': {
    label: 'Delete selected button in Organization media review',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.org.media-remove-typing': {
    label: 'Type-to-confirm field in Organization media delete dialog',
    panel: true,
  },
  'admin.org.media-dismiss-results': {
    label: 'Dismiss results button in Organization media review',
    panel: true,
  },
  'admin.org.media-refresh': {
    label: 'Refresh button in Organization media review',
    panel: true,
  },
  'admin.org.media-retry': {
    label: 'Retry button in Organization media review',
    panel: true,
  },
  'admin.org.media-select-all': {
    label: 'Select all checkbox in Organization media review',
    panel: true,
  },
  'admin.org.media-select-row': {
    label: 'Row checkbox in Organization media review',
    panel: true,
  },
  'admin.org.media-teacher-filter': {
    label: 'Teacher filter dropdown in Organization media review',
    panel: true,
  },
  'admin.org.modal-close': {
    label: 'Close button in Organization dialogs',
    panel: true,
  },
  'admin.org.new-org': {
    label: 'New organization button in Organization organizations list',
    panel: true,
  },
  'admin.org.new-org-admin-email': {
    label: 'Primary admin email field in Organization new organization dialog',
    panel: true,
  },
  'admin.org.new-org-cancel': {
    label: 'Cancel button in Organization new organization dialog',
    panel: true,
  },
  'admin.org.new-org-create': {
    label: 'Create button in Organization new organization dialog',
    persists: true,
    panel: true,
  },
  'admin.org.new-org-name': {
    label: 'Name field in Organization new organization dialog',
    panel: true,
  },
  'admin.org.new-org-plan': {
    label: 'Plan dropdown in Organization new organization dialog',
    panel: true,
  },
  'admin.org.new-org-short-code': {
    label: 'Short code field in Organization new organization dialog',
    panel: true,
  },
  'admin.org.new-role': {
    label: 'New role button in Organization roles',
    panel: true,
  },
  'admin.org.new-role-cancel': {
    label: 'Cancel button in Organization new role dialog',
    panel: true,
  },
  'admin.org.new-role-create': {
    label: 'Create role button in Organization new role dialog',
    persists: true,
    panel: true,
  },
  'admin.org.new-role-description': {
    label: 'Description field in Organization new role dialog',
    panel: true,
  },
  'admin.org.new-role-name': {
    label: 'Role name field in Organization new role dialog',
    panel: true,
  },
  'admin.org.new-test-class': {
    label: 'New test class button in Organization test classes',
    panel: true,
  },
  'admin.org.org-search': {
    label: 'Search field in Organization organizations list',
    panel: true,
  },
  'admin.org.overview-ai-toggle': {
    label: 'AI features switch in Organization overview',
    persists: true,
    panel: true,
  },
  'admin.org.overview-claude-sign-in-toggle': {
    label: 'Claude sign-in switch in Organization overview',
    persists: true,
    panel: true,
  },
  'admin.org.overview-claude-sign-in-issuer': {
    label: 'Claude sign-in Issuer URL field in Organization overview',
    panel: true,
  },
  'admin.org.overview-claude-sign-in-save': {
    label: 'Claude sign-in Save button in Organization overview',
    persists: true,
    panel: true,
  },
  'admin.org.overview-name': {
    label: 'Organization name field in Organization overview',
    panel: true,
  },
  'admin.org.overview-primary-admin': {
    label: 'Primary admin field in Organization overview',
    panel: true,
  },
  'admin.org.overview-short-code': {
    label: 'Short code field in Organization overview',
    panel: true,
  },
  'admin.org.overview-short-name': {
    label: 'Short name field in Organization overview',
    panel: true,
  },
  'admin.org.overview-state': {
    label: 'State field in Organization overview',
    panel: true,
  },
  'admin.org.remove-logo': {
    label: 'Remove logo button in Organization app settings',
    destructive: true,
    persists: true,
    panel: true,
  },
  'admin.org.reset-link-copy': {
    label: 'Copy button in Organization password-reset link dialog',
    panel: true,
  },
  'admin.org.reset-link-done': {
    label: 'Done button in Organization password-reset link dialog',
    panel: true,
  },
  'admin.org.reset-link-url': {
    label: 'Password-reset link field in Organization dialog',
    panel: true,
  },
  'admin.org.reset-roles': {
    label: 'Reset to defaults button in Organization roles',
    destructive: true,
    panel: true,
  },
  'admin.org.role-access-cell': {
    label: 'Access level cell in the Organization roles matrix',
    persists: true,
    panel: true,
  },
  'admin.org.role-card': {
    label: 'Role card in Organization roles',
    perField: true,
    panel: true,
  },
  'admin.org.roles-discard': {
    label: 'Discard button for unsaved role changes in Organization roles',
    destructive: true,
    panel: true,
  },
  'admin.org.roles-save': {
    label: 'Save changes button in Organization roles',
    persists: true,
    panel: true,
  },
  'admin.org.row-menu': {
    label: 'Row actions menu button in Organization lists',
    panel: true,
  },
  'admin.org.row-menu-item': {
    label: 'Row actions menu item in Organization lists',
    perField: true,
    panel: true,
  },
  'admin.org.section': {
    label: 'Section button in Organization sidebar',
    perField: true,
    panel: true,
  },
  'admin.org.section-select': {
    label: 'Section dropdown in Organization on small screens',
    panel: true,
  },
  'admin.org.test-class-cancel': {
    label: 'Cancel button in Organization test class dialog',
    panel: true,
  },
  'admin.org.test-class-emails': {
    label: 'Member emails field in Organization test class dialog',
    panel: true,
  },
  'admin.org.test-class-id': {
    label: 'Class ID field in Organization test class dialog',
    panel: true,
  },
  'admin.org.test-class-save': {
    label: 'Create or save button in Organization test class dialog',
    persists: true,
    panel: true,
  },
  'admin.org.test-class-subject': {
    label: 'Subject field in Organization test class dialog',
    panel: true,
  },
  'admin.org.test-class-title': {
    label: 'Title field in Organization test class dialog',
    panel: true,
  },
  'admin.org.upload-logo': {
    label: 'Upload logo button in Organization app settings',
    persists: true,
    panel: true,
  },
  'admin.org.user-building-filter': {
    label: 'Building filter dropdown in Organization users',
    panel: true,
  },
  'admin.org.user-building-option': {
    label: 'Building option in Organization users buildings menu',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.org.user-building-search': {
    label: 'Building search field in Organization users buildings menu',
    panel: true,
  },
  'admin.org.user-buildings-cell': {
    label: 'Buildings cell button in Organization users',
    persists: true,
    panel: true,
  },
  'admin.org.user-role-cell': {
    label: 'Role cell button in Organization users',
    persists: true,
    panel: true,
  },
  'admin.org.user-role-filter': {
    label: 'Role filter dropdown in Organization users',
    panel: true,
  },
  'admin.org.user-search': {
    label: 'Search field in Organization users',
    panel: true,
  },
  'admin.org.user-select': {
    label: 'Row checkbox in Organization users',
    panel: true,
  },
  'admin.org.user-select-all': {
    label: 'Select all checkbox in Organization users',
    panel: true,
  },
  'admin.org.user-sort': {
    label: 'Sort dropdown in Organization users',
    panel: true,
  },
  'admin.org.user-status-cell': {
    label: 'Status cell button in Organization users',
    persists: true,
    panel: true,
  },
  'admin.org.bulk-role-option': {
    label: 'Role option in the Organization bulk role picker',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.org.user-role-option': {
    label: 'Role option in an Organization user role picker',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.org.user-status-option': {
    label: 'Status option in an Organization user status picker',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.widget-config.building-selector': {
    label: 'Building tabs in a widget configuration panel',
    panel: true,
  },
  'admin.widget-config.building-tab': {
    label: 'Building tab in a widget configuration panel',
    perField: true,
    panel: true,
  },
  'admin.org.org-status-filter': {
    label: 'Status filter in Organization list',
    panel: true,
  },
  'admin.org.building-view-mode': {
    label: 'List and cards view switch in Organization buildings',
    panel: true,
  },
  'admin.org.user-status-filter': {
    label: 'Status filter in Organization users',
    panel: true,
  },
  'admin.help-center.related-widgets': {
    label: 'Widgets picker on the selected Help Center item',
    panel: true,
  },
  'admin.gradebook-settings.district-buildings': {
    label: 'Buildings picker for a district gradebook configuration',
    persists: true,
    panel: true,
  },
  'admin.gradebook-settings.period-set-buildings': {
    label: 'Buildings picker for a grading period set',
    perField: true,
    persists: true,
    panel: true,
  },

  'activity-wall.visibility': {
    label: 'Visible/Hidden posts toggle in Activity Wall',
    perWidget: true,
    persists: true,
    sandboxed: true,
  },
  'activity-wall.more-actions': {
    label: 'More wall actions button in Activity Wall',
    perWidget: true,
  },
  'activity-wall.copy-link': {
    label: 'Copy student link action in Activity Wall',
    perWidget: true,
    panel: true,
  },
  'activity-wall.add-qr': {
    label: 'Add join QR to board action in Activity Wall',
    perWidget: true,
    persists: true,
    panel: true,
  },
  'activity-wall.open-student-view': {
    label: 'Open student view action in Activity Wall',
    perWidget: true,
    panel: true,
  },
  'activity-wall.image-size': {
    label: 'Image size action in Activity Wall',
    perWidget: true,
    persists: true,
    panel: true,
  },
  'activity-wall.connect-drive': {
    label: 'Connect Google Drive button in Activity Wall',
    perWidget: true,
    persists: true,
  },
  'activity-wall.empty-open-library': {
    label: 'Open library button in the empty Activity Wall',
    perWidget: true,
  },
  'activity-wall.review-posts': {
    label: 'Review posts button in the empty Activity Wall',
    perWidget: true,
  },
  'activity-wall-moderation.edit-title': {
    label: 'Post title box in Moderate posts',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-moderation.edit-text': {
    label: 'Post text box in Moderate posts',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-moderation.edit-save': {
    label: 'Save post edit button in Moderate posts',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'activity-wall-moderation.edit-start': {
    label: 'Edit post button in Moderate posts',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-moderation.approve': {
    label: 'Approve post button in Moderate posts',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'activity-wall-moderation.reject': {
    label: 'Reject post button in Moderate posts',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'activity-wall-moderation.pin': {
    label: 'Pin or unpin post button in Moderate posts',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'activity-wall-moderation.delete': {
    label: 'Delete post button in Moderate posts',
    perWidgetType: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'activity-wall-link.url': {
    label: 'Link box in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.copy': {
    label: 'Copy link button in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.add-qr': {
    label: 'Add join QR to board button in the Activity Wall share dialog',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'activity-wall-link.close': {
    label: 'Close button in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.expiration-toggle': {
    label: 'Set link expiration checkbox in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.expiration-date': {
    label: 'Expiration date box in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.create-gallery': {
    label: 'Create gallery link button in the Activity Wall share dialog',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'activity-wall-link.done': {
    label: 'Done button in the Activity Wall share dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-link.tab': {
    label:
      'Student link or Public gallery tab in the Activity Wall share dialog',
    perField: true,
    panel: true,
  },
  'activity-wall-library.empty-new': {
    label: 'New wall button in the empty wall library',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall-editor.change-layout': {
    label: 'Change layout button in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.prompt': {
    label: 'Prompt box in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.submission-type': {
    label: 'Submission type toggle in the Activity Wall editor',
    perField: true,
    panel: true,
  },
  'activity-wall-editor.max-posts-custom': {
    label: 'Custom max posts button in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.max-posts-custom-input': {
    label: 'Custom max posts box in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.target-classes': {
    label: 'Target classes list in the Activity Wall editor',
    perWidget: true,
    panel: true,
  },
  'activity-wall-editor.section-label': {
    label: 'Column or row name box in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-sections',
  },
  'activity-wall-editor.section-move-up': {
    label: 'Move column or row up button in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-sections',
  },
  'activity-wall-editor.section-move-down': {
    label: 'Move column or row down button in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-sections',
  },
  'activity-wall-editor.section-remove': {
    label: 'Remove column or row button in the Activity Wall editor',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'activity-wall-editor-sections',
  },
  'activity-wall-editor.section-add': {
    label: 'Add column or row button in the Activity Wall editor',
    panel: true,
  },
  'activity-wall-editor.period-name': {
    label: 'Time period name box in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-periods',
  },
  'activity-wall-editor.period-from': {
    label: 'Time period start box in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-periods',
  },
  'activity-wall-editor.period-to': {
    label: 'Time period end box in the Activity Wall editor',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-editor-periods',
  },
  'activity-wall-editor.period-remove': {
    label: 'Remove time period button in the Activity Wall editor',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'activity-wall-editor-periods',
  },
  'activity-wall-editor.period-add': {
    label: 'Add time period button in the Activity Wall editor',
    panel: true,
  },
  'activity-wall-editor.map-start': {
    label: 'Map start view picker in the Activity Wall editor',
    panel: true,
  },
  'activity-wall-editor.map-zoom': {
    label: 'Map zoom slider in the Activity Wall editor',
    panel: true,
  },
  'projects.back-to-library': {
    label: 'Library back button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.manage-groups': {
    label: 'Manage groups button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.review-waiting': {
    label: 'Waiting for review button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.layout-bars': {
    label: 'Bars layout button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.layout-grid': {
    label: 'Grid layout button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.actions-menu': {
    label: 'Project actions menu button on the Projects board',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.actions-menu-item': {
    label: 'Item in the Project actions menu',
    perField: true,
    panel: true,
  },
  'activity-wall.selection-mode': {
    label: 'Select button in the Activity Wall library',
    perWidget: true,
    requires: 'widget-restored',
  },
  'activity-wall.bulk-move': {
    label: 'Move to folder button in the Activity Wall bulk action bar',
    persists: true,
    panel: true,
  },
  'activity-wall.bulk-delete': {
    label: 'Delete button in the Activity Wall bulk action bar',
    destructive: true,
    persists: true,
    panel: true,
  },
  'activity-wall.bulk-clear': {
    label: 'Clear selection button in the Activity Wall bulk action bar',
    panel: true,
  },
  'projects.selection-mode': {
    label: 'Select button in the Projects library',
    perWidget: true,
    requires: 'widget-restored',
  },
  'projects.discard-import': {
    label: 'Discard button on the Group Maker import banner',
    perWidget: true,
    requires: 'widget-restored',
    destructive: true,
    persists: true,
  },
  'projects.group-student-view': {
    label: 'Group student view button on the Projects board',
    perWidgetType: true,
    requires: 'widget-restored',
  },
  'projects.group-expand': {
    label: 'Expand group button on the Projects board',
    perWidgetType: true,
    requires: 'widget-restored',
  },
  'projects.group-reopen': {
    label: 'Reopen a submitted group on the Projects board',
    perWidgetType: true,
    requires: 'widget-restored',
    persists: true,
  },
  'projects.step-cell': {
    label: 'Step status cell on the Projects board',
    perWidgetType: true,
    requires: 'widget-restored',
  },
  'projects-editor.description': {
    label: 'Description box in the project editor',
    panel: true,
  },
  'projects-editor.due': {
    label: 'Due date box in the project editor',
    panel: true,
  },
  'projects-editor.rubric': {
    label: 'Rubric picker in the project editor',
    panel: true,
  },
  'projects-editor.rubric-edit': {
    label: 'New or Edit rubric button in the project editor',
    panel: true,
  },
  'projects-editor.paste-steps': {
    label: 'Paste steps button in the project editor',
    panel: true,
  },
  'projects-editor.add-step': {
    label: 'Add step button in the project editor',
    panel: true,
  },
  'projects-editor.bulk-text': {
    label: 'One step per line box in the project editor',
    panel: true,
  },
  'projects-editor.bulk-apply': {
    label: 'Use these steps button in the project editor',
    panel: true,
  },
  'projects-editor.bulk-cancel': {
    label: 'Cancel pasted steps button in the project editor',
    panel: true,
  },
  'projects-editor.step-reorder': {
    label: 'Step drag handle in the project editor',
    panel: true,
  },
  'projects-editor.step-select': {
    label: 'Step row in the project editor',
    panel: true,
  },
  'projects-editor.step-delete': {
    label: 'Delete step button in the project editor',
    destructive: true,
    panel: true,
  },
  'projects-editor.step-title': {
    label: 'Step title box in the project editor',
    panel: true,
  },
  'projects-editor.step-description': {
    label: 'Step description box in the project editor',
    panel: true,
  },
  'projects-editor.step-due': {
    label: 'Step due date box in the project editor',
    panel: true,
  },
  'projects-editor.step-approval': {
    label: 'Needs your approval toggle in the project editor',
    panel: true,
  },
  'projects.groups-class': {
    label: 'Class picker in the Manage groups dialog',
    panel: true,
  },
  'projects.group-color': {
    label: 'Group color button in the Manage groups dialog',
    panel: true,
  },
  'projects.member-select': {
    label: 'Student chip in the Manage groups dialog',
    panel: true,
  },
  'projects.member-remove': {
    label: 'Take student out of group button in the Manage groups dialog',
    panel: true,
  },
  'projects.add-group': {
    label: 'Add group button in the Manage groups dialog',
    panel: true,
  },
  'projects.spread-students': {
    label: 'Spread ungrouped students button in the Manage groups dialog',
    panel: true,
  },
  'projects.group-name': {
    label: 'Group name box in the Manage groups dialog',
    panel: true,
  },
  'projects.group-delete': {
    label: 'Delete group button in the Manage groups dialog',
    destructive: true,
    panel: true,
  },
  'projects.group-keep': {
    label: 'Keep group button in the Manage groups dialog',
    panel: true,
  },
  'projects.group-delete-confirm': {
    label: 'Confirm delete group button in the Manage groups dialog',
    destructive: true,
    persists: true,
    panel: true,
  },
  'projects.group-move-here': {
    label: 'Move here button in the Manage groups dialog',
    panel: true,
  },
  'projects.take-out': {
    label:
      'Take selected student out of group button in the Manage groups dialog',
    panel: true,
  },
  'projects.groups-undo': {
    label: 'Undo changes button in the Manage groups dialog',
    destructive: true,
    panel: true,
  },
  'projects.groups-close': {
    label: 'Cancel or Close button in the Manage groups dialog',
    panel: true,
  },
  'projects.groups-save': {
    label: 'Save changes button in the Manage groups dialog',
    persists: true,
    panel: true,
  },
  'projects.setup-cancel': {
    label: 'Cancel button in the Set up groups dialog',
    panel: true,
  },
  'projects.setup-commit': {
    label: 'Add groups button in the Set up groups dialog',
    persists: true,
    panel: true,
  },
  'projects.setup-class': {
    label: 'Class picker in the Set up groups dialog',
    panel: true,
  },
  'projects.setup-carry-names': {
    label: 'Use Group Maker names checkbox in the Set up groups dialog',
    panel: true,
  },
  'projects.setup-count': {
    label: 'How many groups box in the Set up groups dialog',
    panel: true,
  },
  'projects.grade-prev': {
    label: 'Previous group button in the project grader',
    panel: true,
  },
  'projects.grade-skip': {
    label: 'Skip button in the project grader',
    panel: true,
  },
  'projects.grade-save': {
    label: 'Save grade button in the project grader',
    persists: true,
    panel: true,
  },
  'projects.grade-save-next': {
    label: 'Save and next button in the project grader',
    persists: true,
    panel: true,
  },
  'projects.grade-queue-item': {
    label: 'Group in the project grader queue',
    panel: true,
  },
  'projects.grade-feedback': {
    label: 'Comment to the group box in the project grader',
    panel: true,
  },
  'projects.grade-override': {
    label: 'Individual points box in the project grader',
    panel: true,
  },
  'projects.grade-override-note': {
    label: 'Individual score note box in the project grader',
    panel: true,
  },
  'projects.grade-visible': {
    label: 'Let this group see their score toggle in the project grader',
    persists: true,
    panel: true,
  },
  'projects.view-rubric': {
    label: 'How this is scored button in the group view',
    panel: true,
  },
  'projects.view-close': {
    label: 'Close button in the group view',
    panel: true,
  },
  'review-start.class-picker': {
    label: 'Class picker in the Start review dialog',
    panel: true,
  },
  'review-start.hand-raise': {
    label: 'Raise a hand toggle in the Start review dialog',
    panel: true,
  },
  'review-start.read-aloud': {
    label: 'Read aloud toggle in the Start review dialog',
    panel: true,
  },
  'review-start.speed-bonus': {
    label: 'Speed Bonus Points toggle in the Start review dialog',
    panel: true,
  },
  'review-start.streak-bonus': {
    label: 'Streak Bonuses toggle in the Start review dialog',
    panel: true,
  },
  'review-start.podium': {
    label: 'Podium Between Questions toggle in the Start review dialog',
    panel: true,
  },
  'review-start.sound-effects': {
    label: 'Sound Effects toggle in the Start review dialog',
    panel: true,
  },
  'review-start.tab-warning': {
    label: 'Tab warning threshold row in the Start review dialog',
    panel: true,
  },

  'flashcards.card-move': {
    label: 'Drag handle on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-term': {
    label: 'Term box on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-definition': {
    label: 'Definition box on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-term-alternate': {
    label: 'Add accepted answer button on a term in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-definition-alternate': {
    label:
      'Add accepted answer button on a definition in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-term-image': {
    label: 'Add image button on a term in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-definition-image': {
    label: 'Add image button on a definition in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-insert': {
    label: 'Add card button between cards in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.card-delete': {
    label: 'Delete button on a card in the Flashcards editor',
    perField: true,
    destructive: true,
    panel: true,
  },
  'flashcards.editor-paste': {
    label: 'Paste button in the Flashcards editor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.draft-ai': {
    label: 'Draft with AI in the Flashcards set editor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-prompt': {
    label: 'Topic box in the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-count-dec': {
    label: 'Fewer cards button in the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-count-inc': {
    label: 'More cards button in the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-attach-file': {
    label: 'Attach file in the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-generate': {
    label: 'Generate Cards button in the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-editor.ai-close': {
    label: 'Close button on the Flashcards Draft with AI panel',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.editor-description': {
    label: 'Description box in the Flashcards editor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-speak-editor.review': {
    label: 'Cards to check list in the Flashcards editor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-speak-editor.review-card': {
    label: 'A card in the Flashcards editor cards to check list',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.review-confirm': {
    label: 'Looks right button in the Flashcards editor cards to check list',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.hear-it': {
    label: 'Hear it button on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.confirm': {
    label: 'Looks right button on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.card-advanced': {
    label: 'Advanced button on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.ipa': {
    label: 'Pronunciation box on a card in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.ipa-hear-it': {
    label: 'Hear it button beside a pronunciation box in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.ipa-add': {
    label: 'Add another pronunciation link in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards-speak-editor.ipa-remove': {
    label: 'Remove pronunciation button in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.language-select': {
    label: 'Language picker in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.swap-sides': {
    label: 'Swap terms and definitions button in the Flashcards editor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.language-code': {
    label: 'Custom language code box in the Flashcards editor',
    perField: true,
    panel: true,
  },
  'flashcards.student-actions': {
    label: 'Actions menu button on a student row in Flashcards Check results',
    perField: true,
    panel: true,
  },
  'flashcards.student-menu-item': {
    label: 'Item in a student actions menu in Flashcards Check results',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'flashcards.clear-hand': {
    label: 'Clear button on a raised hand in the Flashcards Check monitor',
    perField: true,
    persists: true,
    panel: true,
  },
  'flashcards.flag-accept': {
    label: 'Accept button on a flagged answer in Flashcards results',
    perField: true,
    persists: true,
    panel: true,
  },
  'flashcards.flag-dismiss': {
    label: 'Dismiss button on a flagged answer in Flashcards results',
    perField: true,
    persists: true,
    panel: true,
  },
  'flashcards.paste-close': {
    label: 'Close button in the Flashcards paste drawer',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.paste-separator': {
    label: 'Separator picker in the Flashcards paste drawer',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.paste-custom-separator': {
    label: 'Custom separator box in the Flashcards paste drawer',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.paste-source': {
    label: 'Terms and definitions box in the Flashcards paste drawer',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.paste-add': {
    label: 'Add cards button in the Flashcards paste drawer',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.dialog-close': {
    label: 'Close button in the Mini App assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.copy-link': {
    label: 'Copy link button in the Mini App assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.session-name': {
    label: 'Assignment name box in the Mini App assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.assign-confirm': {
    label: 'Assign or Create share link button in the Mini App assign dialog',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'mini-app.toolbar-student-link': {
    label: 'Assign button in the running Mini App toolbar',
    perWidgetType: true,
  },
  'mini-app.toolbar-sessions': {
    label: 'Assignments button in the running Mini App toolbar',
    perWidgetType: true,
  },
  'mini-app.toolbar-save': {
    label: 'Save button in the running Mini App toolbar',
    perWidgetType: true,
    persists: true,
  },
  'mini-app.toolbar-qr': {
    label: 'QR Share button in the running Mini App toolbar',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
  },
  'mini-app.toolbar-save-as-widget': {
    label: 'Save as Widget button in the running Mini App toolbar',
    perWidgetType: true,
    persists: true,
  },
  'mini-app.toolbar-library': {
    label: 'Library button in the running Mini App toolbar',
    perWidgetType: true,
  },
  'mini-app.toolbar-more': {
    label: 'More actions menu in the running Mini App bar',
    perWidgetType: true,
  },
  'mini-app.save-cancel': {
    label: 'Cancel button in the Mini App save to library form',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.save-title': {
    label: 'App title box in the Mini App save to library form',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.save-app': {
    label: 'Save App button in the Mini App save to library form',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'mini-app.select-mode': {
    label: 'Select button in the Mini App library toolbar',
    perWidgetType: true,
  },
  'mini-app.draft-with-ai': {
    label: 'Draft with AI button in the Mini App editor',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.ai-mode': {
    label: 'Change this app or Start over switch in the Mini App AI box',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.undo-ai': {
    label: 'Undo AI change button in the Mini App editor',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.view-toggle': {
    label: 'Preview or Code switch in the Mini App editor',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.import-from-notes': {
    label: 'Import from Notes button in the Mini App AI drafter',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.ai-prompt': {
    label: 'Describe your mini-app box in the Mini App AI drafter',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.html-code': {
    label: 'HTML Code box in the Mini App editor',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.sessions-close': {
    label: 'Close button in the Mini App assignments list',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.session-rename-input': {
    label: 'Rename box on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-rename-save': {
    label: 'Save rename button on a Mini App assignment',
    perField: true,
    persists: true,
    panel: true,
  },
  'mini-app.session-rename': {
    label: 'Rename button on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-rename-cancel': {
    label: 'Cancel rename button on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-copy-link': {
    label: 'Copy Link button on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-open': {
    label: 'Open button on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-submissions': {
    label: 'Submissions button on a Mini App assignment',
    perField: true,
    panel: true,
  },
  'mini-app.session-end-confirm': {
    label: 'Confirm End button on a Mini App assignment',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'mini-app.session-end': {
    label: 'End Session button on a Mini App assignment',
    perField: true,
    destructive: true,
    persists: true,
    panel: true,
  },
  'mini-app.session-end-cancel': {
    label: 'Cancel button on a Mini App assignment end confirmation',
    perField: true,
    panel: true,
  },
  'mini-app.try-as-student': {
    label: 'Try as student button in the Mini App editor',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.key-add-question': {
    label: 'Add question button in the Mini App answer key',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-back': {
    label: 'Back button in the Mini App results view',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.archive-results': {
    label: 'Results item in a Mini App assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.archive-publish-scores': {
    label: 'Publish scores item in a Mini App Completed assignment row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'mini-app.results-class-picker': {
    label: 'Class picker select in Mini App results',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-hide-names': {
    label: 'Hide student names button in the Mini App results view',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-export-sheet': {
    label: 'Export to Sheets button in the Mini App results view',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'mini-app.submissions-close': {
    label: 'Close button in the Mini App submissions list',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.submission-row': {
    label: 'Submission row in the Mini App submissions list',
    perField: true,
    panel: true,
  },
  'mini-app.results-student-menu': {
    label:
      'Results options menu button for a student in Mini App results, by row',
    perField: true,
    panel: true,
  },
  'mini-app.results-student-menu-item': {
    label: 'Item in a results options menu in Mini App results, by item',
    perField: true,
    panel: true,
  },
  'mini-app.results-student-show': {
    label: 'Show results button in an open student row in Mini App results',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-student-hide': {
    label: 'Hide button in an open student row in Mini App results',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-student-follow-class': {
    label: 'Follow class button in an open student row in Mini App results',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-show-level': {
    label: 'What they see option in the Mini App Show results dialog, by level',
    perField: true,
    panel: true,
  },
  'mini-app.results-show-expiry': {
    label: 'Stop showing option in the Mini App Show results dialog, by option',
    perField: true,
    panel: true,
  },
  'mini-app.results-show-cancel': {
    label: 'Cancel in the Mini App Show results dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.results-show-confirm': {
    label: 'Show results button in the Mini App Show results dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.question-results': {
    label: 'Question results button in the Mini App submissions list',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.question-result': {
    label: 'Question row in the Mini App Question results',
    perField: true,
    panel: true,
  },
  'mini-app.results-drill': {
    label: 'Questions or Students row on the Mini App results page',
    perField: true,
    panel: true,
  },
  'mini-app.results-sort': {
    label: 'Sort students choice on the Mini App results Students screen',
    perField: true,
    panel: true,
    persists: true,
  },
  'mini-app.results-score-display': {
    label: 'Percent or points choice on the Mini App results Students screen',
    perField: true,
    panel: true,
    persists: true,
  },
  'mini-app.save-as-widget-close': {
    label: 'Close button in the Mini App Save as Widget dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.save-as-widget-title': {
    label: 'Title box in the Mini App Save as Widget dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.save-as-widget-icon': {
    label: 'Icon option in the Mini App Save as Widget dialog',
    perField: true,
    panel: true,
  },
  'mini-app.save-as-widget-color': {
    label: 'Color option in the Mini App Save as Widget dialog',
    perField: true,
    panel: true,
  },
  'mini-app.save-as-widget-cancel': {
    label: 'Cancel button in the Mini App Save as Widget dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.save-as-widget-save': {
    label: 'Save Widget button in the Mini App Save as Widget dialog',
    perWidgetType: true,
    persists: true,
    panel: true,
  },

  'video-activity.creator-back': {
    label: 'Back arrow in the video activity creator',
  },
  'video-activity.creator-title': {
    label: 'Activity title box in the video activity creator',
  },
  'video-activity.creator-discover-tab': {
    label: 'Paste URL, Search and Recommend tabs in the creator',
    perField: true,
  },
  'video-activity.creator-url': {
    label: 'YouTube URL box in the creator',
  },
  'video-activity.creator-next': {
    label: 'Next Step button in the creator',
  },
  'video-activity.creator-source-ai': {
    label: 'Draft with AI choice in the creator',
  },
  'video-activity.creator-source-import': {
    label: 'Import choice in the creator',
  },
  'video-activity.creator-source-manual': {
    label: 'Create manually choice in the creator',
    persists: true,
    sandboxed: true,
  },
  'video-activity.creator-ai-count': {
    label: 'Question count slider in the creator AI step',
  },
  'video-activity.creator-ai-generate': {
    label: 'Generate button in the creator AI step',
    persists: true,
  },
  'video-activity.creator-search-query': {
    label: 'Video search box in the creator',
  },
  'video-activity.creator-search-submit': {
    label: 'Search button in the creator',
  },
  'video-activity.creator-result': {
    label: 'Video search result in the creator',
    perField: true,
    rows: true,
    rowList: 'video-activity-creator-result',
  },
  'video-activity.creator-recommend-topic': {
    label: 'Topic box in the creator Recommend tab',
  },
  'video-activity.creator-recommend-submit': {
    label: 'Recommend button in the creator',
  },
  'video-activity.creator-recommend-accept': {
    label: 'Use this video button in the creator',
  },
  'video-activity.editor-youtube-url': {
    label: 'YouTube URL box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-clip-start': {
    label: 'Start at time in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-clip-end': {
    label: 'End at time in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-add-note': {
    label: 'Note item in the video activity editor Add menu',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-question-delete': {
    label: 'Delete button for a question in the video activity editor',
    perField: true,
    destructive: true,
    persists: true,
    sandboxed: true,
    rowList: 'video-activity-editor-question-delete',
  },
  'video-activity.editor-question-text': {
    label: 'Question prompt box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-question-timestamp': {
    label: 'Question timestamp box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-question-points': {
    label: 'Question points box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.ai-count-decrement': {
    label: 'Fewer questions button for a type in the AI drafter',
    perField: true,
  },
  'video-activity.ai-count-increment': {
    label: 'More questions button for a type in the AI drafter',
    perField: true,
  },
  'video-activity.editor-fib-answer': {
    label: 'Canonical answer box for a fill in the blank question',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-draft-ai': {
    label: 'Draft with AI button in the video activity editor',
  },
  'video-activity.editor-add-question': {
    label: 'Add question button in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-question-duplicate': {
    label: 'Duplicate button for a question in the video activity editor',
    perField: true,
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-bulk-tag': {
    label:
      'Tag button for selected or all questions in the video activity editor',
  },
  'video-activity.editor-question-prev': {
    label: 'Previous question arrow in the video activity editor',
  },
  'video-activity.editor-question-next': {
    label: 'Next question arrow in the video activity editor',
  },
  'video-activity.editor-question-jump': {
    label: 'Question menu in the video activity editor',
  },
  'video-activity.editor-targets-edit': {
    label: 'Learning targets Add or Edit button in the video activity editor',
  },
  'video-activity.editor-type-select': {
    label: 'Question type menu in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-question-use-current-time': {
    label: 'Use current time button for a video activity question',
    persists: true,
    sandboxed: true,
  },
  'video-activity.live-back': {
    label: 'Back button in the live video activity header',
  },
  'video-activity.live-start': {
    label: 'Start button in the live video activity waiting room',
    persists: true,
  },
  'video-activity.live-who-open': {
    label: 'Answered count button on a live video question',
  },
  'video-activity.live-who-close': {
    label: 'Close button in the who has not answered popover',
    panel: true,
  },
  'video-activity.live-play-toggle': {
    label: 'Play and pause button in the live video controls',
  },
  'video-activity.live-scrub': {
    label: 'Video position slider in the live video controls',
  },
  'video-activity.live-captions': {
    label: 'Captions button in the live video controls',
  },
  'video-activity.live-list-toggle': {
    label: 'Question list toggle in the live video controls',
  },
  'video-activity.live-jump-question': {
    label: 'Jump to question button in the live question list',
    perField: true,
    rows: true,
    rowList: 'video-activity-live-jump-question',
  },
  'video-activity.monitor-unlock': {
    label: 'Unlock badge on a student row in the live monitor',
    perField: true,
    persists: true,
  },
  'video-activity.monitor-let-in': {
    label: 'Let in now button on a student row in the live monitor',
    perField: true,
    persists: true,
  },
  'video-activity.monitor-tab-warnings': {
    label: 'Tab warnings toggle in the live monitor',
  },
  'video-activity.monitor-back': {
    label: 'Back button in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-status-bucket': {
    label: 'Student status count in the video activity monitor',
    perField: true,
  },
  'video-activity.monitor-class-picker': {
    label: 'Class picker select in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-period-start': {
    label: 'Start button for the picked class in the video activity monitor',
    perWidgetType: true,
    persists: true,
  },
  'video-activity.monitor-period-pause': {
    label: 'Pause button for the picked class in the video activity monitor',
    perWidgetType: true,
    persists: true,
  },
  'video-activity.monitor-period-more-time': {
    label: 'More time button in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-period-extend': {
    label: 'Extend time option in the video activity monitor More time menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'video-activity.monitor-question-results': {
    label: 'Question results button in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-settings': {
    label: 'Settings button in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-question-result': {
    label: 'Question result row in the video activity monitor',
    perField: true,
    rows: true,
    rowList: 'video-activity-monitor-question-result',
  },
  'video-activity.monitor-roster-sort': {
    label: 'Sort students select in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-roster-filter': {
    label: 'Filter students select in the video activity monitor',
    perWidgetType: true,
  },
  'video-activity.monitor-row-actions': {
    label: 'Student actions button in the video activity monitor',
    perField: true,
  },
  'video-activity.results-tab': {
    label: 'Overview, Questions and Students tabs in video activity results',
    perField: true,
  },
  'video-activity.results-more-item': {
    label: 'Item in the video activity results more menu',
    perField: true,
    persists: true,
    panel: true,
  },
  'video-activity.timeline-track': {
    label: 'Video timeline track in the editor',
  },
  'video-activity.timeline-marker': {
    label: 'Question marker on the editor video timeline',
    perField: true,
    persists: true,
    sandboxed: true,
    rows: true,
    rowList: 'video-activity-timeline-marker',
  },
  'video-activity.timeline-note-marker': {
    label: 'Note marker on the editor video timeline',
    perField: true,
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-add-menu': {
    label: 'More ways to add menu beside Add in the video activity editor',
  },
  'video-activity.editor-add-menu-question': {
    label: 'Question item in the video activity editor Add menu',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-note-text': {
    label: 'Note text box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-note-timestamp': {
    label: 'Note time box in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-note-use-current-time': {
    label: 'Use current time button for a video activity note',
    persists: true,
    sandboxed: true,
  },
  'video-activity.editor-note-delete': {
    label: 'Delete note button in the video activity editor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.empty-create': {
    label: 'Create Activity button in the empty video activity library',
  },
  'video-activity.selection-toggle': {
    label: 'Select toggle in the video activity library',
  },
  'video-activity.archive-settings': {
    label: 'Settings item in a video activity assignment row menu',
    panel: true,
  },
  'video-activity.admin-tab': {
    label: 'List and Settings tabs in the video activity admin modal',
    perField: true,
    panel: true,
  },
  'video-activity.admin-building-all': {
    label: 'All buildings chip on an admin video activity',
    persists: true,
    panel: true,
  },
  'video-activity.admin-building': {
    label: 'Building chip on an admin video activity',
    perField: true,
    persists: true,
    panel: true,
  },
  'video-activity.admin-delete': {
    label: 'Delete button on an admin video activity',
    destructive: true,
    persists: true,
    panel: true,
  },
  'video-activity.plc-teacher-name': {
    label: 'Teacher name box in the PLC video activity assign dialog',
    persists: true,
    panel: true,
  },
  'video-activity.plc-sheet-url': {
    label: 'PLC sheet URL box in the PLC video activity assign dialog',
    persists: true,
    panel: true,
  },

  'gl-results.error-back': {
    label: 'Back to library button in the results error state',
  },
  'gl-editor.draft-ai': {
    label: 'Draft with AI button in the Guided Learning editor',
    panel: true,
  },
  'gl-ai.image-reorder': {
    label: 'Drag handle on a source image in the AI generator',
    panel: true,
  },
  'gl-ai.image-remove': {
    label: 'Remove button on a source image in the AI generator',
    destructive: true,
    panel: true,
  },
  'gl-ai.image-notes': {
    label: 'Notes box on a source image in the AI generator',
    panel: true,
  },
  'gl-ai.add-images': {
    label: 'Add source images drop zone in the AI generator',
    panel: true,
  },
  'gl-ai.prompt': {
    label: 'Extra instructions box in the AI generator',
    panel: true,
  },
  'gl-ai.generate': {
    label: 'Generate button in the AI generator',
    persists: true,
    panel: true,
  },
  'gl-editor.trim': { label: 'Video trim bar', panel: true },
  'gl-editor.trim-reset': {
    label: 'Reset trim button in the video trim bar',
    panel: true,
  },
  'gl-manager.show-older': { label: 'Show older assignments button' },
  'web-tour-editor.goal': {
    label: 'What does your tour explain? field in the web tour editor',
  },
  'web-tour-editor.write-with-claude': {
    label:
      'Main button in the web tour editor header while it says Write text (Write with Claude)',
  },
  'web-tour-editor.rewrite-all': {
    label: 'Rewrite all option in the web tour editor More actions menu',
    panel: true,
  },
  'web-tour-editor.copy-for-claude': {
    label: 'Copy for Claude option in the web tour editor More actions menu',
    panel: true,
  },
  'web-tour-editor.write-asked': {
    label: 'Run again for questions button in the web tour editor',
  },
  'web-tour-editor.undo-writing': {
    label: "Undo button for Claude's writing in the web tour editor",
  },
  'tour-editor.main': {
    label:
      'Main button in the tour editor header (Write text, Check tour or Publish)',
    persists: true,
  },
  'tour-editor.play': { label: 'Play button in the tour editor header' },
  'tour-editor.check-again': {
    label: 'Check tour button beside the main button in the tour editor header',
  },
  'tour-editor.menu': {
    label: 'More actions menu button in the tour editor header',
  },
  'tour-editor.menu-item': {
    label: 'Option in the tour editor More actions menu',
    perField: true,
    panel: true,
  },
  'tour-editor.add-step': {
    label: 'Add step button under the tour editor outline',
  },
  'tour-editor.record': {
    label: 'Record button under the tour editor outline',
  },
  'tour-editor.step-more': {
    label: "More toggle on the selected step's card in the tour editor",
  },
  'web-tours.back': {
    label: 'Back to board button on the Web tours page',
  },
  'web-tours.new': {
    label: 'New web tour button on the Web tours page',
    creates: true,
  },
  'web-tours.edit': {
    label: 'Edit button for a web tour on the Web tours page',
    perField: true,
    rows: true,
  },
  'web-tours.check': {
    label: 'Check tour button for a web tour on the Web tours page',
    perField: true,
  },
  'web-tours.delete': {
    label: 'Delete button for a web tour on the Web tours page',
    perField: true,
    destructive: true,
    persists: true,
  },
  'web-tours.play': {
    label: 'Play button for a published web tour on the Web tours page',
    perField: true,
  },
  'web-tours.copy-link': {
    label: 'Share button for a web tour on the Web tours page',
    perField: true,
    rows: true,
  },
  'web-tours.share-tour-url': {
    label: 'Tour URL item in a web tour Share menu on the Web tours page',
    perField: true,
    persists: true,
  },
  'web-tours.share-steps-url': {
    label: 'Steps URL item in a web tour Share menu on the Web tours page',
    perField: true,
    persists: true,
  },
  'web-tours.share-freshservice': {
    label: 'FreshService item in a web tour Share menu on the Web tours page',
    perField: true,
    persists: true,
  },
  'web-tours.authors': {
    label: 'Authors button on the Web tours page (admins only)',
  },
  'web-tours.freshservice-settings': {
    label: 'FreshService settings button on the Web tours page',
  },
  'web-tours.share-html-file': {
    label: 'HTML file item in a web tour Share menu on the Web tours page',
    perField: true,
    persists: true,
  },
  'web-tours.title': {
    label: 'Tour name you can rename on the Web tours page',
    perField: true,
  },
  'web-tours.status': {
    label: 'Fix issues button for a web tour on the Web tours page',
    perField: true,
  },
  'web-tours.search': { label: 'Search box on the Web tours page' },
  'web-tours.filter': { label: 'Show filter on the Web tours page' },
  'web-tours.filter-site': {
    label: 'Website filter on the Web tours page',
  },
  'web-tours.filter-author': {
    label: 'Author filter on the Web tours page',
  },
  'web-tours.filter-fresh': {
    label: 'FreshService filter on the Web tours page',
  },
  'web-tours.sort': { label: 'Sort choice on the Web tours page' },
  'web-tour-editor.title': { label: 'Title field in the web tour editor' },
  'web-tour-editor.start-page': {
    label: 'Start page field on the web tour editor Settings tab',
  },
  'web-tour-editor.play': {
    label: 'Play button in the web tour editor header',
  },
  'web-tour-editor.copy-link': {
    label: 'Copy link option in the web tour editor More actions menu',
    panel: true,
  },
  'web-tour-editor.check': {
    label: 'Main button in the web tour editor header while it says Check tour',
  },
  'web-tour-editor.check-again': {
    label:
      'Check tour button beside the main button in the web tour editor header',
  },
  'web-tour-editor.record': {
    label: 'Record steps button in the web tour editor',
  },
  'web-tour-editor.publish': {
    label:
      'Main button in the web tour editor header while it says Publish or Published',
    persists: true,
  },
  'web-tour-editor.delete': {
    label: 'Delete web tour option in the web tour editor More actions menu',
    panel: true,
    destructive: true,
    persists: true,
  },
  'web-tour-editor.menu': {
    label: 'More actions menu button in the web tour editor header',
  },
  'web-tour-editor.duplicate': {
    label: 'Duplicate option in the web tour editor More actions menu',
    panel: true,
    persists: true,
  },
  'web-tour-editor.add-step': {
    label: 'Add step button under the web tour editor outline',
  },
  'web-tour-editor.add-message': {
    label: 'Add a message button under the web tour editor outline',
  },
  'web-tour-editor.step-more': {
    label: "More toggle on the selected web step's card",
  },
  'web-tour-editor.tab-steps': {
    label: 'Steps tab in the web tour editor',
  },
  'web-tour-editor.tab-settings': {
    label: 'Settings tab in the web tour editor',
  },
  'web-tour-editor.picture': {
    label:
      'Step picture on the web tour editor stage (selects it to show its tools)',
  },
  'web-tour-editor.picture-crop': {
    label: 'Crop tool for the selected picture in the web tour editor',
    panel: true,
  },
  'web-tour-editor.picture-markup': {
    label: 'Mark up tool for the selected picture in the web tour editor',
    panel: true,
  },
  'web-tour-editor.picture-retake': {
    label: 'Retake tool for the selected picture in the web tour editor',
    panel: true,
  },
  'web-tour-editor.picture-replace': {
    label: 'Replace tool for the selected picture in the web tour editor',
    panel: true,
  },
  'web-tour-editor.markup-arrow': {
    label: 'Arrow shape while marking up a web tour picture',
    panel: true,
  },
  'web-tour-editor.markup-box': {
    label: 'Box shape while marking up a web tour picture',
    panel: true,
  },
  'web-tour-editor.markup-number': {
    label: 'Number shape while marking up a web tour picture',
    panel: true,
  },
  'web-tour-editor.markup-delete': {
    label: 'Delete the selected shape while marking up a web tour picture',
    destructive: true,
    panel: true,
  },
  'web-tour-editor.markup-done': {
    label: 'Done button while marking up a web tour picture',
    panel: true,
  },
  'web-tour-editor.picture-blur': {
    label: 'Blur tool for the selected picture in the web tour editor',
    panel: true,
  },
  'web-tour-editor.picture-remove': {
    label:
      'Remove picture tool for the selected picture in the web tour editor',
    panel: true,
    destructive: true,
  },
  'gl-manager.select-mode': {
    label: 'Select mode toggle in the Guided Learning library',
  },
  'gl-manager.open-in-help-center': {
    label: 'Open in Help Center button on the moved-to-Help-Center notice',
    panel: true,
  },
  'gl-player.read-aloud': { label: 'Read aloud button in the player' },
  'gl-player.prev': { label: 'Previous step button in the player' },
  'gl-player.play-pause': { label: 'Play or pause button in the player' },
  'gl-player.step-dot': { label: 'Step progress dot in the player' },
  'gl-player.next': { label: 'Next step button in the player' },
  'gl-player.hotspot': { label: 'Hotspot on the player slide' },
  'gl-player.retry-slide': { label: 'Retry slide load button in the player' },
  'gl-player.reset-zoom': { label: 'Reset zoom button in the player' },
  'gl-player.outline-open': { label: 'Open outline button in the player' },
  'gl-player.close': { label: 'Close button in the player' },
  'gl-player.slide-thumb': { label: 'Slide thumbnail in the player' },
  'gl-player.more': { label: 'More actions button in the player footer' },
  'gl-player.resume': { label: 'Resume button in the player resume prompt' },
  'gl-player.resume-start-over': {
    label: 'Start over button in the player resume prompt',
    destructive: true,
  },
  'gl-player.speed-option': {
    label: 'Playback speed option in the player',
    panel: true,
  },
  'gl-player.outline-step': {
    label: 'Step in the player outline',
    panel: true,
  },
  'gl-player.scrubber': { label: 'Watch scrubber in the player' },
  'gl-player.video-close': {
    label: 'Close button on a video step in the player',
  },
  'gl-player.answer-choice': {
    label: 'Answer choice on a multiple choice step in the player',
  },
  'gl-player.match-select': {
    label: 'Match picker on a matching step in the player',
  },
  'gl-player.sort-up': {
    label: 'Move up button on a sorting step in the player',
  },
  'gl-player.sort-down': {
    label: 'Move down button on a sorting step in the player',
  },
  'gl-player.question-submit': {
    label: 'Submit button on a question step in the player',
    persists: true,
  },
  'gl-player.change-answer': {
    label: 'Change answer button on a question step in the player',
  },
  'gl-player.question-continue': {
    label: 'Continue button after answering a question step in the player',
  },
  'gl-player.reveal-answer': {
    label: 'Show answer button on a question step in the player',
  },
  'gl-player.popover-close': {
    label: 'Close button on a text popover in the player',
  },
  'gl-player.banner-close': { label: 'Close button on a banner in the player' },
  'gl-player.audio-play': {
    label: 'Play or pause button on an audio step in the player',
  },
  'gl-results.back': { label: 'Back button in the results header' },
  'gl-results.export': { label: 'Export to Sheets button in results' },
  'gl-results.open-sheet': { label: 'Open Sheet link in results' },
  'gl-results.class-picker': { label: 'Class picker select in results' },
  'gl-results.period-start': {
    label: 'Start class button in results',
    persists: true,
  },
  'gl-results.period-pause': {
    label: 'Pause class button in results',
    persists: true,
  },
  'gl-results.period-more-time': { label: 'More time button in results' },
  'gl-results.period-extend': {
    label: 'Extend time option in the results More time menu',
    persists: true,
    panel: true,
  },
  'gl-results.status-bucket': {
    label: 'Student status bucket button in results',
    perField: true,
  },
  'gl-results.question-results': {
    label: 'Question results button in results',
  },
  'gl-results.question-result': {
    label: 'Question row in Guided Learning Question results',
    perField: true,
    rows: true,
    rowList: 'gl-results-question-result',
  },
  'gl-capture.upload': {
    label: 'Upload file button in the capture dialog',
    panel: true,
  },
  'gl-capture.screen-start': {
    label: 'Share screen button in the capture dialog',
    panel: true,
  },
  'gl-capture.snap': {
    label: 'Snap frame button in the capture dialog',
    panel: true,
  },
  'gl-capture.record-start': {
    label: 'Start recording button in the capture dialog',
    panel: true,
  },
  'gl-capture.record-stop': {
    label: 'Stop recording button in the capture dialog',
    panel: true,
  },
  'gl-capture.add-frame': {
    label: 'Add frame button in the capture dialog',
    panel: true,
  },
  'gl-capture.add-video': {
    label: 'Add whole video button in the capture dialog',
    panel: true,
  },
  'gl-capture.upload-video': {
    label: 'Upload video file button in the capture dialog',
    panel: true,
  },
  'gl-capture.screen-stop': {
    label: 'Stop sharing button in the capture dialog',
    panel: true,
  },
  'studio.blur-remove': {
    label: 'Remove blur box button on the Studio canvas',
    panel: true,
  },
  'studio.callout-edit-text': {
    label: 'Edit callout text button',
    panel: true,
  },
  'studio.callout-reset-position': {
    label: 'Reset callout position button',
    panel: true,
  },
  'studio.callout-reset-size': {
    label: 'Reset callout size button',
    panel: true,
  },
  'studio.callout-kind': { label: 'Toggle callout kind button', panel: true },
  'studio.callout-tone': { label: 'Callout colour option', panel: true },
  'studio.callout-align': {
    label: 'Callout text alignment button',
    panel: true,
  },
  'studio.callout-delete': {
    label: 'Delete callout step button',
    destructive: true,
    panel: true,
  },
  'studio.device-size': { label: 'Custom preview size box', panel: true },
  'studio.device-preset': { label: 'Preview device select', panel: true },
  'studio.callout-label': { label: 'Inline callout label box', panel: true },
  'studio.callout-text': { label: 'Inline callout text box', panel: true },
  'studio.undo': { label: 'Undo button in the Studio top bar', panel: true },
  'studio.redo': { label: 'Redo button in the Studio top bar', panel: true },
  'studio.play': { label: 'Play button in the Studio top bar', panel: true },
  'studio.shortcuts': {
    label: 'Keyboard shortcuts button in the Studio top bar',
    panel: true,
  },
  'studio.copy-for-claude': {
    label: 'Copy for Claude button in the Studio top bar',
    panel: true,
  },
  'studio.properties': {
    label: 'Properties panel toggle in the Studio top bar',
    panel: true,
  },
  'studio.folder': {
    label: 'Folder picker button in the Studio top bar',
    panel: true,
  },
  'studio.conflict-reload': {
    label: 'Reload latest version button in the Studio conflict banner',
    destructive: true,
    panel: true,
  },
  'studio.conflict-overwrite': {
    label: 'Overwrite button in the Studio conflict banner',
    destructive: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'studio.dismiss-note': {
    label: 'Dismiss button on the Studio small-screen note',
    panel: true,
  },
  'studio.properties-close': {
    label: 'Close properties panel button',
    panel: true,
  },
  'studio.tool-select': {
    label: 'Select tool on the Studio canvas',
    panel: true,
  },
  'studio.tool-shape': {
    label: 'Shape tool on the Studio canvas',
    panel: true,
  },
  'studio.tool-blur': { label: 'Blur tool on the Studio canvas', panel: true },
  'studio.blur-mode': {
    label: 'Blur mode button on the Studio canvas',
    panel: true,
  },
  'studio.blur-apply': {
    label: 'Apply blur button on the Studio canvas',
    persists: true,
    panel: true,
  },
  'studio.blur-cancel': {
    label: 'Cancel blur button on the Studio canvas',
    panel: true,
  },
  'studio.zoom-out': {
    label: 'Zoom out button on the Studio canvas',
    panel: true,
  },
  'studio.zoom-in': {
    label: 'Zoom in button on the Studio canvas',
    panel: true,
  },
  'studio.zoom-fit': {
    label: 'Zoom to fit button on the Studio canvas',
    panel: true,
  },
  'studio.vertex-handle': {
    label: 'Polygon vertex handle on the Studio canvas',
    panel: true,
  },
  'studio.slide-thumb': {
    label: 'Slide thumbnail in the Studio filmstrip',
    panel: true,
  },
  'studio.slide-delete': {
    label: 'Delete slide button in the Studio filmstrip',
    destructive: true,
    panel: true,
  },
  'studio.slides-show': {
    label: 'Show slides button in the Studio filmstrip',
    panel: true,
  },
  'studio.slides-hide': {
    label: 'Hide slides button in the Studio filmstrip',
    panel: true,
  },
  'studio.upload-slide': {
    label: 'Add media button in the Studio filmstrip',
    panel: true,
  },
  'studio.paste-slide': {
    label: 'Paste slide button in the Studio filmstrip',
    panel: true,
  },
  'studio.narration-stop': {
    label: 'Stop narration recording button',
    panel: true,
  },
  'studio.narration-save': {
    label: 'Save narration button',
    persists: true,
    panel: true,
  },
  'studio.narration-discard': {
    label: 'Discard narration recording button',
    destructive: true,
    panel: true,
  },
  'studio.narration-record': {
    label: 'Start narration recording button',
    panel: true,
  },
  'studio.narration-cancel': {
    label: 'Cancel narration recording button',
    panel: true,
  },
  'studio.narration-generate': {
    label: 'Generate narration with AI button',
    persists: true,
    panel: true,
  },
  'studio.narration-open-recorder': {
    label: 'Record narration button',
    panel: true,
  },
  'studio.narration-delete': {
    label: 'Delete narration button',
    destructive: true,
    panel: true,
  },
  'studio.narration-batch-generate': {
    label: 'Generate narration for all steps button',
    persists: true,
    panel: true,
  },
  'studio.play-exit': {
    label: 'Back to editing button in Studio play mode',
    panel: true,
  },
  'studio.play-show-key': {
    label: 'Show answer key switch in Studio play mode',
    panel: true,
  },
  'studio.props-delete-step': {
    label: 'Delete step button in the Studio properties panel',
    destructive: true,
    panel: true,
  },
  'studio.props-mark-reviewed': {
    label: 'Mark reviewed button in the Studio properties panel',
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'studio.props-description': {
    label: 'Description box in the Studio properties panel',
    panel: true,
  },
  'studio.props-welcome-enabled': {
    label: 'Welcome screen checkbox in the Studio properties panel',
    panel: true,
  },
  'studio.props-welcome-message': {
    label: 'Welcome message box in the Studio properties panel',
    panel: true,
  },
  'studio.props-welcome-image': {
    label: 'Add or replace welcome image button in the Studio properties panel',
    panel: true,
  },
  'studio.props-welcome-image-remove': {
    label: 'Remove welcome image button in the Studio properties panel',
    destructive: true,
    panel: true,
  },
  'studio.props-welcome-image-alt': {
    label: 'Welcome image alt text box in the Studio properties panel',
    panel: true,
  },
  'studio.welcome-card': {
    label: 'Pinned Welcome card at the top of the Studio filmstrip',
    panel: true,
  },
  'studio.welcome-toggle': {
    label: 'Welcome screen on/off switch on the Studio Welcome card',
    panel: true,
  },
  'studio.props-edit-on-board': {
    label: 'Edit on board button in the Studio properties panel',
    panel: true,
  },
  'studio.question-text': { label: 'Question text box in Studio', panel: true },
  'studio.question-correct': {
    label: 'Correct answer radio in Studio',
    panel: true,
  },
  'studio.question-choice': {
    label: 'Answer choice box in Studio',
    panel: true,
  },
  'studio.question-choice-remove': {
    label: 'Remove answer choice button in Studio',
    destructive: true,
    panel: true,
  },
  'studio.question-choice-add': {
    label: 'Add answer choice button in Studio',
    panel: true,
  },
  'studio.question-match-left': {
    label: 'Matching term box in Studio',
    panel: true,
  },
  'studio.question-match-right': {
    label: 'Matching definition box in Studio',
    panel: true,
  },
  'studio.question-match-remove': {
    label: 'Remove matching pair button in Studio',
    destructive: true,
    panel: true,
  },
  'studio.question-match-add': {
    label: 'Add matching pair button in Studio',
    panel: true,
  },
  'studio.question-sort-item': {
    label: 'Sorting item box in Studio',
    panel: true,
  },
  'studio.question-sort-remove': {
    label: 'Remove sorting item button in Studio',
    destructive: true,
    panel: true,
  },
  'studio.question-sort-add': {
    label: 'Add sorting item button in Studio',
    panel: true,
  },
  'studio.region-corner': {
    label: 'Corner radius slider for a hotspot region',
    panel: true,
  },
  'studio.region-reset': {
    label: 'Reset placement button for a hotspot region',
    panel: true,
  },
  'studio.hub-upload': {
    label: 'Upload card in the Studio start hub',
    panel: true,
  },
  'studio.hub-paste': {
    label: 'Paste card in the Studio start hub',
    panel: true,
  },
  'studio.hub-capture': {
    label: 'Capture card in the Studio start hub',
    panel: true,
  },
  'studio.hub-record': {
    label: 'Record a tour card in the Studio start hub',
    panel: true,
  },
  'studio.hub-ai': {
    label: 'Draft with AI card in the Studio start hub',
    panel: true,
  },
  'studio.hub-import': {
    label: 'Import card in the Studio start hub',
    panel: true,
  },
  'studio.step-interaction': {
    label: 'Interaction type select in the Studio step fields',
    panel: true,
  },
  'studio.step-slide': {
    label: 'Slide select in the Studio step fields',
    panel: true,
  },
  'studio.step-label': {
    label: 'Step label box in the Studio step fields',
    panel: true,
  },
  'studio.step-text': {
    label: 'Step text box in the Studio step fields',
    panel: true,
  },
  'studio.step-auto-advance': {
    label: 'Auto-advance seconds box in the Studio step fields',
    panel: true,
  },
  'studio.step-hide-marker': {
    label: 'Always hide hotspot marker checkbox in Studio',
    panel: true,
  },
  'studio.step-range': {
    label: 'Slider in the Studio step fields',
    panel: true,
  },
  'studio.step-url': {
    label: 'Media URL box in the Studio step fields',
    panel: true,
  },
  'studio.step-upload': {
    label: 'Upload media button in the Studio step fields',
    panel: true,
  },
  'studio.timeline-slide': {
    label: 'Go to slide button in the Studio timeline',
    panel: true,
  },
  'studio.timeline-step': {
    label: 'Step chip in the Studio timeline',
    panel: true,
  },
  'studio.add-step': {
    label: 'Add step button in the Studio timeline',
    panel: true,
  },
  'studio.canvas': {
    label: 'Slide image in the Studio, clicked to place a new step',
    panel: true,
  },
  'dock.live-session': { label: 'Live session button in the dock' },
  'dock.live-popover-end': {
    label: 'End live session button in the live session popover',
    panel: true,
  },
  'dock.live-popover-close': {
    label: 'Close button in the live session popover',
    panel: true,
  },
  'dock.restore-custom': {
    label: 'Minimized custom widget button in the dock',
  },
  'dock.quick-access-1': { label: 'First quick access button in the dock' },
  'dock.quick-access-2': { label: 'Second quick access button in the dock' },
  'dock.saved-item': {
    label: 'Saved widget button in the dock',
    perField: true,
    rows: true,
    rowList: 'dock-saved-rows',
  },
  'dock.saved-remove': {
    label: 'Remove from dock button on a saved widget',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'dock-saved-rows',
  },
  'dock.saved-delete': {
    label: 'Delete button on a saved widget in the dock',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'dock-saved-rows',
  },
  'dock.folder-open': {
    label: 'Folder button in the dock',
    perField: true,
    rows: true,
    rowList: 'dock-folder-rows',
  },
  'dock.folder-delete': {
    label: 'Delete folder button on a dock folder',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'dock-folder-rows',
  },
  'dock.folder-rename': {
    label: 'Rename button in a dock folder',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'dock-folder-rows',
  },
  'dock.folder-item': {
    label: 'Widget button inside a dock folder',
    perWidgetType: true,
    panel: true,
  },
  'dock.folder-widget-remove': {
    label: 'Remove button on a widget inside a dock folder',
    perWidgetType: true,
    panel: true,
  },
  'dock.minimized-restore': {
    label: 'Restore row in the minimized widgets popover',
    perWidgetType: true,
    panel: true,
  },
  'dock.minimized-close': {
    label: 'Close widget button in the minimized widgets popover',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'dock.minimized-create': {
    label: 'Create button in the minimized widgets popover',
    perWidgetType: true,
    panel: true,
  },
  'dock.minimized-clear': {
    label: 'Clear button in the minimized widgets popover',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'dock.item-remove': {
    label: 'Remove from dock button in dock edit mode',
    perWidgetType: true,
    panel: true,
  },
  'dock.magic-layout-input': {
    label: 'Description box in the Magic Layout dialog',
    panel: true,
  },
  'dock.magic-layout-suggestion': {
    label: 'Suggestion chip in the Magic Layout dialog',
    perField: true,
    panel: true,
  },
  'dock.magic-layout-cancel': {
    label: 'Cancel button in the Magic Layout dialog',
    panel: true,
  },
  'dock.magic-layout-apply': {
    label: 'Draft with AI button in the Magic Layout dialog',
    panel: true,
    persists: true,
  },
  'dock.rename-folder-input': {
    label: 'Name box in the rename folder dialog',
    panel: true,
  },
  'dock.rename-folder-cancel': {
    label: 'Cancel button in the rename folder dialog',
    panel: true,
  },
  'dock.rename-folder-save': {
    label: 'Save button in the rename folder dialog',
    panel: true,
    persists: true,
  },
  'dock.smart-paste-close': {
    label: 'Close button in the paste text dialog',
    panel: true,
  },
  'dock.smart-paste-text': {
    label: 'Text Widget choice in the paste text dialog',
    panel: true,
    persists: true,
  },
  'dock.smart-paste-checklist': {
    label: 'Checklist choice in the paste text dialog',
    panel: true,
    persists: true,
  },
  'dock.image-paste-close': {
    label: 'Close button in the paste image dialog',
    panel: true,
  },
  'dock.image-paste-sticker': {
    label: 'Sticker choice in the paste image dialog',
    panel: true,
    persists: true,
  },
  'dock.image-paste-full': {
    label: 'Full Image choice in the paste image dialog',
    panel: true,
    persists: true,
  },
  'dock.video-paste-close': {
    label: 'Close button in the paste YouTube link dialog',
    panel: true,
  },
  'dock.video-paste-embed': {
    label: 'Embed choice in the paste YouTube link dialog',
    panel: true,
    persists: true,
  },
  'dock.video-paste-activity': {
    label: 'Video Activity choice in the paste YouTube link dialog',
    panel: true,
    persists: true,
  },
  'dock.url-picker-back': {
    label: 'Back button in the paste link dialog',
    panel: true,
  },
  'dock.url-picker-close': {
    label: 'Close button in the paste link dialog',
    panel: true,
  },
  'dock.url-picker-links': {
    label: 'Links Widget choice in the paste link dialog',
    panel: true,
  },
  'dock.url-picker-qr': {
    label: 'QR Code choice in the paste link dialog',
    panel: true,
    persists: true,
  },
  'dock.url-picker-title': {
    label: 'Title box in the paste link dialog',
    panel: true,
  },
  'dock.url-picker-icon': {
    label: 'Icon button in the paste link dialog',
    perField: true,
    panel: true,
  },
  'dock.url-picker-confirm': {
    label: 'Add Link button in the paste link dialog',
    panel: true,
    persists: true,
  },
  'library.add-folder': {
    label: 'Add Folder button in the widget library',
    panel: true,
  },
  'library.done-editing': {
    label: 'Done button in the widget library',
    panel: true,
  },
  'library.filter-category': {
    label: 'Category filter in the widget library',
    panel: true,
  },
  'library.filter-grade': {
    label: 'Grade level filter in the widget library',
    panel: true,
  },
  'library.sort': { label: 'Sort menu in the widget library', panel: true },
  'library.item-hide': {
    label: 'Hide or unhide button on a widget tile in the library',
    perWidgetType: true,
    panel: true,
  },
  'library.saved-pin': {
    label: 'Pin to dock button on a saved widget in the library',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'library-saved-rows',
  },
  'library.saved-delete': {
    label: 'Delete button on a saved widget in the library',
    perField: true,
    panel: true,
    destructive: true,
    rowList: 'library-saved-rows',
  },
  'library.saved-item': {
    label: 'Saved widget tile in the widget library',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'library-saved-rows',
  },
  'library.custom-item': {
    label: 'Custom widget tile in the widget library',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'library-custom-item',
  },
  'library.show-hidden': {
    label: 'Hidden widgets section toggle in the widget library',
    panel: true,
  },
  'library.show-other-grades': {
    label: 'Other grade levels section toggle in the widget library',
    panel: true,
  },
  'library.reset-dock': {
    label: 'Reset Dock to Defaults button in the widget library',
    panel: true,
    destructive: true,
    persists: true,
  },
  'sidebar.quick-link': { label: 'Shorten URL button in the top bar' },
  'sidebar.back': { label: 'Back button in the menu', panel: true },
  'sidebar.gradebook': { label: 'Gradebook item in the menu', panel: true },
  'sidebar.library': { label: 'Library item in the menu', panel: true },
  'sidebar.analysis': { label: 'Analysis item in the menu', panel: true },
  'sidebar.caseload': { label: 'Caseload item in the menu', panel: true },
  'sidebar.professional-learning': {
    label: 'Professional Learning item in the menu',
    panel: true,
  },
  'sidebar.student-supports': {
    label: 'Student supports item in the menu',
    panel: true,
  },
  'sidebar.google-drive': {
    label: 'Google Drive item in the menu',
    panel: true,
  },
  'sidebar.sign-out': {
    label: 'Sign out button in the menu',
    panel: true,
    persists: true,
  },
  'sidebar.drive-refresh': {
    label: 'Refresh Google Drive button in the menu',
    panel: true,
  },
  'sidebar.drive-disconnect': {
    label: 'Disconnect Google Drive button in the menu',
    panel: true,
    persists: true,
  },
  'sidebar.drive-connect': {
    label: 'Connect Google Drive button in the menu',
    panel: true,
    persists: true,
  },
  'classes.new-class-empty': {
    label: 'Create New Class button in the empty My Classes list',
    panel: true,
    opensEmpty: 'roster-editor',
  },
  'board-nav.breadcrumb': { label: 'Collection breadcrumb button' },
  'board-nav.board-item': {
    label: 'Board row in the boards menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'board-nav-rows',
  },
  'board-nav.rename-board': {
    label: 'Rename button on a board row',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'board-nav-rows',
  },
  'board-nav.move-board': {
    label: 'Move to collection button on a board row',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'board-nav-rows',
  },
  'board-nav.name-input': {
    label: 'Name box in the boards and collections menus',
    panel: true,
  },
  'board-nav.collection-row': {
    label: 'Collection row in the collection menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'board-nav-collection-rows',
  },
  'board-nav.collection-edit': {
    label: 'Rename button on a collection row',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'board-nav-collection-rows',
  },
  'board-nav.collection-root': {
    label: 'No Collection item in the collection menu',
    panel: true,
  },
  'board-nav.new-collection': {
    label: 'New Collection item in the collection menu',
    panel: true,
  },
  'board-nav.move-back': {
    label: 'Back button in the move board menu',
    panel: true,
  },
  'board-nav.move-to-root': {
    label: 'No Collection choice in the move board menu',
    panel: true,
    persists: true,
  },
  'board-nav.move-target': {
    label: 'Collection choice in the move board menu',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'board-nav-move-target',
  },
  'board-nav.move-new-collection': {
    label: 'New Collection item in the move board menu',
    panel: true,
  },
  'remote-control.enable': {
    label: 'Enable Remote switch in the remote control menu',
    panel: true,
    persists: true,
  },
  'remote-control.copy-link': {
    label: 'Copy Remote Link button in the remote control menu',
    panel: true,
  },
  'remote-control.open-view': {
    label: 'Open Remote View button in the remote control menu',
    panel: true,
  },
  'boards-modal.close': {
    label: 'Close button in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.search': {
    label: 'Search box in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.create-from-template': {
    label: 'Create from template button in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.new-collection': {
    label: 'New Collection button in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.new-collection-input': {
    label: 'Name field on a new collection card',
    panel: true,
  },
  'boards-modal.collection-name-input': {
    label: 'Name field on a collection card being renamed',
    panel: true,
  },
  'boards-modal.new-board': {
    label: 'New Board button in the Manage Boards dialog',
    panel: true,
  },
  'prompt-dialog.input': {
    label:
      'Text box in the shared prompt dialog (New Board, New Collection, rename)',
    panel: true,
  },
  'prompt-dialog.confirm': {
    label: 'Confirm button in the shared prompt dialog (Create, Save, OK)',
    panel: true,
    creates: true,
  },
  'prompt-dialog.cancel': {
    label: 'X (cancel) button in the shared prompt dialog',
    panel: true,
    destructive: true,
  },
  'prompt-dialog.cancel-button': {
    label: 'Cancel button in the shared prompt dialog',
    panel: true,
  },
  'confirm-dialog.confirm': {
    label: 'Confirm button in an "Are you sure?" dialog',
    panel: true,
    destructive: true,
  },
  'confirm-dialog.cancel': {
    label: 'Cancel button in an "Are you sure?" dialog',
    panel: true,
  },
  'alert-dialog.ok': {
    label: 'OK button in a message dialog',
    panel: true,
  },
  'boards-modal.clear-selection': {
    label: 'Clear selection button in the Manage Boards bulk bar',
    panel: true,
  },
  'boards-modal.bulk-pin': {
    label: 'Pin selected boards button in the Manage Boards bulk bar',
    panel: true,
    persists: true,
  },
  'boards-modal.bulk-unpin': {
    label: 'Unpin selected boards button in the Manage Boards bulk bar',
    panel: true,
    persists: true,
  },
  'boards-modal.bulk-move': {
    label: 'Move selected boards button in the Manage Boards bulk bar',
    panel: true,
  },
  'boards-modal.bulk-delete': {
    label: 'Delete selected boards button in the Manage Boards bulk bar',
    panel: true,
    destructive: true,
  },
  'boards-modal.board-open': {
    label: 'Board card in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.board-select': {
    label: 'Select checkbox on a board card',
    panel: true,
  },
  'boards-modal.board-edit': {
    label: 'Edit button on a board card',
    panel: true,
  },
  'boards-modal.board-duplicate': {
    label: 'Duplicate button on a board card',
    panel: true,
    persists: true,
    creates: true,
  },
  'boards-modal.board-pin': {
    label: 'Pin button on a board card',
    panel: true,
    persists: true,
  },
  'boards-modal.claude-badge': {
    label: 'Made with Claude or Edited by Claude note on a board card',
    panel: true,
  },
  'boards-modal.board-delete': {
    label: 'Delete item in the board card menu',
    panel: true,
    destructive: true,
  },
  'boards-modal.collection-open': {
    label: 'Collection card in the Manage Boards dialog',
    panel: true,
  },
  'boards-modal.collection-select': {
    label: 'Select checkbox on a collection card',
    panel: true,
  },
  'boards-modal.collection-edit': {
    label: 'Edit button on a collection card',
    panel: true,
  },
  'boards-modal.collection-share': {
    label: 'Share button on a collection card',
    panel: true,
  },
  'boards-modal.collection-duplicate': {
    label: 'Duplicate button on a collection card',
    panel: true,
    persists: true,
    creates: true,
  },
  'boards-modal.collection-delete': {
    label: 'Delete item in the collection card menu',
    panel: true,
    destructive: true,
  },
  'boards-modal.pinned-open': {
    label: 'Pinned board row in the Manage Boards sidebar',
    panel: true,
  },
  'boards-modal.pinned-unpin': {
    label: 'Unpin button on a pinned board row',
    panel: true,
    persists: true,
  },
  'boards-modal.tree-all-boards': {
    label: 'All Boards row in the collection tree',
    panel: true,
  },
  'boards-modal.tree-collection': {
    label: 'Collection row in the collection tree',
    panel: true,
  },
  'boards-modal.tree-expand': {
    label: 'Expand arrow on a collection tree row',
    panel: true,
  },
  'boards-modal.template-pick': {
    label: 'Template name in the create from template dialog',
    panel: true,
    creates: true,
  },
  'starter-board.option': {
    label: 'Board option in the starter board dialog',
    perField: true,
    panel: true,
  },
  'starter-board.start': {
    label: 'Start button in the starter board dialog',
    panel: true,
    creates: true,
  },
  'boards-modal.move-to-root': {
    label: 'Root option in the move to collection dialog',
    panel: true,
  },
  'boards-modal.move-target': {
    label: 'Collection option in the move to collection dialog',
    panel: true,
  },
  'boards-modal.color-swatch': {
    label: 'Color swatch in the collection card menu',
    panel: true,
  },
  'boards-modal.color-done': {
    label: 'Color row in the collection card menu',
    panel: true,
  },
  'board-actions.zoom-slider': {
    label: 'Zoom level slider in the board actions menu',
    panel: true,
  },
  'board-actions.zoom-preset': {
    label: 'Zoom preset button in the board actions menu',
    panel: true,
  },
  'board-actions.zoom-panel-reset': {
    label: 'Reset to 100% button in the zoom menu',
    panel: true,
  },
  'dashboard.group-cancel': {
    label: 'Cancel button on the widget group bar',
    panel: true,
  },
  'dashboard.group-widgets': {
    label: 'Group button on the widget group bar',
    panel: true,
  },
  'dashboard.connect-cancel': {
    label: 'Cancel button on the connect bar',
    panel: true,
  },
  'dashboard.connect-done': {
    label: 'Done button on the connect bar',
    panel: true,
  },
  'connections.editor.close': {
    label: 'Close button in the connection steps window',
    panel: true,
    closes: 'own',
  },
  'connections.editor.cancel': {
    label: 'Cancel button in the connection steps window',
    panel: true,
    closes: 'own',
  },
  'connections.editor.save': {
    label: 'Save button in the connection steps window',
    panel: true,
    closes: 'own',
  },
  'connections.editor.delete': {
    label: 'Delete connection button in the connection steps window',
    panel: true,
    destructive: true,
    closes: 'own',
  },
  'connections.editor.stop': {
    label: 'Stop button for a running connection',
    panel: true,
  },
  'connections.editor.step-action': {
    label: 'What a widget does in a connection step',
    panel: true,
  },
  'connections.editor.step-choice': {
    label: 'The symbol or materials a connection step shows',
    panel: true,
  },
  'connections.editor.material-option': {
    label: "A material row in a connection step's materials menu",
    panel: true,
  },
  'connections.editor.add-same-time': {
    label:
      "'+' button beside a connection step that adds something at the same time",
    panel: true,
  },
  'connections.editor.remove-action': {
    label: 'Remove a side card from a connection step',
    panel: true,
  },
  'connections.editor.wait-seconds': {
    label: 'Seconds box on a connection arrow',
    perWidgetType: true,
    keyPattern: '[a-z][a-zA-Z0-9-]*',
    keyHint: 'the widget type of the step above the arrow, e.g. time-tool',
    panel: true,
  },
  'connections.editor.step-menu': {
    label: 'Options menu on a connection step',
    panel: true,
  },
  'connections.editor.also-option': {
    label: "A widget in the '+' menu beside a connection step",
    panel: true,
  },
  'connections.editor.save-start': {
    label: 'Save and start button in the connection steps window',
    panel: true,
    closes: 'own',
  },
  'connections.editor.advance': {
    label: 'What moves a connection on to its next step',
    perWidgetType: true,
    keyPattern: '[a-z][a-zA-Z0-9-]*',
    keyHint: 'the widget type of the step above the arrow, e.g. time-tool',
    panel: true,
  },
  'connections.editor.move-up': {
    label: 'Move a connection step up',
    panel: true,
  },
  'connections.editor.move-down': {
    label: 'Move a connection step down',
    panel: true,
  },
  'connections.editor.remove-step': {
    label: 'Remove a connection step',
    panel: true,
  },
  'connections.editor.add-widget': {
    label: 'Add a step button in the connection window',
    panel: true,
  },
  'connections.editor.repeat': {
    label: 'Repeat menu in the connection window',
    panel: true,
  },
  'connections.editor.repeat-count': {
    label: 'Number of times a connection repeats',
    panel: true,
  },
  'connections.editor.remove-follow': {
    label: 'Remove a widget that plays along with a connection step',
    panel: true,
  },
  'dashboard.bg-sound-toggle': {
    label: 'Background video sound toggle',
  },
  'settings.clear-filter': {
    label: 'Clear search button in widget settings',
    perWidget: true,
    panel: true,
    requires: 'settings-open',
  },
  'settings.style-defaults-save': {
    perWidget: true,
    label: 'Save as my default button on the Style tab',
    panel: true,
    persists: true,
    requires: 'settings-open',
  },
  'settings.style-defaults-reset': {
    perWidget: true,
    label: 'Reset to my default button on the Style tab',
    panel: true,
    persists: true,
    requires: 'settings-open',
  },
  'settings.settings-defaults-save': {
    perWidget: true,
    label: 'Save as my default button on the Settings tab',
    panel: true,
    persists: true,
    requires: 'settings-open',
  },
  'settings.settings-defaults-reset': {
    perWidget: true,
    label: 'Reset to my default button on the Settings tab',
    panel: true,
    persists: true,
    requires: 'settings-open',
  },
  'settings.window-background': {
    perWidget: true,
    label: 'Window background color on the Style tab',
    panel: true,
    requires: 'settings-open',
  },
  'settings.window-font': {
    perWidget: true,
    label: 'Window font on the Style tab',
    panel: true,
    requires: 'settings-open',
  },
  'settings.window-text-size': {
    perWidget: true,
    label: 'Window text size on the Style tab',
    panel: true,
    requires: 'settings-open',
  },
  'settings.window-transparency': {
    perWidget: true,
    label: 'Window transparency slider on the Style tab',
    panel: true,
    requires: 'settings-open',
  },
  'settings.roster-mode': {
    perField: true,
    label: 'Auto or Custom roster option in widget settings',
    panel: true,
    requires: 'settings-open',
  },
  'settings.partner-add': {
    perField: true,
    label: 'Add partner widget button in widget settings',
    panel: true,
    requires: 'settings-open',
  },
  'share-link.mode-synced': {
    label: 'Synced option in the share dialog',
    panel: true,
  },
  'share-link.mode-view-only': {
    label: 'View-Only option in the share dialog',
    panel: true,
  },
  'share-link.mode-copy': {
    label: 'Make a copy option in the share dialog',
    panel: true,
  },
  'share-link.close': {
    label: 'Close button in the share dialog',
    panel: true,
  },
  'share-link.url': {
    label: 'Share link box in the share dialog',
    panel: true,
  },
  'share-link.copy': {
    label: 'Copy button for the share link',
    panel: true,
  },
  'share-link.done': {
    label: 'Done button in the share dialog',
    panel: true,
  },
  'share-link.plc-scope': {
    label: 'Also share with a PLC picker in the share dialog',
    panel: true,
  },
  'share-link.create': {
    label: 'Create link button in the share dialog',
    panel: true,
    persists: true,
  },
  'sub-share.expires': {
    label: 'Expiry date box in the sub share dialog',
    panel: true,
  },
  'sub-share.first-day': {
    label: 'Available day box in the sub share dialog',
    panel: true,
  },
  'sub-share.last-day': {
    label: 'Last day box in the sub share dialog',
    panel: true,
  },
  'sub-share.more-days': {
    label: 'More than one day checkbox in the sub share dialog',
    panel: true,
  },
  'sub-share.email-chip': {
    label: 'Saved sub email button in the sub share dialog',
    panel: true,
  },
  'sub-share.remove-email': {
    label: 'Remove sub email button in the sub share dialog',
    panel: true,
  },
  'sub-share.cancel': {
    label: 'Cancel button in the sub share dialog',
    panel: true,
  },
  'sub-share.url': {
    label: 'Sub share link box',
    panel: true,
  },
  'sub-share.copy-link': {
    label: 'Copy button for the sub share link',
    panel: true,
  },
  'sub-share.calendar': {
    label: 'A calendar checkbox in the sub share dialog, keyed row-N',
    perField: true,
    panel: true,
    keyPattern: 'sub-share-calendar#row-[1-9]\\d*',
    keyHint: 'sub-share-calendar#row-1 for the first calendar',
    rows: true,
  },
  'sub-share.class': {
    label: 'Class checkbox in the sub share dialog',
    panel: true,
  },
  'share-collection.mode-synced': {
    label: 'Synced option in the collection share dialog',
    panel: true,
  },
  'share-collection.mode-view-only': {
    label: 'View-Only option in the collection share dialog',
    panel: true,
  },
  'share-collection.mode-copy': {
    label: 'Make a copy option in the collection share dialog',
    panel: true,
  },
  'share-collection.share-with-sub': {
    label: 'Share with a sub option in the collection share dialog',
    panel: true,
  },
  'share-collection.cancel': {
    label: 'Cancel button in the collection share dialog',
    panel: true,
  },
  'share-collection.create': {
    label: 'Create link button in the collection share dialog',
    panel: true,
    persists: true,
  },
  'share-collection.url': {
    label: 'Collection share link box',
    panel: true,
  },
  'share-collection.copy-link': {
    label: 'Copy button for the collection share link',
    panel: true,
  },
  'share-collection.done': {
    label: 'Done button in the collection share dialog',
    panel: true,
  },
  'share-import.close': {
    label: 'Close button in the import shared board dialog',
    panel: true,
  },
  'share-import.cancel': {
    label: 'Cancel button in the import shared board dialog',
    panel: true,
  },
  'share-import.confirm': {
    label: 'Import button in the import shared board dialog',
    panel: true,
    persists: true,
  },
  'share-import.mode-synced': {
    label: 'Synced option in the import shared board dialog',
    panel: true,
    persists: true,
  },
  'share-import.mode-view-only': {
    label: 'View-Only option in the import shared board dialog',
    panel: true,
    persists: true,
  },
  'share-import.mode-copy': {
    label: 'Make a copy option in the import shared board dialog',
    panel: true,
    persists: true,
  },
  'import-shared-collection.cancel': {
    label: 'Cancel button in the import shared collection dialog',
    panel: true,
  },
  'import-shared-collection.import': {
    label: 'Import Collection button in the import shared collection dialog',
    panel: true,
    persists: true,
  },
  'import-linked-collection.close': {
    label: 'Close button in the import shared collection dialog',
    panel: true,
  },
  'import-linked-collection.cancel': {
    label: 'Cancel button in the import shared collection dialog',
    panel: true,
  },
  'import-linked-collection.confirm': {
    label: 'Import button in the import shared collection dialog',
    panel: true,
    persists: true,
  },
  'share-status.chip': {
    label: 'Share status chip at the top right of the board',
  },
  'share-status.close': {
    label: 'Close button in the share status popover',
    panel: true,
  },
  'share-status.stop': {
    label: 'Stop sharing or leave button in the share status popover',
    panel: true,
    persists: true,
    destructive: true,
  },
  'library-shell.folder-panel-toggle': {
    label: 'Folder panel toggle in a library shell',
    perWidgetType: true,
  },
  'library-shell.show-folders': {
    label: 'Show folders button in a library shell',
    perWidgetType: true,
  },
  'library-shell.sort-direction': {
    label: 'Sort direction button in a library toolbar',
    perWidgetType: true,
  },
  'library-shell.select-item': {
    label: 'Select checkbox on a library item card',
    perField: true,
    panel: true,
    rowList: 'library-cards',
  },
  'library-shell.card-badge': {
    label: 'Status badge button on a library item card',
  },
  'library-shell.new-folder': {
    label: 'New folder button in the library folder panel',
    panel: true,
  },
  'library-shell.new-folder-input': {
    label: 'New folder name box in the library folder panel',
    panel: true,
  },
  'library-shell.folder-root': {
    label: 'All items or Library row in the library folder panel',
    panel: true,
  },
  'library-shell.folder-view-all': {
    label: 'All items row in the library folder panel',
    panel: true,
  },
  'library-shell.folder-view-recent': {
    label: 'Recent row in the library folder panel',
    panel: true,
  },
  'library-shell.folder-tree-item': {
    label: 'Folder row in the library folder panel',
    panel: true,
    perField: true,
    rows: true,
    keyHint:
      'folders#row-1 is the first folder row; folders#row-* lets the teacher pick',
    rowList: 'library-folders',
  },
  'library-shell.folder-tree-expand': {
    label: 'Expand arrow on a library folder row',
    panel: true,
  },
  'library-shell.folder-rename-input': {
    label: 'Rename box on a library folder row',
    panel: true,
  },
  'library-shell.folder-menu': {
    label: 'Actions button on a library folder row',
    panel: true,
    perField: true,
    rows: true,
    keyHint: 'folders#row-* opens the menu on the folder the teacher picks',
    rowList: 'library-folders',
  },
  'library-shell.folder-menu-rename': {
    label: 'Rename item in the library folder menu',
    panel: true,
  },
  'library-shell.folder-menu-new-subfolder': {
    label: 'New subfolder item in the library folder menu',
    panel: true,
  },
  'library-shell.folder-menu-move-to-root': {
    label: 'Move to root item in the library folder menu',
    panel: true,
  },
  'library-shell.folder-menu-move-up': {
    label: 'Move up item in the library folder menu',
    panel: true,
  },
  'library-shell.folder-menu-move-down': {
    label: 'Move down item in the library folder menu',
    panel: true,
  },
  'library-shell.folder-menu-share-plc': {
    label: 'Share with PLC item in the library folder menu',
    persists: true,
    panel: true,
  },
  'library-shell.folder-menu-copy-link': {
    label: 'Copy folder link item in the library folder menu',
    persists: true,
    panel: true,
  },
  'library-shell.folder-menu-delete': {
    label: 'Delete item in the library folder menu',
    panel: true,
    destructive: true,
  },
  'library-shell.folder-dialog-close': {
    label: 'Close button in the delete folder dialog',
    panel: true,
  },
  'library-shell.folder-dialog-move-contents': {
    label: 'Keep everything choice in the delete folder dialog',
    panel: true,
  },
  'library-shell.folder-dialog-delete-all': {
    label: 'Delete everything choice in the delete folder dialog',
    panel: true,
    destructive: true,
  },
  'library-shell.folder-dialog-cancel': {
    label: 'Cancel button in the delete folder dialog',
    panel: true,
  },
  'library-shell.folder-dialog-confirm': {
    label: 'Delete button in the delete folder dialog',
    panel: true,
    destructive: true,
    persists: true,
  },
  'library-shell.folder-crumb': {
    label: 'Folder path link above the library list',
  },
  'library-shell.folder-row': {
    label: 'Folder row in the library list',
  },
  'library-shell.folder-name': {
    label: 'Folder name box while renaming a folder row',
  },
  'library-shell.folder-search-scope': {
    label: 'Search scope toggle above the library list',
  },
  'library-shell.bulk-action': {
    label: 'Action button in the library bulk action bar',
    panel: true,
    persists: true,
    destructive: true,
  },
  'library-shell.bulk-move': {
    label: 'Move button in the library bulk action bar',
    panel: true,
  },
  'library-shell.bulk-delete': {
    label: 'Delete button in the library bulk action bar',
    panel: true,
    destructive: true,
  },
  'library-shell.bulk-clear': {
    label: 'Clear selection button in the library bulk action bar',
    panel: true,
  },
  'library-shell.archive-edit-classes': {
    label: 'Edit classes item in an In Progress assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'assignment-classes.cancel': {
    label: 'Cancel button in the Edit classes dialog',
    panel: true,
  },
  'assignment-classes.save': {
    label: 'Save button in the Edit classes dialog',
    panel: true,
    persists: true,
  },
  'publish-scores.close': {
    label: 'Close button in the publish scores dialog',
    panel: true,
  },
  'publish-scores.level': {
    label: 'Score visibility option in the publish scores dialog',
    panel: true,
  },
  'publish-scores.written-mode': {
    label: 'Written answers option in the publish scores dialog',
    panel: true,
  },
  'publish-scores.unpublish': {
    label: 'Unpublish button in the publish scores dialog',
    panel: true,
    persists: true,
    sandboxed: true,
  },
  'publish-scores.cancel': {
    label: 'Cancel button in the publish scores dialog',
    panel: true,
  },
  'publish-scores.unpublish-confirm': {
    label: 'Unpublish button that confirms, in the publish scores dialog',
    panel: true,
    persists: true,
    sandboxed: true,
  },
  'publish-scores.unpublish-cancel': {
    label: 'Cancel beside the Unpublish confirm in the publish scores dialog',
    panel: true,
  },
  'publish-scores.confirm': {
    label: 'Publish or Update button in the publish scores dialog',
    panel: true,
    persists: true,
  },
  'publish-in-progress.cancel': {
    label: 'Cancel button in the in-progress publish check',
    panel: true,
  },
  'publish-in-progress.end-and-publish': {
    label: 'End and publish button in the in-progress publish check',
    panel: true,
  },
  'publish-in-progress.confirm': {
    label: 'Confirm button in the in-progress publish check',
    panel: true,
  },
  'override-row.toggle': {
    label: 'Student row header in the override editor',
    panel: true,
  },
  'override-row.copy-source': {
    label: 'Copy overrides from picker in the override editor',
    panel: true,
  },
  'override-row.copy': {
    label: 'Copy button in the override editor',
    panel: true,
  },
  'override-row.read-aloud': {
    label: 'Read aloud checkbox in the override editor',
    panel: true,
  },
  'override-row.speech-to-text': {
    label: 'Speech to text checkbox in the override editor',
    panel: true,
  },
  'override-row.any-browser': {
    label: 'Allow any browser switch in the override editor',
    panel: true,
  },
  'override-row.spelling-help': {
    label: 'Spelling help checkbox in the override editor',
    panel: true,
  },
  'override-row.copy-paste-print': {
    label: 'Copy, paste and print choice in the override editor',
    panel: true,
  },
  'override-row.answer-choices': {
    label: 'Answer choices choice in the Flashcards override editor',
    panel: true,
  },
  'override-row.language': {
    label: 'Language picker in the override editor',
    panel: true,
  },
  'override-row.tab-warning': {
    label: 'Tab-warning threshold box in the override editor',
    panel: true,
  },
  'override-row.tab-warning-off': {
    label: 'Tab-warning off checkbox in the override editor',
    panel: true,
  },
  'override-row.tab-away': {
    label: 'Time allowed away box in the override editor',
    panel: true,
  },
  'override-row.tab-away-off': {
    label: 'No auto-submit checkbox in the override editor',
    panel: true,
  },
  'override-row.window-open': {
    label: 'Window opens box in the override editor',
    panel: true,
  },
  'override-row.window-close': {
    label: 'Window closes box in the override editor',
    panel: true,
  },
  'override-row.question': {
    label: 'Question subset checkbox in the override editor',
    panel: true,
  },
  'override-row.hidden-option': {
    label: 'Hide answer option checkbox in the override editor',
    panel: true,
  },
  'override-row.rubric': {
    label: 'Rubric swap picker in the override editor',
    panel: true,
  },
  'time-tool.field-minutes': {
    label: 'Minutes field in the Timer keypad',
    perWidget: true,
  },
  'time-tool.field-seconds': {
    label: 'Seconds field in the Timer keypad',
    perWidget: true,
  },
  'time-tool.preset': {
    label: 'Preset duration button in the Timer keypad',
    perField: true,
  },
  'time-tool.keypad-digit': {
    label: 'Digit button in the Timer keypad',
    perField: true,
  },
  'time-tool.keypad-backspace': {
    label: 'Backspace button in the Timer keypad',
    perWidget: true,
  },
  'time-tool.keypad-zero': {
    label: 'Zero button in the Timer keypad',
    perWidget: true,
  },
  'time-tool.confirm': {
    label: 'Confirm time button in the Timer keypad',
    perWidget: true,
  },
  'time-tool.cancel-edit': {
    label: 'Cancel button in the Timer keypad',
    perWidget: true,
  },
  'time-tool.edit-time': {
    label: 'Time display that opens the Timer keypad',
    perWidget: true,
  },
  'time-tool.subtract-time': {
    label: 'Subtract time button in Timer',
    perWidget: true,
  },
  'time-tool.add-time': {
    label: 'Add time button in Timer',
    perWidget: true,
  },
  'traffic-light.light': {
    label: 'Light button in Traffic Light',
    perField: true,
  },
  'next-up.reset-queue': {
    label: 'Reset queue button in Next Up',
    perWidget: true,
    destructive: true,
  },
  'next-up.next-student': {
    label: 'Next student button in Next Up',
    perWidget: true,
  },
  'need-do-put-then.toggle-need': {
    label: 'Need panel toggle in Need Do Put Then',
    perWidget: true,
  },
  'need-do-put-then.toggle-then': {
    label: 'Then panel toggle in Need Do Put Then',
    perWidget: true,
  },
  'need-do-put-then.toggle-put': {
    label: 'Put panel toggle in Need Do Put Then',
    perWidget: true,
  },
  'need-do-put-then.column-title': {
    label: 'Column title in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.column-style': {
    label: 'Edit column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.column-close': {
    label: 'Hide column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.add-need': {
    label: 'Add row in the Need column of Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.add-do': {
    label: 'Add row in the Do column of Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.add-put': {
    label: 'Add row in the Put column of Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.add-then': {
    label: 'Add row in the Next column of Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.show-need': {
    label: 'Show Need column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.show-do': {
    label: 'Show Do column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.show-put': {
    label: 'Show Put column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'need-do-put-then.show-then': {
    label: 'Show Next column button in Need Do Put Then',
    perWidget: true,
    requires: 'widget-selected',
  },
  'webcam.retry-camera': {
    label: 'Retry camera button in Webcam',
    perWidget: true,
  },
  'webcam.take-photo': {
    label: 'Take photo button in Webcam',
    perWidget: true,
  },
  'webcam.extract-text': {
    label: 'Extract text button in Webcam',
    perWidget: true,
  },
  'webcam.mirror': {
    label: 'Mirror button in Webcam',
    perWidget: true,
  },
  'webcam.switch-camera': {
    label: 'Switch camera button in Webcam',
    perWidget: true,
  },
  'webcam.exit-remote': {
    label: 'Exit remote mode button in Webcam',
    perWidget: true,
  },
  'webcam.open-gallery': {
    label: 'View gallery button in Webcam',
    perWidget: true,
  },
  'webcam.text-close': {
    label: 'Close extracted text button in Webcam',
    perWidget: true,
    panel: true,
  },
  'webcam.send-to-notes': {
    label: 'Send extracted text to Notes button in Webcam',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'webcam.copy-text': {
    label: 'Copy extracted text button in Webcam',
    perWidget: true,
    panel: true,
  },
  'webcam.clear-gallery': {
    label: 'Clear all photos button in the Webcam gallery',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'webcam.gallery-close': {
    label: 'Close gallery button in Webcam',
    perWidget: true,
    panel: true,
  },
  'webcam.zoom-in': {
    label: 'Zoom in button in Webcam',
    perWidget: true,
  },
  'webcam.zoom-out': {
    label: 'Zoom out button in Webcam',
    perWidget: true,
  },
  'webcam.rotate': {
    label: 'Rotate button in Webcam',
    perWidget: true,
  },
  'webcam.freeze': {
    label: 'Freeze and unfreeze button in Webcam',
    perWidget: true,
  },
  'webcam.draw': {
    label: 'Draw button in Webcam (turns drawing on the image on and off)',
    perWidget: true,
  },
  'webcam.draw-pen': {
    label: 'Pen tool in the Webcam drawing tools (shows in draw mode)',
    perWidget: true,
  },
  'webcam.draw-highlighter': {
    label: 'Highlighter tool in the Webcam drawing tools (shows in draw mode)',
    perWidget: true,
  },
  'webcam.draw-eraser': {
    label: 'Eraser tool in the Webcam drawing tools (shows in draw mode)',
    perWidget: true,
  },
  'webcam.draw-undo': {
    label: 'Undo button in the Webcam drawing tools (shows in draw mode)',
    perWidget: true,
  },
  'webcam.clear-drawing': {
    label:
      'Clear drawing button in the Webcam drawing tools (shows in draw mode)',
    perWidget: true,
    destructive: true,
  },
  'webcam.compare': {
    label:
      'Compare button in the Webcam gallery (shows with two or more photos)',
    perWidget: true,
    panel: true,
  },
  'webcam.compare-show': {
    label:
      'Show side by side button in the Webcam gallery (while picking two to compare)',
    perWidget: true,
    panel: true,
  },
  'webcam.compare-cancel': {
    label: 'Cancel picking photos to compare in the Webcam gallery',
    perWidget: true,
    panel: true,
  },
  'webcam.compare-exit': {
    label: 'Exit compare button in Webcam (side by side view)',
    perWidget: true,
    panel: true,
  },
  'webcam.quality': {
    label: 'Camera quality button in Webcam (resolution, autofocus, exposure)',
    perWidget: true,
  },
  'webcam.autofocus': {
    label:
      'Autofocus switch in the Webcam camera quality menu (only on cameras that support it)',
    perWidget: true,
    panel: true,
  },
  'webcam.auto-exposure': {
    label:
      'Auto exposure switch in the Webcam camera quality menu (only on cameras that support it)',
    perWidget: true,
    panel: true,
  },
  'webcam.reset-view': {
    label: 'Reset view button in Webcam (shows once zoomed or turned)',
    perWidget: true,
  },
  'classes-widget.manage': {
    label: 'Open sidebar button on a retired Classes widget',
    perWidget: true,
  },
  'url.open-link': {
    label: 'Link button in Links',
    perField: true,
    rows: true,
    rowList: 'url-open-link',
  },
  'url.add-link': {
    label: 'Add link button on the Links widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'url.edit-link': {
    label: 'Edit pencil on a link in the Links widget',
    perField: true,
  },
  'url.edit-title': {
    label: 'Title box in the link editor on the Links widget',
    perWidget: true,
    panel: true,
  },
  'url.edit-url': {
    label: 'URL box in the link editor on the Links widget',
    perWidget: true,
    panel: true,
  },
  'url.edit-done': {
    label: 'Done button in the link editor on the Links widget',
    perWidget: true,
    panel: true,
    closes: 'widgets.url.link-editor',
  },
  'url.edit-delete': {
    label: 'Delete button in the link editor on the Links widget',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'stations.add-station': {
    label: 'Add station button on the Stations widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'stations.edit-station': {
    label: 'Edit pencil on a station in the Stations widget',
    perField: true,
  },
  'stations.edit-title': {
    label: 'Title box in the station editor on the Stations widget',
    perWidget: true,
    panel: true,
  },
  'stations.edit-description': {
    label: 'Description box in the station editor on the Stations widget',
    perWidget: true,
    panel: true,
  },
  'stations.edit-max': {
    label: 'Max students box in the station editor on the Stations widget',
    perWidget: true,
    panel: true,
  },
  'stations.edit-done': {
    label: 'Done button in the station editor on the Stations widget',
    perWidget: true,
    panel: true,
    closes: 'widgets.stations.station-editor',
  },
  'stations.edit-delete': {
    label: 'Delete button in the station editor on the Stations widget',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'schedule.add-event': {
    label: 'Add event button on the Schedule widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'schedule.edit-event': {
    label: 'Edit pencil on an event in the Schedule widget',
    perField: true,
  },
  'schedule.edit-name': {
    label: 'Event name box in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-start': {
    label: 'Start time box in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-end': {
    label: 'End time box in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-minutes': {
    label: 'Minutes box in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-seconds': {
    label: 'Seconds box in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-today-only': {
    label: 'Today only checkbox in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
  },
  'schedule.edit-done': {
    label: 'Done button in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
    closes: 'widgets.schedule.event-editor',
  },
  'schedule.edit-delete': {
    label: 'Delete button in the event editor on the Schedule widget',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'specialist-schedule.add-item': {
    label: 'Add item button on the Specialist Schedule widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'specialist-schedule.edit-item': {
    label: 'Edit pencil on an item in the Specialist Schedule widget',
    perField: true,
  },
  'specialist-schedule.edit-activity': {
    label: 'Activity box in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
  },
  'specialist-schedule.edit-start': {
    label:
      'Start time box in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
  },
  'specialist-schedule.edit-end': {
    label: 'End time box in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
  },
  'specialist-schedule.edit-repeats': {
    label: 'Repeats menu in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
  },
  'specialist-schedule.edit-done': {
    label: 'Done button in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
    closes: 'widgets.specialist-schedule.item-editor',
  },
  'specialist-schedule.edit-delete': {
    label: 'Delete button in the item editor on the Specialist Schedule widget',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'countdown.title': {
    label: 'Title on the Countdown widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'countdown.edit': {
    label: 'Edit countdown button on the Countdown widget',
    perWidget: true,
    requires: 'widget-selected',
  },
  'countdown.edit-title': {
    label: 'Title box in the countdown editor',
    perWidget: true,
    panel: true,
  },
  'countdown.edit-event-date': {
    label: 'Event date box in the countdown editor',
    perWidget: true,
    panel: true,
  },
  'countdown.edit-start-date': {
    label: 'Start date box in the countdown editor',
    perWidget: true,
    panel: true,
  },
  'countdown.edit-done': {
    label: 'Done button in the countdown editor',
    perWidget: true,
    panel: true,
    closes: 'widgets.countdown.editor',
  },
  'embed.paste-link': {
    label: 'Paste a link box on an empty Embed widget',
    perWidget: true,
  },
  'embed.add-link': {
    label: 'Add link button on an empty Embed widget',
    perWidget: true,
  },
  'embed.edit-link': {
    label: 'Edit link pencil in the Embed toolbar',
    perWidget: true,
  },
  'embed.edit-url': {
    label: 'URL box in the link editor on the Embed widget',
    perWidget: true,
    panel: true,
  },
  'embed.edit-done': {
    label: 'Done button in the link editor on the Embed widget',
    perWidget: true,
    panel: true,
    closes: 'widgets.embed.link-editor',
  },
  'url.shape': {
    label: 'Link shape button in the link picker',
    perField: true,
    panel: true,
  },
  'url.background-tab': {
    label: 'Color or image tab in the link picker',
    perField: true,
    panel: true,
  },
  'url.color': {
    label: 'Background color swatch in the link picker',
    perField: true,
    panel: true,
  },
  'image-picker.open': {
    label: 'Add image button that opens the image picker',
    perField: true,
  },
  'image-picker.upload': {
    label: 'Upload button in the image picker',
    perField: true,
    panel: true,
  },
  'image-picker.drive': {
    label: 'Google Drive button in the image picker',
    perField: true,
    panel: true,
  },
  'image-picker.link': {
    label: 'Image link button in the image picker',
    perField: true,
    panel: true,
  },
  'image-picker.link-input': {
    label: 'Image link field in the image picker',
    perField: true,
    panel: true,
  },
  'image-picker.link-add': {
    label: 'Add button for an image link in the image picker',
    perField: true,
    panel: true,
  },
  'image-picker.remove': {
    label: 'Remove image button in the image picker',
    perField: true,
    panel: true,
    destructive: true,
  },
  'url.upload-image': {
    label: 'Upload image button in the link picker',
    perField: true,
    panel: true,
  },
  'url.remove-image': {
    label: 'Remove image button in the link picker',
    perField: true,
    panel: true,
    destructive: true,
  },
  'first5.open-link': {
    label: 'Open in new tab button in First 5',
    perWidget: true,
  },
  'blooms-taxonomy.level': {
    label: "Level tab in Bloom's Taxonomy",
    perField: true,
  },
  'talking-tool.category': {
    label: 'Category tab in Student Discourse',
    perField: true,
  },
  'talking-tool.view': {
    label: 'Starters and Signals toggle in Student Discourse',
    perField: true,
  },
  'work-symbols.symbol': {
    label: 'Symbol button in Work Symbols',
    perField: true,
  },
  'number-line.add-marker': {
    label: 'Tick mark that adds a marker in Number Line',
    perField: true,
  },
  'lunch-count.open-report': {
    label: 'Submit report button in Lunch Count',
    perWidget: true,
  },
  'lunch-count.refresh-menu': {
    label: 'Refresh menu button in Lunch Count',
    perWidget: true,
  },
  'lunch-count.reset-assignments': {
    label: 'Reset assignments button in Lunch Count',
    perWidget: true,
    destructive: true,
  },
  'lunch-count.photo-close': {
    label: 'Close photo button in Lunch Count',
    perWidget: true,
    panel: true,
  },
  'lunch-count.report-close': {
    label: 'Close button in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
  },
  'lunch-count.report-resend': {
    label: 'Review and Resend button in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
  },
  'lunch-count.report-cancel': {
    label: 'Cancel button in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
  },
  'hotspot-image.popover-close': {
    label: 'Close button on a Hotspot Image popover',
    perWidget: true,
    panel: true,
  },
  'instructional-routines.blooms-key-words': {
    label: 'Key Words button in Instructional Routines',
    perWidget: true,
  },
  'instructional-routines.blooms-sentence-starters': {
    label: 'Sentence Starters button in Instructional Routines',
    perWidget: true,
  },
  'lunch-count.missing-info-close': {
    label: 'Close button in the Lunch Count missing info dialog',
    perWidgetType: true,
    panel: true,
  },
  'lunch-count.school-option': {
    label: 'School choice in the Lunch Count missing info dialog',
    perField: true,
    panel: true,
  },
  'lunch-count.grade-option': {
    label: 'Grade choice in the Lunch Count missing info dialog',
    perField: true,
    panel: true,
  },
  'lunch-count.extra-pizza': {
    label: 'Extra pizza count box in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
  },
  'lunch-count.report-notes': {
    label: 'Additional notes box in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
  },
  'lunch-count.report-confirm': {
    label: 'Confirm and send button in the Lunch Count report dialog',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'embed.zoom-out': {
    label: 'Zoom out button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.zoom-level': {
    label: 'Zoom level button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.zoom-in': {
    label: 'Zoom in button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.zoom-reset': {
    label: 'Reset zoom button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.reload': {
    label: 'Reload button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.open-link': {
    label: 'Open in new tab button in Embed',
    perWidget: true,
    panel: true,
  },
  'embed.open-blocked': {
    label: 'Open in new tab button on the blocked Embed page',
    perWidget: true,
  },
  'widget-settings.lunch-count.school-site': {
    label: 'School site select in Lunch Count settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.lunch-count.time-hour': {
    label: 'Lunch time hour input in Lunch Count settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.lunch-count.time-minute': {
    label: 'Lunch time minute input in Lunch Count settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.embed.mode-url': {
    label: 'Website mode toggle in Embed settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.embed.mode-code': {
    label: 'Code mode toggle in Embed settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.embed.url': {
    label: 'Website address input in Embed settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.embed.html': {
    label: 'Code box in Embed settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.embed.verify': {
    label: 'Verify button in Embed settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.text.template': {
    label: 'Template button in Text settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.next-up.new-queue': {
    label: 'New queue button in Next Up settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.next-up.load-existing': {
    label: 'Load existing queue select in Next Up settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.next-up.copy-link': {
    label: 'Copy student link button in Next Up settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.next-up.import-class-select': {
    label: 'Class to import from in Next Up settings',
    perWidget: true,
    panel: true,
  },
  'widget-settings.next-up.import-class': {
    label: 'Import active class button in Next Up settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.next-up.end-and-save': {
    label: 'End and save button in Next Up settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.next-up.discard': {
    label: 'Discard queue button in Next Up settings',
    perWidget: true,
    panel: true,
    persists: true,
    destructive: true,
  },
  'widget-settings.next-up.theme-color': {
    label: 'Theme color swatch in Next Up settings',
    perField: true,
    panel: true,
  },
  'widget-settings.need-do-put-then.restore-defaults': {
    label: 'Restore defaults button in Need Do Put Then settings',
    perField: true,
    panel: true,
    destructive: true,
  },
  'widget-settings.need-do-put-then.add-item': {
    label: 'Add item button in Need Do Put Then settings',
    perField: true,
    panel: true,
  },
  'widget-settings.need-do-put-then.section-title': {
    label: 'Column title box in Need Do Put Then settings, by column',
    perField: true,
    panel: true,
  },
  'widget-settings.need-do-put-then.section-show-title': {
    label: 'Show title switch in Need Do Put Then settings, by column',
    perField: true,
    panel: true,
  },
  'widget-settings.need-do-put-then.section-color': {
    label: 'Column color swatches in Need Do Put Then settings, by column',
    perField: true,
    panel: true,
  },
  'widget-settings.need-do-put-then.save-starting-items': {
    label: 'Save as starting items button in Need Do Put Then settings',
    perField: true,
    panel: true,
    persists: true,
  },
  'widget-settings.need-do-put-then.use-starting-items': {
    label: 'Use starting items button in Need Do Put Then settings',
    perField: true,
    panel: true,
  },
  'random.group-size-down': {
    label:
      'Minus button on a group-count stepper in Random Picker, by stepper (size, home, expert)',
    perField: true,
  },
  'random.group-size-up': {
    label:
      'Plus button on a group-count stepper in Random Picker, by stepper (size, home, expert)',
    perField: true,
  },
  'random.group-size-mode': {
    label:
      'Label button that switches the Groups stepper between number of groups and students per group',
    perField: true,
  },
  'random.jigsaw-view': {
    label:
      'Expert or Home view button in the Random Picker Jigsaw footer, by view',
    perField: true,
  },
  'random.rotate': {
    label: 'Rotate groups button in Random Picker',
    perWidget: true,
  },
  'random.send-to-scoreboard': {
    label:
      'Send groups to Scoreboard button in Random Picker (replaces the Scoreboard teams)',
    perWidget: true,
    destructive: true,
  },
  'random.show-absent': {
    label:
      'Mark absent students button on the Random Picker everyone-absent screen',
    perWidget: true,
  },
  'random.select-class': {
    label: 'Select class button on a Randomizer with no class',
    perWidget: true,
  },
  'random.group-rename': {
    label: 'Rename pencil on a Randomizer group header, by group number',
    perField: true,
  },
  'random.chip-lock': {
    label: 'Lock button on a student chip in Random Picker',
    perWidgetType: true,
  },
  'random.chip-done': {
    label: 'Done check button on a student chip in Random Picker Shuffle mode',
    perWidgetType: true,
  },
  'random.class-option': {
    label: 'Class choice in the Randomizer class menu',
    perWidgetType: true,
    panel: true,
  },
  'catalyst.set': {
    label: 'Set button in Catalyst',
    perWidget: true,
  },
  'catalyst.back': {
    label: 'Back to sets button in Catalyst',
    perWidget: true,
  },
  'catalyst.routine': {
    label: 'Routine button in Catalyst',
    perWidget: true,
  },
  'catalyst.picker-set': {
    label: 'Set tile in the Catalyst dock picker',
    perWidgetType: true,
    panel: true,
  },
  'catalyst.picker-routine': {
    label: 'Routine icon in the Catalyst dock picker',
    perWidgetType: true,
    panel: true,
  },
  'drawing.tool': {
    label:
      'Tool button in the Drawing toolbar, by tool (select, pen, highlighter, eraser, text, shape)',
    perField: true,
  },
  'drawing.hand': {
    label: 'Hand button that pans the Drawing page',
    perWidget: true,
  },
  'drawing.zoom-out': {
    label: 'Zoom out button in Drawing',
    perWidget: true,
  },
  'drawing.zoom-reset': {
    label: 'Zoom percentage button in Drawing that returns to 100%',
    perWidget: true,
  },
  'drawing.zoom-in': {
    label: 'Zoom in button in Drawing',
    perWidget: true,
  },
  'drawing.zoom-fit': {
    label: 'Fit button in Drawing that shows the whole page',
    perWidget: true,
  },
  'drawing.duplicate': {
    label: 'Duplicate button in Drawing for the selected item',
    perWidget: true,
  },
  'drawing.undo': {
    label: 'Undo button in Drawing',
    perWidget: true,
  },
  'drawing.redo': {
    label: 'Redo button in Drawing',
    perWidget: true,
  },
  'drawing.clear': {
    label: 'Clear All button in Drawing',
    perWidget: true,
    destructive: true,
  },
  'drawing.insert-image': {
    label: 'Insert image button in Drawing',
    perWidget: true,
    persists: true,
  },
  'drawing.export': {
    label: 'Export button in Drawing',
    perWidget: true,
  },
  'drawing.export-png-page': {
    label: 'Export PNG (this page) item in the Drawing export menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'drawing.export-png-all': {
    label: 'Export PNG (all pages) item in the Drawing export menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'drawing.export-pdf': {
    label: 'Export PDF item in the Drawing export menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'drawing.extract-text': {
    label: 'Extract Text (AI) button in Drawing',
    perWidget: true,
    persists: true,
  },
  'drawing.eraser-mode': {
    label:
      'Eraser mode button in the Drawing tool options, by mode (stroke, object, lasso)',
    perField: true,
    panel: true,
  },
  'drawing.highlighter-colors': {
    label: 'Highlighter color swatches in the Drawing tool options',
    perWidgetType: true,
    panel: true,
  },
  'drawing.shape-dashed': {
    label: 'Dashed toggle in the Drawing shape tool options',
    perWidgetType: true,
    panel: true,
  },
  'drawing.arrow-both-ends': {
    label: 'Both ends toggle in the Drawing arrow tool options',
    perWidgetType: true,
    panel: true,
  },
  'drawing.sticky-colors': {
    label: 'Sticky note color swatches in the Drawing tool options',
    perWidgetType: true,
    panel: true,
  },
  'drawing.stroke-width': {
    label: 'Stroke width slider in the Drawing tool options',
    perWidgetType: true,
    panel: true,
  },
  'drawing.page-prev': {
    label: 'Previous page button in Drawing',
    perWidgetType: true,
  },
  'drawing.page-next': {
    label: 'Next page button in Drawing',
    perWidgetType: true,
  },
  'drawing.page-manage': {
    label: 'Manage pages button in Drawing',
    perWidgetType: true,
  },
  'drawing.page-title': {
    label: 'Page title button that renames the current Drawing page',
    perWidgetType: true,
  },
  'drawing.add-page': {
    label: 'Add page button in Drawing (single-page view)',
    perWidgetType: true,
  },
  'drawing.page-menu-add': {
    label: 'Add page button in the Drawing pages menu',
    perWidgetType: true,
    panel: true,
  },
  'drawing.page-item': {
    label: 'Page row in the Drawing pages menu, by page number',
    perField: true,
    panel: true,
  },
  'drawing.page-rename': {
    label:
      'Rename pencil on a page row in the Drawing pages menu, by page number',
    perField: true,
    panel: true,
  },
  'drawing.page-remove': {
    label:
      'Remove page button on a page row in the Drawing pages menu, by page number',
    perField: true,
    panel: true,
    destructive: true,
  },
  'seating.mode': {
    label:
      'Mode button in Seating Chart (Interact, Assign, Setup; or View, Seats, Room)',
    perField: true,
  },
  'seating.pick-random': {
    label: 'Pick Random button in Seating Chart',
    perWidget: true,
  },
  'seating.rotate-selected-left': {
    label: 'Rotate all selected furniture left button in Seating Chart',
    perWidget: true,
  },
  'seating.rotate-selected-right': {
    label: 'Rotate all selected furniture right button in Seating Chart',
    perWidget: true,
  },
  'seating.remove-selected': {
    label: 'Remove all selected furniture button in Seating Chart',
    perWidget: true,
    destructive: true,
  },
  'seating.template-columns': {
    label: 'Number of columns input in Seating Chart Setup',
    perWidget: true,
  },
  'seating.apply-layout': {
    label:
      'Apply Layout button in Seating Chart Setup (replaces the furniture)',
    perWidget: true,
    destructive: true,
  },
  'seating.add-furniture': {
    label: 'Add furniture button in Seating Chart Setup, by furniture type',
    perField: true,
  },
  'seating.reset-canvas': {
    label: 'Reset Canvas button in Seating Chart Setup',
    perWidget: true,
    destructive: true,
  },
  'seating.add-all-random': {
    label: 'Add All Random button in Seating Chart Assign mode',
    perWidget: true,
  },
  'seating.unseated-student': {
    label: 'Unseated student card in Seating Chart Assign mode',
    perWidget: true,
  },
  'seating.duplicate-item': {
    label: 'Duplicate button on the selected Seating Chart furniture',
    perWidget: true,
  },
  'seating.print': {
    label: 'Print seating chart button in Seating Chart Assign mode',
    perWidget: true,
  },
  'seating.reshuffle': {
    label: 'Reshuffle button in Seating Chart Assign mode',
    perWidget: true,
    destructive: true,
  },
  'seating.rules': {
    label: 'Rules button in Seating Chart Assign mode',
    perWidget: true,
  },
  'seating.rules-first': {
    label: 'First student menu in Seating Chart rules',
    perWidget: true,
  },
  'seating.rules-second': {
    label: 'Second student menu in Seating Chart rules',
    perWidget: true,
  },
  'seating.rules-add-pair': {
    label: 'Add keep-apart pair button in Seating Chart rules',
    perWidget: true,
  },
  'seating.rules-remove-pair': {
    label: 'Remove keep-apart pair button in Seating Chart rules',
    perWidget: true,
  },
  'seating.rules-front-seat': {
    label: 'Front row checkbox for a student in Seating Chart rules',
    perWidget: true,
  },
  'seating.undo': {
    label: 'Undo button in the Seating Chart room editor',
    perWidget: true,
  },
  'seating.redo': {
    label: 'Redo button in the Seating Chart room editor',
    perWidget: true,
  },
  'seating.layout': {
    label: 'Layout menu in the Seating Chart room editor',
    perWidget: true,
  },
  'seating.layout-seats': {
    label: 'Seats count for a layout in the Seating Chart room editor',
    perWidget: true,
  },
  'seating.zoom-in': {
    label: 'Zoom in button in the corner of the Seating Chart',
    perWidget: true,
  },
  'seating.zoom-out': {
    label: 'Zoom out button in the corner of the Seating Chart',
    perWidget: true,
  },
  'seating.zoom-reset': {
    label:
      'Zoom percent in the corner of the Seating Chart, which fits the whole chart back in view',
    perWidget: true,
  },
  'seating.room-shape': {
    label:
      'Room shape (Landscape, Square, Portrait) in the Seating Chart room editor',
    perField: true,
  },
  'seating.room-resize': {
    label:
      "Handles on the room's walls that drag the Seating Chart room to a new size",
    perWidget: true,
  },
  'seating.front-side': {
    label:
      'Front of room side (Top, Bottom, Left, Right) in the Seating Chart room editor',
    perField: true,
  },
  'seating.save-room': {
    label: 'Save room button in the Seating Chart room editor',
    perWidget: true,
  },
  'seating.use-saved-room': {
    label:
      'A saved room in the Seating Chart room editor (replaces the furniture)',
    perWidget: true,
    destructive: true,
  },
  'seating.delete-saved-room': {
    label: 'Delete button on a saved room in the Seating Chart room editor',
    perWidget: true,
    destructive: true,
  },
  'seating.piece-label': {
    label: 'Label box for the selected Seating Chart furniture',
    perWidget: true,
  },
  'seating.piece-seats': {
    label: 'Seats box for the selected Seating Chart table',
    perWidget: true,
  },
  'seating.piece-size': {
    label: 'Width or height box for the selected Seating Chart furniture',
    perField: true,
  },
  'seating.align': {
    label: 'Align button for selected Seating Chart furniture, by side',
    perField: true,
  },
  'seating.add-photo': {
    label: 'Add photo button on a student in Seating Chart Seats mode',
    perWidget: true,
  },
  'seating.clear-seats': {
    label: 'Clear seats button in Seating Chart Seats mode',
    perWidget: true,
    destructive: true,
  },
  'seating.show-photos': {
    label: 'Photos switch in Seating Chart Seats mode',
    perWidget: true,
  },
  'seating.toolbar-menu': {
    label: 'More actions menu in a narrow Seating Chart toolbar',
    perWidget: true,
  },
  'seating.print-option': {
    label:
      'Print this class or Print every class in the Seating Chart print menu',
    perField: true,
  },
  'music.play-pause': {
    label: 'Play or pause button on the Music widget',
    perWidget: true,
  },
  'music.launch-timer': {
    label: 'Button on the Music widget that opens a linked Timer',
    perWidget: true,
    persists: true,
  },
  'music.spotify-shuffle': {
    label: 'Shuffle button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-previous': {
    label: 'Previous button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-play-pause': {
    label: 'Play or pause button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-next': {
    label: 'Next button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-repeat': {
    label: 'Repeat button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-tab': {
    label: 'Library or Now Playing pill in the Music Spotify player, by view',
    perField: true,
  },
  'music.spotify-search-open': {
    label: 'Search pill in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-search': {
    label: 'Search Spotify input in Music',
    perWidgetType: true,
  },
  'music.spotify-search-close': {
    label: 'Close search button in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-result': {
    label: 'Track, album or playlist row in the Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-open-library': {
    label: 'Open library button on the empty Music Spotify player',
    perWidgetType: true,
  },
  'music.spotify-reconnect': {
    label: 'Reconnect Spotify button in the Music Spotify player',
    perWidgetType: true,
    persists: true,
  },
  'widget-settings.music.spotify-connect': {
    label: 'Connect Spotify button in Music settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.music.spotify-disconnect': {
    label: 'Disconnect Spotify button in Music settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'widget-settings.music.spotify-retry': {
    label:
      'Try again button after a Spotify connection error in Music settings',
    perWidget: true,
    panel: true,
    persists: true,
  },
  'math-tools.grade-filter': {
    label: 'Grade filter dropdown in Math Tools',
    perWidget: true,
  },
  'math-tools.tab': {
    label: 'Section tab in Math Tools, by section',
    perField: true,
  },
  'math-tools.tool': {
    label: 'Tool button in Math Tools, by tool',
    perField: true,
  },
  'math-tools.piece': {
    label: 'Piece button in Math Tools, by tool and piece',
    perField: true,
  },
  'math-tool.rotate': {
    label: 'Rotation grip on a Math Tool',
    perWidgetType: true,
  },
  'math-tool.add-piece': {
    label:
      'Add piece button on a Math Tool (algebra tiles, base-10 blocks, pattern blocks), by tool and piece',
    perField: true,
    keyPattern:
      'mathTool#(algebra-tiles\\.(x2-pos|x2-neg|x-pos|x-neg|unit-pos|unit-neg)|base-10\\.(flat|rod|unit)|pattern-blocks\\.(hexagon|trapezoid|triangle|rhombus-wide|rhombus-narrow|square))',
    keyHint: 'mathTool#base-10.rod, mathTool#algebra-tiles.x-pos',
  },
  'math-tool.clear': {
    label: 'Clear button on a Math Tool (coordinate plane, geoboard)',
    perWidgetType: true,
    destructive: true,
  },
  'math-tool.rotate-piece': {
    label: 'Rotate 30° button for the selected piece in Pattern Blocks',
    perWidgetType: true,
  },
  'math-tool.remove-piece': {
    label: 'Remove button for the selected piece in Pattern Blocks',
    perWidgetType: true,
    destructive: true,
  },
  'math-tool.calculator-key': {
    label: 'Calculator key, by label (digits, operators, AC, =)',
    perField: true,
    keyPattern: 'mathTool#([0-9]|AC|\\+/−|%|÷|×|−|\\+|⌫|\\.|=)',
    keyHint: 'mathTool#7 is the 7 key; mathTool#AC is the clear key',
  },
  'math-tool.denominator': {
    label: 'Denominator toggle in Fraction Tiles, by denominator',
    perField: true,
    keyPattern: 'mathTool#(1|2|3|4|5|6|8|10|12)',
    keyHint: 'mathTool#4 is the fourths toggle',
  },
  'math-tool.number-line-mode': {
    label: 'Number line mode button (integers, decimals, fractions), by mode',
    perField: true,
    keyPattern: 'mathTool#(integers|decimals|fractions)',
    keyHint: 'mathTool#decimals',
  },
  'math-tool.number-line-min': {
    label: 'Minimum value box on the Number Line tool',
    perWidgetType: true,
  },
  'math-tool.number-line-max': {
    label: 'Maximum value box on the Number Line tool',
    perWidgetType: true,
  },
  'smart-notebook.view-mode': {
    label: 'Cards or List view button in the Smart Notebook library, by mode',
    perField: true,
  },
  'smart-notebook.import': {
    label: 'Import button in the Smart Notebook library',
    perWidgetType: true,
    persists: true,
  },
  'smart-notebook.open': {
    label: 'Notebook card in the Smart Notebook library',
    perWidgetType: true,
  },
  'smart-notebook.rename-notebook': {
    label: 'Rename notebook button in the Smart Notebook library',
    perWidgetType: true,
  },
  'smart-notebook.share-notebook': {
    label: 'Share notebook button in Smart Notebook',
    perWidgetType: true,
    persists: true,
  },
  'smart-notebook.delete-notebook': {
    label: 'Delete notebook button in the Smart Notebook library',
    perWidgetType: true,
    destructive: true,
  },
  'smart-notebook.lesson-jump': {
    label: 'Jump to lesson dropdown in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.add-page': {
    label: 'Add blank page button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.toggle-hidden-page': {
    label: 'Hide or show page when presenting button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.remove-page': {
    label: 'Remove page button in Smart Notebook',
    perWidgetType: true,
    destructive: true,
  },
  'smart-notebook.edit-page': {
    label: 'Edit page button in the Smart Notebook viewer',
    perWidgetType: true,
  },
  'smart-notebook.toggle-assets': {
    label: 'Toggle assets button in the Smart Notebook viewer',
    perWidgetType: true,
  },
  'smart-notebook.present': {
    label: 'Present button in the Smart Notebook editor',
    perWidgetType: true,
  },
  'smart-notebook.close-notebook': {
    label: 'Close notebook button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.page-prev': {
    label: 'Previous page button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.page-next': {
    label: 'Next page button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.page-jump': {
    label: 'Jump to page button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.page-thumb': {
    label: 'Page thumbnail in the Smart Notebook jump menu, by page number',
    perField: true,
    panel: true,
  },
  'smart-notebook.zoom-in': {
    label: 'Zoom in button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.zoom-out': {
    label: 'Zoom out button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.zoom-reset': {
    label: 'Reset zoom button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.move-page-earlier': {
    label: 'Move page earlier button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.move-page-later': {
    label: 'Move page later button in Smart Notebook',
    perWidgetType: true,
  },
  'smart-notebook.link-hotspot': {
    label: 'Page link hotspot in Smart Notebook present mode',
    perWidgetType: true,
  },
  'smart-notebook.remove-asset': {
    label: 'Remove placed asset button in Smart Notebook',
    perWidgetType: true,
    destructive: true,
  },
  'smart-notebook.tool': {
    label: 'Tool button in the Smart Notebook editor toolbar, by tool',
    perField: true,
  },
  'smart-notebook.shape': {
    label: 'Shape button in the Smart Notebook shapes options, by shape',
    perField: true,
    panel: true,
  },
  'smart-notebook.layer-order': {
    label:
      'Layer order button in the Smart Notebook editor, by direction (front, forward, backward, back)',
    perField: true,
  },
  'smart-notebook.background': {
    label: 'Page background button in the Smart Notebook editor',
    perWidgetType: true,
  },
  'smart-notebook.pen-color': {
    label: 'Color swatch in the Smart Notebook tool options',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.pen-color-custom': {
    label: 'Custom color picker in the Smart Notebook tool options',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.pen-size': {
    label: 'Size slider in the Smart Notebook tool options',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-mode': {
    label:
      'Color, Pattern or Image tab in the Smart Notebook page background dialog, by tab',
    perField: true,
    panel: true,
  },
  'smart-notebook.background-color': {
    label: 'Base color swatch in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-color-custom': {
    label: 'Custom color picker in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-pattern': {
    label:
      'Pattern button in the Smart Notebook page background dialog, by pattern',
    perField: true,
    panel: true,
  },
  'smart-notebook.background-image': {
    label: 'Choose image button in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-apply': {
    label: 'Apply button in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-cancel': {
    label: 'Cancel button in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.background-close': {
    label: 'Close button in the Smart Notebook page background dialog',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.link-page': {
    label: 'Page choice in the Smart Notebook link picker, by page number',
    perField: true,
    panel: true,
  },
  'smart-notebook.link-go': {
    label: 'Go to linked page button in the Smart Notebook link picker',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.link-remove': {
    label: 'Remove link button in the Smart Notebook link picker',
    perWidgetType: true,
    panel: true,
  },
  'smart-notebook.link-close': {
    label: 'Close button in the Smart Notebook link picker',
    perWidgetType: true,
    panel: true,
  },
  'stickers.sticker': {
    label: 'Sticker tile in the Sticker Book',
    perWidgetType: true,
  },
  'stickers.favorite': {
    label: 'Favorite heart on a sticker in the Sticker Book',
    perWidgetType: true,
  },
  'stickers.remove-custom': {
    label: 'Remove button on a custom sticker in the Sticker Book',
    perWidgetType: true,
    destructive: true,
  },
  'stickers.clear-all': {
    label: 'Clear all stickers button in the Sticker Book',
    perWidget: true,
    destructive: true,
  },
  'stickers.upload': {
    label: 'Upload button in the Sticker Book',
    perWidget: true,
    persists: true,
  },
  'stickers.upload-zone': {
    label: 'Upload drop zone in the Sticker Book',
    perWidget: true,
    persists: true,
  },
  'stickers.filter': {
    label:
      'Filter button in the Sticker Book, by filter (all, favorites, mine)',
    perField: true,
  },
  'sticker.options': {
    label: 'Options menu button on a sticker',
    perWidget: true,
  },
  'sticker.bring-forward': {
    label: 'Bring Forward item in the sticker options menu',
    perWidget: true,
    panel: true,
  },
  'sticker.send-backward': {
    label: 'Send Backward item in the sticker options menu',
    perWidget: true,
    panel: true,
  },
  'sticker.remove': {
    label: 'Delete item in the sticker options menu',
    perWidget: true,
    panel: true,
    destructive: true,
  },
  'sticker.rotate-handle': {
    label: 'Rotate handle on a selected sticker',
    perWidget: true,
  },
  'sticker.resize-handle': {
    label: 'Resize handle on a selected sticker',
    perWidget: true,
  },
  'schedule.toggle-item': {
    label:
      'Row button that marks a Schedule row done, by row (active = the Now row)',
    perField: true,
    keyPattern: 'schedule#(active|row-[1-9]\\d*)',
    keyHint:
      'schedule#active for the Now row, schedule#row-1 for the first row',
  },
  'widget-settings.schedule.event-name': {
    label: 'Event name input in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-start-time': {
    label: 'Event start time input in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-end-time': {
    label: 'Event end time input in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-timer-minutes': {
    label:
      'Timer minutes input for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-timer-seconds': {
    label:
      'Timer seconds input for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-mode': {
    label:
      'Clock or timer mode toggle for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-auto-launch': {
    label:
      'Auto-launch widget toggle for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-auto-launch-widget': {
    label:
      'Widget choice in an event auto-launch list in Schedule settings, by event row and widget',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*-[\\w-]+',
    keyHint: 'schedule#event-1-timer for the Timer choice on the first event',
  },
  'widget-settings.schedule.event-warning': {
    label:
      'Warn before this ends toggle for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-warning-minutes': {
    label:
      'Minutes-before-end choice for an event warning in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'widget-settings.schedule.event-warning-sound': {
    label:
      'Warning sound choice for an event in Schedule settings, by event row',
    perField: true,
    panel: true,
    keyPattern: '[a-z][\\w-]*#event-[1-9]\\d*',
    keyHint: 'schedule#event-1 for the first event',
  },
  'override-row.extended-time': {
    label: 'Extended time options in a student override',
    panel: true,
  },
  'seating.class-chip': {
    label: 'Class picker chip in the Seating Chart toolbar',
    perWidget: true,
  },
  'seating.select-class': {
    label:
      'Select class button in the Seating Chart toolbar when no class is selected',
    perWidget: true,
  },
  'stations.select-class': {
    label:
      'Select class button in the Stations header when no class is selected',
    perWidget: true,
  },
  'lunch-count.select-class': {
    label: 'Select class button in Lunch Count when no class is selected',
    perWidget: true,
  },
  'lunch-count.class-chip': {
    label: 'Class picker chip in Lunch Count',
    perWidget: true,
  },
  'drawing.pen-colors': {
    label: 'Pen color row in the Drawing tool options',
    perWidget: true,
    panel: true,
  },
  'random.class-group': {
    label: 'Group row under a class in the Randomizer class menu',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'random-class-group',
  },
  'absent-students.clear-all': {
    label: 'Clear all button in the absent students dialog',
    panel: true,
  },
  'absent-students.close': {
    label: 'Close button in the absent students dialog',
    panel: true,
  },
  'absent-students.student': {
    label: 'Student button in the absent students dialog',
    perField: true,
    panel: true,
    persists: true,
    rows: true,
    rowList: 'absent-students-student',
  },
  'editor.save': {
    label:
      'Save button in an editor dialog footer (not in editors that save as you go, like the quiz editor)',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
    panel: true,
    closes: 'own',
  },
  'video-activity.live-end': {
    label: 'End button in a live video activity',
    destructive: true,
    persists: true,
  },
  'video-activity.live-show-results': {
    label: 'Show or Hide results button on a live video question',
    persists: true,
  },
  'video-activity.live-reveal-answer': {
    label: 'Reveal answer button on a live video question',
    persists: true,
  },
  'video-activity.live-resume': {
    label: 'Resume button on a live video question',
    persists: true,
  },
  'video-activity.live-note-continue': {
    label: 'Continue button on a note in a live video activity',
  },
  'video-activity.monitor-pause-toggle': {
    label: 'Pause or Resume button in the video activity monitor',
    persists: true,
    sandboxed: true,
  },
  'video-activity.monitor-end': {
    label: 'End button in the video activity monitor',
    destructive: true,
    persists: true,
    sandboxed: true,
  },
  'video-activity.results-back': {
    label: 'Back button in video activity results',
  },
  'video-activity.results-class-picker': {
    label: 'Class picker select in video activity results',
  },
  'video-activity.results-push-classroom': {
    label: 'Push Grades button in video activity results',
    persists: true,
  },
  'video-activity.results-push-schoology': {
    label: 'Push to Schoology button in video activity results',
    persists: true,
  },
  'video-activity.results-assign-makeup': {
    label: 'Assign make-up button in video activity results',
    persists: true,
  },
  'video-activity.plc-auto-sheet': {
    label:
      'Auto-generated sheet switch in the PLC video activity assign dialog',
    persists: true,
    panel: true,
  },
  'activity-wall-editor.layout-card': {
    label: 'Layout card in the Activity Wall editor layout picker',
    perField: true,
    panel: true,
  },
  'activity-wall-editor.section': {
    label: 'Collapsible section header in the Activity Wall editor',
    perField: true,
    panel: true,
  },
  'review-start.cancel': {
    label: 'Cancel button in the Start review dialog',
    panel: true,
  },
  'projects.bulk-move': {
    label: 'Move to folder button in the Projects bulk action bar',
    persists: true,
    panel: true,
  },
  'projects.bulk-delete': {
    label: 'Delete button in the Projects bulk action bar',
    destructive: true,
    persists: true,
    panel: true,
  },
  'projects.bulk-clear': {
    label: 'Clear selection button in the Projects bulk action bar',
    panel: true,
  },
  'projects-editor.save': {
    label: 'Save project button in the Project editor',
    persists: true,
    panel: true,
  },
  'flashcards.stepper-class-picker': {
    label: 'Class list in the Flashcards assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.stepper-class-row': {
    label: 'Class checkbox in the Flashcards assign dialog class list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'flashcards-stepper-class-row',
  },
  'flashcards.stepper-student-menu': {
    label:
      'Student picker button for one class in the Flashcards assign dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'flashcards-stepper-student-menu',
  },
  'flashcards-settings-modal.plc-results': {
    label:
      'Share results with PLC button in the Flashcards assignment Settings dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards-settings-modal.stop-plc': {
    label:
      'Stop sharing with PLC button in the Flashcards assignment Settings dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.stepper-kind-switch': {
    label:
      'Student work or Study resource switch in the Flashcards assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-back': {
    label: 'Back button in Flashcards results',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.class-picker': {
    label: 'Class picker select in the Flashcards monitor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.period-start': {
    label: 'Start button for the picked class in the Flashcards monitor',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'flashcards.period-pause': {
    label: 'Pause button for the picked class in the Flashcards monitor',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'flashcards.period-more-time': {
    label: 'More time button in the Flashcards monitor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.period-extend': {
    label: 'Extend time option in the Flashcards monitor More time menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'flashcards.status-bucket': {
    label: 'Student status bucket button in the Flashcards monitor',
    perField: true,
    panel: true,
  },
  'flashcards.monitor-settings': {
    label: 'Settings button in the Flashcards monitor footer',
    perWidgetType: true,
  },
  'flashcards.card-results': {
    label: 'Card results button in the Flashcards monitor',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.close-all': {
    label: 'Close all button in the Flashcards monitor',
    perWidgetType: true,
    destructive: true,
    panel: true,
  },
  'flashcards.roster-scores': {
    label: 'Scores toggle chip in the Flashcards monitor student list',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.roster-proficiency': {
    label:
      'Proficiency colors toggle chip in the Flashcards monitor student list',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.roster-sort': {
    label: 'Sort students select in the Flashcards monitor student list',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.roster-filter': {
    label: 'Filter students select in the Flashcards monitor student list',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.card-result': {
    label: 'Card row in the Flashcards monitor Card results',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'flashcards-card-result',
  },
  'flashcards.results-print': {
    label: 'Print results button in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-hide-names': {
    label: 'Hide student names button in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-drill': {
    label:
      'Card results, Students or Speaking row in the Flashcards Results screen',
    perField: true,
    panel: true,
  },
  'flashcards.results-student': {
    label: 'Student row in the Flashcards Results screen',
    perField: true,
    panel: true,
  },
  'flashcards.results-student-print': {
    label:
      'Print report button for one student in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-students-sort': {
    label: 'Score or Last name sort in the Flashcards Results screen',
    perField: true,
    panel: true,
  },
  'flashcards.results-bulk-show': {
    label: 'Show results… in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-bulk-hide': {
    label: 'Hide results in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-bulk-follow-class': {
    label: 'Follow class in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-bulk-copy-names': {
    label: 'Copy names in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-bulk-print': {
    label: 'Print selected in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-bulk-clear': {
    label: 'Clear selection in the Flashcards Results selection bar',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-student-menu': {
    label:
      'Results options menu button for a student in Flashcards Results, by row',
    perField: true,
    panel: true,
  },
  'flashcards.results-student-menu-item': {
    label: 'Item in a results options menu in Flashcards Results, by item',
    perField: true,
    panel: true,
  },
  'flashcards.results-student-show': {
    label: 'Show results button in an open student row in Flashcards Results',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-student-hide': {
    label: 'Hide button in an open student row in Flashcards Results',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-student-follow-class': {
    label: 'Follow class button in an open student row in Flashcards Results',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-show-level': {
    label:
      'What they see option in the Flashcards Show results dialog, by level',
    perField: true,
    panel: true,
  },
  'flashcards.results-show-expiry': {
    label:
      'Stop showing option in the Flashcards Show results dialog, by option',
    perField: true,
    panel: true,
  },
  'flashcards.results-show-cancel': {
    label: 'Cancel in the Flashcards Show results dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-show-confirm': {
    label: 'Show results button in the Flashcards Show results dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-students-select-all': {
    label: 'Select all checkbox on the Flashcards Results Students list',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-student-select': {
    label: 'Select checkbox for one student in the Flashcards Results screen',
    perField: true,
    panel: true,
  },
  'flashcards.results-export': {
    label: 'Export to Sheets button in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-open-sheet': {
    label: 'Open Sheet link in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.results-sheet-refresh': {
    label: 'Re-export sheet button in the Flashcards Results screen',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.assign-mode-switch': {
    label:
      'One wall for all classes or A wall for each class switch in the Activity Wall assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.assign-class-picker': {
    label: 'Class list in the Activity Wall assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.assign-class-row': {
    label: 'Class checkbox in the Activity Wall assign dialog class list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'activity-wall-assign-class-row',
  },
  'activity-wall.assign-moderation': {
    label: 'Require moderation switch in the Activity Wall assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.assign-show-names': {
    label: 'Show names switch in the Activity Wall assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.assign-student-view': {
    label: 'Students can see posts switch in the Activity Wall assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'activity-wall.class-wall': {
    label: "Class wall picker in the Activity Wall's title bar",
    perWidget: true,
    requires: 'widget-restored',
  },
  'mini-app.stepper-class-picker': {
    label: 'Class list in the Mini App assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.stepper-class-row': {
    label: 'Class checkbox in the Mini App assign dialog class list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'mini-app-stepper-class-row',
  },
  'mini-app.stepper-student-menu': {
    label: 'Student picker button for one class in the Mini App assign dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'mini-app-stepper-student-menu',
  },
  'mini-app.stepper-kind-switch': {
    label:
      'Student work or Study resource switch in the Mini App assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.bulk-clear': {
    label: 'Clear selection button in the Mini App library bulk bar',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.bulk-move': {
    label: 'Move to folder button in the Mini App library bulk bar',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'mini-app.bulk-delete': {
    label: 'Delete button in the Mini App library bulk bar',
    perWidgetType: true,
    destructive: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'mini-app.editor-save': {
    label: 'Save App button in the Mini App editor',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'gradebook.view.scores-format': {
    label: 'Percent and Points switch in the gradebook View menu',
    panel: true,
  },
  'gradebook.view.proficiency-colors': {
    label: 'Proficiency colors switch in the gradebook View menu',
    panel: true,
  },
  'gradebook.filter.needs-grading': {
    label:
      'Only columns with ungraded work switch in the gradebook Filter menu',
    panel: true,
  },
  'gradebook.cell.share-comment': {
    label: 'Share with student switch in the gradebook cell window',
    persists: true,
    panel: true,
  },
  'gradebook.cell.flag-option': {
    label: 'Flag option in the gradebook cell flags menu',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-cell-flag-option',
  },
  'gradebook.column.counts-overall': {
    label: 'Counts toward overall switch in the gradebook column window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.flag-value': {
    label: 'Flag value box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.auto-flags': {
    label:
      'Automatic Late and Missing flags switch in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.category-weight': {
    label: 'Category weight box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-category-rows',
  },
  'gradebook.settings.student-scores': {
    label: 'Published scores switch in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.student-standards': {
    label: 'Standards mastery switch in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale-cutoff': {
    label: 'Level cutoff box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
  },
  'gradebook.tabs': {
    label: 'Grades and Analysis tabs in the gradebook header',
  },
  'gradebook.close': { label: 'Close button in the gradebook header' },
  'caseload.close': { label: 'Back button in the Caseload header' },
  'library-page.close': { label: 'Back button in the Library page header' },
  'library-page.folders': {
    label: 'Folders button on the Library page on a phone',
  },
  'library-page.folders-close': {
    label: 'Close button on the Library page folder sheet on a phone',
  },
  'library-page.nav': {
    label: 'Section in the Library page list, by section',
    perField: true,
  },
  'library-page.bank-new-group': {
    label: 'New group button in the Library Comment bank',
    persists: true,
  },
  'library-page.bank-new-comment': {
    label: 'New comment button in the Library Comment bank',
    persists: true,
    creates: true,
  },
  'library-page.bank-starter': {
    label: 'Add starter comments button in the empty Library Comment bank',
    persists: true,
    creates: true,
  },
  'library-page.bank-search': {
    label: 'Search box in the Library Comment bank',
  },
  'library-page.bank-group-name': {
    label: 'Group name field in the Library Comment bank, by group',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-groups',
    persists: true,
  },
  'library-page.bank-group-add': {
    label: 'New comment in group button in the Library Comment bank, by group',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-groups',
    persists: true,
  },
  'library-page.bank-group-delete': {
    label: 'Delete group button in the Library Comment bank, by group',
    perField: true,
    persists: true,
    destructive: true,
  },
  'library-page.bank-item': {
    label: 'Comment row in the Library Comment bank, by comment',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
  },
  'library-page.bank-item-up': {
    label: 'Move up button on a comment in the Library Comment bank',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
    persists: true,
  },
  'library-page.bank-item-down': {
    label: 'Move down button on a comment in the Library Comment bank',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
    persists: true,
  },
  'library-page.bank-item-delete': {
    label: 'Delete button on a comment in the Library Comment bank',
    perField: true,
    persists: true,
    destructive: true,
  },
  'library-page.bank-item-name': {
    label: 'Name field of an open comment in the Library Comment bank',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
    persists: true,
    panel: true,
  },
  'library-page.bank-item-text': {
    label: 'Comment field of an open comment in the Library Comment bank',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
    persists: true,
    panel: true,
  },
  'library-page.bank-item-color': {
    label:
      'Highlight color of an open comment in the Library Comment bank, by color',
    perField: true,
    persists: true,
    panel: true,
  },
  'library-page.bank-item-group': {
    label: 'Group select of an open comment in the Library Comment bank',
    perField: true,
    rows: true,
    rowList: 'library-page-bank-items',
    persists: true,
    panel: true,
  },
  'library-page.bank-field-group-new': {
    label:
      'New group beside the Group select of an open comment in the Library Comment bank',
    panel: true,
  },
  'library-page.bank-field-group-edit': {
    label:
      'Edit group (pencil) beside the Group select of an open comment in the Library Comment bank',
    panel: true,
  },
  'library-page.bank-field-group-name': {
    label:
      'Group name field when adding or editing a group from an open comment in the Library Comment bank',
    panel: true,
  },
  'library-page.bank-field-group-save': {
    label: 'Save group from an open comment in the Library Comment bank',
    panel: true,
  },
  'library-page.bank-field-group-delete': {
    label: 'Delete group from an open comment in the Library Comment bank',
    panel: true,
    destructive: true,
  },
  'library-page.assignment-back': {
    label:
      'Back to Assignments button on an assignment page in the Library page',
  },
  'library-page.gl-play-back': {
    label: 'Back button on a Guided Learning set played from the Library page',
    panel: true,
  },
  'library-page.mini-apps': { label: 'Mini Apps list on the Library page' },
  'library-page.mini-app-back': {
    label: 'Back button on a Mini App opened from the Library page',
  },
  'library-page.mini-app-edit': {
    label: 'Edit button on a Mini App opened from the Library page',
  },
  'caseload.back': {
    label: 'Back to courses button on a piece of Caseload work',
  },
  'caseload.retry': { label: 'Try again button on the Caseload page' },
  'caseload.search': { label: 'Search students field on the Caseload page' },
  'caseload.student-row': {
    label: 'Student row in the Caseload student list',
    perField: true,
  },
  'caseload.tab': {
    label:
      'Assignments, Courses, Accommodations, Notes or Activity log tab for a Caseload student',
    perField: true,
  },
  'student-supports.close': {
    label: 'Back button in the Student supports header',
  },
  'student-supports.retry': {
    label: 'Try again button on the Student supports page',
  },
  'student-supports.search': {
    label: 'Search students field on the Student supports page',
  },
  'student-supports.student-row': {
    label: 'Student row in the Student supports table',
    perField: true,
  },
  'student-supports.class-filter': {
    label: 'All classes or a class in the Student supports class list',
    perField: true,
  },
  'student-supports.add-staff': {
    label: 'Add or edit support staff button at the top of Student supports',
  },
  'student-supports.add-staff-class': {
    label: 'Class in the Add or edit support staff menu on Student supports',
    perField: true,
  },
  'student-supports.copy-email': {
    label: 'Copy email button next to a support staff name on Student supports',
    perField: true,
  },
  'student-supports.approve-staff': {
    label:
      'Approve button for support staff waiting on you on Student supports',
    perField: true,
  },
  'student-supports.staff-cell': {
    label: 'Support staff cell for a student on Student supports',
    perField: true,
  },
  'student-supports.accommodations-cell': {
    label: 'Accommodations cell for a student on Student supports',
    perField: true,
  },
  'student-supports.accommodations-edit': {
    label: 'Edit button in a student’s accommodations list on Student supports',
    perField: true,
  },
  'student-supports.accommodations-step': {
    label:
      'Class, Questions, Time, Help or Focus step when editing accommodations on Student supports',
    perField: true,
  },
  'student-supports.accommodations-class': {
    label: 'Class choice when editing accommodations on Student supports',
    perField: true,
  },
  'student-supports.accommodations-continue': {
    label: 'Continue button when editing accommodations on Student supports',
  },
  'student-supports.notes-cell': {
    label: 'Notes cell for a student on Student supports',
    perField: true,
  },
  'student-supports.notes-close': {
    label: 'Close button on the Notes dialog on Student supports',
  },
  'student-supports.log-cell': {
    label: 'View log button for a student on Student supports',
    perField: true,
  },
  'student-supports.log-close': {
    label: 'Close button on the Activity log dialog on Student supports',
  },
  'student-supports.edit-staff': {
    label: 'Add or edit support staff button on a class in Student supports',
    perField: true,
  },
  'student-supports.remove-staff': {
    label: 'Remove button on a support staff member in Student supports',
    perField: true,
    destructive: true,
    persists: true,
  },
  'caseload.note-connect': {
    label: 'Connect Google Drive button on the Notes tab on Caseload',
  },
  'caseload.note-text': {
    label: 'New note field on the Notes tab on Caseload',
  },
  'caseload.note-readers': {
    label: 'All teachers or Select teachers picker for a new note on Caseload',
  },
  'caseload.note-reader': {
    label: 'Teacher checkbox for a new note on Caseload',
    perField: true,
  },
  'caseload.note-save': {
    label: 'Save note button on the Notes tab on Caseload',
    persists: true,
  },
  'caseload.note-reply': {
    label: 'Reply button on a note on Caseload',
    perField: true,
  },
  'caseload.note-reply-text': {
    label: 'Reply field on a note on Caseload',
  },
  'caseload.note-reply-save': {
    label: 'Save reply button on a note on Caseload',
    persists: true,
  },
  'caseload.note-reply-cancel': {
    label: 'Cancel button on a note reply on Caseload',
  },
  'caseload.note-thread': {
    label: 'Note thread on Caseload, opens or closes its replies',
    perField: true,
  },
  'caseload.note-edit': {
    label: 'Edit button on your own note or reply on Caseload',
    perField: true,
  },
  'caseload.note-delete': {
    label: 'Delete button on your own note or reply on Caseload',
    perField: true,
    destructive: true,
    persists: true,
  },
  'caseload.note-edit-text': {
    label: 'Edit note field on Caseload',
  },
  'caseload.note-edit-save': {
    label: 'Save button when editing a note on Caseload',
    persists: true,
  },
  'caseload.note-edit-cancel': {
    label: 'Cancel button when editing a note on Caseload',
  },
  'student-supports.note-connect': {
    label: 'Connect Google Drive button on the Notes tab on Student supports',
  },
  'student-supports.note-text': {
    label: 'New note field on the Notes tab on Student supports',
  },
  'student-supports.note-readers': {
    label:
      'All teachers or Select teachers picker for a new note on Student supports',
  },
  'student-supports.note-reader': {
    label: 'Teacher checkbox for a new note on Student supports',
    perField: true,
  },
  'student-supports.note-save': {
    label: 'Save note button on the Notes tab on Student supports',
    persists: true,
  },
  'student-supports.note-reply': {
    label: 'Reply button on a note on Student supports',
    perField: true,
  },
  'student-supports.note-reply-text': {
    label: 'Reply field on a note on Student supports',
  },
  'student-supports.note-reply-save': {
    label: 'Save reply button on a note on Student supports',
    persists: true,
  },
  'student-supports.note-reply-cancel': {
    label: 'Cancel button on a note reply on Student supports',
  },
  'student-supports.note-thread': {
    label: 'Note thread on Student supports, opens or closes its replies',
    perField: true,
  },
  'student-supports.note-edit': {
    label: 'Edit button on your own note or reply on Student supports',
    perField: true,
  },
  'student-supports.note-delete': {
    label: 'Delete button on your own note or reply on Student supports',
    perField: true,
    destructive: true,
    persists: true,
  },
  'student-supports.note-edit-text': {
    label: 'Edit note field on Student supports',
  },
  'student-supports.note-edit-save': {
    label: 'Save button when editing a note on Student supports',
    persists: true,
  },
  'student-supports.note-edit-cancel': {
    label: 'Cancel button when editing a note on Student supports',
  },
  'caseload.status-bucket': {
    label: 'Not started, In progress or Submitted count on Caseload work',
    perField: true,
  },
  'caseload.result-row': {
    label: 'Student row in Caseload work results',
    perField: true,
  },
  'caseload.answers-toggle': {
    label: 'Show answers button on a Caseload work row',
    perField: true,
  },
  'caseload.student-version': {
    label: 'Modify questions button on a student row in a Caseload quiz',
    perField: true,
  },
  'caseload.run-menu': {
    label: "Actions menu on a student's Quiz or Writing work on Caseload",
  },
  'caseload.run-action': {
    label:
      "Reopen, Unlock attempt, Pause, Resume, Add time, Submit for student or Print paper copy in a Caseload student's actions menu",
    perField: true,
  },
  'caseload.run-minutes': {
    label: 'Minutes field when adding time for a Caseload student',
  },
  'caseload.run-add-time': {
    label: 'Add time button for a Caseload student',
  },
  'caseload.run-cancel': {
    label: 'Cancel button when adding time for a Caseload student',
  },
  'caseload.run-start': {
    label: 'Start button for a Caseload student who waits for an adult',
  },
  'caseload.overview': {
    label: 'All students at the top of the Caseload student list',
  },
  'caseload.now-row': {
    label: "A student's name in the Caseload All students table",
    perField: true,
  },
  'caseload.now-status': {
    label: "A student's status menu in the Caseload All students table",
    perField: true,
  },
  'caseload.now-status-item': {
    label: "An action in a student's status menu on Caseload All students",
    perField: true,
  },
  'caseload.now-class': {
    label: "A student's Class menu in the Caseload All students table",
    perField: true,
  },
  'caseload.now-class-item': {
    label: "A class in a student's Class menu on Caseload All students",
    perField: true,
  },
  'caseload.now-work': {
    label: "A student's Assignment menu in the Caseload All students table",
    perField: true,
  },
  'caseload.now-work-item': {
    label:
      "An assignment in a student's Assignment menu on Caseload All students",
    perField: true,
  },
  'caseload.now-filter': {
    label:
      'Class, assignment type and status filters above Caseload All students',
    perField: true,
  },
  'caseload.now-filter-item': {
    label: 'A choice in a filter menu above Caseload All students',
    perField: true,
  },
  'caseload.now-time': {
    label: 'Time left and Add time in the Caseload All students table',
    perField: true,
  },
  'caseload.accommodations-start-hold': {
    label:
      "Takes tests with Support staff switch in a student's accommodations on Caseload",
  },
  'caseload.accommodations-scope': {
    label: "Applies to class picker for a student's accommodations on Caseload",
  },
  'caseload.accommodations-class-settings': {
    label:
      "Class name that opens its own settings in a student's accommodations on Caseload",
  },
  'caseload.accommodations-save': {
    label: "Save button for a student's accommodations on Caseload",
  },
  'caseload.accommodations-retry': {
    label: 'Try again button when Caseload accommodations fail to load',
  },
  'gradebook.class-select': {
    label: 'Class dropdown in the gradebook toolbar',
  },
  'gradebook.period-select': {
    label: 'Grading period dropdown in the gradebook toolbar',
  },
  'gradebook.view-menu': { label: 'View button in the gradebook toolbar' },
  'gradebook.filter-menu': { label: 'Filter button in the gradebook toolbar' },
  'gradebook.privacy': {
    label: 'Privacy blur button in the gradebook toolbar',
  },
  'gradebook.export': { label: 'Export button in the gradebook toolbar' },
  'gradebook.help': {
    label: 'Help and shortcuts button in the gradebook toolbar',
  },
  'gradebook.settings': { label: 'Settings button in the gradebook toolbar' },
  'gradebook.view.names': {
    label: 'Names dropdown in the gradebook View menu',
    panel: true,
  },
  'gradebook.view.sort': {
    label: 'Sort rows dropdown in the gradebook View menu',
    panel: true,
  },
  'gradebook.filter.category': {
    label: 'Category dropdown in the gradebook Filter menu',
    panel: true,
  },
  'gradebook.filter.activity-type': {
    label: 'Activity type dropdown in the gradebook Filter menu',
    panel: true,
  },
  'gradebook.filter.show-hidden': {
    label: 'Show all hidden columns button in the gradebook Filter menu',
    persists: true,
    panel: true,
  },
  'gradebook.grid.sort-student': {
    label: 'Student column header that sorts the gradebook by name',
  },
  'gradebook.grid.sort-overall': {
    label: 'Overall column header that sorts the gradebook by overall grade',
  },
  'gradebook.grid.column-header': {
    label: 'Assignment column header in the gradebook',
    perField: true,
    rows: true,
    rowList: 'gradebook-grid-column-header',
  },
  'gradebook.grid.student-name': {
    label: 'Student name button in the gradebook',
    perField: true,
    rows: true,
    rowList: 'gradebook-grid-students',
  },
  'gradebook.grid.cell': {
    label: 'Score cell in the gradebook',
    perField: true,
    rowList: 'gradebook-grid-students',
  },
  'gradebook.cell.revert': {
    label: 'Revert button for a calculated score in the cell popover',
    destructive: true,
    panel: true,
  },
  'gradebook.cell.flag': {
    label: 'Flag menu button in the cell popover',
    panel: true,
  },
  'gradebook.cell.needs-grading': {
    label: 'Needs grading link in the cell popover',
    panel: true,
  },
  'gradebook.cell.score': {
    label: 'Score box in the cell popover',
    persists: true,
    panel: true,
  },
  'gradebook.cell.fill-below': {
    label: 'Fill empty cells below button in the cell popover',
    persists: true,
    panel: true,
  },
  'gradebook.cell.comment': {
    label: 'Comment box in the cell popover',
    persists: true,
    panel: true,
  },
  'gradebook.cell.history': {
    label: 'History link in the cell popover',
    panel: true,
  },
  'gradebook.cell.publish': {
    label: 'Publish or Unpublish for student link in the cell popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.sort': {
    label: 'Sort by this column button in the column popover',
    panel: true,
  },
  'gradebook.column.edit': {
    label: 'Edit assignment button in the column popover',
    panel: true,
  },
  'gradebook.column.hide': {
    label: 'Hide column button in the column popover',
    panel: true,
  },
  'gradebook.column.delete': {
    label: 'Delete assignment button in the column popover',
    destructive: true,
    panel: true,
  },
  'gradebook.column.delete-confirm': {
    label: 'Confirm delete button in the column popover',
    destructive: true,
    panel: true,
  },
  'gradebook.column.confirm-cancel': {
    label: 'Cancel button on the delete confirmation in the column popover',
    panel: true,
  },
  'gradebook.column.results': {
    label: 'Results or Submissions button in the column popover',
    panel: true,
  },
  'gradebook.column.analyze': {
    label: 'Analyze button in the column popover',
    panel: true,
  },
  'gradebook.column.publish': {
    label: 'Publish or Unpublish scores button in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.push-lms': {
    label: 'Push scores button in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.category': {
    label: 'Category dropdown in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.total-points': {
    label: 'Total points box in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.retakes': {
    label: 'Retakes dropdown in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.mark-all': {
    label: 'Mark all empty cells dropdown in the column popover',
    panel: true,
  },
  'gradebook.column.mark-apply': {
    label: 'Apply button for marking all empty cells in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.standards': {
    label: 'Standards dropdown in the column popover',
    persists: true,
    panel: true,
  },
  'gradebook.column.standards-search': {
    label: 'Search box in the column standards menu',
    panel: true,
  },
  'gradebook.column.standard-option': {
    label: 'Standard option in the column standards menu',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-column-standard-option',
  },
  'gradebook.export.csv': {
    label: 'Download CSV item in the gradebook Export menu',
    panel: true,
  },
  'gradebook.export.open-sheet': {
    label: 'Open sheet link in the gradebook Export menu',
    panel: true,
  },
  'gradebook.export.sheet': {
    label: 'New Google Sheet item in the gradebook Export menu',
    persists: true,
    panel: true,
  },
  'gradebook.undo-toast.undo': {
    label: 'Undo button in the gradebook settings toast',
    persists: true,
  },
  'gradebook.settings.done': {
    label: 'Done button in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.config': {
    label: 'Configuration dropdown in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.rename': {
    label: 'Rename configuration button in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.rename-input': {
    label: 'Configuration name box in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.duplicate': {
    label: 'Duplicate configuration button in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.delete': {
    label: 'Delete configuration button in the gradebook settings window',
    destructive: true,
    panel: true,
  },
  'gradebook.settings.delete-confirm': {
    label: 'Confirm delete button in the gradebook settings window',
    destructive: true,
    panel: true,
  },
  'gradebook.settings.confirm-cancel': {
    label:
      'Cancel button on the delete confirmation in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.new': {
    label: 'New configuration button in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.applies-to': {
    label: 'Applies to button in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.applies-option': {
    label: 'Class option in the gradebook settings Applies to menu',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-applies-option',
  },
  'gradebook.settings.open-plc': {
    label: 'Open in PLC link in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.value-info': {
    label: 'About value button in the gradebook settings window',
    panel: true,
  },
  'gradebook.settings.flag-color': {
    label: 'Flag color button in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-name': {
    label: 'Flag name box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-key': {
    label: 'Flag key box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-mode': {
    label: 'Flag value type dropdown in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-remove-when-scored': {
    label: 'Remove when scored checkbox in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-visibility': {
    label: 'Flag visibility button in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-remove': {
    label: 'Remove flag button in the gradebook settings window',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'gradebook-settings-flag-rows',
  },
  'gradebook.settings.flag-add': {
    label: 'Add flag button in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.categories-toggle': {
    label: 'Weighted categories switch in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.category-restore': {
    label:
      'Restore defaults button for categories in the gradebook settings window',
    destructive: true,
    panel: true,
  },
  'gradebook.settings.category-name': {
    label: 'Category name box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-settings-category-rows',
  },
  'gradebook.settings.category-remove': {
    label: 'Remove category button in the gradebook settings window',
    perField: true,
    destructive: true,
    panel: true,
    rowList: 'gradebook-settings-category-rows',
  },
  'gradebook.settings.category-add': {
    label: 'Add category button in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale': {
    label: 'Scale dropdown in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale-color': {
    label: 'Level color button in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale-color-option': {
    label: 'Color option in the gradebook settings level color picker',
    perField: true,
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale-name': {
    label: 'Level name box in the gradebook settings window',
    perField: true,
    persists: true,
    panel: true,
  },
  'gradebook.settings.scale-remove': {
    label: 'Remove level button in the gradebook settings window',
    perField: true,
    destructive: true,
    panel: true,
  },
  'gradebook.settings.scale-add': {
    label: 'Add level button in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.combine-evidence': {
    label: 'Combine evidence dropdown in the gradebook settings window',
    persists: true,
    panel: true,
  },
  'gradebook.settings.proficiency-analysis': {
    label: 'Change in Analysis button in the gradebook settings window',
    panel: true,
  },
  'analysis.proficiency': {
    label: 'Proficiency button on the Analysis page',
  },
  'analysis.proficiency-close': {
    label: 'Close button in the Analysis proficiency window',
    panel: true,
  },
  'analysis.proficiency-scale': {
    label: 'Scale dropdown in the Analysis proficiency window',
    persists: true,
    panel: true,
  },
  'analysis.proficiency-method': {
    label: 'Combine evidence dropdown in the Analysis proficiency window',
    persists: true,
    panel: true,
  },
  'analysis.filter-class': {
    label: 'Class dropdown on the Analysis page',
  },
  'analysis.filter-assignments': {
    label: 'Assignments picker in the Analysis filters',
  },
  'analysis.filter-assignments-search': {
    label: 'Search box in the Analysis assignments picker',
    panel: true,
  },
  'analysis.filter-assignment': {
    label: 'Assignment option in the Analysis assignments picker',
    perField: true,
    rows: true,
    rowList: 'analysis-filter-assignment',
    panel: true,
  },
  'gradebook.analysis.filter-group': {
    label: 'Students and Student teams picker in the Analysis filters',
  },
  'analysis.filter-students-search': {
    label: 'Search box in the Analysis students picker',
    panel: true,
  },
  'analysis.filter-student': {
    label: 'Student or Student team option in the Analysis students picker',
    perField: true,
    rows: true,
    rowList: 'analysis-filter-student',
    panel: true,
  },
  'gradebook.analysis.filter-target': {
    label: 'Learning target dropdown in the Analysis filters',
  },
  'gradebook.analysis.filter-activity-type': {
    label: 'Activity type dropdown in the Analysis filters',
  },
  'analysis.filter-period': {
    label: 'Grading period dropdown in the Analysis filters',
  },
  'analysis.filter-from': {
    label: 'From date in the Analysis filters',
  },
  'analysis.filter-to': {
    label: 'To date in the Analysis filters',
  },
  'gradebook.analysis.filters': {
    label: 'More filters button in the Analysis filters',
  },
  'gradebook.analysis.filter-category': {
    label: 'Category dropdown in the Analysis More filters menu',
    panel: true,
  },
  'gradebook.analysis.filter-flag': {
    label: 'Flag dropdown in the Analysis More filters menu',
    panel: true,
  },
  'gradebook.analysis.filter-accommodations': {
    label: 'Accommodations dropdown in the Analysis More filters menu',
    panel: true,
  },
  'gradebook.analysis.clear-filters': {
    label: 'Clear button for the Analysis filters',
    destructive: true,
  },
  'gradebook.analysis.compare': {
    label: 'Compare classes switch in Analysis',
  },
  'gradebook.analysis.compare-class': {
    label: 'Class to compare dropdown in Analysis',
  },
  'gradebook.analysis.compare-link': {
    label: 'Compare with class link in Analysis',
  },
  'analysis.customize': {
    label: 'Customize cards button in Analysis',
  },
  'analysis.card-move': {
    label: 'Move up or down button on an Analysis card',
    perField: true,
  },
  'analysis.card-hide': {
    label: 'Show or Hide button on an Analysis card',
    perField: true,
  },
  'gradebook.analysis.explore-metric': {
    label: 'Metric dropdown in the Explore card',
  },
  'gradebook.analysis.explore-group-by': {
    label: 'Group by dropdown in the Explore card',
  },
  'analysis.close': { label: 'Back button in the Analysis page header' },
  'gradebook.analysis.insight': {
    label: 'Needs attention item in Analysis',
    perField: true,
    rows: true,
    rowList: 'gradebook-analysis-insight',
  },
  'gradebook.analysis.bar-row': {
    label: 'Bar chart row label in the Analysis cards',
    perField: true,
    rows: true,
    rowList: 'gradebook-analysis-bar-row',
  },
  'analysis.reteach-standard': {
    label: 'Learning target button in the Reteach card',
    perField: true,
    rows: true,
    rowList: 'analysis-reteach-standard',
  },
  'analysis.reteach-save': {
    label: 'Save as Student team button in the Reteach card',
    perField: true,
    rows: true,
    rowList: 'analysis-reteach-save',
  },
  'analysis.reteach-student': {
    label: 'Student button in the Reteach card',
    perField: true,
    rows: true,
    rowList: 'analysis-reteach-student',
  },
  'analysis.print': {
    label: 'Print button on the Analysis page',
  },
  'analysis.progress-standard': {
    label: 'Learning target button in the Progress over time card',
    perField: true,
    rows: true,
    rowList: 'analysis-progress-standard',
  },
  'analysis.level-standard': {
    label: 'Learning target button in the Benchmarks by standard card',
    perField: true,
    rows: true,
    rowList: 'analysis-level-standard',
  },
  'analysis.level-segment': {
    label: 'Level segment of a bar in the Benchmarks by standard card',
    perField: true,
    rows: true,
    rowList: 'analysis-level-segment',
  },
  'analysis.level-student': {
    label:
      'Student button in an opened level of the Benchmarks by standard card',
    perField: true,
    rows: true,
    rowList: 'analysis-level-student',
  },
  'gradebook.analysis.heatmap-column': {
    label: 'Learning target column button in the Standards by student table',
    perField: true,
    rows: true,
    rowList: 'gradebook-analysis-heatmap-column',
  },
  'gradebook.analysis.heatmap-row': {
    label: 'Student row button in the Standards by student table',
    perField: true,
    rows: true,
    rowList: 'gradebook-analysis-heatmap-row',
  },
  'gradebook.analyze.close': {
    label: 'Close button in the assignment analysis window',
    panel: true,
  },
  'gradebook.analyze.student': {
    label: 'Not submitted student button in the assignment analysis window',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'gradebook-analyze-student',
  },
  'gradebook.student.back': {
    label: 'Back to Grades button in the student gradebook view',
  },
  'gradebook.student.prev': {
    label: 'Previous student button in the student gradebook view',
  },
  'gradebook.student.next': {
    label: 'Next student button in the student gradebook view',
  },
  'gradebook.student.customize': {
    label: 'Customize cards button in the student gradebook view',
  },
  'gradebook.student.card-move': {
    label: 'Move card button in the student gradebook view',
    perField: true,
    persists: true,
  },
  'gradebook.student.card-hide': {
    label: 'Hide or show card button in the student gradebook view',
    perField: true,
    persists: true,
  },
  'gradebook.student.what-if': {
    label: 'What if score box in the student gradebook view',
  },
  'gradebook.student.evidence': {
    label:
      'Evidence button for a learning target in the student gradebook view',
    perField: true,
    rows: true,
    rowList: 'gradebook-student-targets',
  },
  'gradebook.student.edit-cell': {
    label: 'Edit button for an assignment in the student gradebook view',
    perField: true,
    rows: true,
    rowList: 'gradebook-student-assignments',
  },
  'gradebook.student.preview': {
    label: 'Preview as student button in the student gradebook view',
  },
  'gradebook.student.preview-exit': {
    label: 'Back to gradebook button in the student preview',
  },
  'gradebook.student-view.tab': {
    label: 'Scores and Learning targets tabs on the student Grades page',
  },
  'gradebook.student-view.target-row': {
    label: 'Learning target row on the student Grades page',
    perField: true,
  },
  'gradebook.student-view.done-row': {
    label: 'Done assignment row on the student home page',
    perField: true,
  },
  'gl-capture.menu': {
    label: 'Capture screen menu button',
    panel: true,
  },
  'gl-capture.menu-item': {
    label: 'Option in the capture screen menu',
    perField: true,
    panel: true,
  },
  'studio.more-actions': {
    label: 'More actions menu button in the Studio top bar',
    panel: true,
  },
  'studio.slide-actions': {
    label: 'Slide actions menu button in the Studio filmstrip',
    panel: true,
  },
  'studio.timeline-step-actions': {
    label: 'Step actions menu button in the Studio timeline',
    panel: true,
  },
  'studio.menu-item': {
    label: 'Option in a Studio actions menu',
    perField: true,
    panel: true,
  },
  'studio.panel-option': {
    label: 'Choice button in the Studio properties panel',
    perField: true,
    panel: true,
  },
  'gl-assign.kind-switch': {
    label: 'Student work or study resource switch in Guided Learning assign',
    persists: true,
    panel: true,
  },
  'gl-manager.folder-new': {
    label: 'New folder button in the Guided Learning library',
    panel: true,
  },
  'gl-manager.folder-root': {
    label: 'Library root folder in the Guided Learning library',
    panel: true,
  },
  'gl-manager.folder-name': {
    label: 'New folder name box in the Guided Learning library',
    panel: true,
  },
  'gl-folder-picker.root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'gl-folder-picker.folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'gl-folder-picker-folder',
  },
  'flashcards.folder-new': {
    label: 'New folder button in the Flashcards library',
    panel: true,
  },
  'flashcards.select-mode': {
    label: 'Select button in the Flashcards library toolbar',
    panel: true,
  },
  'flashcards.folder-root': {
    label: 'Library root folder in the Flashcards library',
    panel: true,
  },
  'flashcards.folder-name': {
    label: 'New folder name box in the Flashcards library',
    panel: true,
  },
  'flashcards.folder-picker-root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'flashcards.folder-picker-folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'flashcards-folder-picker-folder',
  },
  'mini-app.folder-new': {
    label: 'New folder button in the Mini App library',
    panel: true,
  },
  'mini-app.folder-root': {
    label: 'Library root folder in the Mini App library',
    panel: true,
  },
  'mini-app.folder-name': {
    label: 'New folder name box in the Mini App library',
    panel: true,
  },
  'mini-app.folder-picker-root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'mini-app.folder-picker-folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'mini-app-folder-picker-folder',
  },
  'quiz-library.folder-new': {
    label: 'New folder button in the Quiz library',
    panel: true,
  },
  'quiz-library.folder-root': {
    label: 'Library root folder in the Quiz library',
    panel: true,
  },
  'quiz-library.folder-name': {
    label: 'New folder name box in the Quiz library',
    panel: true,
  },
  'quiz-library.folder-picker-root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'quiz-library.folder-picker-folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-library-folder-picker-folder',
  },
  'quiz-banks.folder-new': {
    label: 'New folder button in the Question banks library',
    panel: true,
  },
  'quiz-library.banks-link': {
    label: 'Question banks link in the Quiz library sidebar',
    panel: true,
  },
  'quiz-library.district-folder': {
    label: 'District library folder row in Question banks',
    panel: true,
  },
  'quiz-banks.folder-root': {
    label: 'Library root folder in the Question banks library',
    panel: true,
  },
  'quiz-banks.folder-name': {
    label: 'New folder name box in the Question banks library',
    panel: true,
  },
  'quiz-banks.folder-picker-root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'quiz-banks.folder-picker-folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'quiz-banks-folder-picker-folder',
  },
  'video-activity.folder-new': {
    label: 'New folder button in the Video Activity library',
    panel: true,
  },
  'video-activity.folder-root': {
    label: 'Library root folder in the Video Activity library',
    panel: true,
  },
  'video-activity.folder-name': {
    label: 'New folder name box in the Video Activity library',
    panel: true,
  },
  'video-activity.folder-picker-root': {
    label: 'No folder row in the folder picker',
    panel: true,
  },
  'video-activity.folder-picker-folder': {
    label: 'Folder row in the folder picker',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'video-activity-folder-picker-folder',
  },
  'flashcards.score-row': {
    label: 'Student row in the Flashcards Check scores',
    perField: true,
    panel: true,
  },
  'video-activity.monitor-row': {
    label: 'Student row in the Video Activity live monitor',
    perField: true,
    panel: true,
  },
  'video-activity.results-question-row': {
    label: 'Question row in the Video Activity results',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'video-activity-results-questions',
  },
  'video-activity.results-student-row': {
    label: 'Student row in the Video Activity results',
    perField: true,
    panel: true,
  },
  'video-activity.results-to-mark': {
    label: 'Short answers to mark notice in the Video Activity results',
    panel: true,
  },
  'video-activity.results-mark-toggle': {
    label:
      'Grade button on a short-answer question in the Video Activity results',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'video-activity-results-questions',
  },
  'quiz-editor.folder': {
    label: 'Folder picker in the Quiz editor header',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ai-close': {
    label: 'Close button in the Quiz AI generator',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ai-generate': {
    label: 'Generate Quiz button in the Quiz AI generator',
    perWidgetType: true,
    panel: true,
  },
  'quiz-editor.ai-attach-file': {
    label: 'Attach file from Drive button in the Quiz AI generator',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.editor-folder': {
    label: 'Folder picker in the Mini App editor header',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.ai-close': {
    label: 'Close button in the Mini App AI generator',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.ai-generate': {
    label: 'Generate Code button in the Mini App AI generator',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.ai-attach-drive': {
    label: 'Attach file from Drive button in the Mini App AI generator',
    perWidgetType: true,
    panel: true,
  },
  'mini-app.card-run': {
    label: 'Run app button on a Mini App card (row icon or card menu item)',
    perWidgetType: true,
  },
  'mini-app.card-share': {
    label: 'Share item in a Mini App card menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'mini-app.card-save-library': {
    label: 'Save to my library item in a Mini App card menu',
    perWidgetType: true,
    persists: true,
    sandboxed: true,
    panel: true,
  },
  'video-activity.editor-folder': {
    label: 'Folder picker in the Video Activity editor header',
    panel: true,
  },
  'video-activity.editor-ai-close': {
    label: 'Close button in the Video Activity AI generator',
    panel: true,
  },
  'video-activity.editor-ai-generate': {
    label: 'Generate Questions button in the Video Activity AI generator',
    panel: true,
  },
  'projects-editor.folder': {
    label: 'Folder picker in the Projects editor header',
    panel: true,
  },
  'writing.stepper-class-picker': {
    label: 'Class list in the Writing assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'writing.stepper-class-row': {
    label: 'Class checkbox in the Writing assign dialog class list',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'writing-stepper-class-row',
  },
  'writing.stepper-student-menu': {
    label: 'Student picker button for one class in the Writing assign dialog',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'writing-stepper-student-menu',
  },
  'writing.selection-mode': {
    label: 'Select button in the Writing library',
    perWidget: true,
    requires: 'widget-restored',
  },
  'writing.bulk-move': {
    label: 'Move to folder button in the Writing bulk action bar',
    persists: true,
    panel: true,
  },
  'writing.bulk-delete': {
    label: 'Delete button in the Writing bulk action bar',
    destructive: true,
    persists: true,
    panel: true,
  },
  'writing.bulk-clear': {
    label: 'Clear selection button in the Writing bulk action bar',
    panel: true,
  },
  'writing.archive-monitor': {
    label: 'Monitor item in a Writing assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'writing-monitor.back': {
    label: 'Back button in the Writing monitor',
    perWidgetType: true,
  },
  'writing-monitor.class-picker': {
    label: 'Class picker in the Writing monitor',
    perWidgetType: true,
  },
  'writing-monitor.period-start': {
    label: 'Start button for the picked class in the Writing monitor',
    perWidgetType: true,
    persists: true,
  },
  'writing-monitor.period-pause': {
    label: 'Pause button for the picked class in the Writing monitor',
    perWidgetType: true,
    persists: true,
  },
  'writing-monitor.period-more-time': {
    label: 'More time button in the Writing monitor',
    perWidgetType: true,
  },
  'writing-monitor.period-extend': {
    label: 'Extend time option in the Writing monitor More time menu',
    perWidgetType: true,
    persists: true,
  },
  'writing-monitor.status-bucket': {
    label: 'Student status count in the Writing monitor',
    perField: true,
  },
  'writing-monitor.word-counts': {
    label: 'Word counts switch in the Writing monitor',
    perWidgetType: true,
  },
  'writing-monitor.peer-review': {
    label: 'Peer review button in the Writing monitor',
    perWidgetType: true,
  },
  'writing-peer.access': {
    label: 'Partners can choice in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
  },
  'writing-peer.pair-all': {
    label: 'Pair everyone at random button in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
  },
  'writing-peer.pair-rest': {
    label: 'Pair the rest at random button in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
  },
  'writing-peer.clear': {
    label: 'Clear pairs button in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
  },
  'writing-peer.partner': {
    label: 'Partner box for one student in the Writing peer review setup',
    perField: true,
    panel: true,
    rows: true,
    rowList: 'writing-peer-partner',
  },
  'writing-peer.start': {
    label: 'Start peer review or Save button in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-peer.end': {
    label: 'End peer review button in the Writing peer review setup',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-monitor.live-view': {
    label: 'Live view button on a student in the Writing monitor',
    perField: true,
    persists: true,
  },
  'writing-monitor.student-name': {
    label: 'Student name in the Writing monitor, which opens Live view',
    perField: true,
    persists: true,
  },
  'writing-live-view.previous': {
    label: 'Previous student button in Writing Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-live-view.next': {
    label: 'Next student button in Writing Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-live-view.close': {
    label: 'Close button in Writing Live view',
    perWidgetType: true,
    panel: true,
  },
  'writing-live-view.tell-student': {
    label: 'Notify student when viewing switch in Writing Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-live-view.nudge-note': {
    label: 'Nudge note picker in Writing Live view',
    perWidgetType: true,
    panel: true,
  },
  'writing-live-view.nudge': {
    label: 'Nudge button in Writing Live view',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'writing-editor.tab-prompt': {
    label: 'Prompt tab in the Writing editor',
    panel: true,
  },
  'writing-editor.tab-stimuli': {
    label: 'Stimuli tab in the Writing editor',
    panel: true,
  },
  'writing-editor.prompt': {
    label: 'Prompt box in the Writing editor',
    panel: true,
  },
  'writing-editor.grading-ungraded': {
    label: 'Ungraded option in the Writing editor',
    panel: true,
  },
  'writing-editor.grading-points': {
    label: 'Points option in the Writing editor',
    panel: true,
  },
  'writing-editor.grading-rubric': {
    label: 'Rubric option in the Writing editor',
    panel: true,
  },
  'writing-editor.points': {
    label: 'Points box in the Writing editor',
    panel: true,
  },
  'writing-editor.rubric-edit': {
    label: 'Rubric: Edit in the Writing editor',
    panel: true,
  },
  'writing-editor.rubric-detach': {
    label: 'Rubric: Detach in the Writing editor',
    destructive: true,
    panel: true,
  },
  'writing-editor.folder': {
    label: 'Folder picker in the Writing editor header',
    panel: true,
  },
  'writing-editor.save': {
    label: 'Save button in the Writing editor',
    persists: true,
    panel: true,
  },
  'writing-results.back': {
    label: 'Back button in Writing results',
    perWidgetType: true,
  },
  'writing-results.class-picker': {
    label: 'Class picker select in Writing results',
    perWidgetType: true,
  },
  'writing-results.grade': {
    label: 'Grade button in Writing results',
    perWidgetType: true,
  },
  'writing-results.export': {
    label: 'Export to Sheets button in Writing results',
    perWidgetType: true,
  },
  'writing-results.open-sheet': {
    label: 'Open Sheet link in Writing results',
    perWidgetType: true,
  },
  'writing-results.hide-names': {
    label: 'Hide names button in Writing results',
    perWidgetType: true,
  },
  'writing-results.drill-students': {
    label: 'Students row in Writing results',
    perWidgetType: true,
  },
  'writing-results.sort': {
    label: 'Student sort in Writing results',
    perField: true,
  },
  'writing-results.student-row': {
    label: 'Student row in Writing results',
    perField: true,
    rows: true,
  },
  'writing-results.select-all': {
    label: 'Select all checkbox on the Writing results Students list',
    perWidgetType: true,
  },
  'writing-results.student-select': {
    label: 'Select checkbox for one student in Writing results',
    perField: true,
    rows: true,
  },
  'writing-results.student-menu': {
    label: 'Results options menu button for a student in Writing results',
    perField: true,
    rows: true,
  },
  'writing-results.student-menu-item': {
    label: 'Item in a results options menu in Writing results, by item',
    perField: true,
  },
  'writing-results.bulk-show': {
    label: 'Show results in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.bulk-hide': {
    label: 'Hide results in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.bulk-follow-class': {
    label: 'Follow class in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.bulk-copy-names': {
    label: 'Copy names in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.bulk-print': {
    label: 'Print selected in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.bulk-clear': {
    label: 'Clear selection in the Writing results selection bar',
    perWidgetType: true,
  },
  'writing-results.show-level': {
    label: 'What they see option in the Writing Show results dialog, by level',
    perField: true,
  },
  'writing-results.show-expiry': {
    label: 'Stop showing option in the Writing Show results dialog, by option',
    perField: true,
  },
  'writing-results.show-cancel': {
    label: 'Cancel in the Writing Show results dialog',
    perWidgetType: true,
  },
  'writing-results.show-confirm': {
    label: 'Show results button in the Writing Show results dialog',
    perWidgetType: true,
  },
  'writing-grading.return': {
    label: 'Return button in the Writing grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'writing-grading.return-revision': {
    label: 'Return for revision button in the Writing grader',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'writing-grading.writing-record': {
    label: 'Writing record button in the Writing grader',
    perWidgetType: true,
    panel: true,
  },
  'writing-grading.student-record': {
    label:
      'Students can replay their own writing checkbox in the Writing grader',
    perWidgetType: true,
    panel: true,
  },
  'gl-ai.attach-doc': {
    label: 'Attach context doc button in the Guided Learning AI generator',
    panel: true,
  },
  'dock.magic-layout-attach': {
    label: 'Attach file from Drive button in the Magic Layout dialog',
    panel: true,
  },
  'flashcards.student-row': {
    label: 'Student row in Flashcards Study results',
    perField: true,
    panel: true,
  },
  'flashcards.results-view': {
    label: 'Study and Speaking switch in Flashcards Study results',
    perField: true,
    panel: true,
  },
  'plc-assessments.folder-new': {
    label: 'New folder button in the PLC assessments folder panel',
    panel: true,
  },
  'plc-assessments.folder-root': {
    label: 'All items row in the PLC assessments folder panel',
    panel: true,
  },
  'plc-assessments.folder-name': {
    label: 'New folder name box in the PLC assessments folder panel',
    panel: true,
  },
  'annotation.tool': {
    label: 'Drawing tool button in the annotation toolbar',
    perField: true,
    panel: true,
  },
  'annotation.colors': {
    label: 'Pen color swatches in the annotation toolbar',
    panel: true,
  },
  'annotation.width': {
    label: 'Brush thickness slider in the annotation toolbar',
    panel: true,
  },
  'annotation.undo': {
    label: 'Undo button in the annotation toolbar',
    panel: true,
  },
  'annotation.redo': {
    label: 'Redo button in the annotation toolbar',
    panel: true,
  },
  'annotation.clear': {
    label: 'Clear all button in the annotation toolbar',
    destructive: true,
    panel: true,
  },
  'annotation.insert-image': {
    label: 'Insert image button in the annotation toolbar',
    panel: true,
  },
  'annotation.download': {
    label: 'Download PNG button in the annotation toolbar',
    panel: true,
  },
  'annotation.save-drive': {
    label: 'Save to Google Drive button in the annotation toolbar',
    persists: true,
    panel: true,
  },
  'annotation.extract-text': {
    label: 'Extract text button in the annotation toolbar',
    panel: true,
  },
  'annotation.exit': {
    label: 'Exit button in the annotation toolbar',
    panel: true,
  },
  'whats-new.expand': {
    label: "Read full update button in the What's New dialog",
    panel: true,
  },
  'whats-new.dismiss': {
    label: "Later or Close button in the What's New dialog",
    panel: true,
  },
  'whats-new.update-now': {
    label: "Update Now button in the What's New dialog",
    persists: true,
    panel: true,
  },
  'boards.sub-share-update': {
    label: 'Update now button on an active sub share',
    persists: true,
    panel: true,
  },
  'boards.sub-share-extend': {
    label: 'Add a week button on an active sub share',
    persists: true,
    panel: true,
  },
  'boards.sub-share-end': {
    label: 'End now button on an active sub share',
    destructive: true,
    persists: true,
    panel: true,
  },
  'text-toolbar.font-menu': {
    label: 'Font family menu button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.font': {
    label: 'Font choice in the Text toolbar font menu, by font id',
    perField: true,
    panel: true,
  },
  'text-toolbar.font-size-down': {
    label: 'Decrease font size button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.font-size': {
    label: 'Font size box in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.font-size-up': {
    label: 'Increase font size button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.style': {
    label: 'Bold, Italic or Underline button in the Text formatting toolbar',
    perField: true,
    panel: true,
  },
  'text-toolbar.list': {
    label: 'Bulleted or Numbered list button in the Text formatting toolbar',
    perField: true,
    panel: true,
  },
  'text-toolbar.align-menu': {
    label: 'Alignment and layout menu button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.align': {
    label:
      'Alignment button in the Text toolbar alignment menu (left, center, right, top, middle, bottom)',
    perField: true,
    panel: true,
  },
  'text-toolbar.indent': {
    label:
      'Decrease or Increase indent button in the Text toolbar alignment menu',
    perField: true,
    panel: true,
  },
  'text-toolbar.colors-menu': {
    label: 'Colors menu button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.swatch': {
    label:
      'Color swatch in the Text toolbar colors menu, keyed section-color (font-, highlight-, background-)',
    perField: true,
    panel: true,
  },
  'text-toolbar.no-color': {
    label: 'No highlight swatch in the Text toolbar colors menu',
    perField: true,
    panel: true,
  },
  'text-toolbar.custom-color': {
    label:
      'Custom color picker in the Text toolbar colors menu, by section (font, highlight, background)',
    perField: true,
    panel: true,
  },
  'text-toolbar.link': {
    label: 'Hyperlink button in the Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.more': {
    label: 'More options button in a narrow Text formatting toolbar',
    perWidgetType: true,
    panel: true,
  },
  'text-toolbar.more-item': {
    label:
      'Formatting button in the Text toolbar More options menu, by action (bold, bulleted, align-left, indent-increase, link)',
    perField: true,
    panel: true,
  },
  'import-notice.open': {
    label: 'Add to board button on the sent-pages notice on the board',
    panel: true,
  },
  'import-screen.close': {
    label: 'Close button in the Add to board window',
    panel: true,
  },
  'import-screen.sent-remove': {
    label:
      'Remove button on a page sent from the browser, in the Add to board window',
    panel: true,
    destructive: true,
  },
  'import-screen.target': {
    label:
      'A one-tap choice (Flashcards, Quiz, Embed…) in the Add to board window',
    panel: true,
  },
  'import-screen.course': {
    label:
      'Whole course button for a Schoology course export in the Add to board window',
    panel: true,
  },
  'import-rubric.cancel': {
    label: 'Cancel button on the review of an imported rubric',
    panel: true,
  },
  'import-rubric.save': {
    label: 'Save to library button on the review of an imported rubric',
    panel: true,
  },
  'import-rubric.reading-cancel': {
    label: 'Cancel button while AI reads an imported rubric',
    panel: true,
  },
  'import-course.close': {
    label: 'Close button in the Schoology course import',
    panel: true,
  },
  'import-course.folder-name': {
    label: 'Folder name field in the Schoology course import',
    panel: true,
  },
  'import-course.row-target': {
    label:
      'What an item becomes (Quiz, PDF library, Skip…) in the Schoology course import',
    panel: true,
  },
  'import-course.share-pictures': {
    label: 'Copy pictures to Drive checkbox in the Schoology course import',
    panel: true,
  },
  'import-course.cancel': {
    label: 'Cancel or Done button in the Schoology course import',
    panel: true,
  },
  'import-course.import': {
    label: 'Import button in the Schoology course import',
    panel: true,
    persists: true,
  },
  'import-course.retry': {
    label: 'Retry failed button in the Schoology course import',
    panel: true,
    persists: true,
  },
  'import-course.review': {
    label: 'Review pages button for AI pages in the Schoology course import',
    panel: true,
  },
  'import-course.review-skip': {
    label: 'Skip button when AI could not read a page in the course import',
    panel: true,
  },
  'import-course.review-retry': {
    label:
      'Try again button when AI could not read a page in the course import',
    panel: true,
  },
  'import-course.links-board': {
    label:
      'Put these links on a new board button in the Schoology course import',
    panel: true,
    persists: true,
    creates: true,
  },
  'import-wizard.close': {
    label: 'Close button in the Import wizard',
    panel: true,
  },
  'import-wizard.bulk-file': {
    label:
      'Choose file button on the bulk export tile in the Import wizard (Schoology .imscc)',
    panel: true,
  },
  'import-wizard.schoology-steps': {
    label:
      'How to export from Schoology toggle on the From Schoology tile in the Import wizard',
    panel: true,
  },
  'import-wizard.pick-sheet': {
    label: 'Choose Google Sheet button in the Import wizard',
    panel: true,
  },
  'import-wizard.choose-file': {
    label: 'Choose file button in the Import wizard',
    panel: true,
  },
  'import-wizard.format-help': {
    label: 'Template and format help link in the Import wizard',
    panel: true,
  },
  'import-wizard.create-template': {
    label: 'Create template button in the Import wizard format help',
    persists: true,
    panel: true,
  },
  'import-wizard.copy-template-url': {
    label: 'Copy template URL button in the Import wizard format help',
    panel: true,
  },
  'import-wizard.sheet-url': {
    label: 'Google Sheet URL box in the Import wizard',
    panel: true,
  },
  'import-wizard.sheet-url-submit': {
    label: 'Import from Google Sheet URL button in the Import wizard',
    panel: true,
  },
  'import-wizard.link': {
    label: 'Share link box in the Import wizard',
    panel: true,
  },
  'import-wizard.link-submit': {
    label: 'Import button beside the share link box in the Import wizard',
    panel: true,
  },
  'import-wizard.paste-json': {
    label: 'Paste JSON box in the Import wizard',
    panel: true,
  },
  'import-wizard.paste-json-submit': {
    label: 'Import pasted JSON button in the Import wizard',
    panel: true,
  },
  'import-wizard.ai-assist': {
    label: 'Draft with AI button in the Import wizard',
    panel: true,
  },
  'import-wizard.ai-close': {
    label: 'Close button in the Import wizard Draft with AI panel',
    panel: true,
  },
  'import-wizard.ai-prompt': {
    label: 'Prompt box in the Import wizard Draft with AI panel',
    panel: true,
  },
  'import-wizard.ai-generate': {
    label: 'Generate button in the Import wizard Draft with AI panel',
    panel: true,
  },
  'import-wizard.retry-with-ai': {
    label: 'Try again with AI button in the Import wizard preview footer',
    panel: true,
  },
  'import-wizard.title': {
    label: 'Title box on the Import wizard confirm step',
    panel: true,
  },
  'import-review.wall-prompt': {
    label: 'Prompt box when reviewing an imported Activity Wall',
    panel: true,
  },
  'import-review.wall-layout': {
    label: 'Layout menu when reviewing an imported Activity Wall',
    panel: true,
  },
  'import-review.board-name': {
    label: 'Board name box when reviewing an imported board',
    panel: true,
  },
  'import-review.board-cancel': {
    label: 'Cancel button when reviewing an imported board',
    panel: true,
  },
  'import-review.board-create': {
    label: 'Create board button when reviewing an imported board',
    panel: true,
    creates: true,
  },
  'import-wizard.cancel': {
    label: 'Cancel button in the Import wizard',
    panel: true,
  },
  'import-wizard.back': {
    label: 'Back button in the Import wizard',
    panel: true,
  },
  'import-wizard.continue': {
    label: 'Continue button on the Import wizard preview step',
    panel: true,
  },
  'import-wizard.save': {
    label: 'Save to library button on the Import wizard confirm step',
    persists: true,
    panel: true,
  },
  'admin.routines.editor-back': {
    label: 'Back button in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-ai': {
    label: 'Draft with AI button in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-save': {
    label: 'Save to Library button in the routine template editor',
    persists: true,
    panel: true,
  },
  'admin.routines.editor-name': {
    label: 'Routine name box in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-icon': {
    label: 'Main icon picker in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-color': {
    label: 'Main color menu in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-structure': {
    label: 'Structure menu in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-audience': {
    label: 'Audience menu in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-layout': {
    label: 'Layout menu in the routine template editor',
    panel: true,
  },
  'admin.routines.editor-grade': {
    label: 'Grade level chip in the routine template editor, by grade level',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-icon': {
    label: 'Step icon picker in the routine template editor, keyed step-N',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-sticker': {
    label: 'Upload sticker button on a step in the routine template editor',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.routines.editor-step-sticker-remove': {
    label: 'Remove sticker button on a step in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-image': {
    label:
      'Upload display image button on a step in the routine template editor',
    perField: true,
    persists: true,
    panel: true,
  },
  'admin.routines.editor-step-image-remove': {
    label:
      'Remove display image button on a step in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-label': {
    label: 'Step label box in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-color': {
    label: 'Step color menu in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-text': {
    label: 'Step instruction text box in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-widget': {
    label: 'Connect widget menu on a step in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-step-remove': {
    label: 'Remove step button in the routine template editor',
    perField: true,
    panel: true,
  },
  'admin.routines.editor-add-step': {
    label: 'Add Template Step button in the routine template editor',
    panel: true,
  },
  'roster-editor.bell-period': {
    label: 'Bell period menu in the roster editor',
    panel: true,
  },
  'roster-editor.back': {
    label: 'Back arrow in the Edit Class page header',
    panel: true,
  },
  'roster-editor.switch-class': {
    label:
      'Class name button in the Edit Class page header that lists your classes',
    panel: true,
  },
  'roster-editor.class-actions': {
    label: 'Class actions menu in the Edit Class page header',
    panel: true,
  },
  'roster-editor.class-action': {
    label: 'A row in the Edit Class page Class actions menu',
    perField: true,
    panel: true,
  },
  'roster-editor.class': {
    label: 'A class in the Edit Class page class list',
    perField: true,
    panel: true,
  },
  'roster-editor.columns': {
    label: 'Columns menu on the roster editor Students tab',
    panel: true,
  },
  'roster-editor.show-pins': {
    label: 'Show PINs button in the duplicate PIN warning of the roster editor',
    panel: true,
  },
  'roster-editor.photo': {
    label: 'Student photo button on a roster editor row',
    perField: true,
    panel: true,
  },
  'roster-editor.pin': {
    label: 'Quiz PIN box on a roster editor row',
    perField: true,
    panel: true,
  },
  'roster-editor.first-name': {
    label: 'First name (or full name) box on a roster editor row',
    perField: true,
    panel: true,
  },
  'roster-editor.last-name': {
    label: 'Last name box on a roster editor row',
    perField: true,
    panel: true,
  },
  'roster-editor.email': {
    label: 'Email box on a roster editor row',
    perField: true,
    panel: true,
  },
  'roster-editor.accommodations-answer-choices': {
    label:
      'Answer choices control for a student or group in the roster editor Accommodations tab',
    panel: true,
  },
  'roster-editor.accommodations-modification-level': {
    label:
      'Modified questions Off, Level 1 or Level 2 choice for a student or group in the roster editor Accommodations tab',
    panel: true,
  },
  'roster-editor.accommodations-add-student': {
    label: 'Add Student button on the empty roster editor Accommodations tab',
    panel: true,
  },
  'student.quiz.quote-selection': {
    label: 'Quote button over selected passage text',
  },
  'student.quiz.highlight-color': {
    label: 'Highlight color over selected stimulus text',
  },
  'student.quiz.highlight-note': {
    label: 'Edit on a saved stimulus note',
  },
  'student.quiz.highlight-remove': {
    label: 'Delete on a stimulus highlight',
  },
  'student.quiz.highlight-note-field': {
    label: 'Note box on a stimulus highlight',
  },
  'student.quiz.highlight-close': {
    label: 'Close the stimulus highlight tools',
  },
  'student.quiz.line-reader': {
    label: 'Guide bar button on a stimulus',
  },
  'student.quiz.line-reader-move': {
    label: 'Handle that moves the guide bar',
  },
  'student.quiz.line-reader-resize': {
    label: 'Handle that resizes the guide bar',
  },
  'student.quiz.ordering-empty-slot': {
    label: 'Empty slot in an ordering answer',
  },
  'student.quiz.ordering-move-up': {
    label: 'Move up arrow on an ordering item',
  },
  'student.quiz.ordering-move-down': {
    label: 'Move down arrow on an ordering item',
  },
  'student.quiz.ordering-keep': {
    label: 'Keep this order button under an ordering list',
  },
  'student.quiz.ordering-reset': {
    label: 'Reset or Undo in an ordering word bank',
  },
  'student.quiz.whiteboard-materials': {
    label: 'Materials button beside a drawing answer',
  },
  'student.quiz.whiteboard-materials-hide': {
    label: 'Hide materials in the drawing answer drawer',
    panel: true,
  },
  'student.quiz.whiteboard-tool': {
    label: 'A drawing tool on the drawing answer toolbar, keyed by tool',
    perField: true,
    keyPattern: 'quiz-student#(pen|eraser|text|line|arrow|rect|ellipse)',
    keyHint: 'quiz-student#pen for the pen',
  },
  'student.quiz.whiteboard-eraser-mode': {
    label: 'An eraser mode on the drawing answer toolbar, keyed by mode',
    perField: true,
    keyPattern: 'quiz-student#(stroke|object|lasso)',
    keyHint: 'quiz-student#stroke for the stroke eraser',
    panel: true,
  },
  'student.quiz.whiteboard-color': {
    label: 'A color on the drawing answer toolbar, keyed by color',
    perField: true,
    keyPattern: 'quiz-student#(black|blue|red|green|orange|yellow)',
    keyHint: 'quiz-student#black for black',
  },
  'student.quiz.whiteboard-size': {
    label: 'A pen size on the drawing answer toolbar, keyed by size',
    perField: true,
    keyPattern: 'quiz-student#(thin|medium|thick)',
    keyHint: 'quiz-student#medium for the medium pen',
    panel: true,
  },
  'student.quiz.whiteboard-undo': {
    label: 'Undo on the drawing answer toolbar',
  },
  'student.quiz.whiteboard-redo': {
    label: 'Redo on the drawing answer toolbar',
  },
  'student.quiz.whiteboard-zoom-out': {
    label: 'Zoom out on a drawing answer',
  },
  'student.quiz.whiteboard-zoom-reset': {
    label: 'Reset zoom on a drawing answer',
  },
  'student.quiz.whiteboard-zoom-in': {
    label: 'Zoom in on a drawing answer',
  },
  'student.quiz.ordering-drag': {
    label: 'Drag handle on an ordering item',
  },
  'student.quiz.picture-enlarge': {
    label: 'Enlarge picture button on an answer picture',
  },
  'student.quiz.picture-retry': {
    label: 'Reload button when an answer picture does not load',
  },
  'student.quiz.supports': {
    label: 'Supports button on a question',
  },
  'student.quiz.supports-close': {
    label: 'Close in the Supports panel',
    panel: true,
  },
  'student.quiz.supports-tab': {
    label: 'A tab in the Supports panel, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    panel: true,
    rows: true,
  },
  'student.quiz.supports-resize': {
    label: 'Resize bar between the question and the Supports panel',
    panel: true,
  },
  'student.quiz.mark-review': {
    label: 'Mark for review button on a question',
  },
  'student.quiz.review-back': {
    label: 'Back arrow on the review screen',
  },
  'student.quiz.review-question': {
    label: 'A question row on the review screen, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.review-submit': {
    label: 'Submit on the review screen',
    persists: true,
  },
  'student.quiz.source-zoom-out': {
    label: 'Zoom out on a source',
  },
  'student.quiz.source-zoom-reset': {
    label: 'Reset zoom on a source',
  },
  'student.quiz.source-zoom-in': {
    label: 'Zoom in on a source',
  },
  'student.quiz.game-raise-hand': {
    label: 'Raise hand in a quiz game',
    persists: true,
  },
  'student.quiz.game-choice': {
    label: 'An answer choice in a quiz game, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
    persists: true,
  },
  'student.quiz.game-answer': {
    label: 'Answer box in a quiz game',
  },
  'student.quiz.game-submit': {
    label: 'Submit in a quiz game',
    persists: true,
  },
  'student.quiz.game-next': {
    label: 'Next in a quiz game',
  },
  'student.quiz.game-pick-question': {
    label: 'A question to pick in a quiz game round, one per question',
    perField: true,
    keyHint: 'one per question; quiz-student#row-1 for the first',
    rows: true,
  },
  'student.quiz.game-continue': {
    label: 'Continue after picking questions in a quiz game',
    persists: true,
  },
  'student.quiz.reload': {
    label: 'Try again button on a quiz error screen',
  },
  'student.quiz.results-attempt': {
    label: 'An attempt tab on the results screen, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.results-tab-warning-dismiss': {
    label: 'Dismiss on the leaving-the-tab warning',
    panel: true,
  },
  'student.quiz.recording-notice-ok': {
    label: 'Acknowledge button on the recording notice',
    persists: true,
  },
  'student.quiz.recording-notice-open': {
    label: 'Open the recording notice again',
  },
  'student.quiz.playback-comment': {
    label: 'A teacher comment on a recording, which jumps to its time',
  },
  'student.quiz.playback-retry': {
    label: 'Try again when a recording does not load',
  },
  'student.quiz.playback-load': {
    label: 'Play button that loads a recorded answer',
  },
  'student.quiz.recording-retry-upload': {
    label: 'Try the upload again on a recorded answer',
    persists: true,
  },
  'student.quiz.recording-start': {
    label: 'Start recording',
  },
  'student.quiz.recording-stop': {
    label: 'Stop recording',
  },
  'student.quiz.recording-submit': {
    label: 'Submit a recorded answer',
    persists: true,
  },
  'student.quiz.recording-redo': {
    label: 'Redo a recorded answer',
    destructive: true,
  },
  'student.quiz.whiteboard-page-retry': {
    label: 'Try again when the starting page does not load',
  },
  'student.quiz.microphone-allow': {
    label: 'Allow microphone button',
  },
  'student.quiz.read-aloud': {
    label: 'Read question button on the read-aloud bar',
  },
  'student.quiz.read-aloud-speed': {
    label: 'Speed button on the read-aloud bar',
  },
  'student.quiz.read-aloud-mute': {
    label: 'Mute button on the read-aloud bar',
  },
  'student.quiz.read-aloud-volume': {
    label: 'Volume slider on the read-aloud bar',
  },
  'student.quiz.read-aloud-auto': {
    label: 'Auto-read switch on the read-aloud bar',
  },
  'student.quiz.read-aloud-part': {
    label: 'Read aloud button beside a choice or passage',
  },
  'student.quiz.blank': {
    label: 'A blank in a fill-in-the-blank answer, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.source-retry': {
    label: 'Try again when an attachment does not load',
  },
  'student.quiz.word-bank-word': {
    label: 'A word in a passage word bank',
  },
  'student.quiz.sources-toggle': {
    label: 'Show or hide the sources for a question',
  },
  'student.quiz.source-tab': {
    label: 'A source tab beside the questions, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.equation-cancel': {
    label: 'Cancel in the equation editor',
    panel: true,
  },
  'student.quiz.equation-insert': {
    label: 'Insert in the equation editor',
    panel: true,
  },
  'student.quiz.written-resize': {
    label: 'Resize handle under a written answer',
  },
  'student.quiz.blank-choice': {
    label: 'A drop-down blank in a fill-in-the-blank answer, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.word-bank-chip': {
    label: 'A word chip in a word bank',
  },
  'student.quiz.blank-slot': {
    label: 'An empty blank to drop a word into',
  },
  'student.quiz.word-bank-reset': {
    label: 'Reset or Undo in a fill-in-the-blank word bank',
  },
  'student.quiz.part-start': {
    label: 'Start button on a quiz part stop screen',
    persists: true,
  },
  'student.quiz.part-intro-close': {
    label: 'Close the part introduction',
    panel: true,
  },
  'student.quiz.part-progress': {
    label:
      'Answered count above a question in a quiz part, which opens the part details',
  },
  'student.quiz.part-clear': {
    label: 'Clear my answer on a question in a quiz part',
    destructive: true,
  },
  'student.quiz.cross-out': {
    label: 'Cross out button beside an answer choice',
  },
  'student.quiz.matching-slot': {
    label: 'A match slot in a matching answer',
  },
  'student.quiz.matching-reset': {
    label: 'Reset or Undo in a matching word bank',
  },
  'student.quiz.categorize-card': {
    label: 'A card in a categorize answer',
  },
  'student.quiz.categorize-slot': {
    label: 'A category in a categorize answer',
  },
  'student.quiz.categorize-reset': {
    label: 'Reset or Undo in a categorize card bank',
  },
  'student.quiz.question-audio': {
    label: 'Play the question audio',
  },
  'student.quiz.sources-resize': {
    label: 'Resize bar between the sources and the question',
  },
  'student.quiz.period': {
    label: 'A class period button when joining a quiz',
  },
  'student.quiz.period-back': {
    label: 'Go back on the class period step',
  },
  'student.quiz.sign-in-google': {
    label: 'Sign in with Google when joining a quiz',
  },
  'student.quiz.use-pin': {
    label: 'Use a PIN instead when joining a quiz',
  },
  'student.quiz.join-code': {
    label: 'Code box when joining a quiz',
  },
  'student.quiz.join-pin': {
    label: 'PIN box when joining a quiz',
  },
  'student.quiz.join': {
    label: 'Join button when joining a quiz',
    persists: true,
  },
  'student.quiz.password': {
    label: 'Password box when a quiz needs a password',
  },
  'student.quiz.password-submit': {
    label: 'Continue button when a quiz needs a password',
    persists: true,
  },
  'student.quiz.raise-hand': {
    label: 'Raise hand button during a quiz',
    persists: true,
  },
  'student.quiz.resume': {
    label: 'Resume button after a quiz is unlocked',
  },
  'student.quiz.retry-submit': {
    label: 'Try again button when a quiz could not be submitted',
    persists: true,
  },
  'student.quiz.tab-warning-dismiss': {
    label: 'Dismiss on the leaving-the-tab warning during a quiz',
  },
  'student.quiz.previous': {
    label: 'Previous question arrow at the top of a quiz',
  },
  'student.quiz.next': {
    label: 'Next question button',
  },
  'student.quiz.forward': {
    label: 'Next question arrow at the top of a quiz',
  },
  'student.quiz.back-to-part-a': {
    label: 'Back to Part A button above a later part of a question',
  },
  'student.quiz.question-list': {
    label: 'Question list at the top of a quiz, to go to any question',
  },
  'student.quiz.submit': {
    label: 'Submit or Review button on the last question',
    persists: true,
  },
  'student.quiz.submit-answer': {
    label: 'Submit answer button under a question',
    persists: true,
  },
  'student.quiz.short-answer': {
    label: 'Answer box for a short answer question',
  },
  'student.quiz.back-to-list': {
    label: 'Back to assignments button',
  },
  'student.quiz.rubric-toggle': {
    label: 'Show or hide the rubric on a results screen',
  },
  'student.quiz.rubric-view': {
    label: 'View rubric button on a scored written answer in results',
  },
  'student.quiz.previous-answer': {
    label: 'Show past attempts button on a question during a later attempt',
  },
  'student.quiz.previous-answer-copy': {
    label: 'Copy to my answer button under a past attempt answer',
  },
  'student.quiz.choice': {
    label: 'An answer choice on a multiple choice question, keyed row-N',
    perField: true,
    keyPattern: 'quiz-student#row-[1-9]\\d*',
    keyHint: 'quiz-student#row-1 for the first one',
    rows: true,
  },
  'student.quiz.language-english': {
    label: 'English button on the language switch',
  },
  'student.quiz.language-native': {
    label: "The student's own language on the language switch",
  },
  'student.quiz.written-format': {
    label: 'A formatting button on a written answer, keyed by button',
    perField: true,
    keyPattern: 'quiz-student#(bold|italic|underline|bullets|numbers|equation)',
    keyHint: 'quiz-student#bold for Bold',
  },
  'student.quiz.written-answer': {
    label: 'Response box for a written answer',
  },
  'quiz-library.assign-paper': {
    label: 'Assign on paper button in the quiz assign dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.import-responses': {
    label: 'Import responses button on a paper assignment card',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.card-share': {
    label: 'Share item in a quiz card menu, for a quiz with no PLC sharing',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-library.card-share-menu': {
    label: 'Share row in a quiz card menu; opens the share side menu',
    perWidgetType: true,
    panel: true,
    sideMenu: true,
  },
  'quiz-library.card-share-plc': {
    label: 'Share with PLC item in the Share submenu of a quiz card menu',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'quiz-library.import-stack': {
    label:
      'Import responses item in a quiz card menu, for a stack with no paper assignment',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.import-paper-copies': {
    label:
      'Import paper responses item in a quiz assignment menu, for printed group copies',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.print-paper-copies': {
    label:
      'Print paper copies item in a quiz assignment menu, for named and blank copies',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.import-written-answers': {
    label:
      'Import written answers item in a quiz assignment menu, for written answers on paper',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.reprint-written-sheets': {
    label:
      'Print written response sheets item in a quiz assignment menu, for written answers on paper',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.import-questions': {
    label: 'Import questions item in a quiz card menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.export': {
    label: 'Export item in a quiz card menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-export.pdf': {
    label: 'PDF choice in the Export quiz dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-export.csv': {
    label: 'CSV choice in the Export quiz dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-export.answer-key': {
    label: 'Include answer key switch in the Export quiz dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-export.cancel': {
    label: 'Cancel button in the Export quiz dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-export.export': {
    label: 'Export button in the Export quiz dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.make-own-copy': {
    label: 'Make my own copy item in a District library quiz card menu',
    perWidgetType: true,
    panel: true,
    persists: true,
    creates: true,
  },
  'quiz-library.archive-monitor': {
    label: 'Monitor item in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-student-view': {
    label: 'Student view item in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-settings': {
    label: 'Settings item in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-plc-results': {
    label: 'Share results with PLC item in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-results': {
    label: 'Results item in a quiz In Progress row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-paper-menu': {
    label: 'Paper row in a quiz assignment row menu; opens the paper side menu',
    perWidgetType: true,
    panel: true,
    sideMenu: true,
  },
  'quiz-library.archive-share-menu': {
    label: 'Share row in a quiz assignment row menu; opens the share side menu',
    perWidgetType: true,
    panel: true,
    sideMenu: true,
  },
  'quiz-library.archive-published-menu': {
    label:
      'Published scores row in a quiz assignment row menu; opens the published scores side menu',
    perWidgetType: true,
    panel: true,
    sideMenu: true,
  },
  'quiz-library.archive-share': {
    label: 'Share item (copies a share link) in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-pause': {
    label: 'Pause item in a live quiz In Progress row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-end': {
    label: 'Close all or End share item in a quiz In Progress row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-publish-scores': {
    label: 'Publish scores item in a quiz Archive (Completed) row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-library.archive-unpublish-scores': {
    label: 'Unpublish scores item in a quiz Archive (Completed) row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-reopen': {
    label: 'Reopen item in a quiz Archive (Completed) row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-reopen-all': {
    label: 'All students item under Reopen in a quiz Completed row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-reopen-students': {
    label: 'Select students item under Reopen in a quiz Completed row menu',
    perWidgetType: true,
    panel: true,
  },
  'quiz-reopen-students.search': {
    label: 'Search box in the reopen for selected students dialog',
    panel: true,
  },
  'quiz-reopen-students.closes-date': {
    label: 'Closes date in the reopen for selected students dialog',
    panel: true,
  },
  'quiz-reopen-students.closes-time': {
    label: 'Closes time in the reopen for selected students dialog',
    panel: true,
  },
  'quiz-reopen-students.select-group': {
    label: 'Select all button for a group in the reopen students dialog',
    panel: true,
  },
  'make-up.opens-date': {
    label: 'Opens date in the schedule students after Close dialog',
    panel: true,
    perField: true,
  },
  'make-up.opens-time': {
    label: 'Opens time in the schedule students after Close dialog',
    panel: true,
    perField: true,
  },
  'make-up.closes-date': {
    label: 'Closes date in the schedule students after Close dialog',
    panel: true,
    perField: true,
  },
  'make-up.closes-time': {
    label: 'Closes time in the schedule students after Close dialog',
    panel: true,
    perField: true,
  },
  'make-up.each-time': {
    label: 'Different time for each student in the schedule students dialog',
    panel: true,
  },
  'make-up.skip': {
    label: 'Skip in the schedule students dialog; closes the class',
    panel: true,
    persists: true,
  },
  'make-up.schedule': {
    label: 'Schedule in the schedule students dialog; schedules and closes',
    panel: true,
    persists: true,
  },
  'bell-reminder.primary': {
    label: 'Close or Schedule on the bell reminder card',
    persists: true,
  },
  'bell-reminder.secondary': {
    label: 'Keep open or Dismiss on the bell reminder card',
  },
  'quiz-student-time.opens-date': {
    label: 'Opens date in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.opens-time': {
    label: 'Opens time in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.closes-date': {
    label: 'Closes date in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.closes-time': {
    label: 'Closes time in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.remove': {
    label: 'Remove schedule button in the schedule one student dialog',
    panel: true,
    persists: true,
    destructive: true,
  },
  'quiz-student-time.cancel': {
    label: 'Cancel button in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.password': {
    label: 'Password box in the schedule one student dialog',
    panel: true,
  },
  'quiz-student-time.save': {
    label: 'Save button in the schedule one student dialog',
    panel: true,
    persists: true,
  },
  'quiz-reopen-students.cancel': {
    label: 'Cancel button in the reopen students dialog',
    panel: true,
  },
  'quiz-reopen-students.confirm': {
    label: 'Reopen button in the reopen students dialog',
    panel: true,
    persists: true,
  },
  'quiz-library.archive-reactivate': {
    label: 'Reactivate item in an ended view-only quiz share row menu',
    perWidgetType: true,
    panel: true,
    persists: true,
  },
  'quiz-library.archive-delete': {
    label: 'Delete item in a quiz assignment row menu',
    perWidgetType: true,
    panel: true,
    destructive: true,
  },
  'quiz-settings-modal.plc-results': {
    label:
      'Share results with PLC button in the quiz assignment Settings dialog',
    perWidgetType: true,
    panel: true,
  },
  'quiz-settings-modal.stop-plc': {
    label:
      'Stop sharing with PLC button in the quiz assignment Settings dialog',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'plc-results-pool.close': {
    label: 'Close button in the Share results with PLC dialog',
    perWidgetType: true,
    panel: true,
  },
  'plc-results-pool.plc': {
    label: 'PLC choice in the Share results with PLC dialog, keyed plc-N',
    perField: true,
    panel: true,
  },
  'plc-results-pool.next': {
    label: 'Next button in the Share results with PLC dialog',
    perWidgetType: true,
    panel: true,
  },
  'plc-results-pool.pool': {
    label:
      'Existing pool choice in the Share results with PLC dialog, keyed pool-N',
    perField: true,
    panel: true,
  },
  'plc-results-pool.new-pool': {
    label: 'Create new pool choice in the Share results with PLC dialog',
    perWidgetType: true,
    panel: true,
  },
  'plc-results-pool.back': {
    label: 'Back button in the Share results with PLC dialog',
    perWidgetType: true,
    panel: true,
  },
  'plc-results-pool.cancel': {
    label: 'Cancel button in the Share results with PLC dialog',
    perWidgetType: true,
    panel: true,
  },
  'plc-results-pool.submit': {
    label: 'Share button in the Share results with PLC dialog',
    perWidgetType: true,
    persists: true,
    panel: true,
  },
  'assignments-hub.close': {
    label: 'Close button in the Assignments hub',
    panel: true,
  },
  'assignments-hub.search': {
    label: 'Search box in the Assignments hub',
    panel: true,
  },
  'assignments-hub.filter': {
    label: 'Filter menu in the Assignments hub (type, status, class)',
    perField: true,
    panel: true,
  },
  'assignments-hub.clear-filters': {
    label: 'Clear filters button in the Assignments hub',
    panel: true,
  },
  'assignments-hub.row': {
    label: 'Assignment row in the Assignments hub list, keyed row-N',
    perField: true,
    panel: true,
  },
  'assignments-hub.go-create': {
    label: 'Go create one button in the empty Assignments hub',
    panel: true,
  },
  'assignments-hub.close-now': {
    label: 'Close now button in the Assignments hub detail pane',
    persists: true,
    panel: true,
  },
  'assignments-hub.edit': {
    label: 'Edit button in the Assignments hub detail pane',
    panel: true,
  },
  'assignments-hub.stop-plc': {
    label: 'Stop sharing with PLC button in the Assignments hub detail pane',
    persists: true,
    panel: true,
  },
  'assignments-hub.plc-results': {
    label: 'Share results with PLC button in the Assignments hub detail pane',
    panel: true,
  },
  'assignments-hub.names-retry': {
    label:
      'Retry loading student names button in the Assignments hub detail pane',
    panel: true,
  },
  'assignments-hub.edit-cancel': {
    label: 'Cancel button while editing in the Assignments hub detail pane',
    panel: true,
  },
  'assignments-hub.save': {
    label: 'Save button while editing in the Assignments hub detail pane',
    persists: true,
    panel: true,
  },
  'assignments-hub.add-students': {
    label:
      'Add students button for an empty roster in the Assignments hub detail pane',
    panel: true,
  },
  'sub-launch.start': {
    label: 'Start button in the substitute launch panel',
    persists: true,
  },
  'sub-launch.start-live': {
    label: 'Start live button in the substitute launch panel (video activity)',
    persists: true,
  },
  'sub-launch.open-live': {
    label: 'Open live mode button for a substitute-started live video activity',
    panel: true,
  },
  'sub-launch.class': {
    label: 'Class choice in the substitute launch panel, keyed class-N',
    perField: true,
    persists: true,
    panel: true,
  },
  'sub-launch.cancel': {
    label: 'Cancel button in the substitute launch class picker',
    panel: true,
  },
  'sub-launch.error-back': {
    label: 'Back button after a substitute launch error',
    panel: true,
  },
  'sub-launch.pause': {
    label: 'Pause or Start again button for a substitute-started run',
    persists: true,
    panel: true,
  },
  'sub-launch.end': {
    label: 'End button for a substitute-started run',
    panel: true,
  },
  'sub-launch.end-confirm': {
    label: 'End it now button confirming a substitute-started run should end',
    destructive: true,
    persists: true,
    panel: true,
  },
  'sub-launch.end-cancel': {
    label: 'Cancel button when ending a substitute-started run',
    panel: true,
  },
  'student.help': { label: 'Help button on student pages (bottom right)' },
  'student.help-tour': {
    label: 'A live tour in the student Help menu, keyed row-N',
    perField: true,
    keyPattern: 'student-help#row-[1-9]\\d*',
    keyHint: 'student-help#row-1 for the first tour',
    panel: true,
    rows: true,
  },
  'student.help-record': {
    label: 'Record a tour in the student Help menu (admins in View as student)',
    panel: true,
    creates: true,
  },
  'subs.help': { label: 'Help button on every substitute portal screen' },
  'subs.help-tour': {
    label: 'A live tour in the substitute portal Help menu, keyed row-N',
    perField: true,
    keyPattern: 'subs-help#row-[1-9]\\d*',
    keyHint: 'subs-help#row-1 for the first tour',
    panel: true,
    rows: true,
  },
  'subs.help-record': {
    label: 'Record a tour in the substitute portal Help menu (admins)',
    panel: true,
    creates: true,
  },
  'subs.sign-out': { label: 'Sign out on the substitute building picker' },
  'subs.building': {
    label: 'A building card on the substitute building picker, keyed row-N',
    perField: true,
    keyPattern: 'subs-building#row-[1-9]\\d*',
    keyHint: 'subs-building#row-1 for the first building',
    rows: true,
  },
  'subs.change-building': {
    label: 'Change building on the substitute teacher list',
  },
  'subs.empty-change-building': {
    label: 'Change building when no boards are shared in that building',
  },
  'subs.board': {
    label: 'A board card on the substitute teacher list, keyed row-N',
    perField: true,
    keyPattern: 'subs-directory#row-[1-9]\\d*',
    keyHint: 'subs-directory#row-1 for the first card',
    rows: true,
    rowList: 'subs-directory',
  },
  'subs.collection-board': {
    label:
      'A board inside a shared collection card on the substitute teacher list',
    perField: true,
    keyPattern: 'subs-directory#row-[1-9]\\d*-board-[1-9]\\d*',
    keyHint:
      'subs-directory#row-1-board-2 for the second board in the first card',
  },
  'subs.board-menu': {
    label: "Board menu with the teacher's name on a substitute board",
  },
  'subs.board-menu-reset': {
    label: 'Reset board in the substitute board menu',
    panel: true,
  },
  'subs.board-menu-directory': {
    label: 'Back to teacher list in the substitute board menu',
    panel: true,
  },
  'subs.board-menu-building': {
    label: 'Change building in the substitute board menu',
    panel: true,
  },
  'subs.board-menu-sign-out': {
    label: 'Sign out in the substitute board menu',
    panel: true,
  },
  'subs.load-classes': {
    label: "Button on a substitute board that loads the teacher's class lists",
  },
  'subs.load-classes-confirm': {
    label: 'Confirm button in the substitute class list prompt',
    panel: true,
  },
  'subs.load-classes-later': {
    label: 'Not now in the substitute class list prompt',
    panel: true,
  },
  'subs.nav-previous': {
    label: 'Previous board on a substitute collection board',
  },
  'subs.nav-next': { label: 'Next board on a substitute collection board' },
  'subs.nav-menu': {
    label:
      "Button that lists the teacher's boards on a substitute collection board",
  },
  'subs.nav-board': {
    label: 'A board in the substitute collection board list, keyed row-N',
    perField: true,
    keyPattern: 'subs-nav#row-[1-9]\\d*',
    keyHint: 'subs-nav#row-1 for the first board',
    panel: true,
    rows: true,
  },
  'subs.nav-retry': {
    label: 'Try again after a substitute collection board failed to open',
  },
  'subs.update-reload': {
    label: 'Reload after the teacher updated the shared substitute boards',
  },
  'subs.error-back': {
    label: 'Back button after a substitute board expired or failed to load',
  },
  'colleague-item.assign': {
    label: "Assign button on a colleague's item on a shared board",
    persists: true,
  },
  'colleague-item.back': {
    label: "Back to the colleague's item after assigning a copy",
  },
  'routine-guide.search': {
    label: 'Search routines box in the Routine Guide library',
    perWidgetType: true,
  },
  'routine-guide.filter': {
    label: 'Show menu (scope, category or team) in the Routine Guide library',
    perWidgetType: true,
  },
  'routine-guide.routine': {
    label: 'Routine tile in the Routine Guide library, keyed routine-N',
    perField: true,
  },
  'routine-guide.favorite': {
    label: 'Favorite star on a Routine Guide library tile',
    perField: true,
  },
  'routine-guide.back': {
    label: 'All routines (back) button in the Routine Guide',
    perWidgetType: true,
  },
  'routine-guide.info': {
    label: 'About this routine button in the Routine Guide',
    perWidgetType: true,
  },
  'routine-guide.launch': {
    label:
      'Launch button that puts a routine on the board in the Routine Guide',
    perWidgetType: true,
  },
  'routine-guide.view': {
    label: 'Current step or All steps view button in a launched Routine Guide',
    perField: true,
  },
  'routine-guide.step': {
    label: 'Step in the Routine Guide step list, keyed step-N',
    perField: true,
  },
  'routine-guide.prev': {
    label: 'Previous step button in a launched Routine Guide',
    perWidgetType: true,
  },
  'routine-guide.next': {
    label: 'Next step button in a launched Routine Guide',
    perWidgetType: true,
  },
  'routine-guide.tool': {
    label: 'Open attached tool button on a Routine Guide step',
    perWidgetType: true,
  },
  'ai-responsible-use.tab': {
    label: 'View tab in AI Responsible Use, by view id',
    perField: true,
  },
  'ai-responsible-use.level': {
    label: 'Level button in the AI Responsible Use header, by level id',
    perField: true,
  },
  'ai-responsible-use.empty-level': {
    label: 'Level choice when AI Responsible Use has no level, by level id',
    perField: true,
  },
  'ai-responsible-use.clear-level': {
    label: 'Clear level button in AI Responsible Use',
    perWidget: true,
  },
  'ai-responsible-use.scale-column': {
    label: 'Level column in the AI Responsible Use full scale, by level id',
    perField: true,
  },
  'ai-responsible-use.term': {
    label: 'Term card in AI Responsible Use, by term id',
    perField: true,
  },
  'ai-responsible-use.phase-filter': {
    label: 'Phase menu in AI Responsible Use questions',
    perWidget: true,
  },
  'ai-responsible-use.random-question': {
    label: 'Random question button in AI Responsible Use',
    perWidget: true,
  },
  'ai-responsible-use.feature-question': {
    label:
      'Show large button on an AI Responsible Use question, by question id',
    perField: true,
  },
  'ai-responsible-use.clear-featured': {
    label: 'Stop showing the large question in AI Responsible Use',
    perWidget: true,
  },
  'expectations.volume': {
    label: 'Volume category button in Expectations',
    perWidget: true,
  },
  'expectations.groups': {
    label: 'Groups (work mode) category button in Expectations',
    perWidget: true,
  },
  'expectations.interaction': {
    label: 'Interaction category button in Expectations',
    perWidget: true,
  },
  'expectations.back': {
    label: 'Back button in an Expectations category',
    perWidget: true,
    panel: true,
  },
  'expectations.volume-option': {
    label: 'Volume level choice in Expectations, by option id',
    perField: true,
    panel: true,
  },
  'expectations.group-option': {
    label: 'Work mode choice in Expectations, by option id',
    perField: true,
    panel: true,
  },
  'expectations.interaction-option': {
    label: 'Interaction choice in Expectations, by option id',
    perField: true,
    panel: true,
  },
  'boards-modal.board-menu-open': {
    label: 'Open item in the board card menu',
    panel: true,
  },
  'boards-modal.board-menu-rename': {
    label: 'Rename item in the board card menu',
    panel: true,
  },
  'boards-modal.board-menu-duplicate': {
    label: 'Duplicate item in the board card menu',
    persists: true,
    panel: true,
    creates: true,
  },
  'boards-modal.board-menu-set-default': {
    label: 'Set as default in this Collection item in the board card menu',
    persists: true,
    panel: true,
  },
  'boards-modal.board-menu-pin': {
    label: 'Pin or Unpin item in the board card menu',
    persists: true,
    panel: true,
  },
  'boards-modal.board-menu-move': {
    label: 'Move to item in the board card menu',
    panel: true,
  },
  'boards-modal.board-menu-template': {
    label: 'Save as Template item in the board card menu (admins)',
    panel: true,
  },
  'boards-modal.collection-menu-open': {
    label: 'Open item in the collection card menu',
    panel: true,
  },
  'boards-modal.collection-menu-rename': {
    label: 'Rename item in the collection card menu',
    panel: true,
  },
  'boards-modal.collection-menu-move': {
    label: 'Move to item in the collection card menu',
    panel: true,
  },
  'boards-modal.collection-menu-stop-sharing': {
    label: 'Stop sharing item in the collection card menu',
    panel: true,
    destructive: true,
  },
  'boards-modal.collection-menu-leave-shared': {
    label: 'Leave shared collection item in the collection card menu',
    panel: true,
    destructive: true,
  },
  'boards-modal.collection-menu-template': {
    label: 'Save as Template item in the collection card menu (admins)',
    panel: true,
  },
  'stations.absent': {
    label: 'Mark absent students button in Stations',
    perWidget: true,
  },
  'gradebook.tab': {
    label: 'Grades or Analysis tab in the gradebook header',
    perField: true,
  },
  'smart-notebook.object-link': {
    label: 'Link badge on a selected object in the Smart Notebook page editor',
    perWidgetType: true,
    panel: true,
  },
  'classes.restrictions-trigger': {
    label: 'Keep apart button in a class roster row',
    panel: true,
  },
  'classes.restrictions-filter': {
    label: 'Search classmates box in the Keep apart list',
    panel: true,
  },
  'schoology-nudge.review': {
    label: 'Review & link button in the Schoology sections banner',
  },
  'schoology-nudge.dismiss': {
    label: 'Dismiss button on the Schoology sections banner',
    destructive: true,
  },
  'music.spotify-premium-cancel': {
    label: 'Cancel button in the Spotify Premium notice',
    panel: true,
  },
  'music.spotify-premium-continue': {
    label: 'Got it, continue button in the Spotify Premium notice',
    panel: true,
    persists: true,
  },
  'music.spotify-premium-dont-show': {
    label: "Don't show this again checkbox in the Spotify Premium notice",
    panel: true,
  },
  'flashcards.present-flip': {
    label:
      'Flashcard shown on the board in the Flashcards widget (click to flip)',
  },
  'flashcards.present-previous': {
    label: 'Previous card button in the Flashcards widget on the board',
  },
  'flashcards.present-next': {
    label: 'Next card button in the Flashcards widget on the board',
  },
  'flashcards.present-back': {
    label: 'Back to library button in the Flashcards widget on the board',
  },
  'flashcards.present-mode': {
    label: 'Mode button above the cards in the Flashcards widget on the board',
    perField: true,
    keyPattern: 'flashcards#(flashcards|speak)',
    keyHint: 'flashcards#flashcards is the Flashcards mode button',
  },
  'flashcards.present-settings': {
    label: 'Settings button in the Flashcards widget on the board',
  },
  'flashcards.present-text-smaller': {
    label: 'Smaller text button in the Flashcards widget on the board',
  },
  'flashcards.present-text-larger': {
    label: 'Larger text button in the Flashcards widget on the board',
  },
  'flashcards.present-settings-close': {
    label: 'Close button of the Flashcards settings panel on the board',
    panel: true,
  },
  'flashcards.present-show-first': {
    label: 'Term or Definition option in the Flashcards settings panel',
    perField: true,
    panel: true,
    keyPattern: 'flashcards#(term|definition)',
    keyHint: 'flashcards#term shows the term side first',
  },
  'flashcards.present-shuffle': {
    label: 'Shuffle switch in the Flashcards settings panel',
    panel: true,
  },
  'flashcards.present-speak-attempts': {
    label: 'Attempts per card menu in the Flashcards Speak settings panel',
    panel: true,
  },
  'flashcards.present-speak-example': {
    label:
      'Play the example first switch in the Flashcards Speak settings panel',
    panel: true,
  },
  'flashcards.present-speak-auto-continue': {
    label: 'Move on by itself switch in the Flashcards Speak settings panel',
    panel: true,
  },
  'flashcards.present-speak-hear-it': {
    label: 'Hear it button in Flashcards Speak',
  },
  'flashcards.present-speak-mic': {
    label: 'Speak button in Flashcards Speak',
  },
  'flashcards.present-speak-play-my-try': {
    label: 'Play your recording button in Flashcards Speak',
  },
  'flashcards.present-speak-try-again': {
    label: 'Try again button in Flashcards Speak',
  },
  'flashcards.present-speak-continue': {
    label: 'Continue button in Flashcards Speak',
  },
  'flashcards.present-speak-skip': {
    label: 'Skip button in Flashcards Speak',
  },
  'flashcards.present-speak-allow-mic': {
    label: 'Allow mic button in Flashcards Speak',
  },
  'flashcards.present-speak-mic-check-done': {
    label: 'Done button in the Flashcards Speak mic check',
  },
  'flashcards.public-link': {
    label: 'Share link box in the flashcard Share dialog',
    perWidgetType: true,
    panel: true,
  },
  'flashcards.embed-code': {
    label: 'Embed code box in the flashcard Share dialog',
    perWidgetType: true,
    panel: true,
  },
  'student.video-activity.period-option': {
    label: 'Class option on the student Video Activity class picker',
  },
  'student.video-activity.period-back': {
    label: 'Go Back button on the student Video Activity class picker',
  },
  'student.video-activity.pin': {
    label: 'PIN box on the student Video Activity join page',
  },
  'student.video-activity.join': {
    label: 'Join button on the student Video Activity join page',
    persists: true,
  },
  'student.video-activity.answer-option': {
    label: 'Answer choice on a student Video Activity question',
  },
  'student.video-activity.answer-check': {
    label: 'Answer checkbox on a student Video Activity choose-all question',
  },
  'student.video-activity.answer-blank': {
    label: 'Fill in the blank box on a student Video Activity question',
  },
  'student.video-activity.answer-text': {
    label: 'Written answer box on a student Video Activity question',
  },
  'student.video-activity.submit-answer': {
    label: 'Submit Answer button on a student Video Activity question',
    persists: true,
  },
  'student.video-activity.live-submit': {
    label: 'Submit button on a live student Video Activity question',
    persists: true,
  },
  'student.video-activity.note-continue': {
    label: 'Continue button on a student Video Activity note',
  },
  'student.video-activity.resume': {
    label:
      'Resume Activity button after a teacher unlocks a student Video Activity',
  },
  'student.video-activity.tab-warning-return': {
    label:
      'Return to Activity button on the student Video Activity tab warning',
  },
  'student.video-activity.finish': {
    label: 'Finish activity button when a student Video Activity submit failed',
    persists: true,
  },
  'student.video-activity.finish-retry': {
    label: 'Try again button on the student Video Activity finished page',
    persists: true,
  },
  'student.video-activity.back-link': {
    label: 'Back to my assignments link in the student Video Activity',
  },
  'student.video-activity.error-retry': {
    label: 'Try again button on the student Video Activity error page',
  },
  'student.video-activity.play-toggle': {
    label: 'Play and pause button under the student Video Activity video',
  },
  'student.video-activity.captions': {
    label: 'Captions button under the student Video Activity video',
  },
  'student.video-activity.video-retry': {
    label: 'Try again button when the student Video Activity video fails',
  },

  'student.guided-learning.period-option': {
    label: 'Class option on the student Guided Learning class picker',
  },
  'student.guided-learning.change-class': {
    label: 'Change class button on the student Guided Learning start page',
  },
  'student.guided-learning.pin': {
    label: 'PIN box on the student Guided Learning start page',
  },
  'student.guided-learning.start': {
    label: 'Start button on the student Guided Learning start page',
    persists: true,
  },
  'student.guided-learning.done': {
    label: 'Done button in the student Guided Learning player',
    persists: true,
  },
  'student.guided-learning.finished-submit': {
    label: 'Submit button on the student Guided Learning finished card',
    persists: true,
  },
  'student.guided-learning.finished-back': {
    label: 'Back button on the student Guided Learning finished card',
  },
  'student.guided-learning.replay': {
    label: 'Replay button on the student Guided Learning end page',
  },
} as const satisfies Record<string, TourAnchorDef>;

export type TourAnchorId = keyof typeof TOUR_ANCHORS;

export const isTourAnchorId = (id: string): id is TourAnchorId =>
  Object.prototype.hasOwnProperty.call(TOUR_ANCHORS, id);

export * from './tourAttrs.ts';
export * from './tourRefs.ts';

export const tourAnchorRef = (
  id: TourAnchorId,
  widgetType?: string,
  fieldKey?: string
) =>
  fieldKey && widgetType
    ? `${id}:${widgetType}#${fieldKey}`
    : widgetType
      ? `${id}:${widgetType}`
      : id;

export const ROW_WILDCARD = 'row-*';

export const isRowWildcardRef = (ref: string): boolean => {
  const { id, fieldKey } = parseTourAnchorRef(ref);
  if (fieldKey !== ROW_WILDCARD || !isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.rows && !def.destructive;
};

export const anchorPrerequisite = (
  ref: string
): TourAnchorPrerequisite | undefined => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return undefined;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return def.requires;
};

export const isDestructiveAnchor = (ref: string): boolean => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.destructive;
};

export const isPersistsAnchor = (ref: string): boolean => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.persists;
};

export const isSideMenuAnchor = (ref: string): boolean => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.sideMenu;
};

export const isCreatesAnchor = (ref: string): boolean => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.creates;
};

export const isSandboxedAnchor = (ref: string): boolean => {
  const { id } = parseTourAnchorRef(ref);
  if (!isTourAnchorId(id)) return false;
  const def: TourAnchorDef = TOUR_ANCHORS[id];
  return !!def.sandboxed;
};
