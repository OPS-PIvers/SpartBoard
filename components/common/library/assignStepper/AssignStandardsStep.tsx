// The Standards step of the assign stepper: tags the whole assignment so its Score counts toward them.
import React from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { ColumnStandardsSelect } from '@/components/gradebook/targets/ColumnStandardsSelect';
import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';

const ANCHORS = {
  field: tourAttr('assign-step.standards-field'),
  search: tourAttr('assign-step.standards-search'),
  option: (tagId: string) =>
    tourFieldAttr('assign-step.standard-option', 'assign', tagId),
};

type Anchors = React.ComponentProps<typeof ColumnStandardsSelect>['anchors'];

export interface AssignStandardsStepProps {
  value: GradebookTargetTag[];
  onChange: (next: GradebookTargetTag[]) => void;
  /** Live-tour anchors for a host other than the Assign dialog. */
  anchors?: Anchors;
}

export const AssignStandardsStep: React.FC<AssignStandardsStepProps> = ({
  value,
  onChange,
  anchors = ANCHORS,
}) => (
  <ColumnStandardsSelect
    id="assign-standards"
    targets={value}
    onChange={onChange}
    anchors={anchors}
    menuZClass="z-dialog-menu"
  />
);
