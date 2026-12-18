export type Tool =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'text'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow';

export const SHAPE_TOOLS: ReadonlyArray<Tool> = [
  'rect',
  'circle',
  'line',
  'arrow',
];

export const isShapeTool = (t: Tool): boolean => SHAPE_TOOLS.includes(t);

export const PEN_COLORS = [
  '#111827', // near-black
  '#ffffff', // white
  '#e11d48', // red
  '#f59e0b', // amber
  '#facc15', // yellow
  '#16a34a', // green
  '#2563eb', // blue
  '#8b5cf6', // violet
];

export const DEFAULT_PEN_COLOR = '#e11d48';

export const PEN_WIDTHS = [2, 5, 10];
