import type { WidgetType } from './widgetType';

export const VOICE_LEVELS = [
  'Silence',
  'Whisper',
  'Conversation',
  'Presenter',
  'Outside',
] as const;

export interface ConnectionRole {
  defaultAction: string;
  actions: Readonly<Record<string, string>>;
  follows?: readonly WidgetType[];
  followSlots?: Partial<Record<WidgetType, string>>;
}

const LEADER_ONLY = { defaultAction: '', actions: {} } as const;

export const CONNECTION_ROLES = {
  'time-tool': {
    defaultAction: 'restart',
    actions: {
      restart: 'Start',
      start: 'Resume',
      pause: 'Pause',
      reset: 'Reset',
      'start-to-block-end': 'Start until the block ends',
    },
  },
  random: {
    defaultAction: 'next',
    actions: { next: 'Pick next name' },
    follows: ['stations'],
  },
  music: { defaultAction: '', actions: {}, follows: ['time-tool'] },
  traffic: {
    defaultAction: 'red',
    actions: {
      red: 'Turn red',
      yellow: 'Turn yellow',
      green: 'Turn green',
      off: 'Turn off',
    },
    follows: ['sound'],
  },
  expectations: {
    defaultAction: 'voice-0',
    actions: {
      'voice-0': VOICE_LEVELS[0],
      'voice-1': VOICE_LEVELS[1],
      'voice-2': VOICE_LEVELS[2],
      'voice-3': VOICE_LEVELS[3],
      'voice-4': VOICE_LEVELS[4],
    },
  },
  nextUp: { defaultAction: 'next', actions: { next: 'Next student' } },
  stations: { defaultAction: 'rotate', actions: { rotate: 'Rotate' } },
  sound: { defaultAction: '', actions: {}, follows: ['expectations'] },
  qr: {
    defaultAction: '',
    actions: {},
    follows: ['text', 'activity-wall', 'miniApp'],
  },
  recessGear: { defaultAction: '', actions: {}, follows: ['weather'] },
  'need-do-put-then': {
    defaultAction: '',
    actions: {},
    follows: ['materials'],
  },
  checklist: {
    defaultAction: 'next',
    actions: { next: 'Check next item' },
  },
  schedule: {
    defaultAction: 'next-block',
    actions: {
      'next-block': 'Wait for next block',
      warn: 'Warn when a block is ending',
    },
  },
  'specialist-schedule': {
    defaultAction: 'warn',
    actions: { warn: 'Warn when a block is ending' },
  },
  'work-symbols': { defaultAction: 'show', actions: { show: 'Show' } },
  materials: { defaultAction: 'show', actions: { show: 'Show' } },
  scoreboard: {
    defaultAction: '',
    actions: {},
    follows: ['random', 'review', 'sound'],
    followSlots: { random: 'teams', review: 'teams', sound: 'points' },
  },
  text: LEADER_ONLY,
  'activity-wall': LEADER_ONLY,
  miniApp: LEADER_ONLY,
  review: LEADER_ONLY,
  weather: LEADER_ONLY,
} as const satisfies Partial<Record<WidgetType, ConnectionRole>>;

export const connectionRoleOf = (type: string): ConnectionRole | undefined =>
  (CONNECTION_ROLES as Partial<Record<string, ConnectionRole>>)[type];
