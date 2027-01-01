import type { SketchFrame } from '@/functions/src/shared/sketch/types';
import { TOOLS } from '@/config/tools';
import { findWidgetView } from '@/components/playground/workingWidget/widgetViews';
import {
  ASSIGNMENT_VIEW_LABELS,
  SHELL_LABELS,
} from '@/components/playground/shells';

const FIXTURE_LABELS = { empty: 'Empty', typical: 'Typical', stress: 'Stress' };

export function frameSummary(f: SketchFrame): string {
  const c = f.content;
  if (c.kind === 'shell')
    return c.shell === 'assignment' && c.assignmentView
      ? `${SHELL_LABELS.assignment} · ${ASSIGNMENT_VIEW_LABELS[c.assignmentView]}`
      : SHELL_LABELS[c.shell];
  const widget =
    TOOLS.find((t) => t.type === c.widgetType)?.label ?? c.widgetType;
  if (c.kind === 'unpacked') return `${widget} · Edit`;
  const view = findWidgetView(c.widgetType, c.view)?.label;
  return [widget, view, FIXTURE_LABELS[c.fixture]].filter(Boolean).join(' · ');
}
