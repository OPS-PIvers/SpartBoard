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

export interface ClipboardEntry {
  svg: string;
  targetPage: number | null;
}

interface CopiedObjects {
  entries: ClipboardEntry[];
  systemToken: string | null;
}

export interface ObjectClipboard {
  read: () => CopiedObjects;
  copy: (entries: ClipboardEntry[]) => void;
  linkToSystemCopy: (token: string) => void;
}

export const OBJECT_CLIPBOARD_MIME = 'application/x-spartboard-notebook';

export const createObjectClipboard = (): ObjectClipboard => {
  let copied: CopiedObjects = { entries: [], systemToken: null };
  return {
    read: () => copied,
    copy: (entries) => {
      copied = { entries, systemToken: null };
    },
    linkToSystemCopy: (systemToken) => {
      copied = { ...copied, systemToken };
    },
  };
};
