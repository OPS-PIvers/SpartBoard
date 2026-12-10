/** Highlight colors shared by grader annotations and student stimulus highlights. */
export const ANNOTATION_COLORS = ['yellow', 'green', 'pink', 'blue'] as const;
export type AnnotationColor = (typeof ANNOTATION_COLORS)[number];

export const ANNOTATION_SWATCH_CLS: Record<AnnotationColor, string> = {
  yellow: 'bg-amber-300',
  green: 'bg-emerald-300',
  pink: 'bg-pink-300',
  blue: 'bg-sky-300',
};
