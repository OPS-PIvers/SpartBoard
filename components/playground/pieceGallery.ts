// The Playground's add panel: every category and the real component variants it offers, each one click or drag from the canvas.
import {
  BarChart3,
  BadgeCheck,
  PanelTop,
  CheckSquare,
  icons,
  CircleDot,
  LayoutPanelTop,
  ListChecks,
  Loader,
  Menu,
  MousePointerClick,
  Pentagon,
  SeparatorHorizontal,
  Shapes,
  Square,
  TextCursorInput,
  ToggleRight,
  Type,
  type LucideIcon,
} from 'lucide-react';
import {
  BUTTON_VARIANTS,
  ICON_BUTTON_VARIANTS,
  TEXT_LINK_TONES,
} from '@/config/pieceManifest';
import type { NewPiece } from './sketchOps';
import type { SketchPiece } from '@/types/sketch';

export interface GalleryTile {
  id: string;
  label: string;
  spec: NewPiece;
  /** Spans the whole panel row, for wide pieces like dialog headers. */
  wide?: boolean;
  /** Drawn on a dark tile, for pieces made for colored headers. */
  dark?: boolean;
}

export type GalleryCategoryId =
  | 'buttons'
  | 'icon-buttons'
  | 'toggles'
  | 'checkboxes'
  | 'dividers'
  | 'cards'
  | 'text'
  | 'icons'
  | 'loaders'
  | 'empty'
  | 'menus'
  | 'fields'
  | 'headers'
  | 'charts'
  | 'shapes'
  | 'tabs'
  | 'badges';

export interface GalleryCategory {
  id: GalleryCategoryId;
  label: string;
  icon: LucideIcon;
  tiles: GalleryTile[];
}

