import type { LayerMove } from './sketchOps';

export type ContextAction =
  | 'open-view'
  | 'replace'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | LayerMove;

export type ContextTarget = 'pieces' | 'frame' | 'instruction' | 'canvas';

export function contextGroups(
  target: ContextTarget,
  opts: { canReplace: boolean; canLayer: boolean; canOpenView?: boolean }
): ContextAction[][] {
  const open: ContextAction[][] = opts.canOpenView ? [['open-view']] : [];
  switch (target) {
    case 'pieces': {
      const groups: ContextAction[][] = [
        ...open,
        opts.canReplace ? ['replace'] : [],
        ['cut', 'copy', 'paste', 'duplicate', 'delete'],
        opts.canLayer ? ['front', 'forward', 'backward', 'back'] : [],
      ];
      return groups.filter((g) => g.length);
    }
    case 'frame':
      return [...open, ['copy', 'paste', 'duplicate', 'delete']];
    case 'instruction':
      return [['delete']];
    case 'canvas':
      return [['paste']];
  }
}
