// What the Playground right-click menu offers for each kind of target.
import type { LayerMove } from './sketchOps';

export type ContextAction =
  'replace' | 'cut' | 'copy' | 'paste' | 'duplicate' | 'delete' | LayerMove;

/** What was right-clicked: Pieces, a Frame, a note or the empty canvas. */
export type ContextTarget = 'pieces' | 'frame' | 'instruction' | 'canvas';

/** The menu's groups for each target, top to bottom. */
export function contextGroups(
  target: ContextTarget,
  opts: { canReplace: boolean; canLayer: boolean }
): ContextAction[][] {
  switch (target) {
    case 'pieces': {
      const groups: ContextAction[][] = [
        opts.canReplace ? ['replace'] : [],
        ['cut', 'copy', 'paste', 'duplicate', 'delete'],
        opts.canLayer ? ['front', 'forward', 'backward', 'back'] : [],
      ];
      return groups.filter((g) => g.length);
    }
    case 'frame':
      return [['copy', 'paste', 'duplicate', 'delete']];
    case 'instruction':
      return [['delete']];
    case 'canvas':
      return [['paste']];
  }
}