const words = (v: string) => {
  const s = v.replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const LIBRARY_ACCENTS: { color: string; label: string; title: string }[] = [
  { color: '', label: 'Brand blue', title: 'Assign' },
  { color: '#047857', label: 'Quiz', title: 'Assign quiz' },
  { color: '#b45309', label: 'Guided Learning', title: 'Assign activity' },
  { color: '#be185d', label: 'Flashcards', title: 'Assign set' },
  { color: '#334155', label: 'Mini Apps', title: 'Assign app' },
  { color: '#c2410c', label: 'Activity Wall', title: 'Share wall' },
  { color: '#b91c1c', label: 'Video Activity', title: 'Assign activity' },
  { color: '#0369a1', label: 'Projects', title: 'Set up groups' },
  { color: '#0e7490', label: 'Writing', title: 'Assign writing' },
];

const BADGE_TONES = [
  ['success', 'Submitted'],
  ['warn', 'In progress'],
  ['info', 'Assigned'],
  ['neutral', 'Not started'],
  ['danger', 'Missing'],
] as const;

export const GALLERY: GalleryCategory[] = [
  {
    id: 'buttons',
    label: 'Buttons',
    icon: MousePointerClick,
    tiles: [
      ...BUTTON_VARIANTS.map((variant): GalleryTile => ({
        id: `button-${variant}`,
        label: words(variant),
        spec: {
          kind: 'component',
          component: 'Button',
          props: {
            variant,
            children:
              variant === 'hero'
                ? 'Start'
                : variant === 'quiet'
                  ? 'Cancel'
                  : variant === 'danger-solid'
                    ? 'Delete'
                    : variant === 'warning'
                      ? 'Resume'
                      : 'Save',
          },
        },
      })),
      {
        id: 'button-sentence',
        label: 'Sentence case',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { textCase: 'sentence', shape: 'xl', children: 'Save' },
        },
      },
      {
        id: 'button-sentence-outline',
        label: 'Sentence outline',
        spec: {
          kind: 'component',
          component: 'Button',
          props: {
            textCase: 'sentence',
            shape: 'xl',
            variant: 'outline',
            children: 'Close',
          },
        },
      },
      {
        id: 'button-icon',
        label: 'With icon',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { icon: 'Plus', children: 'Add' },
        },
      },
      {
        id: 'button-pill',
        label: 'Pill',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { shape: 'pill', variant: 'secondary' },
        },
      },
      {
        id: 'button-small',
        label: 'Small',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { size: 'sm', variant: 'secondary', children: 'Edit' },
          size: { w: 64, h: 32 },
        },
      },
      {
        id: 'button-large',
        label: 'Large',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { size: 'lg', children: 'Assign' },
          size: { w: 120, h: 48 },
        },
      },
      {
        id: 'button-loading',
        label: 'Loading',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { isLoading: true, children: 'Saving' },
          size: { w: 112, h: 40 },
        },
      },
      {
        id: 'button-disabled',
        label: 'Disabled',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { disabled: true },
        },
      },
      {
        id: 'ai-button',
        label: 'Draft with AI',
        spec: { kind: 'component', component: 'AiActionButton' },
      },
      {
        id: 'ai-button-footer',
        label: 'AI, footer',
        spec: {
          kind: 'component',
          component: 'AiActionButton',
          props: { size: 'md' },
          size: { w: 170, h: 38 },
        },
      },
      {
        id: 'ai-button-solid',
        label: 'AI, solid',
        spec: {
          kind: 'component',
          component: 'AiActionButton',
          props: { variant: 'solid', size: 'md', children: 'Generate' },
          size: { w: 130, h: 36 },
        },
      },
      {
        id: 'split-button',
        label: 'Split button',
        spec: { kind: 'component', component: 'SplitButton' },
      },
      {
        id: 'split-button-open',
        label: 'Split, menu open',
        wide: true,
        spec: {
          kind: 'component',
          component: 'SplitButton',
          props: { open: true },
          size: { w: 230, h: 120 },
        },
      },
      {
        id: 'session-button',
        label: 'Session button',
        spec: { kind: 'component', component: 'ActionButton' },
      },
      {
        id: 'session-button-secondary',
        label: 'Session, secondary',
        spec: {
          kind: 'component',
          component: 'ActionButton',
          props: { variant: 'secondary', label: 'Pause', icon: 'Pause' },
        },
      },
      {
        id: 'add-link',
        label: 'Add link',
        spec: { kind: 'component', component: 'AddLink' },
      },
      ...TEXT_LINK_TONES.filter((tone) => tone !== 'active').map(
        (tone): GalleryTile => ({
          id: `text-button-${tone}`,
          label: `Text button, ${words(tone)}`,
          spec: {
            kind: 'component',
            component: 'TextLinkButton',
            props: { tone, children: words(tone) },
          },
        })
      ),
      {
        id: 'tool-switch-off',
        label: 'Tool switch',
        spec: { kind: 'component', component: 'ToolToggleLink' },
      },
      {
        id: 'tool-switch-on',
        label: 'Tool switch, on',
        spec: {
          kind: 'component',
          component: 'ToolToggleLink',
          props: { on: true },
        },
      },
    ],
  },
  {
    id: 'icon-buttons',
    label: 'Icon buttons',
    icon: CircleDot,
    tiles: [
      ...ICON_BUTTON_VARIANTS.map((variant): GalleryTile => ({
        id: `icon-button-${variant}`,
        label: words(variant),
        dark: variant === 'glass',
        spec: {
          kind: 'component',
          component: 'IconButton',
          props: {
            variant,
            icon: variant.includes('danger') ? 'Trash' : 'Settings',
            label: variant.includes('danger') ? 'Delete' : 'Settings',
          },
        },
      })),
      {
        id: 'icon-button-square',
        label: 'Square',
        spec: {
          kind: 'component',
          component: 'IconButton',
          props: { shape: 'square', variant: 'secondary', icon: 'Pencil' },
        },
      },
      {
        id: 'icon-button-active',
        label: 'Selected',
        spec: {
          kind: 'component',
          component: 'IconButton',
          props: { active: true, icon: 'Grid3x3', label: 'Grid' },
        },
      },
      {
        id: 'fullscreen',
        label: 'Full screen',
        spec: { kind: 'component', component: 'FullscreenToggleButton' },
      },
      {
        id: 'fullscreen-accent',
        label: 'On a header',
        dark: true,
        spec: {
          kind: 'component',
          component: 'FullscreenToggleButton',
          props: { onAccent: true },
        },
      },
    ],
  },
  {
    id: 'toggles',
    label: 'Toggles',
    icon: ToggleRight,
    tiles: [
      {
        id: 'toggle-md',
        label: 'On',
        spec: { kind: 'component', component: 'Toggle' },
      },
      {
        id: 'toggle-off',
        label: 'Off',
        spec: {
          kind: 'component',
          component: 'Toggle',
          props: { checked: false },
        },
      },
      {
        id: 'toggle-sm',
        label: 'Small',
        spec: {
          kind: 'component',
          component: 'Toggle',
          props: { size: 'sm', showLabels: false },
          size: { w: 40, h: 24 },
        },
      },
      {
        id: 'toggle-xs',
        label: 'Extra small',
        spec: {
          kind: 'component',
          component: 'Toggle',
          props: { size: 'xs', showLabels: false },
          size: { w: 32, h: 20 },
        },
      },
      {
        id: 'segmented',
        label: 'Segmented control',
        wide: true,
        spec: { kind: 'component', component: 'SegmentedControl' },
      },
      {
        id: 'step-slider',
        label: 'Step slider',
        wide: true,
        spec: { kind: 'component', component: 'StepSlider' },
      },
      {
        id: 'settings-row-choice',
        label: 'Settings row with choices',
        wide: true,
        spec: {
          kind: 'component',
          component: 'SettingsRow',
          props: { control: 'choice', label: 'Show answers' },
        },
      },
      {
        id: 'settings-row-select',
        label: 'Settings row with dropdown',
        wide: true,
        spec: {
          kind: 'component',
          component: 'SettingsRow',
          props: {
            control: 'select',
            label: 'Starts in',
            options: 'Period 1\nPeriod 2\nPeriod 3',
            value: 'Period 1',
          },
        },
      },
      {
        id: 'toggle-row',
        label: 'Toggle row',
        wide: true,
        spec: { kind: 'component', component: 'ToggleRow' },
      },
      {
        id: 'toggle-row-inline',
        label: 'Toggle with label',
        spec: {
          kind: 'component',
          component: 'ToggleRow',
          props: { layout: 'inline', label: 'Auto-read', hint: '' },
          size: { w: 150, h: 36 },
        },
      },
      {
        id: 'assign-setting-row',
        label: 'Assign setting row',
        wide: true,
        spec: { kind: 'component', component: 'StepToggleRow' },
      },
    ],
  },
  {
    id: 'checkboxes',
    label: 'Checkboxes',
    icon: CheckSquare,
    tiles: [
      {
        id: 'checkbox-on',
        label: 'Checked',
        spec: { kind: 'component', component: 'Checkbox' },
      },
      {
        id: 'checkbox-off',
        label: 'Not checked',
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: { checked: false },
        },
      },
      {
        id: 'checkbox-bare',
        label: 'No label',
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: { label: '' },
          size: { w: 16, h: 16 },
        },
      },
      {
        id: 'checkbox-description',
        label: 'With description',
        wide: true,
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: {
            label: 'Watermark',
            description: 'Adds the name of the student to each page.',
          },
          size: { w: 280, h: 44 },
        },
      },
      {
        id: 'checkbox-mixed',
        label: 'Mixed',
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: { label: 'Select all', indeterminate: true },
        },
      },
      {
        id: 'checkbox-small',
        label: 'Small',
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: { size: 'sm' },
        },
      },
      {
        id: 'checkbox-disabled',
        label: 'Disabled',
        spec: {
          kind: 'component',
          component: 'Checkbox',
          props: { disabled: true },
        },
      },
    ],
  },
  {
    id: 'dividers',
    label: 'Dividers',
    icon: SeparatorHorizontal,
    tiles: [
      {
        id: 'divider-hairline',
        label: 'Hairline',
        wide: true,
        spec: { kind: 'divider' },
      },
      {
        id: 'divider-faint',
        label: 'Faint',
        wide: true,
        spec: { kind: 'divider', style: { bg: 'bg-slate-100' } },
      },
      {
        id: 'divider-strong',
        label: 'Strong',
        wide: true,
        spec: { kind: 'line', size: { w: 200, h: 2 } },
      },
      {
        id: 'divider-brand',
        label: 'Brand blue',
        wide: true,
        spec: {
          kind: 'line',
          style: { bg: 'bg-brand-blue-primary' },
          size: { w: 200, h: 2 },
        },
      },
      {
        id: 'divider-vertical',
        label: 'Vertical',
        spec: { kind: 'divider', size: { w: 1, h: 64 } },
      },
      {
        id: 'divider-dark',
        label: 'On dark',
        dark: true,
        spec: {
          kind: 'divider',
          style: { bg: 'bg-white/10' },
          size: { w: 120, h: 1 },
        },
      },
    ],
  },
  {
    id: 'cards',
    label: 'Cards',
    icon: Square,
    tiles: [
      {
        id: 'card',
        label: 'Card',
        spec: { kind: 'component', component: 'Card' },
      },
      {
        id: 'card-raised',
        label: 'Raised card',
        spec: {
          kind: 'component',
          component: 'Card',
          props: { shadow: 'lg' },
        },
      },
      {
        id: 'box-outline',
        label: 'Outlined box',
        spec: { kind: 'box' },
      },
      {
        id: 'box-soft',
        label: 'Soft box',
        spec: {
          kind: 'box',
          style: { bg: 'bg-slate-50', border: 'border-slate-100' },
        },
      },
      {
        id: 'box-brand',
        label: 'Brand tint',
        spec: {
          kind: 'box',
          style: {
            bg: 'bg-brand-blue-lighter',
            border: 'border-brand-blue-light',
          },
        },
      },
      {
        id: 'box-dark',
        label: 'Dark panel',
        spec: {
          kind: 'box',
          style: {
            bg: 'bg-slate-900',
            border: 'border-slate-700',
            radius: 'rounded-2xl',
          },
        },
      },
      {
        id: 'collapsible',
        label: 'Collapsible section',
        wide: true,
        spec: { kind: 'component', component: 'CollapsibleSection' },
      },
      {
        id: 'stat-tile',
        label: 'Stat tile',
        spec: { kind: 'component', component: 'StatTile' },
      },
    ],
  },
  {
    id: 'text',
    label: 'Text',
    icon: Type,
    tiles: [
      {
        id: 'text-title',
        label: 'Title',
        wide: true,
        spec: {
          kind: 'text',
          text: 'Unit 3 review',
          style: {
            textSize: 'text-xl',
            weight: 'font-bold',
            textColor: 'text-slate-900',
          },
          size: { w: 200, h: 28 },
        },
      },
      {
        id: 'text-heading',
        label: 'Heading',
        wide: true,
        spec: {
          kind: 'text',
          text: 'Questions',
          style: {
            textSize: 'text-base',
            weight: 'font-semibold',
            textColor: 'text-slate-900',
          },
          size: { w: 160, h: 24 },
        },
      },
      {
        id: 'text-body',
        label: 'Body',
        wide: true,
        spec: {
          kind: 'text',
          text: 'Students see this when they open it.',
          style: { textSize: 'text-sm', textColor: 'text-slate-700' },
          size: { w: 260, h: 20 },
        },
      },
      {
        id: 'text-small',
        label: 'Small',
        wide: true,
        spec: {
          kind: 'text',
          text: 'Saved 3 min ago',
          style: { textSize: 'text-xs', textColor: 'text-slate-500' },
          size: { w: 120, h: 16 },
        },
      },
      {
        id: 'section-label',
        label: 'Section label',
        spec: { kind: 'component', component: 'SectionLabel' },
      },
      {
        id: 'settings-label',
        label: 'Settings label',
        spec: {
          kind: 'component',
          component: 'SettingsLabel',
          props: { icon: 'Type' },
        },
      },
      {
        id: 'math-text',
        label: 'Math text',
        spec: { kind: 'component', component: 'MathText' },
      },
      {
        id: 'tooltip-plain',
        label: 'Tooltip',
        spec: {
          kind: 'component',
          component: 'Tooltip',
          props: { text: 'Shown to students', side: 'top' },
          size: { w: 160, h: 72 },
        },
      },
    ],
  },
  {
    id: 'icons',
    label: 'Icons',
    icon: Shapes,
    tiles: [
      {
        id: 'drive-icon',
        label: 'Google Drive',
        spec: { kind: 'component', component: 'GoogleDriveIcon' },
      },
    ],
  },
  {
    id: 'loaders',
    label: 'Loaders',
    icon: Loader,
    tiles: [
      ...(['xs', 'sm', 'md', 'lg'] as const).map((size): GalleryTile => ({
        id: `spinner-${size}`,
        label: { xs: 'Extra small', sm: 'Small', md: 'Medium', lg: 'Large' }[
          size
        ],
        spec: {
          kind: 'component',
          component: 'Spinner',
          props: { size },
          size: {
            xs: { w: 14, h: 14 },
            sm: { w: 16, h: 16 },
            md: { w: 20, h: 20 },
            lg: { w: 32, h: 32 },
          }[size],
        },
      })),
      {
        id: 'spinner-block',
        label: 'Loading panel',
        wide: true,
        spec: {
          kind: 'component',
          component: 'Spinner',
          props: { layout: 'block', tone: 'brand', text: 'Loading classes' },
          size: { w: 280, h: 140 },
        },
      },
      {
        id: 'loader-button',
        label: 'Button loading',
        spec: {
          kind: 'component',
          component: 'Button',
          props: { isLoading: true, children: 'Saving' },
          size: { w: 112, h: 40 },
        },
      },
      {
        id: 'loader-skeleton',
        label: 'Placeholder bar',
        wide: true,
        spec: {
          kind: 'box',
          style: {
            bg: 'bg-slate-200',
            border: undefined,
            radius: 'rounded-md',
          },
          size: { w: 200, h: 12 },
        },
      },
    ],
  },
  {
    id: 'empty',
    label: 'Empty states',
    icon: ListChecks,
    tiles: [
      {
        id: 'empty-students',
        label: 'No students',
        wide: true,
        spec: { kind: 'component', component: 'ScaledEmptyState' },
      },
      {
        id: 'empty-progress',
        label: 'Nothing in progress',
        wide: true,
        spec: {
          kind: 'component',
          component: 'ScaledEmptyState',
          props: {
            icon: 'Inbox',
            title: 'No quizzes in progress',
            subtitle: 'Assign a quiz from the Library tab.',
          },
        },
      },
      {
        id: 'empty-archive',
        label: 'Nothing archived',
        wide: true,
        spec: {
          kind: 'component',
          component: 'ScaledEmptyState',
          props: {
            icon: 'Archive',
            title: 'Nothing archived',
            subtitle: '',
          },
        },
      },
      {
        id: 'empty-locked',
        label: 'Not shared',
        wide: true,
        spec: {
          kind: 'component',
          component: 'ScaledEmptyState',
          props: {
            icon: 'Lock',
            title: 'Not shared with you',
            subtitle: 'Shared with other substitutes only.',
          },
        },
      },
    ],
  },
  {
    id: 'menus',
    label: 'Menus',
    icon: Menu,
    tiles: [
      {
        id: 'popover',
        label: 'Popover',
        spec: { kind: 'component', component: 'Popover' },
      },
      {
        id: 'menu-actions',
        label: 'Actions',
        wide: true,
        spec: { kind: 'component', component: 'OverflowMenuPanel' },
      },
      {
        id: 'menu-picked',
        label: 'Picked row',
        wide: true,
        spec: {
          kind: 'component',
          component: 'OverflowMenuPanel',
          props: {
            rows: 'Folder: My quizzes *\nFolder: Unit 3\nFolder: Unit 4',
          },
          size: { w: 200, h: 106 },
        },
      },
      {
        id: 'menu-help',
        label: 'Help menu',
        wide: true,
        spec: {
          kind: 'component',
          component: 'OverflowMenuPanel',
          props: {
            look: 'help',
            rows: 'Footprints: Join a class\nFootprints: Start a quiz',
          },
          size: { w: 200, h: 74 },
        },
      },
      {
        id: 'menu-kebab',
        label: 'More button',
        spec: {
          kind: 'component',
          component: 'IconButton',
          props: { icon: 'Ellipsis', label: 'More actions' },
        },
      },
      {
        id: 'font-picker',
        label: 'Font picker',
        wide: true,
        spec: { kind: 'component', component: 'FontSelect' },
      },
    ],
  },
  {
    id: 'fields',
    label: 'Fields',
    icon: TextCursorInput,
    tiles: [
      {
        id: 'search-md',
        label: 'Search',
        wide: true,
        spec: { kind: 'component', component: 'SearchField' },
      },
      {
        id: 'search-sm',
        label: 'Small search',
        wide: true,
        spec: {
          kind: 'component',
          component: 'SearchField',
          props: { size: 'sm' },
          size: { w: 200, h: 32 },
        },
      },
      {
        id: 'select',
        label: 'Dropdown',
        wide: true,
        spec: { kind: 'component', component: 'Select' },
      },
      {
        id: 'select-quiet',
        label: 'Text dropdown',
        spec: {
          kind: 'component',
          component: 'Select',
          props: { look: 'quiet', size: 'sm' },
          size: { w: 110, h: 28 },
        },
      },
      {
        id: 'text-field',
        label: 'Text field',
        wide: true,
        spec: { kind: 'component', component: 'TextField' },
      },
      {
        id: 'text-field-labeled',
        label: 'Text field with label',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { label: 'Name', hint: 'Shown to your students.' },
          size: { w: 240, h: 84 },
        },
      },
      {
        id: 'text-field-error',
        label: 'Text field error',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { label: 'Name', value: 'Mr', error: 'Name is too short.' },
          size: { w: 240, h: 84 },
        },
      },
      {
        id: 'text-field-small',
        label: 'Small text field',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { size: 'sm' },
          size: { w: 200, h: 32 },
        },
      },
      {
        id: 'text-field-tiny',
        label: 'Tiny text field',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { size: 'xs', variant: 'mono', value: '#ffffff' },
          size: { w: 160, h: 28 },
        },
      },
      {
        id: 'text-field-large',
        label: 'Large text field',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { size: 'lg' },
          size: { w: 240, h: 48 },
        },
      },
      {
        id: 'text-field-inline',
        label: 'Inline text field',
        wide: true,
        spec: {
          kind: 'component',
          component: 'TextField',
          props: { variant: 'inline', value: 'Period 3' },
          size: { w: 200, h: 40 },
        },
      },
      {
        id: 'text-area',
        label: 'Text area',
        wide: true,
        spec: { kind: 'component', component: 'TextAreaField' },
      },
      {
        id: 'folder-button',
        label: 'Folder button',
        spec: { kind: 'component', component: 'FolderSelectField' },
      },
      {
        id: 'folder-field',
        label: 'Folder field',
        wide: true,
        spec: {
          kind: 'component',
          component: 'FolderSelectField',
          props: { variant: 'field' },
          size: { w: 220, h: 64 },
        },
      },
      {
        id: 'dropdown-value',
        label: 'Dropdown value',
        spec: { kind: 'component', component: 'MetaSelect' },
      },
      {
        id: 'dropdown-value-row',
        label: 'Dropdown value row',
        wide: true,
        spec: {
          kind: 'component',
          component: 'MetaSelect',
          props: {
            label: 'Learning targets',
            options: 'None\n8P.3.1.1.3\n8P.1.1.1.2',
            value: '8P.3.1.1.3',
            inline: false,
          },
          size: { w: 320, h: 32 },
        },
      },
      {
        id: 'number-field',
        label: 'Number field',
        spec: { kind: 'component', component: 'StepNumberField' },
      },
      {
        id: 'number-field-box',
        label: 'Number box',
        spec: { kind: 'component', component: 'NumberField' },
      },
      {
        id: 'title-pencil',
        label: 'Title with pencil',
        wide: true,
        spec: { kind: 'component', component: 'EditableHeaderTitle' },
      },
    ],
  },
  {
    id: 'headers',
    label: 'Headers',
    icon: LayoutPanelTop,
    tiles: LIBRARY_ACCENTS.map((a): GalleryTile => ({
      id: `header-${a.label}`,
      label: a.label,
      wide: true,
      spec: {
        kind: 'component',
        component: 'ModalHeader',
        props: { accent: a.color, title: a.title },
      },
    })),
  },
  {
    id: 'charts',
    label: 'Charts',
    icon: BarChart3,
    tiles: [
      {
        id: 'answer-bars',
        label: 'Answer bars',
        wide: true,
        spec: { kind: 'component', component: 'AnswerDistributionBars' },
      },
      {
        id: 'answer-bars-plain',
        label: 'No correct mark',
        wide: true,
        spec: {
          kind: 'component',
          component: 'AnswerDistributionBars',
          props: { showCorrect: false },
        },
      },
      {
        id: 'student-names',
        label: 'Student names',
        wide: true,
        spec: { kind: 'component', component: 'StudentNameList' },
      },
    ],
  },
  {
    id: 'shapes',
    label: 'Shapes',
    icon: Pentagon,
    tiles: [
      {
        id: 'shape-rectangle',
        label: 'Rectangle',
        spec: {
          kind: 'box',
          name: 'Rectangle',
          style: { border: 'border-slate-400', radius: 'rounded-none' },
          size: { w: 160, h: 96 },
        },
      },
      {
        id: 'shape-rounded',
        label: 'Rounded',
        spec: {
          kind: 'box',
          name: 'Rounded rectangle',
          style: { border: 'border-slate-400', radius: 'rounded-xl' },
          size: { w: 160, h: 96 },
        },
      },
      {
        id: 'shape-ellipse',
        label: 'Ellipse',
        spec: { kind: 'shape', shape: 'ellipse', size: { w: 140, h: 88 } },
      },
      {
        id: 'shape-circle',
        label: 'Circle',
        spec: { kind: 'shape', shape: 'ellipse', size: { w: 96, h: 96 } },
      },
      {
        id: 'shape-triangle',
        label: 'Triangle',
        spec: { kind: 'shape', shape: 'triangle', size: { w: 104, h: 88 } },
      },
      {
        id: 'shape-diamond',
        label: 'Diamond',
        spec: { kind: 'shape', shape: 'diamond', size: { w: 104, h: 96 } },
      },
      {
        id: 'shape-line',
        label: 'Line',
        spec: { kind: 'shape', shape: 'line', size: { w: 160, h: 16 } },
      },
      {
        id: 'shape-line-diagonal',
        label: 'Diagonal line',
        spec: {
          kind: 'shape',
          shape: 'line',
          direction: 'down-right',
          size: { w: 96, h: 96 },
        },
      },
      {
        id: 'shape-arrow',
        label: 'Arrow',
        spec: { kind: 'shape', shape: 'arrow', size: { w: 160, h: 24 } },
      },
      {
        id: 'shape-arrow-down',
        label: 'Down arrow',
        spec: {
          kind: 'shape',
          shape: 'arrow',
          direction: 'down',
          size: { w: 24, h: 120 },
        },
      },
      {
        id: 'shape-arrow-diagonal',
        label: 'Diagonal arrow',
        spec: {
          kind: 'shape',
          shape: 'arrow',
          direction: 'down-right',
          size: { w: 96, h: 96 },
        },
      },
      {
        id: 'shape-text-box',
        label: 'Text box',
        spec: {
          kind: 'text',
          text: 'Text',
          name: 'Text box',
          style: {
            border: 'border-slate-400',
            padding: 'px-3 py-2',
            textColor: 'text-slate-700',
          },
          size: { w: 160, h: 64 },
        },
      },
    ],
  },
  {
    id: 'tabs',
    label: 'Tabs',
    icon: PanelTop,
    tiles: [
      {
        id: 'editor-tabs',
        label: 'Editor tabs',
        wide: true,
        spec: { kind: 'component', component: 'EditorTabs' },
      },
      {
        id: 'underline-tabs',
        label: 'Page tabs',
        wide: true,
        spec: {
          kind: 'component',
          component: 'EditorTabs',
          props: {
            variant: 'underline',
            tabs: 'Overview\nStudents\nAccommodations',
            value: 'Overview',
          },
          size: { w: 340, h: 48 },
        },
      },
      {
        id: 'underline-tabs-dark',
        label: 'Page tabs on a header',
        wide: true,
        dark: true,
        spec: {
          kind: 'component',
          component: 'EditorTabs',
          props: {
            variant: 'underline',
            tone: 'onDark',
            tabs: 'Student link\nGallery',
            value: 'Student link',
          },
          size: { w: 340, h: 48 },
        },
      },
      {
        id: 'side-tabs',
        label: 'Side nav',
        spec: {
          kind: 'component',
          component: 'EditorTabs',
          props: {
            variant: 'side',
            tabs: 'Profile\nAppearance\nDock\nLanguage',
            value: 'Profile',
          },
          size: { w: 200, h: 176 },
        },
      },
      {
        id: 'side-tabs-dark',
        label: 'Side nav on a rail',
        dark: true,
        spec: {
          kind: 'component',
          component: 'EditorTabs',
          props: {
            variant: 'side',
            tone: 'onDark',
            tabs: 'Widgets\nFeatures\nAnalytics\nAccess',
            value: 'Widgets',
          },
          size: { w: 200, h: 176 },
        },
      },
      {
        id: 'library-tabs',
        label: 'Library tabs',
        wide: true,
        spec: { kind: 'component', component: 'SegmentedTabs' },
      },
      {
        id: 'library-tabs-dark',
        label: 'On a header',
        wide: true,
        dark: true,
        spec: {
          kind: 'component',
          component: 'SegmentedTabs',
          props: { onDark: true },
        },
      },
    ],
  },
  {
    id: 'badges',
    label: 'Badges',
    icon: BadgeCheck,
    tiles: [
      ...BADGE_TONES.map(([tone, label]): GalleryTile => ({
        id: `badge-${tone}`,
        label: words(tone),
        spec: {
          kind: 'component',
          component: 'StatusBadge',
          props: { tone, children: label, dot: true },
        },
      })),
      {
        id: 'badge-tag',
        label: 'Type tag',
        spec: {
          kind: 'component',
          component: 'StatusBadge',
          props: { tone: 'warn', children: 'Fill in', shape: 'tag' },
        },
      },
      {
        id: 'badge-sentence',
        label: 'Sentence case',
        spec: {
          kind: 'component',
          component: 'StatusBadge',
          props: {
            tone: 'neutral',
            children: '12 questions',
            size: 'xs',
            uppercase: false,
          },
        },
      },
      {
        id: 'badge-count',
        label: 'Count',
        spec: {
          kind: 'component',
          component: 'StatusBadge',
          props: { tone: 'danger', children: '3', solid: true, count: true },
        },
      },
      {
        id: 'badge-scaled',
        label: 'Scaled to widget',
        spec: {
          kind: 'component',
          component: 'SessionBadge',
          props: { tone: 'success', label: 'Submitted', dot: true },
        },
      },
      {
        id: 'score-pill',
        label: 'Score',
        spec: { kind: 'component', component: 'ScorePill' },
      },
      {
        id: 'score-pill-count',
        label: 'Score, count',
        spec: {
          kind: 'component',
          component: 'ScorePill',
          props: { display: 'count' },
        },
      },
      {
        id: 'view-count',
        label: 'View count',
        spec: { kind: 'component', component: 'ViewCountBadge' },
      },
    ],
  },
];

