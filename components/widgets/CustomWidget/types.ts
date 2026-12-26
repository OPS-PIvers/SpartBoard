import { BlockAction } from '@/types';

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
  reached?: { value: number }[];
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
