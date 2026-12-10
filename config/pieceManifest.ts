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

export const TEXT_LINK_TONES = [
  'neutral',
  'brand',
  'quiet',
  'muted',
  'danger-hover',
  'active',
] as const;
export const TEXT_LINK_SIZES = ['xxs', 'xs', 'sm'] as const;
export const SECTION_LABEL_SIZES = [
  'micro',
  'mini',
  'xxs',
  'xs',
  'sm',
] as const;
export const SECTION_LABEL_TONES = [
  'muted',
  'strong',
  'faint',
  'secondary',
  'ink',
  'inherit',
  'onDark',
  'onDarkStrong',
  'onDarkMid',
  'onDarkDim',
  'onDarkFaint',
  'onDarkSlate',
  'onDarkBright',
  'onDarkCyan',
  'rose',
  'white',
  'brand',
  'brandSoft',
  'brandDark',
  'gray',
  'brandRed',
  'success',
  'warn',
  'danger',
] as const;

export const BUTTON_VARIANTS = [
  'primary',
  'secondary',
  'success',
  'danger',
  'ghost-danger',
  'ghost',
  'hero',
  'dark',
  'outline',
  'quiet',
  'danger-solid',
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
        options: ['xs', ...SIZES_SM_LG, 'icon'],
      },
      {
        name: 'shape',
        label: 'Shape',
        kind: 'choice',
        options: ['default', 'pill', 'square', 'xl'],
      },
      {
        name: 'textCase',
        label: 'Text case',
        kind: 'choice',
        options: ['caps', 'sentence'],
      },
      { name: 'fullWidth', label: 'Full width', kind: 'boolean' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'isLoading', label: 'Loading', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      children: 'Save',
      variant: 'primary',
      size: 'md',
      shape: 'default',
      textCase: 'caps',
      fullWidth: false,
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
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['default', 'xxs', 'touch'],
        optionLabels: ['Default', 'Small caps', 'Large tap target'],
      },
      {
        name: 'tone',
        label: 'Surface',
        kind: 'choice',
        options: ['light', 'onDark', 'dark'],
        optionLabels: ['Light', 'Colored header', 'Dark'],
      },
    ],
    defaults: {
      options: 'Day\nWeek\nMonth',
      value: 'Day',
      fullWidth: false,
      size: 'default',
      tone: 'light',
    },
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
  TextField: {
    label: 'Text field',
    file: 'components/common/TextField.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'placeholder', label: 'Placeholder', kind: 'text' },
      { name: 'value', label: 'Text', kind: 'text' },
      { name: 'hint', label: 'Hint', kind: 'text' },
      { name: 'error', label: 'Error', kind: 'text' },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['xs', 'sm', 'md', 'lg'],
      },
      {
        name: 'variant',
        label: 'Look',
        kind: 'choice',
        options: ['boxed', 'inline', 'mono'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: '',
      placeholder: 'Type here',
      value: '',
      hint: '',
      error: '',
      size: 'md',
      variant: 'boxed',
      disabled: false,
    },
    size: { w: 240, h: 40 },
  },
  TextAreaField: {
    label: 'Text area',
    file: 'components/common/TextField.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'placeholder', label: 'Placeholder', kind: 'text' },
      { name: 'value', label: 'Text', kind: 'text' },
      { name: 'hint', label: 'Hint', kind: 'text' },
      { name: 'error', label: 'Error', kind: 'text' },
      { name: 'rows', label: 'Rows', kind: 'number', min: 1, max: 12 },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['xs', 'sm', 'md', 'lg'],
      },
      {
        name: 'variant',
        label: 'Look',
        kind: 'choice',
        options: ['boxed', 'inline', 'mono'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: '',
      placeholder: 'Type here',
      value: '',
      hint: '',
      error: '',
      rows: 3,
      size: 'md',
      variant: 'boxed',
      disabled: false,
    },
    size: { w: 240, h: 90 },
  },
  NumberField: {
    label: 'Number field',
    file: 'components/common/TextField.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'value', label: 'Number', kind: 'number', min: 0, max: 9999 },
      { name: 'min', label: 'Smallest', kind: 'number', min: 0, max: 9999 },
      { name: 'max', label: 'Largest', kind: 'number', min: 0, max: 9999 },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['xs', 'sm', 'md', 'lg'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: '',
      value: 5,
      min: 0,
      max: 100,
      size: 'md',
      disabled: false,
    },
    size: { w: 96, h: 40 },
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
  SectionLabel: {
    label: 'Section label',
    file: 'components/common/SectionLabel.tsx',
    props: [
      { name: 'children', label: 'Text', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: SECTION_LABEL_SIZES,
      },
      {
        name: 'weight',
        label: 'Weight',
        kind: 'choice',
        options: ['semibold', 'bold', 'black'],
      },
      {
        name: 'tracking',
        label: 'Spacing',
        kind: 'choice',
        options: ['wide', 'wider', 'widest'],
      },
      {
        name: 'tone',
        label: 'Color',
        kind: 'choice',
        options: SECTION_LABEL_TONES,
        optionLabels: [
          'Gray',
          'Dark gray',
          'Light gray',
          'Mid gray',
          'Darkest gray',
          'Inherited',
          'On dark',
          'On dark, strong',
          'On dark, 70%',
          'On dark, 50%',
          'On dark, 40%',
          'On dark, slate',
          'On dark, bright',
          'On dark, cyan',
          'Rose',
          'White',
          'Blue',
          'Soft blue',
          'Dark blue',
          'Brand gray',
          'Brand red',
          'Green',
          'Amber',
          'Red',
        ],
      },
    ],
    defaults: {
      children: 'Section',
      icon: null,
      size: 'xxs',
      weight: 'bold',
      tracking: 'widest',
      tone: 'muted',
    },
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
  StudentNameList: {
    label: 'Student names',
    file: 'components/common/StudentNameList.tsx',
    props: [{ name: 'names', label: 'Names', kind: 'list' }],
    defaults: {
      names:
        'Aasheim, Alexander\nAlbers, Nicholas\nAllen, Elyn\nDarsow, Colton\nFlanagan, Thomas\nFox, Carter\nHaley, Ivy\nHallen, Jocie',
    },
    size: { w: 480, h: 96 },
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
      { name: 'description', label: 'Description', kind: 'text' },
      { name: 'indeterminate', label: 'Mixed', kind: 'boolean' },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: ['sm', 'md'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      checked: true,
      label: 'Show names',
      description: '',
      indeterminate: false,
      size: 'md',
      disabled: false,
    },
    size: { w: 140, h: 24 },
    hug: true,
  },
  OverflowMenuPanel: {
    label: 'Menu',
    file: 'components/common/OverflowMenu.tsx',
    props: [
      // "Pencil: Edit" adds an icon; a row ending " *" is checked, " !" is red and " >" opens a side menu.
      { name: 'rows', label: 'Rows', kind: 'list' },
      {
        name: 'look',
        label: 'Look',
        kind: 'choice',
        options: ['default', 'help'],
      },
    ],
    defaults: {
      rows: 'Pencil: Edit\nCopy: Duplicate\nFolderInput: Move to folder >\nTrash: Delete !',
      look: 'default',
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
  EditableHeaderTitle: {
    label: 'Title with pencil',
    file: 'components/common/EditableHeaderTitle.tsx',
    props: [
      { name: 'value', label: 'Title', kind: 'text' },
      { name: 'placeholder', label: 'Placeholder', kind: 'text' },
      { name: 'onAccent', label: 'On a colored header', kind: 'boolean' },
      { name: 'readOnly', label: 'Read only', kind: 'boolean' },
    ],
    defaults: {
      value: 'OMS MCA Practice',
      placeholder: 'Quiz title',
      onAccent: false,
      readOnly: false,
    },
    size: { w: 240, h: 32 },
  },
  EditorTabs: {
    label: 'Tabs',
    file: 'components/common/EditorTabs.tsx',
    props: [
      { name: 'tabs', label: 'Tabs', kind: 'list' },
      { name: 'value', label: 'Selected', kind: 'text' },
      {
        name: 'variant',
        label: 'Style',
        kind: 'choice',
        options: ['filled', 'underline', 'side'],
        optionLabels: ['Filled', 'Underline', 'Side nav'],
      },
      {
        name: 'tone',
        label: 'Surface',
        kind: 'choice',
        options: ['light', 'onDark'],
        optionLabels: ['Light', 'Colored header'],
      },
    ],
    defaults: {
      tabs: 'Questions\nStimuli\nLanguages',
      value: 'Questions',
      variant: 'filled',
      tone: 'light',
    },
    size: { w: 340, h: 44 },
  },
  SegmentedTabs: {
    label: 'Library tabs',
    file: 'components/common/sessionViews/SegmentedTabs.tsx',
    props: [
      { name: 'tabs', label: 'Tabs', kind: 'list' },
      { name: 'value', label: 'Selected', kind: 'text' },
      { name: 'onDark', label: 'On a colored header', kind: 'boolean' },
    ],
    defaults: {
      tabs: 'Library\nAssigned\nArchive',
      value: 'Library',
      onDark: false,
    },
    size: { w: 280, h: 40 },
    hug: true,
  },
  AiActionButton: {
    label: 'AI button',
    file: 'components/common/AiActionButton.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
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
        options: ['outline', 'solid'],
      },
      { name: 'busy', label: 'Working', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      children: 'Draft with AI',
      size: 'xs',
      variant: 'outline',
      busy: false,
      disabled: false,
    },
    size: { w: 112, h: 26 },
    hug: true,
  },
  SplitButton: {
    label: 'Split button',
    file: 'components/common/SplitButton.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      // "Heading: Section" adds an icon; a row ending " !" is disabled.
      { name: 'items', label: 'Menu rows', kind: 'list' },
      { name: 'open', label: 'Menu open', kind: 'boolean' },
    ],
    defaults: {
      label: 'Add',
      icon: 'Plus',
      items:
        'Plus: Blank question\nHeading: Section\nShuffle: From question bank',
      open: false,
    },
    size: { w: 84, h: 26 },
    hug: true,
  },
  AddLink: {
    label: 'Add link',
    file: 'components/common/AddLink.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: { children: 'Also accept', disabled: false },
    size: { w: 96, h: 18 },
    hug: true,
  },
  TextLinkButton: {
    label: 'Text button',
    file: 'components/common/TextLinkButton.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
      {
        name: 'tone',
        label: 'Tone',
        kind: 'choice',
        options: TEXT_LINK_TONES,
      },
      {
        name: 'size',
        label: 'Size',
        kind: 'choice',
        options: TEXT_LINK_SIZES,
      },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'underline', label: 'Underline on hover', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      children: 'Clear',
      tone: 'danger-hover',
      size: 'xs',
      icon: null,
      underline: false,
      disabled: false,
    },
    size: { w: 36, h: 18 },
    hug: true,
  },
  ToolToggleLink: {
    label: 'Tool switch',
    file: 'components/common/ToolToggleLink.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'on', label: 'On', kind: 'boolean' },
    ],
    defaults: { children: 'Math', icon: 'Sigma', on: false },
    size: { w: 56, h: 18 },
    hug: true,
  },
  MetaSelect: {
    label: 'Dropdown value',
    file: 'components/common/MetaField.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'options', label: 'Options', kind: 'list' },
      { name: 'value', label: 'Selected', kind: 'text' },
      { name: 'inline', label: 'Label beside value', kind: 'boolean' },
    ],
    defaults: {
      label: 'DOK',
      options: 'None\n1\n2\n3\n4',
      value: '2',
      inline: true,
    },
    size: { w: 120, h: 32 },
  },
  FolderSelectField: {
    label: 'Folder button',
    file: 'components/common/library/FolderSelectField.tsx',
    props: [
      { name: 'value', label: 'Folder', kind: 'text' },
      { name: 'label', label: 'Label', kind: 'text' },
      {
        name: 'variant',
        label: 'Style',
        kind: 'choice',
        options: ['header', 'field'],
        optionLabels: ['Header button', 'Labeled field'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      value: 'Samples',
      label: 'Folder',
      variant: 'header',
      disabled: false,
    },
    size: { w: 140, h: 34 },
  },
  ToggleRow: {
    label: 'Toggle row',
    file: 'components/common/ToggleRow.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'hint', label: 'Hint', kind: 'text' },
      { name: 'checked', label: 'On', kind: 'boolean' },
      { name: 'compact', label: 'Compact', kind: 'boolean' },
      {
        name: 'layout',
        label: 'Layout',
        kind: 'choice',
        options: ['row', 'inline'],
      },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: 'Shuffle questions',
      hint: '',
      checked: true,
      compact: false,
      layout: 'row',
      disabled: false,
    },
    size: { w: 320, h: 44 },
  },
  CollapsibleSection: {
    label: 'Collapsible section',
    file: 'components/common/library/CollapsibleSection.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'summary', label: 'Summary', kind: 'text' },
      { name: 'children', label: 'Text inside', kind: 'text' },
      { name: 'defaultOpen', label: 'Open', kind: 'boolean' },
    ],
    defaults: {
      label: 'Advanced',
      icon: 'Settings2',
      summary: '2 on',
      children: 'Settings go here.',
      defaultOpen: true,
    },
    size: { w: 320, h: 96 },
  },
  StatTile: {
    label: 'Stat tile',
    file: 'components/common/sessionViews/StatTile.tsx',
    props: [
      { name: 'value', label: 'Value', kind: 'text' },
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      {
        name: 'tone',
        label: 'Color',
        kind: 'choice',
        options: ['blue', 'amber', 'green', 'violet'],
      },
      { name: 'selected', label: 'Selected', kind: 'boolean' },
    ],
    defaults: {
      value: '24',
      label: 'Submitted',
      icon: 'CheckCircle2',
      tone: 'green',
      selected: false,
    },
    size: { w: 140, h: 80 },
  },
  ScorePill: {
    label: 'Score pill',
    file: 'components/common/sessionViews/ScorePill.tsx',
    props: [
      {
        name: 'score',
        label: 'Score (percent)',
        kind: 'number',
        min: 0,
        max: 100,
      },
      {
        name: 'display',
        label: 'Show as',
        kind: 'choice',
        options: ['percent', 'count', 'points'],
      },
      {
        name: 'count',
        label: 'Right answers',
        kind: 'number',
        min: 0,
        max: 100,
      },
      { name: 'total', label: 'Out of', kind: 'number', min: 1, max: 100 },
    ],
    defaults: { score: 85, display: 'percent', count: 17, total: 20 },
    size: { w: 64, h: 28 },
    hug: true,
  },
  SessionBadge: {
    label: 'Status badge, scaled',
    file: 'components/common/sessionViews/SessionBadge.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      {
        name: 'tone',
        label: 'Color',
        kind: 'choice',
        options: ['success', 'warn', 'info', 'neutral', 'danger'],
      },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'dot', label: 'Dot', kind: 'boolean' },
    ],
    defaults: { label: 'Submitted', tone: 'success', icon: null, dot: true },
    size: { w: 96, h: 24 },
    hug: true,
  },
  StatusBadge: {
    label: 'Status badge',
    file: 'components/common/StatusBadge.tsx',
    props: [
      { name: 'children', label: 'Label', kind: 'text' },
      {
        name: 'tone',
        label: 'Color',
        kind: 'choice',
        options: ['success', 'warn', 'info', 'neutral', 'danger'],
      },
      {
        name: 'shape',
        label: 'Shape',
        kind: 'choice',
        options: ['pill', 'tag'],
      },
      { name: 'size', label: 'Size', kind: 'choice', options: ['xxs', 'xs'] },
      { name: 'uppercase', label: 'Capitals', kind: 'boolean' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      { name: 'dot', label: 'Dot', kind: 'boolean' },
      { name: 'solid', label: 'Filled', kind: 'boolean' },
      { name: 'count', label: 'Number badge', kind: 'boolean' },
    ],
    defaults: {
      children: 'Submitted',
      tone: 'success',
      shape: 'pill',
      size: 'xxs',
      uppercase: true,
      icon: null,
      dot: false,
      solid: false,
      count: false,
    },
    size: { w: 96, h: 22 },
    hug: true,
  },
  ViewCountBadge: {
    label: 'View count',
    file: 'components/common/library/ViewCountBadge.tsx',
    props: [
      { name: 'count', label: 'Views', kind: 'number', min: 0, max: 9999 },
    ],
    defaults: { count: 12 },
    size: { w: 56, h: 20 },
    hug: true,
  },
  ActionButton: {
    label: 'Session button',
    file: 'components/common/sessionViews/ActionButton.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'icon', label: 'Icon', kind: 'icon' },
      {
        name: 'variant',
        label: 'Variant',
        kind: 'choice',
        options: ['primary', 'secondary', 'danger'],
      },
      { name: 'active', label: 'Active', kind: 'boolean' },
      { name: 'loading', label: 'Loading', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: 'End',
      icon: 'Square',
      variant: 'primary',
      active: false,
      loading: false,
      disabled: false,
    },
    size: { w: 80, h: 34 },
    hug: true,
  },
  StepToggleRow: {
    label: 'Assign setting row',
    file: 'components/common/library/assignStepper/QuizStepRows.tsx',
    props: [
      { name: 'label', label: 'Label', kind: 'text' },
      { name: 'hint', label: 'Hint', kind: 'text' },
      { name: 'checked', label: 'On', kind: 'boolean' },
      { name: 'sub', label: 'Indented', kind: 'boolean' },
      { name: 'disabled', label: 'Disabled', kind: 'boolean' },
    ],
    defaults: {
      label: 'Show score at the end',
      hint: '',
      checked: true,
      sub: false,
      disabled: false,
    },
    size: { w: 360, h: 40 },
  },
  StepNumberField: {
    label: 'Number field',
    file: 'components/common/library/assignStepper/QuizStepRows.tsx',
    props: [
      { name: 'value', label: 'Value', kind: 'number', min: 0, max: 999 },
      { name: 'unit', label: 'Unit', kind: 'text' },
    ],
    defaults: { value: 30, unit: 'min' },
    size: { w: 110, h: 34 },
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
  AnnotationPopover: 'Floats over a live text selection or highlight.',
  PopOutToggleButton: 'Moves a live dialog into another browser window.',
  PoppedOutNotice: 'Shown only while a dialog sits in another browser window.',
  FieldShell: 'The label and hint wrapper TextField and its siblings draw.',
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
  MenuPanel: 'The Menu piece draws it.',
  MenuRow: 'The Menu piece draws it.',
  MenuRowContent: 'The Menu piece draws it.',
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
  MetaChevron: 'The chevron inside Dropdown value.',
  MetaItem: 'The label row of Dropdown value.',
  DictateButton: 'Calls speech or AI services.',
  TidyUpButton: 'Calls speech or AI services.',
  TidyUpPreview: 'Needs an AI tidy-up result.',
  TidyUpNotice: 'Needs an AI tidy-up result.',
  FileSourceButtons: 'Opens the device, Drive or link pickers.',
  UrlAddRow: 'Opens the device, Drive or link pickers.',
  ImagePicker: 'Opens the device and Drive pickers.',
  PointField: 'Part of the Assign availability section.',
  OpenEndedField: 'Part of the Assign availability section.',
  SpecRows: 'Part of the Assign availability section.',
  AssignAvailabilitySection:
    'A whole Assign settings section bound to its assignment.',
  AssignModal: 'A whole dialog.',
  TagPrompt: 'Part of the Assign period access section.',
  AssignStudentPicker: 'Reads the teacher rosters.',
  AssignTargetingSection:
    'A whole Assign settings section bound to its assignment.',
  AssignmentArchiveCard: 'Needs a saved assignment.',
  AssignmentClassNames: 'Reads the teacher rosters.',
  AssignmentClassesModal: 'A whole dialog.',
  AttemptLimitRow:
    'An Assign setting row bound to its assignment; use Assign setting row.',
  SectionHeader:
    'A heading inside the Assign settings group; use Settings label.',
  AssignmentSettingsToggleGroup:
    'A whole Assign settings section bound to its assignment.',
  BulkActionBar: 'Library toolbar bound to the library selection.',
  DeleteFolderDialog: 'A whole dialog.',
  FolderColorPicker: "Reads the teacher's library folders.",
  FolderNameInput: "Reads the teacher's library folders.",
  FolderPickerPopover: "Reads the teacher's library folders.",
  FolderSidebar: "Reads the teacher's library folders.",
  FolderTree: "Reads the teacher's library folders.",
  FolderRowButton: "Reads the teacher's library folders.",
  FolderViewHeader: "Reads the teacher's library folders.",
  LibraryDndContext: 'Drag and drop context, renders no box.',
  LibraryGrid: 'A whole library page layout.',
  LibraryItemCard: 'A library row bound to a saved item.',
  LibraryRowSubtitle: 'A library row bound to a saved item.',
  LibrarySelectToggle: 'A library row bound to a saved item.',
  LibraryShell: 'A whole library page layout.',
  LibraryToolbar: 'Library toolbar bound to the library selection.',
  OverrideEditorRow: 'Needs a quiz question to override.',
  PickedStudentGroups: 'Reads the teacher rosters.',
  PublishInProgressDialog: 'A whole dialog.',
  PublishScoresModal: 'A whole dialog.',
  QuizAssignSettingsInline:
    'A whole Assign settings section bound to its assignment.',
  QuizBehaviorSettingsPanel:
    'A whole Assign settings section bound to its assignment.',
  QuizTimeLimitRow:
    'An Assign setting row bound to its assignment; use Assign setting row.',
  ResultsProtectionFieldset:
    'A whole Assign settings section bound to its assignment.',
  StudentVersionEditor: 'A whole editor bound to a quiz.',
  StudentVersionDialog: 'A whole dialog.',
  TabWarningThresholdRow:
    'An Assign setting row bound to its assignment; use Assign setting row.',
  TabAwayLimitRow:
    'An Assign setting row bound to its assignment; use Assign setting row.',
  ViewOnlyShareModal: 'A whole dialog.',
  AssignAudienceSwitch: 'Part of the Assign stepper, bound to its draft.',
  AssignOpenNotice: 'Part of the Assign stepper, bound to its draft.',
  AssignStep: 'Part of the Assign stepper, bound to its draft.',
  AssignStepper: 'Part of the Assign stepper, bound to its draft.',
  AssignTopSwitch: 'Part of the Assign stepper, bound to its draft.',
  AssignWhenStep: 'Part of the Assign stepper, bound to its draft.',
  ClassChecklist: 'Reads the teacher rosters.',
  FlashcardsCardsStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  FlashcardsCheckStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  FlashcardsSpeakRules:
    'A whole Assign step bound to its draft; use Assign setting row.',
  FlashcardsSpeakStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  FlashcardsStudyStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  InlineAssignStepBodies: 'Part of the Assign stepper, bound to its draft.',
  InlineVideoRuleBodies: 'Part of the Assign stepper, bound to its draft.',
  ModificationRow: 'Needs the class modification groups.',
  ModificationGroupsStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  ModificationsList: 'Needs the class modification groups.',
  ModificationsView: 'Needs the class modification groups.',
  ModificationsLink: 'Needs the class modification groups.',
  QuestionsMenu: 'Needs the quiz questions.',
  QuizAttemptsStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  QuizFeedbackStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  HandRaiseRow:
    'An Assign setting row bound to its draft; use Assign setting row.',
  ReadAloudRow:
    'An Assign setting row bound to its draft; use Assign setting row.',
  FocusModeRows:
    'An Assign setting row bound to its draft; use Assign setting row.',
  BlockCopyPasteRow:
    'An Assign setting row bound to its draft; use Assign setting row.',
  QuizIntegrityStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  StepRowLabel: 'A part of Assign setting row.',
  StepRow: 'A part of Assign setting row.',
  StepSubRows: 'A part of Assign setting row.',
  StepSegmented: 'A part of Assign setting row.',
  SharingStep: 'Part of the Assign stepper, bound to its draft.',
  StudentPickMenu: 'Reads the teacher rosters.',
  SupportsEditor: 'Needs the class modification groups.',
  AccommodationLanguageSelect:
    'A part of the accommodations rows; use them instead.',
  VideoAssignStepper: 'Part of the Assign stepper, bound to its draft.',
  VideoAttemptsStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  VideoPlaybackStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  VideoIntegrityStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  VideoFeedbackStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  WritingRulesStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  WritingIntegrityStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  WrittenAnswersStep:
    'A whole Assign step bound to its draft; use Assign setting row.',
  AssignedCheckbox: 'Needs live assignment data.',
  AssignedBulkBar: 'Needs live assignment data.',
  AssignedChip: 'Needs live assignment data.',
  AssignedClassRow: 'Needs live assignment data.',
  AssignedLeftOpenFlag: 'Needs live assignment data.',
  AssignedList: 'Needs live assignment data.',
  AssignedReopenDialog: 'A whole dialog.',
  AssignedRow: 'Needs live assignment data.',
  AssignedSplit: 'Needs live assignment data.',
  AssignedSplitRows: 'Needs live assignment data.',
  AssignedSplitTab: 'Needs live assignment data.',
  AssignmentMakeUp: 'Needs live assignment data.',
  AssignmentPageViews: 'Needs live assignment data.',
  BellReminderCard: 'Needs live assignment data.',
  HeldStudentsList: 'Needs live assignment data.',
  AssignedHeldStudents: 'Needs live assignment data.',
  HeldStudentsDialog: 'A whole dialog.',
  AssignedHeldDialog: 'A whole dialog.',
  MakeUpDialog: 'A whole dialog.',
  RunAssignedTab: 'Needs live assignment data.',
  AiRetryLink: 'Calls AI import.',
  ImportWizard: 'Calls AI import.',
  SchoologyExportGuide: 'A help page section.',
  TestAndKeyUploader: 'Calls AI import.',
  LaunchedBySubTag: 'Needs a live session.',
  PeriodAccessControls: 'Needs a live session.',
  SessionRow: 'Needs a live session.',
  SessionViewHeader: 'Needs a live session.',
};
