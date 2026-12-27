export type AssignmentRowView = 'monitor' | 'results';

export interface AssignmentRowState {
  live: boolean;
  viewOnly?: boolean;
}

export const assignmentRowView = ({
  live,
  viewOnly = false,
}: AssignmentRowState): AssignmentRowView | null =>
  viewOnly ? null : live ? 'monitor' : 'results';

export const assignmentRowOpen = (
  state: AssignmentRowState,
  views: Partial<Record<AssignmentRowView, () => void>>
): (() => void) | undefined => {
  const view = assignmentRowView(state);
  return view ? views[view] : undefined;
};
