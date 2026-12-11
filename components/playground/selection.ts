// What is selected on the Playground canvas.
export type Selection =
  | { kind: 'frame'; id: string }
  | { kind: 'frames'; ids: string[] }
  | { kind: 'pieces'; frameId: string; ids: string[] }
  | { kind: 'instruction'; id: string }
  | null;

/** One Frame is a plain Frame selection; two or more select together. */
export const framesSelection = (ids: string[]): Selection =>
  ids.length === 0
    ? null
    : ids.length === 1
      ? { kind: 'frame', id: ids[0] }
      : { kind: 'frames', ids };

/** The Frames a selection holds whole. */
export const selectedFrameIds = (sel: Selection): string[] =>
  sel?.kind === 'frame' ? [sel.id] : sel?.kind === 'frames' ? sel.ids : [];

/** The one Frame a paste goes into: the selected Frame, or the Frame of the selected layers. */
export const selectionFrameId = (sel: Selection): string | null =>
  sel?.kind === 'frame' ? sel.id : sel?.kind === 'pieces' ? sel.frameId : null;
