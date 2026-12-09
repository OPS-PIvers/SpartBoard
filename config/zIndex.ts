/**
 * Centralized Z-Index Registry
 * Defines the vertical stacking order of the application.
 * Used in tailwind.config.js for utility classes and in components for inline styles.
 */

export const Z_INDEX = {
  // Base layers
  base: 0,
  decorator: 10,
  content: 20,
  controls: 30,
  itemDragging: 50, // Generic item being dragged (e.g. list items, sortables)

  // Widget internal layers
  stickerControl: 50, // Sticker controls (above sticker content)
  widgetResize: 60, // Resize handles (above widget content)
  widgetInternalOverlay: 60, // Overlays inside a widget (e.g. modals)
  widgetControl: 70, // Widget controls like restore FAB
  dropdown: 110, // Local dropdowns within widgets (must be > widget base)

  // Widget layers
  widget: 100, // Standard widget level (DraggableWindow uses this as base + widget.z)
  widgetDrag: 500, // Widget being dragged
  maximized: 10500, // Maximized widget

  // System UI layers
  dock: 1000, // Dock bar
  dockDragging: 1100, // Dock item being dragged
  sidebar: 1200, // Sidebar
  header: 1300, // Top navigation/header

  // Overlay layers
  backdrop: 9900, // Dimmed backgrounds
  overlay: 9910, // Full-screen overlays (e.g. DrawingWidget)
  confirmOverlay: 9950, // Confirmation dialogs within widgets
  annotationSurface: 9960, // Ink layer beside the zoom surface, above fixed chrome
  annotationChromeLift: 9965, // Dock/Sidebar/FAB raised over the ink layer while annotating
  annotationChrome: 9970, // Annotation toolbar / text editor (above the ink layer)
  shareChip: 9975, // Live-share status chip (board chrome; under the drawer and every full page)
  bellReminder: 9976, // Bell reminder corner card (board chrome; under the drawer and every modal)
  drawer: 9980, // Widget settings drawer (above annotation chrome, below every modal)
  widgetActionBar: 9981, // A widget's own floating action bar (MiniApp, Embed), just under the widget toolbar
  toolMenu: 9982, // Widget floating toolbar: above board chrome, below every full-screen overlay
  announcementOverlay: 9985, // Windowed announcements
  announcementMaximized: 9990, // Maximized announcements
  snapPreview: 9998, // Drag-to-edge visual preview
  systemBanner: 9999, // System-level persistent banners (e.g. Disconnect)
  modal: 10000, // Standard Modals (e.g. Settings, Reports)
  modalContent: 10001, // Content within modals (dropdowns etc)
  modalNested: 10100, // Modals on top of modals (e.g. Drive Picker, Library)
  modalNestedContent: 10110, // Content within nested modals
  modalDeep: 10200, // Modals on top of nested modals (e.g. Routine Editor)
  modalDeepContent: 10210, // Content within deep modals

  // Floating/Pop-up layers
  popover: 11000, // Popovers, Menus attached to elements
  popoverMenu: 12010, // Menus opened from a popover-level surface (e.g. Notes toolbar); must clear toolMenu
  tooltip: 13000, // Tooltips
  tour: 13500, // Live tour dim (above the expanded dock; below toasts and dialogs)
  tourLift: 13510, // Dock lifted above the tour dim while a step targets it
  tourCallout: 13520, // Live tour callout, ring and dialogs (above a lifted dock)
  tourCursor: 13530, // Live tour demo cursor
  toast: 14000, // Toast notifications
  dialog: 15000, // Custom alert/confirm/prompt dialogs (above toasts)
  dialogMenu: 15010, // Menus opened from inside a dialog-level surface (e.g. the Assign stepper on a maximized widget)
  groupReminder: 15400, // Pull-out group reminder cards, above boards and dialogs, below the Google Picker
  googlePickerBackdrop: 15500, // Google Picker's own backdrop (above every modal layer)
  googlePicker: 15510, // Google Picker dialog (above its backdrop)

  // Critical layers
  critical: 20000, // Overlays that must block everything (e.g. Dock expanded, Critical Errors)
  mathKeyboard: 20100, // MathLive on-screen math keyboard, above every modal and the dock
  mathKeyboardPopup: 20110, // MathLive key variants popup (its scrim), above the math keyboard
  quizLockOverlay: 20200, // Student lock covers (tab switch, unlock, fullscreen, pop out), above the math keyboard
  quizLockTop: 20210, // Handed-off cover, above the other student lock covers
  viewAsBanner: 20500, // Super admin View as banner, never covered
  cursor: 21000, // Custom cursors
} as const;

export type ZIndexLayer = keyof typeof Z_INDEX;
