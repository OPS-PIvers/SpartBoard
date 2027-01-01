import { isTooSmall } from '../shared/boardLayout/arrange';
import { widgetSize } from '../shared/boardLayout/widgetSizes';
import type { Rect, ScreenShape } from '../shared/boardLayout/geometry';
import { isDecoration } from './boardArrange';
import { noteProblem } from './noteText';

const LEEWAY = 1.2;

export const fitProblems = (
  widget: { type: string; label: string; rect: Rect; config: unknown },
  screen: ScreenShape
): string[] => {
  const { type, label, rect, config } = widget;
  if (isDecoration(widget)) return [];
  const { narrowest, widest } = widgetSize(type);
  const shape = rect.w / Math.max(1, rect.h);
  const out: string[] = [];
  if (shape > widest * LEEWAY)
    out.push(
      `${label} is stretched wide, so most of its box is empty or its parts look small.`
    );
  else if (shape < narrowest / LEEWAY)
    out.push(
      `${label} is stretched tall, so most of its box is empty or its parts look small.`
    );
  if (isTooSmall(rect, type, screen))
    out.push(`${label} is too small to read from the back of the room.`);
  const text = type === 'text' ? noteProblem(config, rect, screen.h) : null;
  if (text) out.push(`${label} ${text}`);
  return out;
};
