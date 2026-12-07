// Playground Piece manifest (docs/plans/UI_PLAYGROUND.md D17): shared components a Sketch can place, keyed by export name.

/** A prop value a Sketch can store (`ComponentPiece.props` in types/sketch.ts). */
export type PiecePropValue = string | number | boolean | null;

/** How the Piece inspector edits one prop. `list` is several values typed one per line. */
export type PiecePropSpec =
  | { name: string; label: string; kind: 'text' }
  | { name: string; label: string; kind: 'list' }
  | { name: string; label: string; kind: 'boolean' }
  | {
      name: string;
      label: string;
      kind: 'number';
      min: number;
      max: number;
      step?: number;
    }
  | {
      name: string;
      label: string;
      kind: 'choice';
      options: readonly string[];
      /** Shown instead of the raw values, in the same order. */
      optionLabels?: readonly string[];
    }
  /** A lucide-react export name, e.g. `Trash2`. */
  | { name: string; label: string; kind: 'icon' };

export interface PieceManifestEntry {
  /** Display name in the Pieces panel. */
  label: string;
  /** Repo-relative file that exports the component under its manifest key. */
  file: string;
  props: readonly PiecePropSpec[];
  defaults: Readonly<Record<string, PiecePropValue>>;
  /** Size a new Piece lands at, in design pixels. */
  size: { w: number; h: number };
  /** The Piece's box always fits the rendered component, like a real button. */
  hug?: true;
}

export const BUTTON_VARIANTS = [
  'primary',
  'secondary',
  'success',
  'danger',
  'ghost-danger',
  'ghost',
  'hero',
  'dark',
] as const;
export const ICON_BUTTON_VARIANTS = [
  'primary',
  'secondary',
  'ghost',
  'brand-ghost',
  'danger',
  'brand-danger-ghost',
  'glass',
] as const;
const SIZES_SM_LG = ['sm', 'md', 'lg'] as const;

