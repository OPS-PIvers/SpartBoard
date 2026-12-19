import { CustomBlockType, BlockAction } from '@/types';

export interface BlockState {
  value: number;
  visible: boolean;
  text: string;
  image: string;
  flipped: boolean;
  checked: boolean[];
  votes: number[];
  revealed: boolean;
  trafficColor: 'red' | 'yellow' | 'green';
  selectedRight: number | null;
  completedPairs: [number, number][];
  sortedItems: Record<number, number>;
  timerRunning: boolean;
  timerRemaining: number;
  initialDuration: number;
  initialValue: number;
  selectedOption: number;
}

export const DEFAULT_BLOCK_STATE: BlockState = {
  value: 0,
  visible: true,
  text: '',
  image: '',
  flipped: false,
  checked: [],
  votes: [],
  revealed: false,
  trafficColor: 'green',
  selectedRight: null,
  completedPairs: [],
  sortedItems: {},
  timerRunning: false,
  timerRemaining: 0,
  initialDuration: 0,
  initialValue: 0,
  selectedOption: -1,
};

export type WidgetBlockState = Record<string, BlockState>;

export type WidgetAction =
  | {
      type: 'BLOCK_EVENT';
      sourceId: string;
      event: string;
      payload?: string | number;
    }
  | { type: 'RESET_ALL' }
  | { type: 'TIMER_TICK'; blockId: string }
  | { type: 'INIT'; state: WidgetBlockState }
  | {
      type: 'DIRECT_ACTION';
      blockId: string;
      action: BlockAction;
      actionPayload?: string;
      actionValue?: number;
    };

export interface BlockCategory {
  id: string;
  label: string;
  blocks: CustomBlockType[];
}

export const BLOCK_CATEGORIES: BlockCategory[] = [
  {
    id: 'display',
    label: 'Display',
    blocks: [
      'text',
      'heading',
      'image',
      'reveal',
      'flip-card',
      'conditional-label',
      'badge',
      'traffic-light',
      'divider',
      'spacer',
    ],
  },
  {
    id: 'input',
    label: 'Input & Control',
    blocks: ['cb-button', 'counter', 'toggle', 'stars', 'text-input', 'poll'],
  },
  {
    id: 'game',
    label: 'Game & Assessment',
    blocks: ['multiple-choice', 'match-pair', 'hotspot', 'sort-bin'],
  },
  {
    id: 'progress',
    label: 'Progress & Measurement',
    blocks: ['progress', 'timer', 'score', 'checklist'],
  },
];

export const BLOCK_LABELS: Record<CustomBlockType, string> = {
  text: 'Text',
  heading: 'Heading',
  image: 'Image',
  reveal: 'Reveal',
  'flip-card': 'Flip Card',
  'conditional-label': 'Conditional Label',
  badge: 'Badge',
  'traffic-light': 'Traffic Light',
  divider: 'Divider',
  spacer: 'Spacer',
  'cb-button': 'Button',
  counter: 'Counter',
  toggle: 'Toggle',
  stars: 'Stars',
  'text-input': 'Text Input',
  poll: 'Poll',
  'multiple-choice': 'Multiple Choice',
  'match-pair': 'Match Pair',
  hotspot: 'Hotspot Image',
  'sort-bin': 'Sort Bin',
  progress: 'Progress Bar',
  timer: 'Timer',
  score: 'Score',
  checklist: 'Checklist',
};

export const BLOCK_ICONS: Record<CustomBlockType, string> = {
  text: '📝',
  heading: '🔤',
  image: '🖼️',
  reveal: '✨',
  'flip-card': '🃏',
  'conditional-label': '💬',
  badge: '🏅',
  'traffic-light': '🚦',
  divider: '➖',
  spacer: '⬜',
  'cb-button': '🔘',
  counter: '🔢',
  toggle: '🔀',
  stars: '⭐',
  'text-input': '📋',
  poll: '📊',
  'multiple-choice': '❓',
  'match-pair': '🔗',
  hotspot: '📍',
  'sort-bin': '🗂️',
  progress: '📶',
  timer: '⏱️',
  score: '🏆',
  checklist: '✅',
};

export interface BlockEventDefinition {
  id: string;
  requiresNumber?: boolean;
}

export const BLOCK_EVENTS: Record<CustomBlockType, BlockEventDefinition[]> = {
  text: [],
  heading: [],
  image: [{ id: 'on-click' }],
  reveal: [{ id: 'on-click' }],
  'flip-card': [{ id: 'on-click' }],
  'conditional-label': [],
  badge: [{ id: 'on-click' }],
  'traffic-light': [],
  divider: [],
  spacer: [],
  'cb-button': [{ id: 'on-click' }],
  counter: [{ id: 'on-counter-reach', requiresNumber: true }],
  toggle: [{ id: 'on-toggle-on' }, { id: 'on-toggle-off' }],
  stars: [{ id: 'on-star-rated', requiresNumber: true }],
  'text-input': [{ id: 'on-input-submit' }],
  poll: [{ id: 'on-vote-option', requiresNumber: true }],
  'multiple-choice': [{ id: 'on-correct' }, { id: 'on-incorrect' }],
  'match-pair': [{ id: 'on-all-matched' }],
  hotspot: [{ id: 'on-spot-clicked', requiresNumber: true }],
  'sort-bin': [{ id: 'on-item-sorted' }, { id: 'on-all-sorted' }],
  progress: [],
  timer: [{ id: 'on-timer-end' }, { id: 'on-timer-start' }],
  score: [{ id: 'on-score-reach', requiresNumber: true }],
  checklist: [{ id: 'on-item-checked' }, { id: 'on-all-checked' }],
};

export const BLOCK_ACTIONS: Record<CustomBlockType, string[]> = {
  text: ['show', 'hide', 'set-text'],
  heading: ['show', 'hide', 'set-text'],
  image: ['show', 'hide', 'set-image', 'reveal'],
  reveal: ['reveal', 'show', 'hide'],
  'flip-card': ['flip', 'flip-back', 'show', 'hide'],
  'conditional-label': ['show', 'hide', 'set-text'],
  badge: ['reveal', 'show', 'hide'],
  'traffic-light': ['set-traffic', 'show', 'hide'],
  divider: ['show', 'hide'],
  spacer: [],
  'cb-button': ['show', 'hide'],
  counter: ['increment', 'decrement', 'set-value', 'reset', 'show', 'hide'],
  toggle: ['toggle-on', 'toggle-off', 'show', 'hide'],
  stars: ['set-value', 'reset', 'show', 'hide'],
  'text-input': ['show', 'hide'],
  poll: ['reset', 'show', 'hide'],
  'multiple-choice': ['reset', 'show', 'hide'],
  'match-pair': ['reset', 'show', 'hide'],
  hotspot: ['show', 'hide'],
  'sort-bin': ['reset', 'show', 'hide'],
  progress: ['increment', 'decrement', 'set-value', 'reset', 'show', 'hide'],
  timer: ['start-timer', 'stop-timer', 'reset', 'show', 'hide'],
  score: [
    'increment',
    'decrement',
    'set-value',
    'add-score',
    'reset',
    'show',
    'hide',
  ],
  checklist: ['check-item', 'reset', 'show', 'hide'],
};
