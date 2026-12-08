// components/plc/PlcDashboardRail.tsx
import React from 'react';
import type { PlcSectionId } from './sections';
import { tourFieldAttr } from '@/config/tourAnchors';
import { EditorTabs } from '@/components/common/EditorTabs';

export interface PlcRailItem<Id extends string = PlcSectionId> {
  id: Id;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}
interface PlcDashboardRailProps<Id extends string> {
  activeSection: Id;
  onSelect: (id: Id) => void;
  visibleSections: PlcRailItem<Id>[];
}
export const PlcDashboardRail = <Id extends string = PlcSectionId>({
  activeSection,
  onSelect,
  visibleSections,
}: PlcDashboardRailProps<Id>): React.ReactElement => (
  <nav className="hidden md:flex flex-col md:w-[76px] lg:w-56 shrink-0 bg-slate-50 border-r border-slate-200 overflow-y-auto p-2">
    <EditorTabs
      variant="side"
      collapse
      ariaLabel="Sections"
      tabs={visibleSections.map((s) => ({
        key: s.id,
        label: s.label,
        icon: s.icon,
        anchor: tourFieldAttr('plc-dashboard.section-tab', 'plc', s.id),
      }))}
      value={activeSection}
      onChange={onSelect}
      tabId={(id) => `plc-tab-${id}`}
      panelId={(id) => `plc-panel-${id}`}
    />
  </nav>
);
