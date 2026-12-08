import { SegmentedControl } from '@/components/common/SegmentedControl';
import React from 'react';
import { tourAttr } from '@/config/tourAnchors';

export type GradebookView = 'scores' | 'targets';

const TABS: ReadonlyArray<{ id: GradebookView; label: string }> = [
  { id: 'scores', label: 'Scores' },
  { id: 'targets', label: 'Learning targets' },
];

export const GradebookViewTabs: React.FC<{
  value: GradebookView;
  onChange: (v: GradebookView) => void;
}> = ({ value, onChange }) => (
  <SegmentedControl
    ariaLabel="Gradebook view"
    anchor={tourAttr('gradebook.student-view.tab')}
    value={value}
    onChange={onChange}
    options={TABS.map((tab) => ({ value: tab.id, label: tab.label }))}
  />
);
