import type { Sketch } from '@/types/sketch';
import { IS_DEV_PROJECT } from '@/config/devProject';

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
