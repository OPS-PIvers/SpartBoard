import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import {
  DashboardActionsContext,
  useDashboardActions,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import type { WidgetData } from '@/types';
import type {
  QuizPlcActions,
  UnifiedAssignmentRow,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import { useAssignmentPageIntent } from './assignmentPageIntent';
import { AssignmentPageHost } from './AssignmentPageHost';

// Opens through the actions context, as the Activity Wall widget does.
const FakeWall: React.FC<{ widget: WidgetData }> = ({ widget }) => {
  const { updateWidget } = useDashboardActions();
  const active = (widget.config as { activeActivityId?: string | null })
    .activeActivityId;
  useAssignmentPageIntent({
    assignments: [{ id: 'a1', activityId: 'wall-1' }],
    loading: false,
    open: (a) => {
      updateWidget(widget.id, { config: { activeActivityId: a.activityId } });
      return true;
    },
    onPage: active === 'wall-1',
  });
  return <div>{active ? `wall ${active}` : 'library'}</div>;
};

vi.mock('@/components/widgets/WidgetRegistry', () => ({
  WIDGET_COMPONENTS: {
    get 'activity-wall'() {
      return FakeWall;
    },
  },
}));
vi.mock('@/components/assignmentsHub/AssignmentDetailPane', () => ({
  AssignmentDetailPane: () => <div>roster</div>,
}));

const row = {
  id: 'a1',
  kind: 'activity-wall',
  title: 'Where Do You See Density?',
  status: 'active',
} as unknown as UnifiedAssignmentRow;

describe('AssignmentPageHost', () => {
  it('drops the spinner once a widget opens through the actions context', async () => {
    const realUpdate = vi.fn();
    const dashboard = {
      updateWidget: realUpdate,
    } as unknown as DashboardContextValue;
    const actions = { updateWidget: realUpdate } as unknown as DashboardActions;
    render(
      <DashboardContext.Provider value={dashboard}>
        <DashboardActionsContext.Provider value={actions}>
          <AssignmentPageHost
            row={row}
            quizPlcActions={{} as QuizPlcActions}
            onBack={vi.fn()}
          />
        </DashboardActionsContext.Provider>
      </DashboardContext.Provider>
    );
    await waitFor(() => expect(screen.getByText('wall wall-1')).toBeTruthy());
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(realUpdate).not.toHaveBeenCalled();
  });
});
