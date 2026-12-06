// Messages the sketch canvas posts as the admin: their own words plus the sketch id, never stored sketch text.
import { cleanMessage, MAX_ASK } from '../quizPreview/messages';

export const MAX_CANVAS_ASK = MAX_ASK;
const PREFIX = 'From the sketch canvas:';

export function canvasMessage(sketchId: string, ask: string): string {
  const words = ask.trim().slice(0, MAX_CANVAS_ASK);
  return cleanMessage(
    words
      ? `${PREFIX} about the sketch with sketch_id ${sketchId}: ${words}`
      : `${PREFIX} I changed the sketch with sketch_id ${sketchId}. Read it with get_sketch and look at my changes.`
  );
}