export const galleryTile = (id: string): GalleryTile | undefined => {
  for (const c of GALLERY) {
    const t = c.tiles.find((x) => x.id === id);
    if (t) return t;
  }
  return undefined;
};

/** The gallery a Piece's look-alikes live in, which Replace opens. */
export const galleryCategoryFor = (p: SketchPiece): GalleryCategoryId => {
  const match = GALLERY.find((c) =>
    c.tiles.some((t) =>
      p.kind === 'component'
        ? t.spec.kind === 'component' && t.spec.component === p.component
        : t.spec.kind === p.kind
    )
  );
  if (match) return match.id;
  return p.kind === 'icon' ? 'icons' : 'buttons';
};

/** Drag data type for a gallery tile dropped on the canvas. */
export const GALLERY_DRAG_TYPE = 'application/x-playground-tile';

/** Starts a drag that the canvas reads as a new Piece. */
export const startPieceDrag = (
  e: { dataTransfer: DataTransfer },
  spec: NewPiece
): void => {
  e.dataTransfer.setData(GALLERY_DRAG_TYPE, JSON.stringify(spec));
  e.dataTransfer.effectAllowed = 'copy';
};

const TILE_SPECS = new Map(
  GALLERY.flatMap((c) => c.tiles).map((t) => [JSON.stringify(t.spec), t.spec])
);

/** The Piece a dropped tile carries: only a gallery tile's own spec or a known icon, else null. */
export const parseDroppedPiece = (raw: string): NewPiece | null => {
  if (!raw) return null;
  const tile = TILE_SPECS.get(raw);
  if (tile) return tile;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const spec = v as Record<string, unknown>;
  const keys = Object.keys(spec).sort().join(',');
  if (
    keys === 'icon,kind' &&
    spec.kind === 'icon' &&
    typeof spec.icon === 'string' &&
    Object.hasOwn(icons, spec.icon)
  )
    return { kind: 'icon', icon: spec.icon };
  return null;
};
