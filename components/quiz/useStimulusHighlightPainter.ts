import { useEffect } from 'react';
import {
  ANNOTATE_ROOT_READY_EVENT,
  HIGHLIGHT_COLORS,
  findAnnotateRoot,
  rangeFromOffsets,
  type StimulusAnnotation,
} from '@/utils/stimulusAnnotations';

/** CSS highlight names; colors live in index.css. */
export const highlightName = (color: string) => `sb-hl-${color}`;
export const NOTE_HIGHLIGHT = 'sb-hl-note';

const NAMES = [...HIGHLIGHT_COLORS.map(highlightName), NOTE_HIGHLIGHT];

const supported = () =>
  typeof CSS !== 'undefined' &&
  'highlights' in CSS &&
  typeof Highlight !== 'undefined';

/** A live Range for one highlight, or null when its passage or page is not on screen. */
export function rangeForAnnotation(a: StimulusAnnotation): Range | null {
  const root = findAnnotateRoot(document, a.stimulusId, a.part);
  return root ? rangeFromOffsets(root, a.start, a.end) : null;
}

/** Paints highlights with the CSS Custom Highlight API, so passage and PDF text are never rewritten. */
export function useStimulusHighlightPainter(
  list: readonly StimulusAnnotation[],
  enabled: boolean
): void {
  useEffect(() => {
    if (!enabled || !supported()) return;
    let frame = 0;
    const paint = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const byName = new Map<string, Range[]>(NAMES.map((n) => [n, []]));
        for (const a of list) {
          const range = rangeForAnnotation(a);
          if (!range) continue;
          byName.get(highlightName(a.color))?.push(range);
          if (a.note) byName.get(NOTE_HIGHLIGHT)?.push(range);
        }
        for (const [name, ranges] of byName) {
          if (ranges.length === 0) CSS.highlights.delete(name);
          else CSS.highlights.set(name, new Highlight(...ranges));
        }
      });
    };
    paint();
    document.addEventListener(ANNOTATE_ROOT_READY_EVENT, paint);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener(ANNOTATE_ROOT_READY_EVENT, paint);
      for (const name of NAMES) CSS.highlights.delete(name);
    };
  }, [list, enabled]);
}
