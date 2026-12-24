import { tourFieldAttr } from '@/config/tourAnchors';
import { Card } from '@/components/common/Card';
import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import {
  HotspotImageGlobalConfig,
  BuildingHotspotImageDefaults,
  HotspotImageConfig,
} from '@/types';

type PopoverTheme = NonNullable<HotspotImageConfig['popoverTheme']>;

const THEME_OPTIONS: { value: PopoverTheme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'glass', label: 'Glass' },
];

interface HotspotImageConfigurationPanelProps {
  config: HotspotImageGlobalConfig;
  onChange: (newConfig: HotspotImageGlobalConfig) => void;
}

export const HotspotImageConfigurationPanel: React.FC<
  HotspotImageConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingHotspotImageDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (
    updates: Partial<BuildingHotspotImageDefaults>
  ) => {
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Popover Theme Default */}
        <div>
          <span
            id={`${fieldId}-default-popover-theme`}
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
          >
            Default Popover Theme
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-popover-theme`}
            className="flex gap-2"
          >
            {THEME_OPTIONS.map((theme) => (
              <button
                key={theme.value}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'hotspot-image',
                  `popoverTheme-${theme.value}`
                )}
                onClick={() =>
                  handleUpdateBuilding({
                    popoverTheme: theme.value,
                  })
                }
                aria-pressed={
                  (currentBuildingConfig.popoverTheme ?? 'light') ===
                  theme.value
                }
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors border ${
                  (currentBuildingConfig.popoverTheme ?? 'light') ===
                  theme.value
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {theme.label}
              </button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
};
