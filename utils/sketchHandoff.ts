import type { Sketch } from '@/types/sketch';

/** The one line pasted into a chat; the agent reads the Sketch through the connector on that site. */
export function sketchHandoffLine(
  sketch: Pick<Sketch, 'id' | 'title'>,
  host: string = window.location.host
): string {
  const title = sketch.title.replace(/\s+/g, ' ').trim() || 'Untitled sketch';
  return `Playground sketch "${title}" (sketch_id ${sketch.id}) on ${host}. Read it with get_sketch.`;
}
