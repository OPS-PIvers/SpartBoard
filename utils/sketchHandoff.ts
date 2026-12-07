import type { Sketch } from '@/types/sketch';
import { IS_DEV_PROJECT } from '@/config/devProject';
import { frameChangeState, frameChangesText } from '@/utils/sketchChanges';

/** The connector that reaches this build's Firebase project; localhost names the project it talks to, not its host. */
export const connectorName = (isDev: boolean = IS_DEV_PROJECT): string =>
  isDev ? 'SpartBoard-Dev' : 'SpartBoard';

/** The one line pasted into a chat; the agent reads the Sketch through the named connector. */
export function sketchHandoffLine(
  sketch: Pick<Sketch, 'id' | 'title'>,
  isDev: boolean = IS_DEV_PROJECT
): string {
  const title = sketch.title.replace(/\s+/g, ' ').trim() || 'Untitled sketch';
  return `Playground sketch "${title}" (sketch_id ${sketch.id}). Read it with get_sketch on the ${connectorName(isDev)} connector.`;
}

/** The handoff line, then every change made to unpacked widget Frames, so Claude knows exactly which parts to edit. */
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
