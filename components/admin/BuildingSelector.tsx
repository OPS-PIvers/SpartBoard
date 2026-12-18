import React from 'react';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

interface BuildingSelectorProps {
  selectedId: string;
  onSelect: (id: string) => void;
  idPrefix?: string;
  ariaLabel?: string;
}

export const BuildingSelector: React.FC<BuildingSelectorProps> = ({
  selectedId,
  onSelect,
  idPrefix,
  ariaLabel = 'Building Selection',
}) => {
  const buildings = useAdminBuildings();
  return (
    <SegmentedControl
      scrollable
      ariaLabel={ariaLabel}
      anchor={tourAttr('admin.widget-config.building-selector')}
      value={selectedId}
      onChange={onSelect}
      tabId={idPrefix ? (id) => `${idPrefix}-tab-${id}` : undefined}
      options={buildings.map((building) => ({
        value: building.id,
        label: building.name,
        anchor: tourFieldAttr(
          'admin.widget-config.building-tab',
          'admin',
          building.id
        ),
      }))}
    />
  );
};
