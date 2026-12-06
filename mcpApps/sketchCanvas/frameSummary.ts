// One line naming what a sketch Frame shows, for the canvas card in a Claude chat.
import type { SketchFrame } from '@/types/sketch';
import { TOOLS } from '@/config/tools';
import { findWidgetView } from '@/components/playground/workingWidget/widgetViews';
import {
  ASSIGNMENT_VIEW_LABELS,
  SHELL_LABELS,
} from '@/components/playground/shells';

const FIXTURE_LABELS = { empty: 'Empty', typical: 'Typical', stress: 'Stress' };

/** What a Frame shows, as the Playground names it: widget, view and sample data, or the Shell. */
export function frameSummary(f: SketchFrame): string {
  const c = f.content;
  if (c.kind === 'shell')
    return c.shell === 'assignment' && c.assignmentView
      ? `${SHELL_LABELS.assignment} · ${ASSIGNMENT_VIEW_LABELS[c.assignmentView]}`
      : SHELL_LABELS[c.shell];
  const widget =
    TOOLS.find((t) => t.type === c.widgetType)?.label ?? c.widgetType;
  if (c.kind === 'unpacked') return `${widget} · Unpacked`;
  const view = findWidgetView(c.widgetType, c.view)?.label;
  return [widget, view, FIXTURE_LABELS[c.fixture]].filter(Boolean).join(' · ');
}
