import type { Sketch } from '@/functions/src/shared/sketch/types';
import { IS_DEV_PROJECT } from '@/config/devProject';
import {
  frameChangeState,
  frameChangesText,
} from '@/functions/src/shared/sketch/changes';

export const connectorName = (isDev: boolean = IS_DEV_PROJECT): string =>
  isDev ? 'Spartboard-Dev' : 'Spartboard';

export function sketchHandoffLine(
  sketch: Pick<Sketch, 'id' | 'title'>,
  isDev: boolean = IS_DEV_PROJECT
): string {
  const title = sketch.title.replace(/\s+/g, ' ').trim() || 'Untitled sketch';
  return `Playground sketch "${title}" (sketch_id ${sketch.id}). Read it with get_sketch on the ${connectorName(isDev)} connector.`;
}

export function sketchHandoffText(
  sketch: Pick<Sketch, 'id' | 'title' | 'frames' | 'pieces'>,
  isDev: boolean = IS_DEV_PROJECT
): string {
  const lists = sketch.frames.flatMap((f) => {
    const state = frameChangeState(sketch, f);
    if (!state || state.kind === 'none') return [];
    const text = frameChangesText(sketch, f);
    return text ? [text] : [];
  });
  return [sketchHandoffLine(sketch, isDev), ...lists].join('\n\n');
}