export const PIECE_MANIFEST = {
  Button: {
    label: 'Button',
    file: 'components/common/Button.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
      {
        name: 'variant',
        label: 'Variant',
        kind: 'choice',
        options: BUTTON_VARIANTS,
      },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: [...SIZES_SM_LG, 'icon'],
      },
      {
        name: 'shape',
        label: 'Shape',
        kind: 'choice',
        options: ['default', 'pill', 'square'],
      },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'isLoading', label: 'Loading', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      children: 'Save',
      variant: 'primary',
      size: 'md',
      shape: 'default',
      icon: null,
      isLoading: false,
      disabled: false,
    },
    size: { w: 62, h: 30 },
    hug: true,
  },
  IconButton: {
    label: 'Icon button',
    file: 'components/common/IconButton.tsx',
    props: [
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'label', label: 'Label', kind: 'text' },
      {
        name: 'variant',
        label: 'Variant',
        kind: 'choice',
        options: ICON_BUTTON_VARIANTS,
      },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: [...SIZES_SM_LG, 'xl'],
      },
      {
        name: 'shape',
        label: 'Shape',
        kind: 'choice',
        options: ['circle', 'square'],
      },
      { name: 'active', label: 'Active', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      icon: 'Settings',
      label: 'Settings',
      variant: 'ghost',
      size: 'md',
      shape: 'circle',
      active: false,
      disabled: false,
    },
    size: { w: 40, h: 40 },
    hug: true,
  },
  Toggle: {
    label: 'Toggle',
    file: 'components/common/Toggle.tsx',
    props: [
      { name: 'checked', label: 'On', kind: 'boolean' },
      { name: 'label', label: 'Label', kind: 'text' },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['xs', 'sm', 'md'],
      },
      {
        name: 'variant',
        label: 'Variant',
        kind: 'choice',
        options: ['standard', 'transparent'],
      },
      { name: 'showLabels', label: 'On and off words', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      checked: true,
      label: 'Show names',
      size: 'md',
      variant: 'standard',
      showLabels: true,
      disabled: false,
    },
    size: { w: 44, h: 24 },
    hug: true,
  },
  SegmentedControl: {
    label: 'Segmented control',
    file: 'components/common/SegmentedControl.tsx',
    props: [
      { name: 'options', label: 'Options', kind: 'list' },
      { name: 'value', label: 'Selected', kind: 'text' },
      { name: 'fullWidth', label: 'Full width', kind: 'boolean' },
    ],
    defaults: { options: 'Day\nWeek\nMonth', value: 'Day', fullWidth: false },
    size: { w: 200, h: 40 },
  },
  Card: {
    label: 'Card',
    file: 'components/common/Card.tsx',
    props: [
      { name: 'children', label: 'Text', kind: 'text' },
      {
        name: 'padding',
        label: 'Padding',
        kind: 'choice',
        options: ['none', 'sm', 'md', 'lg'],
      },
      {
        name: 'rounded',
        label: 'Corners',
        kind: 'choice',
        options: ['none', 'md', 'lg', 'xl', '2xl', '3xl'],
      },
      {
        name: 'shadow',
        label: 'Shadow',
        kind: 'choice',
        options: ['none', 'sm', 'md', 'lg', 'xl', '2xl'],
      },
    ],
    defaults: { children: '', padding: 'md', rounded: '2xl', shadow: 'sm' },
    size: { w: 240, h: 140 },
  },
  SearchField: {
    label: 'Search field',
    file: 'components/common/SearchField.tsx',
    props: [
      { name: 'placeholder', label: 'Placeholder', kind: 'text' },
      { name: 'value', label: 'Text', kind: 'text' },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['sm', 'md', 'scaled'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      placeholder: 'Search',
      value: '',
      size: 'md',
      disabled: false,
    },
    size: { w: 240, h: 40 },
  },
  SettingsLabel: {
    label: 'Settings label',
    file: 'components/common/SettingsLabel.tsx',
    props: [
      { name: 'children', label: 'Text', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
    ],
    defaults: { children: 'Font', icon: null },
    size: { w: 160, h: 24 },
  },
  ScaledEmptyState: {
    label: 'Empty state',
    file: 'components/common/ScaledEmptyState.tsx',
    props: [
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'title', label: 'Title', kind: 'text' },
      { name: 'subtitle', label: 'Subtitle', kind: 'text' },
    ],
    defaults: {
      icon: 'Inbox',
      title: 'No students yet',
      subtitle: 'Students appear here once they open it.',
    },
    size: { w: 280, h: 200 },
  },
  ModalHeader: {
    label: 'Dialog header',
    file: 'components/common/ModalHeader.tsx',
    props: [
      { name: 'title', label: 'Title', kind: 'text' },
      { name: 'eyebrow', label: 'Small heading', kind: 'text' },
      { name: 'subtitle', label: 'Subtitle', kind: 'text' },
      {
        name: 'accent',
        label: 'Color',
        kind: 'choice',
        // '' is brand blue; the rest are LIBRARY_HEADER_ACCENTS.
        options: [
          '',
          '#047857',
          '#b45309',
          '#be185d',
          '#334155',
          '#c2410c',
          '#b91c1c',
          '#0369a1',
          '#854d0e',
          '#0e7490',
        ],
        optionLabels: [
          'Brand blue',
          'Quiz',
          'Guided Learning',
          'Flashcards',
          'Mini Apps',
          'Activity Wall',
          'Video Activity',
          'Projects',
          'Writing',
          'Review',
        ],
      },
    ],
    defaults: {
      title: 'Assign',
      eyebrow: '',
      subtitle: '',
      accent: '',
    },
    size: { w: 480, h: 64 },
  },
  AnswerDistributionBars: {
    label: 'Answer bars',
    file: 'components/common/AnswerDistributionBars.tsx',
    props: [
      { name: 'rows', label: 'Answers and counts', kind: 'list' },
      { name: 'showCorrect', label: 'Mark correct', kind: 'boolean' },
    ],
    defaults: {
      rows: 'Paris: 14 *\nLyon: 5\nMarseille: 3',
      showCorrect: true,
    },
    size: { w: 280, h: 120 },
  },
  StepSlider: {
    label: 'Step slider',
    file: 'components/common/StepSlider.tsx',
    props: [
      { name: 'steps', label: 'Stops', kind: 'list' },
      { name: 'value', label: 'Selected', kind: 'text' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      steps: 'Small\nMedium\nLarge',
      value: 'Medium',
      disabled: false,
    },
    size: { w: 240, h: 56 },
  },
  FontSelect: {
    label: 'Font picker',
    file: 'components/common/FontSelect.tsx',
    props: [
      { name: 'value', label: 'Font', kind: 'text' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: { value: 'font-sans', disabled: false },
    size: { w: 220, h: 40 },
  },
  FullscreenToggleButton: {
    label: 'Full screen button',
    file: 'components/common/FullscreenToggleButton.tsx',
    props: [
      { name: 'fullscreen', label: 'Full screen', kind: 'boolean' },
      { name: 'onAccent', label: 'On a colored header', kind: 'boolean' },
    ],
    defaults: { fullscreen: false, onAccent: false },
    size: { w: 32, h: 32 },
    hug: true,
  },
  MathText: {
    label: 'Math text',
    file: 'components/common/MathText.tsx',
    props: [
      { name: 'text', label: 'Text', kind: 'text' },
      { name: 'format', label: 'Bold and italic marks', kind: 'boolean' },
    ],
    defaults: { text: 'Solve $x^2 = 9$', format: true },
    size: { w: 200, h: 32 },
  },
  Spinner: {
    label: 'Loader',
    file: 'components/common/Spinner.tsx',
    props: [
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['xs', 'sm', 'md', 'lg'],
      },
    ],
    defaults: { size: 'md' },
    size: { w: 20, h: 20 },
    hug: true,
  },
  Checkbox: {
    label: 'Checkbox',
    file: 'components/common/Checkbox.tsx',
    props: [
      { name: 'checked', label: 'Checked', kind: 'boolean' },
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: { checked: true, label: 'Show names', disabled: false },
    size: { w: 140, h: 24 },
    hug: true,
  },
  OverflowMenuPanel: {
    label: 'Menu',
    file: 'components/common/OverflowMenu.tsx',
    props: [
      // "Pencil: Edit" adds an icon; a row ending " *" is checked, " !" is red and " >" opens a side menu.
      { name: 'rows', label: 'Rows', kind: 'list' },
    ],
    defaults: {
      rows: 'Pencil: Edit\nCopy: Duplicate\nFolderInput: Move to folder >\nTrash: Delete !',
    },
    size: { w: 200, h: 138 },
    hug: true,
  },
  GoogleDriveIcon: {
    label: 'Google Drive icon',
    file: 'components/common/GoogleDriveIcon.tsx',
    props: [],
    defaults: {},
    size: { w: 24, h: 24 },
    hug: true,
  },
} as const satisfies Record<string, PieceManifestEntry>;

export type PieceName = keyof typeof PIECE_MANIFEST;

export const PIECE_NAMES = Object.keys(PIECE_MANIFEST) as PieceName[];

export const isPieceName = (value: string): value is PieceName =>
  Object.hasOwn(PIECE_MANIFEST, value);

/** Whether this component's Piece box always fits the rendered component. */
export const pieceHugs = (value: string): boolean => {
  if (!isPieceName(value)) return false;
  const entry: PieceManifestEntry = PIECE_MANIFEST[value];
  return entry.hug === true;
};

/** Shared components in components/common that are not Pieces, each with the reason. */
export const PIECE_EXEMPTIONS: Readonly<Record<string, string>> = {
  AIGeneratorOverlay: 'Full-screen AI progress overlay, not a layout part.',
  AbsentButton: 'Reads the live roster and absences.',
  AbsentStudentsModal: 'A whole dialog.',
  AccentColorSettings: 'A settings drawer section bound to widget config.',
  ActiveClassChip: 'Reads the board roster.',
  AlignmentGuidesOverlay: 'Board drag overlay.',
  GuideMarks: 'Alignment guide lines drawn during a drag.',
  AnnotationCanvas: 'Board drawing layer.',
  AnonymousJoinBlockedScreen: 'Full student page.',
  AnswerWritingPlayback: 'Needs a recorded writing session.',
  AppPickersSwitch: 'App-wide picker installer, renders nothing.',
  AutosaveIndicator: 'Bound to an editor autosave context.',
  AwayNowChip: 'Needs live student tab data.',
  BadgePopover: 'Needs a live session.',
  ChecklistSelect: 'Its menu is a popover; Unpack keeps it as a box.',
  ChipSelect: 'Wraps a native select with caller options.',
  ColorPresetPicker: 'A settings drawer section bound to widget config.',
  DialogContainer: 'App-wide dialog host.',
  DraggableWindow: 'The widget window; Frames show it as window chrome.',
  DriveDisconnectBanner: 'Reads the Drive connection.',
  DriveFileAttachment: 'Reads a Drive file.',
  DriveImagePicker: 'Opens the Drive picker.',
  DriveOfflineGrantCard: 'Reads the Drive connection.',
  EditableHeaderTitle: 'Bound to a widget title.',
  EditorModalShell: 'A whole dialog.',
  EditorWorkspace: 'A whole editor layout.',
  FloatingPanel: 'Board-level floating panel.',
  FullscreenCover: 'Student page guard.',
  GlassCard: 'The widget window surface; Frames show it as window chrome.',
  GroupBoundingBox: 'Board selection overlay.',
  HandedOffCover: 'Student page guard.',
  ImageLightbox: 'Full-screen viewer.',
  ImportClassSelect: 'Reads the teacher rosters.',
  ImportedPagesPreview: 'Needs imported PDF pages.',
  InputSignalsBadge: 'Needs live student input data.',
  LazyChunkErrorBoundary: 'Error boundary, renders no box.',
  LazyChunkFailedTile: 'Error fallback.',
  LocalProdBanner: 'Developer banner.',
  MagicInput: 'Calls AI generation.',
  Modal: 'A whole dialog.',
  OverflowMenu: 'Its menu is a popover; Unpack keeps it as a box.',
  PageNavRail: 'Full-page left rail; its rows only make sense inside a page.',
  PageNavButton: 'A row of PageNavRail.',
  PageNavSeparator: 'A divider of PageNavRail.',
  PageProtectionGuards: 'Student page guard.',
  PenColorSwatches: 'Bound to the annotation pen.',
  PresentWindow: 'Opens a second window.',
  PreviewOptInList: 'Reads preview access.',
  PromptText: 'Quiz prompt renderer; use Math text.',
  RosterGroupMenuItems: 'Reads the teacher rosters.',
  RosterGroupSelect: 'Reads the teacher rosters.',
  ScalableWidget: 'Widget scaling wrapper.',
  SchoolProfileCard: 'Reads the school profile.',
  SchoolProfileCover: 'Student page guard.',
  SelectClassButton: 'Reads the teacher rosters.',
  ShortLinkRedirect: 'A route.',
  SortableList: 'Drag and drop list wrapper with caller rows.',
  StaffEmailInput: 'Looks up staff accounts.',
  StudentOfflineBanner: 'Student page banner.',
  SurfaceColorSettings: 'A settings drawer section bound to widget config.',
  TabAwayClock: 'Needs live student tab data.',
  TabExitLog: 'Needs live student tab data.',
  TabExitsPopover: 'Needs live student tab data.',
  TabStrikeWarning: 'Student page warning.',
  TabWarningModal: 'A whole dialog.',
  TextSizePresetSettings: 'A settings drawer section bound to widget config.',
  ToastContainer: 'App-wide toast host.',
  TypographySettings: 'A settings drawer section bound to widget config.',
  UniversalStyleSettings: 'A settings drawer section bound to widget config.',
  WidgetAccentScope: 'Context wrapper, renders no box.',
  WidgetAnnotateToolbar: 'Board annotation toolbar.',
  WidgetBackgroundSettings: 'A settings drawer section bound to widget config.',
  WidgetBuildingToggle: 'Reads the admin building config.',
  WidgetTypographySettings: 'A settings drawer section bound to widget config.',
  WidgetWhatsNew: 'Reads the release notes.',
  WidgetWhatsNewButton: 'Reads the release notes.',
  WidgetWhatsNewCard: 'Reads the release notes.',
  WritingPlaybackBadge: 'Needs a recorded writing session.',
  WritingPlayer: 'Needs a recorded writing session.',
  WritingRecord: 'Needs a recorded writing session.',
  WritingRecordView: 'Needs a recorded writing session.',
};
