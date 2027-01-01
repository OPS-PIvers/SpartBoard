import type { WidgetType } from '../widgetType';

export interface WidgetSize {
  minW: number;
  minH: number;
  narrowest: number;
  widest: number;
  share: number;
}

const DEFAULT_SIZE: WidgetSize = {
  minW: 300,
  minH: 220,
  narrowest: 0.7,
  widest: 2.2,
  share: 1.5,
};

type Row = readonly [
  minW: number,
  minH: number,
  narrowest: number,
  widest: number,
  share: number,
];

const SIZES: Partial<Record<WidgetType, Row>> = {
  url: [240, 140, 0.5, 3.5, 1],
  soundboard: [260, 170, 0.5, 3.5, 1],
  clock: [220, 110, 1.2, 3, 0.7],
  'time-tool': [240, 200, 0.8, 1.6, 1],
  traffic: [110, 220, 0.35, 0.75, 0.5],
  text: [260, 160, 0.7, 2.6, 1.8],
  checklist: [280, 260, 0.5, 1.5, 1.5],
  random: [280, 180, 0.9, 3, 1.1],
  dice: [240, 170, 1, 2.5, 0.8],
  sound: [240, 170, 1, 2, 0.8],
  drawing: [420, 320, 0.8, 2.2, 2.5],
  qr: [220, 240, 0.75, 1.15, 0.9],
  embed: [520, 320, 0.8, 2, 4],
  poll: [320, 220, 0.8, 2.3, 1.8],
  'activity-wall': [480, 320, 0.7, 2.3, 3],
  webcam: [320, 220, 0.75, 1.9, 2],
  scoreboard: [320, 200, 0.8, 3, 1.5],
  expectations: [280, 220, 0.55, 2.1, 1.2],
  weather: [260, 200, 0.6, 2.4, 1],
  schedule: [300, 320, 0.45, 1.3, 1.5],
  'specialist-schedule': [300, 320, 0.6, 1.5, 1.4],
  'graphic-organizer': [460, 360, 0.8, 2, 3],
  calendar: [300, 260, 0.6, 1.8, 1.4],
  lunchCount: [520, 420, 0.75, 1.8, 3],
  instructionalRoutines: [360, 260, 0.8, 2.2, 1.8],
  routineGuide: [320, 240, 0.75, 2, 1.5],
  miniApp: [480, 340, 0.8, 2, 3.5],
  materials: [240, 180, 0.5, 3, 1],
  stickers: [300, 360, 0.55, 1.3, 1.2],
  'seating-chart': [560, 400, 0.9, 1.9, 3],
  smartNotebook: [520, 380, 0.8, 1.9, 4],
  pdf: [440, 440, 0.65, 1.6, 3.5],
  quiz: [480, 340, 0.8, 2.1, 3.5],
  review: [480, 340, 0.8, 2.1, 3.5],
  flashcards: [420, 300, 0.9, 2, 3],
  'talking-tool': [380, 300, 0.75, 1.6, 1.8],
  breathing: [260, 260, 0.75, 1.7, 1.2],
  mathTools: [360, 240, 0.8, 2, 1.8],
  nextUp: [280, 280, 0.55, 1.5, 1.2],
  numberLine: [560, 170, 1.9, 5, 1.6],
  music: [260, 140, 0.9, 3, 0.7],
  'reveal-grid': [480, 260, 1, 3, 3],
  'syntax-framer': [420, 180, 0.7, 3.5, 2],
  'hotspot-image': [480, 320, 1.2, 1.9, 3.5],
  'concept-web': [480, 340, 1, 2.1, 3],
  'video-activity': [480, 340, 0.8, 2.1, 3.5],
  'guided-learning': [480, 340, 1, 2.1, 3.5],
  countdown: [220, 160, 0.6, 3, 0.8],
  'work-symbols': [200, 220, 0.75, 1.2, 0.9],
  'blooms-taxonomy': [340, 400, 0.55, 1.3, 1.8],
  'need-do-put-then': [320, 260, 0.6, 2.1, 1.8],
  stations: [560, 420, 0.85, 1.8, 3.5],
  projects: [440, 340, 0.8, 2.1, 2.5],
  'arts-letters-agenda': [300, 320, 0.55, 1.6, 1.8],
  focus: [300, 280, 0.6, 2, 1.5],
  writing: [440, 340, 0.8, 2.1, 2.5],
  agenda: [360, 230, 1.2, 1.9, 2],
  'ai-responsible-use': [320, 340, 0.6, 1.5, 1.8],
};

export const widgetSize = (type: string | undefined): WidgetSize => {
  const row = (SIZES as Partial<Record<string, Row>>)[type ?? ''];
  if (!row) return DEFAULT_SIZE;
  const [minW, minH, narrowest, widest, share] = row;
  return { minW, minH, narrowest, widest, share };
};
