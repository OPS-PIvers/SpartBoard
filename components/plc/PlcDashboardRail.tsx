import React from 'react';
import type { PlcSectionId } from './sections';
import { tourFieldAttr } from '@/config/tourAnchors';
import { PageNavButton, PageNavRail } from '@/components/common/PageNavRail';

export interface PlcRailItem<Id extends string = PlcSectionId> {
  id: Id;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}
interface PlcDashboardRailProps<Id extends string> {
  activeSection: Id;
  onSelect: (id: Id) => void;
  visibleSections: PlcRailItem<Id>[];
  showOnPhone?: boolean;
}
export const PlcDashboardRail = <Id extends string = PlcSectionId>({
  activeSection,
  onSelect,
  visibleSections,
  showOnPhone = false,
}: PlcDashboardRailProps<Id>): React.ReactElement => (
  <PageNavRail
    label="Sections"
    phone="column"
    className={showOnPhone ? '' : 'max-md:hidden'}
  >
    {visibleSections.map((s) => (
      <PageNavButton
        key={s.id}
        label={s.label}
        icon={s.icon}
        selected={s.id === activeSection}
        onClick={() => onSelect(s.id)}
        anchor={tourFieldAttr('plc-dashboard.section-tab', 'plc', s.id)}
        nowrapOnPhone={false}
      />
    ))}
  </PageNavRail>
);
