export type Selection =
  | { kind: 'frame'; id: string }
  | { kind: 'frames'; ids: string[] }
  | { kind: 'pieces'; frameId: string; ids: string[] }
  | { kind: 'instruction'; id: string }
  | null;

export const framesSelection = (ids: string[]): Selection =>
  ids.length === 0
    ? null
    : ids.length === 1
      ? { kind: 'frame', id: ids[0] }
      : { kind: 'frames', ids };

export const selectedFrameIds = (sel: Selection): string[] =>
  sel?.kind === 'frame' ? [sel.id] : sel?.kind === 'frames' ? sel.ids : [];

export const selectionFrameId = (sel: Selection): string | null =>
  sel?.kind === 'frame' ? sel.id : sel?.kind === 'pieces' ? sel.frameId : null;
