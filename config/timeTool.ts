export const TIME_TOOL_MAX_DURATION_SECONDS = 59999;

export const TIME_TOOL_MODES = ['timer', 'stopwatch'] as const;
export const TIME_TOOL_VISUAL_TYPES = ['digital', 'visual'] as const;
export const TIME_TOOL_SOUNDS = ['Chime', 'Blip', 'Gong', 'Alert'] as const;
export const TIME_TOOL_CLOCK_STYLES = ['modern', 'lcd', 'minimal'] as const;

export type TimeToolMode = (typeof TIME_TOOL_MODES)[number];
export type TimeToolVisualType = (typeof TIME_TOOL_VISUAL_TYPES)[number];
export type TimeToolSound = (typeof TIME_TOOL_SOUNDS)[number];
export type TimeToolClockStyle = (typeof TIME_TOOL_CLOCK_STYLES)[number];
